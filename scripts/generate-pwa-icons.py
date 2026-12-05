#!/usr/bin/env python3
"""Generate the PWA icon set for Evergreen Intel Engine.

Deterministic, dependency-light (Pillow only). Run from the repo root:

    python3 scripts/generate-pwa-icons.py

Outputs into public/icons/:
  icon-192.png, icon-512.png                  -> purpose "any"
  icon-maskable-192.png, icon-maskable-512.png -> purpose "maskable" (safe-zone padded)
  apple-touch-icon.png (180x180, opaque)      -> iOS home screen
  favicon-32.png, favicon-16.png              -> browser tab
  favicon.ico                                 -> legacy
  og-image.png (1200x630)                     -> social card
"""

from __future__ import annotations

import os
from PIL import Image, ImageDraw, ImageFont

OUT_DIR = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "public", "icons")

# Brand palette (matches the app's slate-950 / blue-600 / indigo-500 shell)
BG_TOP = (2, 6, 23)        # slate-950
BG_BOTTOM = (15, 23, 42)   # slate-900
BLUE = (37, 99, 235)       # blue-600
INDIGO = (99, 102, 241)    # indigo-500
WHITE = (248, 250, 252)


def _lerp(a: int, b: int, t: float) -> int:
    return int(round(a + (b - a) * t))


def _vertical_gradient(size: int, top, bottom) -> Image.Image:
    img = Image.new("RGB", (size, size), top)
    draw = ImageDraw.Draw(img)
    for y in range(size):
        t = y / max(1, size - 1)
        draw.line(
            [(0, y), (size, y)],
            fill=(_lerp(top[0], bottom[0], t), _lerp(top[1], bottom[1], t), _lerp(top[2], bottom[2], t)),
        )
    return img


def _diagonal_gradient(size: int, c1, c2) -> Image.Image:
    """Diagonal gradient used for the rounded brand tile."""
    img = Image.new("RGB", (size, size), c1)
    px = img.load()
    for y in range(size):
        for x in range(size):
            t = (x + y) / max(1, 2 * (size - 1))
            px[x, y] = (_lerp(c1[0], c2[0], t), _lerp(c1[1], c2[1], t), _lerp(c1[2], c2[2], t))
    return img


def _load_font(px: int) -> ImageFont.FreeTypeFont:
    candidates = [
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
        "/usr/share/fonts/TTF/DejaVuSans-Bold.ttf",
    ]
    for path in candidates:
        if os.path.exists(path):
            return ImageFont.truetype(path, px)
    return ImageFont.load_default()


def _draw_mark(canvas: Image.Image, box: tuple[int, int, int, int], radius_ratio: float = 0.22) -> None:
    """Draw the rounded gradient tile + 'E' monogram inside `box`."""
    x0, y0, x1, y1 = box
    w = x1 - x0
    h = y1 - y0
    side = min(w, h)

    tile = _diagonal_gradient(side, BLUE, INDIGO).convert("RGBA")
    mask = Image.new("L", (side, side), 0)
    ImageDraw.Draw(mask).rounded_rectangle(
        [0, 0, side - 1, side - 1], radius=int(side * radius_ratio), fill=255
    )
    tile.putalpha(mask)

    # Soft drop shadow so the tile reads on light and dark surfaces
    shadow = Image.new("RGBA", (side, side), (0, 0, 0, 0))
    ImageDraw.Draw(shadow).rounded_rectangle(
        [0, 0, side - 1, side - 1], radius=int(side * radius_ratio), fill=(0, 0, 0, 90)
    )
    shadow = shadow.filter(__import__("PIL.ImageFilter", fromlist=["GaussianBlur"]).GaussianBlur(side * 0.03))
    canvas.alpha_composite(shadow, (x0 + int(side * 0.01), y0 + int(side * 0.02)))
    canvas.alpha_composite(tile, (x0, y0))

    # Monogram
    draw = ImageDraw.Draw(canvas)
    font = _load_font(int(side * 0.56))
    text = "E"
    bbox = draw.textbbox((0, 0), text, font=font)
    tw = bbox[2] - bbox[0]
    th = bbox[3] - bbox[1]
    draw.text(
        (x0 + (side - tw) / 2 - bbox[0], y0 + (side - th) / 2 - bbox[1] - side * 0.01),
        text,
        font=font,
        fill=WHITE,
    )


def build_icon(size: int, maskable: bool) -> Image.Image:
    canvas = _vertical_gradient(size, BG_TOP, BG_BOTTOM).convert("RGBA")
    if maskable:
        # Maskable icons must keep all critical art inside a centred safe zone
        # (the platform may crop to a circle of 80% diameter).
        inset = int(size * 0.20)
        _draw_mark(canvas, (inset, inset, size - inset, size - inset), radius_ratio=0.26)
    else:
        inset = int(size * 0.10)
        _draw_mark(canvas, (inset, inset, size - inset, size - inset), radius_ratio=0.22)
    return canvas


def build_apple_touch(size: int = 180) -> Image.Image:
    # iOS applies its own corner mask and does not support transparency.
    canvas = _vertical_gradient(size, BG_TOP, BG_BOTTOM).convert("RGBA")
    inset = int(size * 0.08)
    _draw_mark(canvas, (inset, inset, size - inset, size - inset), radius_ratio=0.20)
    return canvas.convert("RGB")


def build_og_image(w: int = 1200, h: int = 630) -> Image.Image:
    canvas = _vertical_gradient(h, BG_TOP, BG_BOTTOM).resize((w, h)).convert("RGBA")
    draw = ImageDraw.Draw(canvas)
    mark_side = int(h * 0.34)
    _draw_mark(canvas, (int(w * 0.07), int(h * 0.16), int(w * 0.07) + mark_side, int(h * 0.16) + mark_side))

    title_font = _load_font(int(h * 0.085))
    sub_font = _load_font(int(h * 0.038))
    draw.text((int(w * 0.07), int(h * 0.56)), "Evergreen Intel Engine", font=title_font, fill=WHITE)
    draw.text(
        (int(w * 0.07), int(h * 0.70)),
        "YouTube creator sponsorship intelligence \u00b7 auditable reports",
        font=sub_font,
        fill=(148, 163, 184),
    )
    return canvas.convert("RGB")


def main() -> None:
    os.makedirs(OUT_DIR, exist_ok=True)

    for size in (192, 512):
        build_icon(size, maskable=False).save(os.path.join(OUT_DIR, f"icon-{size}.png"), optimize=True)
        build_icon(size, maskable=True).save(os.path.join(OUT_DIR, f"icon-maskable-{size}.png"), optimize=True)

    build_apple_touch(180).save(os.path.join(OUT_DIR, "apple-touch-icon.png"), optimize=True)

    for size in (16, 32):
        build_icon(size, maskable=False).save(os.path.join(OUT_DIR, f"favicon-{size}.png"), optimize=True)

    ico_sizes = [(16, 16), (32, 32), (48, 48)]
    build_icon(48, maskable=False).save(
        os.path.join(OUT_DIR, "favicon.ico"), format="ICO", sizes=ico_sizes
    )

    build_og_image().save(os.path.join(OUT_DIR, "og-image.png"), optimize=True)

    for name in sorted(os.listdir(OUT_DIR)):
        path = os.path.join(OUT_DIR, name)
        print(f"{name:28s} {os.path.getsize(path):>8,d} bytes")


if __name__ == "__main__":
    main()
