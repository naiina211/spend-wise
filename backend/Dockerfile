# syntax=docker/dockerfile:1
FROM python:3.12-slim AS base
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PIP_DEFAULT_TIMEOUT=100 PIP_RETRIES=10
WORKDIR /app
RUN groupadd -r app && useradd -r -g app -d /app app

FROM base AS dev
# Optional PyPI mirror for bad networks: docker compose build --build-arg PIP_INDEX_URL=<url> backend
ARG PIP_INDEX_URL
COPY requirements/ requirements/
# The cache mount keeps downloaded wheels between attempts, so every retry makes progress.
RUN --mount=type=cache,target=/root/.cache/pip pip install -r requirements/dev.txt
COPY . .
USER app
CMD ["sh", "-c", "python manage.py migrate --noinput && python manage.py runserver 0.0.0.0:8000"]

FROM base AS prod
ARG PIP_INDEX_URL
COPY requirements/ requirements/
RUN --mount=type=cache,target=/root/.cache/pip pip install -r requirements/prod.txt
COPY . .
ENV DJANGO_SETTINGS_MODULE=config.settings.prod
RUN DJANGO_SECRET_KEY=build-only DATABASE_URL=sqlite:////tmp/b.db DJANGO_ALLOWED_HOSTS=x CSRF_TRUSTED_ORIGINS=https://x \
    python manage.py collectstatic --noinput && chown -R app:app /app
USER app
EXPOSE 8000
# Migrations run as an explicit deploy step, not on every container start (safe with >1 replica).
# WEB_CONCURRENCY (read by gunicorn) sets the number of workers. --preload loads pandas and scikit-learn once and shares
# that memory between them. One maths thread each: the forecasts are tiny, and extra threads only compete.
ENV WEB_CONCURRENCY=3 OMP_NUM_THREADS=1 OPENBLAS_NUM_THREADS=1
CMD ["gunicorn", "config.wsgi:application", "--bind", "0.0.0.0:8000", "--preload", "--timeout", "60", \
     "--max-requests", "2000", "--max-requests-jitter", "200", "--worker-tmp-dir", "/dev/shm", "--access-logfile", "-"]
