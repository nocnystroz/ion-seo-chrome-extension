#!/usr/bin/env python3
"""Generuje ikony Ion SEO (icons/icon{16,32,48,128}.png).

Uruchomienie (Pillow tylko na czas generowania, bez instalacji w systemie):
    uv run --with pillow python scripts/make-icons.py

Projekt (D-244, v1.6.4; zastępuje D-100): ikona to litera „o” z logo ion301
(assets/brand/ion301-logo.svg — kontur wczytywany Z TEGO PLIKU, nie z kopii)
w białym pierścieniu na tarczy w kolorze marki:
  - tarcza: koło #08351A (ciemna zieleń marki) z obwódką #3CB538 (akcent marki);
  - „o”: biały (#FFFFFF), dokładnie kształt z logo (owal 1,19 : 1, otwór bez zmian).
Kontrast: biały „o” na tarczy 13,7 : 1; obwódka #3CB538 odcina tarczę od ciemnego
paska Chrome (≥ 5 : 1), a ciemna tarcza od jasnego paska (> 12 : 1) — ikona czytelna
w obu motywach bez osobnych plików (Chrome nie podmienia ikony akcji po motywie).
Wariant 16 px (uproszczony): obwódka cieńsza i bez prześwitu, „o” większe (≈ 74 %
szerokości zamiast 62 %), więc ma grubszą kreskę i większy otwór po skalowaniu.

Rysujemy w 1024 px (wielokąty z wypłaszczonych krzywych Béziera — wynik
deterministyczny) i skalujemy LANCZOS.
"""
import re
from pathlib import Path
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "icons"
LOGO = ROOT / "assets" / "brand" / "ion301-logo.svg"
S = 1024
PLATE = (8, 53, 26, 255)      # #08351A — ciemny kolor marki
RIM = (60, 181, 56, 255)      # #3CB538 — akcent marki
WHITE = (255, 255, 255, 255)
CLEAR = (0, 0, 0, 0)


def logo_o_contours():
    """Dwa kontury (zewnętrzny, otwór) litery „o” — ścieżka z M…Z…M…Z o 2 podścieżkach i krzywych Q."""
    svg = LOGO.read_text(encoding="utf-8")
    for fill, d in re.findall(r'<path fill="(#[0-9A-Fa-f]{6})" d="([^"]+)"', svg):
        subs = [s for s in re.split(r"(?=M)", d) if s.strip()]
        if fill.upper() == "#FFFFFF" and len(subs) == 2 and subs[0].startswith("M68.7 1.6"):
            return [flatten(s) for s in subs]
    raise SystemExit("nie znaleziono litery „o” w assets/brand/ion301-logo.svg")


def flatten(sub):
    """M/Q/L/H/V/Z (wartości bezwzględne) → lista punktów; krzywa Q → 16 odcinków."""
    toks = re.findall(r"[MQLHVZ]|-?\d+(?:\.\d+)?", sub)
    pts, i, cur, cmd = [], 0, (0.0, 0.0), None
    while i < len(toks):
        if toks[i] in "MQLHVZ":
            cmd = toks[i]
            i += 1
            if cmd == "Z":
                continue
        if cmd in "ML":
            cur = (float(toks[i]), float(toks[i + 1]))
            pts.append(cur)
            i += 2
            cmd = "L" if cmd == "M" else cmd
        elif cmd == "Q":
            c = (float(toks[i]), float(toks[i + 1]))
            e = (float(toks[i + 2]), float(toks[i + 3]))
            for k in range(1, 17):
                t = k / 16
                pts.append(((1 - t) ** 2 * cur[0] + 2 * (1 - t) * t * c[0] + t * t * e[0],
                            (1 - t) ** 2 * cur[1] + 2 * (1 - t) * t * c[1] + t * t * e[1]))
            cur = e
            i += 4
        elif cmd == "H":
            cur = (float(toks[i]), cur[1]); pts.append(cur); i += 1
        elif cmd == "V":
            cur = (cur[0], float(toks[i])); pts.append(cur); i += 1
        else:
            raise SystemExit(f"nieobsługiwane polecenie ścieżki: {cmd}")
    return pts


def draw_master(width_share: float, rim: int) -> Image.Image:
    outer, hole = logo_o_contours()
    xs = [p[0] for p in outer]
    ys = [p[1] for p in outer]
    scale = S * width_share / (max(xs) - min(xs))
    cx, cy = (max(xs) + min(xs)) / 2, (max(ys) + min(ys)) / 2

    def tr(pts):
        return [((x - cx) * scale + S / 2, (y - cy) * scale + S / 2) for x, y in pts]

    img = Image.new("RGBA", (S, S), CLEAR)
    d = ImageDraw.Draw(img)
    d.ellipse((0, 0, S - 1, S - 1), fill=RIM)
    d.ellipse((rim, rim, S - 1 - rim, S - 1 - rim), fill=PLATE)
    mask = Image.new("L", (S, S), 0)
    md = ImageDraw.Draw(mask)
    md.polygon(tr(outer), fill=255)
    md.polygon(tr(hole), fill=0)  # otwór „o” (reguła even-odd)
    img.paste(WHITE, (0, 0), mask)
    return img


def main() -> None:
    OUT.mkdir(exist_ok=True)
    full = draw_master(0.62, 70)     # 32 / 48 / 128 px
    small = draw_master(0.74, 56)    # 16 px: grubszy „o”, cieńsza obwódka
    for size in (16, 32, 48, 128):
        src = small if size == 16 else full
        src.resize((size, size), Image.LANCZOS).save(OUT / f"icon{size}.png", optimize=True)
        print(f"icons/icon{size}.png")


if __name__ == "__main__":
    main()
