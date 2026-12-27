"""Проверка DNS, HTTPS и TURN/TLS. Требуется только Python 3."""
import ipaddress
import json
import os
import re
import socket
import ssl
import struct
import sys
import urllib.request


def require(condition, message):
    if not condition:
        raise ValueError(message)


def settings():
    # Конфигурация Compose содержит секреты. Читаем из stdin и не выводим её.
    services = json.load(sys.stdin)["services"]
    env = services["traefik"]["environment"]
    names = [env[key] for key in ("GAME_DOMAIN", "VOICE_DOMAIN", "TURN_DOMAIN")]
    require(len(set(names)) == 3, "Для игры, голоса и TURN нужны разные домены")
    ip = services["livekit"]["environment"]["NODE_IP"]
    require(ipaddress.IPv4Address(ip).is_global, "Нужен публичный IPv4 VPS")
    for name in names:
        require("." in name and all(re.fullmatch(r"[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?", part)
                                    for part in name.split(".")), "Проверьте домены в .env")
        addresses = {info[4][0] for info in socket.getaddrinfo(name, 443, type=socket.SOCK_STREAM)}
        require(addresses == {ip}, f"{name} должен указывать только на {ip}, получено {addresses}")
    game = services["game"]["environment"]
    require(game["SUPABASE_URL"].startswith("https://"), "Для Supabase нужен URL с https://")
    require(re.fullmatch(r"[A-Za-z0-9_-]+", game["LIVEKIT_API_KEY"]) and
            re.fullmatch(r"[A-Za-z0-9_-]{32,}", game["LIVEKIT_API_SECRET"]),
            "Проверьте ключи LiveKit, которые создал install.sh")
    return names


def check_https(host, expected):
    with urllib.request.urlopen(f"https://{host}/", timeout=10) as response:
        require(response.status == 200 and expected in response.read(65536),
                f"Неожиданный ответ от {host}")
    print(f"HTTPS {host} OK")


def check_turn(host):
    # TURN Allocate без пароля должен вернуть STUN 401 с REALM и NONCE.
    # Одна проверка рукопожатия TLS не отличит TURN от обычного HTTPS.
    transaction = os.urandom(12)
    cookie = 0x2112A442
    request = struct.pack("!HHI12sHHI", 3, 8, cookie, transaction, 0x19, 4, 17 << 24)
    with socket.create_connection((host, 443), timeout=10) as tcp:
        with ssl.create_default_context().wrap_socket(tcp, server_hostname=host) as tls:
            tls.sendall(request)
            with tls.makefile("rb") as stream:
                kind, length, magic, tx = struct.unpack("!HHI12s", stream.read(20))
                require((kind, magic, tx) == (0x113, cookie, transaction), "Нет ответа TURN Allocate")
                data = stream.read(length)
    attrs = {}
    while data:
        tag, size = struct.unpack("!HH", data[:4])
        attrs[tag] = data[4:4 + size]
        data = data[4 + ((size + 3) & ~3):]
    require(attrs.get(9, b"")[2:4] == b"\x04\x01" and attrs.get(0x14) and attrs.get(0x15),
            "Нет запроса авторизации TURN 401")
    print(f"TURN/TLS {host}:443 OK (401, REALM, NONCE)")


def main(args):
    if args in (["--up"], ["--check"]):
        names = settings()
        print("Настройки и DNS в порядке")
        if args == ["--up"]:
            return
    elif len(args) == 3:
        names = args
    else:
        raise ValueError("python3 check.py GAME_DOMAIN VOICE_DOMAIN TURN_DOMAIN")
    game, voice, turn = names
    check_https(game, b"<title>iTeam Lead</title>")
    check_https(voice, b"OK")
    check_turn(turn)


if __name__ == "__main__":
    try:
        main(sys.argv[1:])
    except (OSError, ValueError, struct.error) as error:
        sys.exit(f"Проверка не пройдена: {error}")
