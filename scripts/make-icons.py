#!/usr/bin/env python3
"""Generuje ikony Ion SEO (icons/icon{16,32,48,128}.png).

Uruchomienie (Pillow tylko na czas generowania, bez instalacji w systemie):
    uv run --with pillow python scripts/make-icons.py

Projekt (D-100): okrągły znak podzielony po przekątnej szczeliną —
lewa-górna połowa (głęboki indygo #3730a3) z białym „<” = surowy HTML
z serwera, prawa-dolna (fiolet #7c3aed) z dwoma słupkami = wyrenderowany
DOM / wynik audytu. Wyższy słupek w pomarańczu #ff8a1f to „jon” — akcent
rodziny Ion. Celowo inny kształt (koło, nie zaokrąglony kwadrat), inna barwa
(indygo/fiolet, nie zieleń) i inna metafora (podział, nie lupa) niż IonScrape.

Rysujemy w 1024 px (same wielokąty, linie i prostokąty — wynik
deterministyczny) i skalujemy LANCZOS; ikona 16 px pozostaje czytelna.
"""
from pathlib import Path
from PIL import Image, ImageChops, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "icons"
S = 1024
RAW = (55, 48, 163, 255)        # #3730a3 — surowy HTML
RENDERED = (124, 58, 237, 255)  # #7c3aed — wyrenderowany DOM
ION = (255, 138, 31, 255)       # #ff8a1f — akcent „jon”
WHITE = (255, 255, 255, 255)
CLEAR = (0, 0, 0, 0)


def thick_polyline(d: ImageDraw.ImageDraw, pts, width, fill) -> None:
    d.line(pts, fill=fill, width=width, joint="curve")
    for x, y in (pts[0], pts[-1]):
        d.ellipse((x - width / 2, y - width / 2, x + width / 2, y + width / 2), fill=fill)


def draw_master() -> Image.Image:
    base = Image.new("RGBA", (S, S), CLEAR)
    d = ImageDraw.Draw(base)
    d.polygon([(0, 0), (S, 0), (0, S)], fill=RAW)
    d.polygon([(S, 0), (S, S), (0, S)], fill=RENDERED)
    d.line([(S, 0), (0, S)], fill=CLEAR, width=40)  # szczelina podziału
    thick_polyline(d, [(430, 190), (230, 360), (430, 530)], 110, WHITE)  # „<”
    for i, h in enumerate((200, 330)):  # słupki
        x = 540 + i * 170
        d.rounded_rectangle((x, 830 - h, x + 120, 830), radius=26, fill=WHITE if i == 0 else ION)

    circle = Image.new("L", (S, S), 0)
    ImageDraw.Draw(circle).ellipse((24, 24, S - 24, S - 24), fill=255)
    img = Image.new("RGBA", (S, S), CLEAR)
    img.paste(base, (0, 0), ImageChops.multiply(circle, base.split()[3]))
    return img


def main() -> None:
    OUT.mkdir(exist_ok=True)
    master = draw_master()
    for size in (16, 32, 48, 128):
        master.resize((size, size), Image.LANCZOS).save(OUT / f"icon{size}.png", optimize=True)
        print(f"icons/icon{size}.png")


if __name__ == "__main__":
    main()
