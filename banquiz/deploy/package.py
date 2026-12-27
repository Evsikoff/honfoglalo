"""Собирает исходники и материалы текущей рабочей копии без .env и папки .git."""
import tarfile
from pathlib import Path


ROOT = Path(__file__).resolve().parents[2]
DEPLOY = ROOT / "banquiz/deploy"
OUTPUT = DEPLOY / "out/banquiz-vps.tar.gz"
ASSETS = set("""
    .html .css .js .mjs .json .wasm .png .jpg .jpeg .gif .webp .svg .avif
    .wav .mp3 .ogg .m4a .aac .opus .webm .mp4 .woff .woff2 .ttf .txt .md
""".split())


def files():
    yield ROOT / "go.mod"
    yield ROOT / "LICENSE"
    yield ROOT / "banquiz/README.md"
    for name in (".env.example", ".gitignore", ".gitattributes", "Dockerfile",
                 "Dockerfile.dockerignore", "compose.yaml", "livekit.yaml", "routes.yaml",
                 "install.sh", "check.py", "package.py", "README.md"):
        yield DEPLOY / name
    for path in (ROOT / "banquiz").glob("*.go"):
        if not path.name.endswith("_test.go"):
            yield path
    yield from (ROOT / "banquiz/sql").glob("[0-9][0-9][0-9]_*.sql")
    for folder in ("banquiz/web", "assets/courses"):
        for path in (ROOT / folder).rglob("*"):
            if any(part.startswith(".") for part in path.relative_to(ROOT).parts):
                continue
            if path.is_file() and (path.suffix.lower() in ASSETS or path.name == "LICENSE"):
                yield path


if __name__ == "__main__":
    OUTPUT.parent.mkdir(exist_ok=True)
    with tarfile.open(OUTPUT, "w:gz", compresslevel=3) as archive:
        for path in sorted(files()):
            if path.resolve() != path or not path.is_file():
                raise ValueError(f"Ожидался обычный файл: {path}")
            entry = archive.gettarinfo(str(path), arcname=path.relative_to(ROOT).as_posix())
            entry.mode = 0o644
            entry.uid = entry.gid = 0
            entry.uname = entry.gname = ""
            with path.open("rb") as source:
                archive.addfile(entry, source)
    print(OUTPUT)
