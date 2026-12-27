#!/usr/bin/env python3
"""
Генератор аудио для докладчика из steps.json через Gemini 3.8 Flash TTS (через прокси).

При запуске предлагает выбрать голос и стиль говорения.
Затем генерирует аудиофайлы для всех слайдов в 8 параллельных потоках.
Аудио сохраняется как <номер>.wav в текущей папке.
"""

import json
import os
from pathlib import Path
import re
import base64
import urllib.request
import urllib.error
from concurrent.futures import ThreadPoolExecutor, as_completed
from html.parser import HTMLParser
from io import StringIO

# === НАСТРОЙКИ ===
PROXY_BASE = "https://winter-frog-fd85.gsmevsikov.workers.dev/v1beta/models"
MODEL = "gemini-3.8-flash-tts"
API_KEY = os.getenv("GEMINI_TTS_API_KEY", "").strip()
if not API_KEY:
    key_file = Path(__file__).resolve().parents[3] / ".gemini-tts-key"
    if key_file.is_file():
        API_KEY = key_file.read_text(encoding="utf-8-sig").strip()
if not API_KEY:
    raise SystemExit("Задайте GEMINI_TTS_API_KEY или создайте .gemini-tts-key в корне проекта.")
MAX_WORKERS = 8
JSON_FILE = "steps.json"

# 30 предустановленных голосов Gemini 3.8 Flash TTS
VOICES = [
    ("Zephyr", "Bright"),
    ("Puck", "Upbeat"),
    ("Charon", "Informative"),
    ("Kore", "Firm"),
    ("Fenrir", "Excitable"),
    ("Leda", "Youthful"),
    ("Orus", "Firm"),
    ("Aoede", "Breezy"),
    ("Callirrhoe", "Easy-going"),
    ("Autonoe", "Bright"),
    ("Enceladus", "Breathy"),
    ("Iapetus", "Clear"),
    ("Umbriel", "Easy-going"),
    ("Algieba", "Smooth"),
    ("Despina", "Smooth"),
    ("Erinome", "Clear"),
    ("Algenib", "Gravelly"),
    ("Rasalgethi", "Informative"),
    ("Laomedeia", "Upbeat"),
    ("Achernar", "Soft"),
    ("Alnilam", "Firm"),
    ("Schedar", "Even"),
    ("Gacrux", "Mature"),
    ("Pulcherrima", "Forward"),
    ("Achird", "Friendly"),
    ("Zubenelgenubi", "Casual"),
    ("Vindemiatrix", "Gentle"),
    ("Sadachbia", "Lively"),
    ("Sadaltager", "Knowledgeable"),
    ("Sulafat", "Warm"),
]

# Примеры стилей
STYLE_EXAMPLES = [
    "natural",
    "cheerful and friendly",
    "calm and professional",
    "warm and enthusiastic",
    "clear and confident",
    "soft and gentle",
    "energetic",
    "serious and informative",
]


class HTMLTextExtractor(HTMLParser):
    """Извлекает чистый текст из HTML, добавляя переносы строк для абзацев."""
    def __init__(self):
        super().__init__()
        self.result = StringIO()
        self.in_p = False

    def handle_starttag(self, tag, attrs):
        if tag.lower() in ("p", "br", "div"):
            if self.result.tell() > 0:
                self.result.write("\n")
            self.in_p = True

    def handle_endtag(self, tag):
        if tag.lower() == "p":
            self.in_p = False
            self.result.write("\n")

    def handle_data(self, data):
        self.result.write(data)

    def get_text(self):
        text = self.result.getvalue()
        # Чистим лишние пробелы и пустые строки
        lines = [line.strip() for line in text.splitlines()]
        lines = [line for line in lines if line]
        return "\n".join(lines)


def strip_html(html: str) -> str:
    """Удаляет HTML-теги и возвращает чистый текст с разбиением на абзацы."""
    if not html:
        return ""
    parser = HTMLTextExtractor()
    try:
        parser.feed(html)
        parser.close()
        return parser.get_text()
    except Exception:
        # Fallback на regex
        text = re.sub(r"<br\s*/?>", "\n", html, flags=re.IGNORECASE)
        text = re.sub(r"</p>\s*<p[^>]*>", "\n\n", text, flags=re.IGNORECASE)
        text = re.sub(r"<[^>]+>", "", text)
        text = re.sub(r"\n{3,}", "\n\n", text)
        return text.strip()


def generate_audio(slide_num: int, text: str, voice: str, style: str) -> tuple:
    """Генерирует аудио для одного слайда. Возвращает (номер, путь_к_файлу или ошибка)."""
    if not text.strip():
        return slide_num, None, "Пустой текст"

    url = f"{PROXY_BASE}/{MODEL}:generateContent?key={API_KEY}"

    payload = {
        "contents": [
            {
                "role": "user",
                "parts": [
                    {
                        "text": text,
                        "speech_metadata": {"style": style} if style and style.lower() != "natural" else {}
                    }
                ]
            }
        ],
        "generationConfig": {
            "responseModalities": ["AUDIO"],
            "speechConfig": {
                "voiceConfig": {
                    "voice": voice
                }
            }
        }
    }

    # Убираем пустой speech_metadata, если стиля нет
    if not payload["contents"][0]["parts"][0].get("speech_metadata"):
        payload["contents"][0]["parts"][0].pop("speech_metadata", None)

    data = json.dumps(payload, ensure_ascii=False).encode("utf-8")

    req = urllib.request.Request(
        url,
        data=data,
        headers={
            "Content-Type": "application/json",
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
            "Accept": "application/json, text/plain, */*",
            "Accept-Language": "ru-RU,ru;q=0.9,en-US;q=0.8,en;q=0.7",
            "Origin": "https://aistudio.google.com",
            "Referer": "https://aistudio.google.com/",
        },
        method="POST"
    )

    try:
        with urllib.request.urlopen(req, timeout=120) as resp:
            result = json.loads(resp.read().decode("utf-8"))

        # Извлекаем base64 аудио
        inline_data = (
            result.get("candidates", [{}])[0]
            .get("content", {})
            .get("parts", [{}])[0]
            .get("inlineData", {})
        )
        audio_b64 = inline_data.get("data")
        mime = inline_data.get("mimeType", "")

        if not audio_b64:
            return slide_num, None, f"Нет аудио в ответе: {json.dumps(result)[:300]}"

        audio_bytes = base64.b64decode(audio_b64)
        filename = f"{slide_num}.wav"
        with open(filename, "wb") as f:
            f.write(audio_bytes)

        return slide_num, filename, None

    except urllib.error.HTTPError as e:
        body = e.read().decode("utf-8", errors="replace")[:500]
        return slide_num, None, f"HTTP {e.code}: {body}"
    except Exception as e:
        return slide_num, None, str(e)


def choose_voice() -> str:
    print("\n" + "=" * 60)
    print("ВЫБОР ГОЛОСА (Gemini 3.8 Flash TTS)")
    print("=" * 60)
    for i, (name, desc) in enumerate(VOICES, 1):
        print(f"{i:2}. {name:18} — {desc}")
    print()
    while True:
        choice = input("Введите номер голоса (1-30) или имя (например, Kore): ").strip()
        if not choice:
            continue
        # По номеру
        if choice.isdigit():
            idx = int(choice)
            if 1 <= idx <= len(VOICES):
                return VOICES[idx - 1][0]
            print("Неверный номер.")
            continue
        # По имени (без учёта регистра)
        for name, _ in VOICES:
            if name.lower() == choice.lower():
                return name
        print("Голос не найден. Попробуйте ещё раз.")


def choose_style() -> str:
    print("\n" + "=" * 60)
    print("СТИЛЬ ГОВОРЕНИЯ")
    print("=" * 60)
    print("Примеры стилей (можно ввести свой на английском):")
    for i, s in enumerate(STYLE_EXAMPLES, 1):
        print(f"  {i}. {s}")
    print("\nПустая строка или 'natural' — естественная подача без специального стиля.")
    print("Стиль влияет на эмоцию, темп и тон (например: 'whispered urgently', 'warm and enthusiastic').")
    style = input("\nВведите стиль или номер примера (Enter = natural): ").strip()
    if not style or style.lower() == "natural":
        return "natural"
    if style.isdigit():
        idx = int(style)
        if 1 <= idx <= len(STYLE_EXAMPLES):
            return STYLE_EXAMPLES[idx - 1]
    return style


def main():
    if not os.path.exists(JSON_FILE):
        print(f"Ошибка: файл {JSON_FILE} не найден в текущей папке.")
        return

    print("Загрузка steps.json...")
    try:
        with open(JSON_FILE, "r", encoding="utf-8") as f:
            data = json.load(f)
    except Exception as e:
        print(f"Ошибка чтения JSON: {e}")
        return

    slides = data.get("Слайды") or data.get("slides") or data.get("Slides")
    if not isinstance(slides, list):
        print("В JSON не найден массив 'Слайды'.")
        return

    print(f"Найдено слайдов: {len(slides)}")

    voice = choose_voice()
    style = choose_style()

    print(f"\nВыбран голос: {voice}")
    print(f"Стиль: {style}")
    print(f"\nЗапуск генерации в {MAX_WORKERS} потоках...\n")

    tasks = []
    for slide in slides:
        num = slide.get("Номер") or slide.get("number") or slide.get("Number")
        html_text = slide.get("Текст докладчика") or slide.get("text") or slide.get("speaker_text") or ""
        if num is None:
            print("Пропуск слайда без номера")
            continue
        plain = strip_html(html_text)
        tasks.append((int(num), plain))

    if not tasks:
        print("Нет задач для генерации.")
        return

    results = []
    with ThreadPoolExecutor(max_workers=MAX_WORKERS) as executor:
        futures = {
            executor.submit(generate_audio, num, text, voice, style): num
            for num, text in tasks
        }
        for future in as_completed(futures):
            num = futures[future]
            try:
                slide_num, filename, error = future.result()
                if error:
                    print(f"[Слайд {slide_num}] ОШИБКА: {error}")
                    results.append((slide_num, None, error))
                else:
                    print(f"[Слайд {slide_num}] OK → {filename}")
                    results.append((slide_num, filename, None))
            except Exception as e:
                print(f"[Слайд {num}] Исключение: {e}")

    print("\n" + "=" * 60)
    print("ГОТОВО")
    print("=" * 60)
    success = [r for r in results if r[1]]
    failed = [r for r in results if not r[1]]
    print(f"Успешно: {len(success)} / {len(results)}")
    if failed:
        print("Ошибки:")
        for num, _, err in sorted(failed):
            print(f"  Слайд {num}: {err}")
    print("\nАудиофайлы сохранены в текущей папке как <номер>.wav")


if __name__ == "__main__":
    main()
