# syntax=docker/dockerfile:1
# Built from the repository root, because the web server's configuration lives in /nginx:
#   docker build -f frontend/Dockerfile .
FROM node:22-alpine AS build
WORKDIR /app
COPY frontend/package.json frontend/package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci
COPY frontend/ ./
RUN npm run build

FROM nginx:1.28-alpine
# openssl creates the temporary certificate that lets Nginx start before Let's Encrypt has issued a real one. curl: the health check.
RUN apk add --no-cache curl openssl
COPY nginx/templates/ /etc/nginx/templates/
COPY nginx/snippets/ /etc/nginx/snippets/
COPY --chmod=755 nginx/entrypoint/ /docker-entrypoint.d/
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 80 443
