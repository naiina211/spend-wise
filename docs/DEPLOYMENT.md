# Deploying SpendWise to AWS EC2

One server runs everything with Docker Compose: Nginx (HTTPS and the React app), Django and PostgreSQL. ADR-4 and ADR-19 in `DESIGN_DECISIONS.md` explain why.

You need an AWS account, a domain (or subdomain) whose DNS you can edit, and about an hour. EC2, its disk and a public IPv4 address cost money for as long as they exist, so check the current prices and set a billing alert first.

## 1. Create the server
1. **EC2 → Launch instance**: Ubuntu Server 24.04 LTS, `t3.small` (2 GB of memory; 1 GB is not enough to build the images), 20 GB gp3 disk with encryption on.
2. **Security group**, inbound:

   | Port | Source | For |
   |---|---|---|
   | 22 | **My IP** only | SSH |
   | 80 | Anywhere | Certificate checks and the redirect to HTTPS |
   | 443 | Anywhere | The app |

   Never open 5432 or 8000. The production stack does not publish them either.
3. **Elastic IP**: allocate one and associate it with the instance, so the address survives a restart.
4. **DNS**: add an `A` record for your domain pointing at the Elastic IP. Check it with `dig +short spendwise.example.com` before step 4.

## 2. Prepare it
```bash
ssh ubuntu@spendwise.example.com
sudo apt update && sudo apt upgrade -y

# Docker (official install script)
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker ubuntu

# 2 GB of swap, so building the frontend cannot run out of memory
sudo fallocate -l 2G /swapfile && sudo chmod 600 /swapfile && sudo mkswap /swapfile && sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab

sudo mkdir -p /opt/spendwise && sudo chown ubuntu:ubuntu /opt/spendwise
exit                                    # sign in again, so the docker group applies
```

## 3. Configure and deploy
```bash
ssh ubuntu@spendwise.example.com
git clone https://github.com/naiina211/spend-wise.git /opt/spendwise
cd /opt/spendwise
cp .env.production.example .env && chmod 600 .env
nano .env                               # fill in every value; the comments show how to generate the secrets
scripts/deploy.sh --no-pull
```
The script builds the images, starts the database, runs the migrations, starts everything, and finishes with 12 checks through Nginx. The site now works with a temporary certificate that browsers warn about.

Choose the database password before the first deploy. Postgres stores it when the volume is created, so changing it in `.env` later is not enough.

## 4. Turn on HTTPS
```bash
scripts/init-tls.sh you@example.com --staging    # practice run: proves DNS and port 80 work, without using up the rate limit
scripts/init-tls.sh you@example.com              # the real certificate
```
Running this accepts the [Let's Encrypt subscriber agreement](https://letsencrypt.org/repository/). Renewal is automatic: the `certbot` container tries twice a day, and Nginx reloads every 6 hours to pick up a new certificate.

## 5. Finish
```bash
crontab deploy/crontab                  # recurring payments, monthly summaries, backups. Replaces this user's crontab
alias dc='docker compose -f /opt/spendwise/docker-compose.prod.yml'
dc exec backend python manage.py createsuperuser
```
Then open the site, register, add a transaction, reload the page (you should stay signed in) and sign out.

To show the app with sample data: `dc exec backend python manage.py seed_demo --force --password '<your own password>'`. Always choose your own password here, because the default one is public in this repository.

## Everyday work
| Task | Command (in `/opt/spendwise`) |
|---|---|
| Update to the latest `main` | `scripts/deploy.sh` (a few seconds of downtime while the backend restarts) |
| Check the site | `scripts/smoke-test.sh` |
| Logs | `dc logs -f --tail 100 backend` (or `nginx`, `db`, `certbot`) |
| Scheduled job output | `tail cron.log` |
| Status and memory | `dc ps` and `docker stats` |
| Security settings check | `dc exec backend python manage.py check --deploy` |

### Roll back
```bash
git log --oneline -5
git checkout <good commit>
scripts/deploy.sh --no-pull
```
This rolls back the code only. If the bad release changed the database, restore the backup that `deploy.sh` made just before migrating. Return to normal afterwards with `git checkout main`.

### Back up and restore
`scripts/backup.sh` runs nightly and before every deploy. It keeps 14 days in `backups/`, and checks that each file can be read back.

```bash
scripts/restore.sh backups/spendwise-20261230T023000Z.dump     # asks first, and saves the current data before replacing it
```
**A backup on the same server is lost with the server.** To copy them to S3:
1. Create a private S3 bucket. Block public access, and add a lifecycle rule that deletes old files.
2. Create an IAM role for EC2 that allows only `s3:PutObject` on `arn:aws:s3:::<bucket>/*`, and attach it to the instance. No access keys are needed on the server.
3. `sudo snap install aws-cli --classic`, set `BACKUP_S3_BUCKET=<bucket>` in `.env`, and run `scripts/backup.sh` once to check.

Practise a restore once before you need it.

## When something is wrong
| Symptom | Look at |
|---|---|
| `init-tls.sh` fails | Does `dig +short <domain>` give the Elastic IP? Is port 80 open to everyone? `dc logs nginx` |
| 502 or 504 | `dc ps` and `dc logs backend` |
| 400 on every API call | `DJANGO_ALLOWED_HOSTS` must be exactly the domain |
| "CSRF check failed", or signed out on every reload | `CSRF_TRUSTED_ORIGINS` must be `https://` plus the domain |
| The connection just closes | Nginx answers only for `DOMAIN`, not for the bare IP address |
| `password authentication failed` | The password in `.env` was changed after the first deploy |
| Build stops with `Killed` | Out of memory. Check the swap with `free -h` |
| `/api/docs/` is blank | It loads Swagger UI from cdn.jsdelivr.net, which something is blocking |

## Known limits
- One server: no failover, and short downtime during deploys.
- Sign-in throttling is counted per process. With 2 workers, the real limit is up to 2 × 10 attempts per minute. A shared cache (Redis) fixes this.
- Nothing watches the site. Point an uptime monitor at `/api/v1/health/`, which answers 503 when the database is down.

## Moving to ECS Fargate and RDS later
| Today | Then |
|---|---|
| `db` container | RDS for PostgreSQL 16: `backup.sh`, restore into RDS, change `DATABASE_URL` |
| `backend` container | The same image from ECR as a Fargate service. Health check: `/api/v1/health/`. The load balancer must send an allowed `Host`, or its own checks get a 400 |
| Nginx, certbot | S3 and CloudFront for the app, a load balancer with an ACM certificate for `/api`. Keep both on **one domain**: the sign-in cookie depends on it. Update `NUM_PROXIES` to match |
| Host cron | EventBridge Scheduler starting one-off ECS tasks with the same commands |
| `.env` | Secrets Manager or SSM Parameter Store, given to the container as the same variables |
| `migrate` in `deploy.sh` | A one-off ECS task before the service updates |
