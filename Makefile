.PHONY: up down test migrate shell logs
up:      ; docker compose up --build -d
down:    ; docker compose down
logs:    ; docker compose logs -f backend
test:    ; docker compose run --rm backend pytest
migrate: ; docker compose run --rm backend python manage.py makemigrations
shell:   ; docker compose run --rm backend python manage.py shell
