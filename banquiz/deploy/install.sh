#!/usr/bin/env bash
set -euo pipefail
cd -- "$(dirname -- "$0")"
umask 077

case "${1:-}" in
  init)
    if [[ -e .env || -L .env ]]; then
      echo "Файл .env уже существует. Ключи оставлены без изменений." >&2
      exit 1
    fi
    key=$(openssl rand -hex 12)
    secret=$(openssl rand -hex 32)
    set -C
    {
      sed '/^LIVEKIT_API_\(KEY\|SECRET\)=/d' .env.example
      printf 'LIVEKIT_API_KEY=API%s\nLIVEKIT_API_SECRET=%s\n' "$key" "$secret"
    } > .env
    echo "Заполните .env и выполните bash install.sh up"
    ;;
  up|check)
    chmod 600 .env
    compose=(docker compose --env-file .env -f compose.yaml)
    "${compose[@]}" config --format json | python3 check.py "--$1"
    if [[ $1 == up ]]; then
      "${compose[@]}" up --build -d --wait --wait-timeout 120
      echo "После выпуска сертификатов выполните bash install.sh check"
    fi
    ;;
  *)
    echo "Использование: bash install.sh init|up|check" >&2
    exit 2
    ;;
esac
