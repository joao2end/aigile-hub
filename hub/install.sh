#!/bin/sh
# Installs or updates the Aigile hub with Docker (hub + Postgres). Safe to run again: it keeps
# .env and the data, rebuilds the image and restarts the containers.
#
#   sh hub/install.sh                    this machine only, at http://localhost:3000
#   sh hub/install.sh --lan              the local network, at http://<this machine>:3000 (no HTTPS)
#   sh hub/install.sh hub.exemplo.com    the internet, at https://hub.exemplo.com, with an automatic
#                                        certificate (the domain must point here; ports 80 and 443 free)
set -eu
cd "$(dirname "$0")"

command -v docker >/dev/null 2>&1 || { echo "Docker não encontrado. Instale: https://docs.docker.com/get-docker/" >&2; exit 1; }
docker compose version >/dev/null 2>&1 || { echo "Falta o Docker Compose v2 (comando: docker compose)." >&2; exit 1; }

random() { od -An -N24 -tx1 /dev/urandom | tr -d ' \n'; }
# set_env KEY VALUE: replaces the line of KEY in .env, or adds it.
set_env() {
  grep -v "^$1=" .env > .env.tmp || true
  printf '%s=%s\n' "$1" "$2" >> .env.tmp
  mv .env.tmp .env
}
get_env() { sed -n "s/^$1=//p" .env | tail -n 1; }

if [ ! -f .env ]; then
  umask 077
  printf '# Created by install.sh. See .env.example for every setting.\nAIGILE_SETUP_TOKEN=%s\n' "$(random)" > .env
  # Postgres takes its password only when its volume is created: a hub started before this
  # installer existed keeps the password it has.
  project=${COMPOSE_PROJECT_NAME:-$(basename "$PWD" | tr '[:upper:]' '[:lower:]')}
  if [ -n "$(docker volume ls -q --filter label=com.docker.compose.volume=hubdata --filter "label=com.docker.compose.project=$project")" ]; then
    echo "Já existe um banco deste hub: mantida a senha atual do Postgres."
  else
    set_env POSTGRES_PASSWORD "$(random)"
  fi
  echo "Criado hub/.env."
fi
# Password of MinIO (attachments), for a new hub and for one installed before MinIO was part of it.
[ -n "$(get_env MINIO_ROOT_PASSWORD)" ] || set_env MINIO_ROOT_PASSWORD "$(random)"

case "${1:-}" in
  "")
    [ -n "$(get_env AIGILE_PUBLIC_URL)" ] || set_env AIGILE_PUBLIC_URL "http://localhost:$(get_env AIGILE_PORT | grep . || echo 3000)"
    ;;
  --lan)
    set_env AIGILE_BIND 0.0.0.0
    echo "Aberto para a rede local, sem HTTPS. Defina AIGILE_PUBLIC_URL em hub/.env com o endereço que as pessoas usam (http://<ip>:3000)."
    ;;
  -*)
    echo "Opção desconhecida: $1" >&2; exit 1
    ;;
  *)
    set_env AIGILE_DOMAIN "$1"
    set_env AIGILE_PUBLIC_URL "https://$1"
    set_env AIGILE_BIND 127.0.0.1
    set_env COMPOSE_PROFILES https
    ;;
esac

docker compose up -d --build

printf 'Esperando o hub responder'
n=0
until [ "$(docker inspect -f '{{.State.Health.Status}}' "$(docker compose ps -q hub)" 2>/dev/null)" = "healthy" ]; do
  n=$((n + 1))
  [ "$n" -le 60 ] || { printf '\nO hub não respondeu em 2 minutos. Veja: docker compose logs hub\n' >&2; exit 1; }
  printf '.'
  sleep 2
done

url=$(get_env AIGILE_PUBLIC_URL)
printf '\n\nHub no ar: %s\n' "${url:-http://localhost:3000}"
printf 'Na primeira visita, crie a conta de quem administra o hub. O código de instalação é:\n  %s\n' "$(get_env AIGILE_SETUP_TOKEN)"
printf 'Depois: cadastre o projeto, convide as pessoas e cada uma liga a própria IA em Tokens de IA.\n'
