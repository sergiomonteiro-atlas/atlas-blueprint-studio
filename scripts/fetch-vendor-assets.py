#!/usr/bin/env python3
"""
fetch-vendor-assets.py — traz para DENTRO do estúdio os ativos de terceiros de que
a UI depende, para que o Atlas Blueprint Studio corra 100% local (gravações
determinísticas, sem depender de CDN / Google Fonts no momento do take).

Escreve apenas dentro de atlas-blueprint-studio/:
  public/vendor/tailwind.js               Tailwind Play CDN (pin: 3.4.16)
  public/vendor/tubes1.min.js             copiado de ../AtlasDesk-Suite (leitura only)
  public/vendor/fonts/*.woff2 + fonts.css Space Grotesk + JetBrains Mono (subconjunto latin, OFL)
  src/icons.js                            ícones Lucide inline (ISC)
  public/vendor/PROVENANCE.md             origem + versão + licença de cada ativo

Python 3.8+, apenas stdlib. Uso:  python scripts/fetch-vendor-assets.py
"""
from __future__ import annotations

import argparse
import json
import re
import shutil
import sys
import urllib.error
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

STUDIO = Path(__file__).resolve().parent.parent
WORKSPACE = STUDIO.parent

TAILWIND_URL = "https://cdn.tailwindcss.com/3.4.16"
TAILWIND_VERSION = "3.4.16"
TUBES_SRC = WORKSPACE / "AtlasDesk-Suite" / "gateway" / "vendor" / "tubes1.min.js"

LUCIDE_VERSION = "1.84.0"
LUCIDE_BASE = "https://unpkg.com/lucide-static@{}/icons/{{}}.svg".format(LUCIDE_VERSION)

# Nome canónico no estúdio -> nome de ficheiro no lucide-static (None = igual).
LUCIDE_ICONS = [
    # 18 divisões (divisions.json usa nomes Lucide em PascalCase)
    "graduation-cap", "pen-tool", "code", "dollar-sign", "gamepad-2", "map",
    "stethoscope", "megaphone", "target", "box", "clipboard-list", "search",
    "trending-up", "shield-check", "boxes", "sparkles", "life-buoy", "flask-conical",
    # UI do estúdio
    "x", "check", "triangle-alert", "hourglass", "play", "pause", "rotate-ccw",
    "maximize-2", "minimize-2", "terminal", "send", "message-square-plus",
    "message-square", "chevron-down", "zap", "clock", "coins", "cpu", "bot",
    "user-round", "database", "lock", "file-text", "layers", "scan",
    "rectangle-horizontal", "rectangle-vertical", "presentation", "eye-off",
    "sliders-horizontal", "arrow-right-left", "network", "gauge", "wallet",
    "percent", "timer", "wrench", "undo-2", "plus", "paperclip", "key-round",
    "plug", "brain", "activity", "circle-check", "circle-alert", "info",
    "hand", "badge-check", "route", "external-link", "refresh-cw", "file-json-2",
    "square-pen", "wand-sparkles", "github", "mouse-pointer-2", "move",
    "git-merge", "radio", "circle-dot", "arrow-down", "arrow-up", "user-check",
    "triangle-right", "octagon-alert", "shield-alert", "list-tree", "file-code-2",
]

FAMILIES = [
    ("Space Grotesk", "https://fonts.googleapis.com/css2?family=Space+Grotesk:wght@300..700&display=swap"),
    ("JetBrains Mono", "https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@100..800&display=swap"),
]
# User-Agent de Chrome moderno: o Google só devolve woff2 + unicode-range para UAs recentes.
BROWSER_UA = ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
              "(KHTML, like Gecko) Chrome/126.0 Safari/537.36")

LATIN_RANGE = "U+0000-00FF"  # cobre todos os acentos portugueses + € (U+20AC está no mesmo bloco)


def http_get(url: str, timeout: int = 40) -> bytes:
    req = urllib.request.Request(url, headers={"User-Agent": BROWSER_UA})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return resp.read()


def slugify(name: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")


def fetch_tailwind(vendor: Path) -> dict:
    data = http_get(TAILWIND_URL)
    (vendor / "tailwind.js").write_bytes(data)
    return {"file": "public/vendor/tailwind.js", "source": TAILWIND_URL,
            "version": TAILWIND_VERSION, "license": "MIT", "bytes": len(data)}


def copy_tubes(vendor: Path) -> dict:
    if not TUBES_SRC.is_file():
        raise SystemExit(f"[erro] tubes1.min.js nao encontrado em {TUBES_SRC}")
    dst = vendor / "tubes1.min.js"
    shutil.copyfile(TUBES_SRC, dst)
    if dst.read_bytes() != TUBES_SRC.read_bytes():
        raise SystemExit("[erro] copia de tubes1.min.js difere da origem")
    return {"file": "public/vendor/tubes1.min.js",
            "source": "AtlasDesk-Suite/gateway/vendor/tubes1.min.js (copia byte-a-byte)",
            "license": "Three.js r181 (MIT) + efeito Tubes do AtlasDesk", "bytes": dst.stat().st_size}


def fetch_fonts(vendor: Path) -> list:
    fonts_dir = vendor / "fonts"
    fonts_dir.mkdir(parents=True, exist_ok=True)
    entries, css_blocks = [], []
    for family, css_url in FAMILIES:
        css = http_get(css_url).decode("utf-8")
        blocks = re.findall(r"/\*\s*(\w+)\s*\*/\s*(@font-face\s*\{[^}]*\})", css)
        picked = [(subset, block) for subset, block in blocks if subset == "latin"]
        if not picked:  # sem comentarios de subconjunto: cai no bloco que cobre U+0000-00FF
            picked = [("", b) for b in re.findall(r"@font-face\s*\{[^}]*\}", css)
                      if LATIN_RANGE in b]
        if not picked:
            raise SystemExit(f"[erro] nenhum subconjunto latin encontrado para {family}")
        subset, block = picked[0]
        m = re.search(r"url\((https://[^)]+\.woff2)\)", block)
        if not m:
            raise SystemExit(f"[erro] url woff2 em falta para {family}")
        woff_url = m.group(1)
        woff = http_get(woff_url)
        fname = f"{slugify(family)}-latin.woff2"
        (fonts_dir / fname).write_bytes(woff)
        local = re.sub(r"url\([^)]+\)", f"url(./{fname})", block)
        css_blocks.append(f"/* {family} — subset {subset or 'latin'} */\n{local}")
        entries.append({"file": f"public/vendor/fonts/{fname}", "source": woff_url,
                        "css": css_url, "license": "SIL Open Font License 1.1",
                        "bytes": len(woff)})
    (fonts_dir / "fonts.css").write_text(
        "/* Gerado por scripts/fetch-vendor-assets.py — nao editar a mao. */\n\n"
        + "\n\n".join(css_blocks) + "\n", encoding="utf-8")
    return entries


def fetch_icons() -> tuple:
    icons, missing = {}, []
    for name in LUCIDE_ICONS:
        try:
            svg = http_get(LUCIDE_BASE.format(name), timeout=25).decode("utf-8")
        except urllib.error.HTTPError as exc:
            if exc.code == 404:
                missing.append(name)
                continue
            raise
        inner = re.search(r"<svg[^>]*>(.*)</svg>", svg, re.S)
        if not inner:
            missing.append(name)
            continue
        icons[name] = re.sub(r"\s+", " ", inner.group(1)).strip()
    if missing:
        print(f"[aviso] {len(missing)} icones Lucide nao existem na v{LUCIDE_VERSION}: {', '.join(missing)}")
    body = "\n".join(f'  "{n}": "{d}",' for n, d in sorted(icons.items()))
    out = (f"// Gerado por scripts/fetch-vendor-assets.py — Lucide {LUCIDE_VERSION} (ISC).\n"
           "// Conteudo interno dos SVGs oficiais, para o estúdio correr sem CDN.\n"
           f"export const LUCIDE_VERSION = \"{LUCIDE_VERSION}\";\n\n"
           "export const ICONS = {\n" + body + "\n};\n")
    (STUDIO / "src").mkdir(parents=True, exist_ok=True)
    (STUDIO / "src" / "icons.js").write_text(out, encoding="utf-8")
    return icons, missing


def write_provenance(tailwind, tubes, fonts, icons, missing) -> None:
    lines = [
        "# PROVENIÊNCIA DOS ATIVOS DE TERCEIROS",
        "",
        f"Gerado por `scripts/fetch-vendor-assets.py` em "
        f"{datetime.now(timezone.utc).strftime('%Y-%m-%d %H:%M')}Z.",
        "Tudo o que está em `public/vendor/` e `src/icons.js` vem daqui — nada é carregado da rede em runtime.",
        "",
        "| Ficheiro | Origem | Versão | Licença | Bytes |",
        "|---|---|---|---|---|",
        f"| `{tailwind['file']}` | {tailwind['source']} | {tailwind['version']} | {tailwind['license']} | {tailwind['bytes']} |",
        f"| `{tubes['file']}` | {tubes['source']} | — | {tubes['license']} | {tubes['bytes']} |",
    ]
    for f in fonts:
        lines.append(f"| `{f['file']}` | {f['source']} | — | {f['license']} | {f['bytes']} |")
    lines += [
        f"| `src/icons.js` | https://unpkg.com/lucide-static@{LUCIDE_VERSION}/icons/ | {LUCIDE_VERSION} | ISC | {len(icons)} ícones |",
        "",
        "## Notas",
        "",
        "- **Tailwind Play CDN** é o mecanismo \"zero build\": compila as utility classes no browser. "
        "O ficheiro é o mesmo que o CDN serve, apenas servido localmente.",
        "- **Fontes**: apenas o subconjunto `latin` (U+0000-00FF + U+20xx), que cobre "
        "todos os acentos do português e o símbolo €.",
        "- **tubes1.min.js**: efeito WebGL de fundo referido no DESIGN-SYSTEM.md (opção `0.12` de opacidade). "
        "Carregado em lazy — nunca bloqueia o primeiro paint.",
    ]
    if missing:
        lines.append(f"- Ícones pedidos mas inexistentes nesta versão (omitidos): {', '.join(missing)}.")
    (STUDIO / "public" / "vendor" / "PROVENANCE.md").write_text("\n".join(lines) + "\n", encoding="utf-8")


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--skip-tailwind", action="store_true", help="nao descarregar o Tailwind")
    parser.add_argument("--skip-fonts", action="store_true", help="nao descarregar as fontes")
    parser.add_argument("--skip-icons", action="store_true", help="nao descarregar os icones Lucide")
    args = parser.parse_args(argv)

    # Consolas da Git Bash/IDE usam cp1252 quando o stdout e um pipe: garantir UTF-8.
    for stream in (sys.stdout, sys.stderr):
        if hasattr(stream, "reconfigure") and not stream.isatty():
            stream.reconfigure(encoding="utf-8", errors="replace")

    vendor = STUDIO / "public" / "vendor"
    vendor.mkdir(parents=True, exist_ok=True)
    print("[..] tubes1.min.js (copia local do AtlasDesk-Suite)")
    tubes = copy_tubes(vendor)

    tailwind = {"file": "public/vendor/tailwind.js", "source": "(--skip-tailwind)",
                "version": "-", "license": "MIT", "bytes": 0}
    if not args.skip_tailwind:
        print("[..] Tailwind Play CDN", TAILWIND_VERSION)
        tailwind = fetch_tailwind(vendor)

    fonts = []
    if not args.skip_fonts:
        print("[..] fontes (Space Grotesk, JetBrains Mono)")
        fonts = fetch_fonts(vendor)

    icons, missing = {}, []
    if not args.skip_icons:
        print("[..] icones Lucide", LUCIDE_VERSION)
        icons, missing = fetch_icons()

    write_provenance(tailwind, tubes, fonts, icons, missing)
    print(f"[ok] {len(icons)} icones, {len(fonts)} fontes, tailwind {tailwind['bytes']} B, "
          f"tubes {tubes['bytes']} B")
    return 0


if __name__ == "__main__":
    sys.exit(main())
