"""Проверка DNS, HTTPS и ключей Agora. Требуется только Python 3."""
import json
import re
import socket
import sys
import urllib.request


def require(condition, message):
    if not condition:
        raise ValueError(message)


def settings():
    # Конфигурация Compose содержит секреты. Читаем из stdin и не выводим её.
    services = json.load(sys.stdin)["services"]
    env = services["traefik"]["environment"]
    game_domain = env["GAME_DOMAIN"]
    require("." in game_domain and all(re.fullmatch(r"[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?", part)
                                       for part in game_domain.split(".")), "Проверьте GAME_DOMAIN в .env")
    addresses = {info[4][0] for info in socket.getaddrinfo(game_domain, 443, type=socket.SOCK_STREAM)}
    require(bool(addresses), f"Домен {game_domain} не разрешается в IP-адрес")
    game = services["game"]["environment"]
    require(game["SUPABASE_URL"].startswith("https://"), "Для Supabase нужен URL с https://")
    app_id, cert = game["AGORA_APP_ID"], game["AGORA_APP_CERTIFICATE"]
    require((app_id == "") == (cert == ""), "Задайте оба ключа Agora или оставьте оба пустыми")
    require(re.fullmatch(r"([0-9a-fA-F]{32})?", app_id) and
            re.fullmatch(r"([0-9a-fA-F]{32})?", cert),
            "Проверьте AGORA_APP_ID и AGORA_APP_CERTIFICATE из Agora Console (по 32 hex-символа)")
    return game_domain


def check_https(host):
    with urllib.request.urlopen(f"https://{host}/", timeout=10) as response:
        require(response.status == 200 and b"<title>iTeam Lead</title>" in response.read(65536),
                f"Неожиданный ответ от {host}")
    print(f"HTTPS {host} OK")


def main(args):
    if args in (["--up"], ["--check"]):
        game = settings()
        print("Настройки и DNS в порядке")
        if args == ["--up"]:
            return
    elif len(args) == 1:
        game = args[0]
    else:
        raise ValueError("python3 check.py GAME_DOMAIN")
    check_https(game)


if __name__ == "__main__":
    try:
        main(sys.argv[1:])
    except (OSError, ValueError) as error:
        sys.exit(f"Проверка не пройдена: {error}")
