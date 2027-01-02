#!/usr/bin/env python3
"""Generate crisp bespoke textures for the Space Colony track & Gundam Mobile Suit.

Writes self-contained PNGs into ``blender/textures/final/`` using system Python + Pillow.
Zero external network downloads.
"""

from __future__ import annotations

import math
import random
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont

REPO_ROOT = Path(__file__).resolve().parents[2]
OUT_DIR = REPO_ROOT / "blender" / "textures" / "final"


def _load_font(size: int, bold: bool = True) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    candidates = [
        "/System/Library/Fonts/Supplemental/Futura.ttc",
        "/System/Library/Fonts/Supplemental/Arial Bold.ttf" if bold else "/System/Library/Fonts/Supplemental/Arial.ttf",
        "/System/Library/Fonts/Helvetica.ttc",
        "/System/Library/Fonts/Supplemental/Menlo.ttc",
    ]
    for path in candidates:
        if Path(path).exists():
            try:
                return ImageFont.truetype(path, size=size)
            except Exception:
                pass
    return ImageFont.load_default()


def build_space_deck() -> None:
    size = 1024
    img = Image.new("RGB", (size, size), (24, 32, 48))
    em = Image.new("RGB", (size, size), (0, 0, 0))
    d = ImageDraw.Draw(img)
    de = ImageDraw.Draw(em)
    rng = random.Random(42)

    # Subtle metallic panel tiles
    step = 128
    for gy in range(0, size, step):
        for gx in range(0, size, step):
            delta = rng.randint(-6, 7)
            col = (26 + delta, 35 + delta, 52 + delta)
            d.rectangle([gx + 2, gy + 2, gx + step - 3, gy + step - 3], fill=col)
            # Outer recessed seam
            d.rectangle([gx, gy, gx + step - 1, gy + step - 1], outline=(10, 14, 22), width=3)
            # Subtle inner tech frame
            d.rectangle([gx + 14, gy + 14, gx + step - 15, gy + step - 15], outline=(38, 52, 74), width=1)
            # Corner bolts
            for bx, by in ((gx + 8, gy + 8), (gx + step - 9, gy + 8), (gx + 8, gy + step - 9), (gx + step - 9, gy + step - 9)):
                d.ellipse([bx - 2, by - 2, bx + 2, by + 2], fill=(64, 82, 108))

    # Fine anti-slip longitudinal racing micro-grooves
    for x in range(0, size, 16):
        c = (32, 44, 64) if (x // 16) % 2 == 0 else (20, 28, 42)
        d.line([(x, 0), (x, size)], fill=c, width=1)

    # Faint cyan circuit guide lines running longitudinally (subtle glow)
    for lx in (96, 256, 768, 928):
        d.line([(lx, 0), (lx, size)], fill=(28, 130, 195), width=3)
        de.line([(lx, 0), (lx, size)], fill=(14, 90, 140), width=3)
        for dy in range(0, size, 128):
            d.rectangle([lx - 5, dy + 42, lx + 5, dy + 86], fill=(64, 224, 255))
            de.rectangle([lx - 5, dy + 42, lx + 5, dy + 86], fill=(32, 175, 220))

    # Center lane guide ticks
    for dy in range(0, size, 128):
        d.rectangle([502, dy + 24, 522, dy + 84], fill=(170, 215, 255))
        de.rectangle([502, dy + 24, 522, dy + 84], fill=(45, 95, 135))

    img.save(OUT_DIR / "space_deck_albedo.png")
    em.save(OUT_DIR / "space_deck_emissive.png")


def build_space_hull_and_normal() -> None:
    size = 1024
    img = Image.new("RGB", (size, size), (218, 226, 238))
    hmap = Image.new("L", (size, size), 180)
    d = ImageDraw.Draw(img)
    dh = ImageDraw.Draw(hmap)
    rng = random.Random(7)

    grid = 128
    for gy in range(0, size, grid):
        for gx in range(0, size, grid):
            dv = rng.randint(-12, 10)
            c = (212 + dv, 222 + dv, 236 + dv)
            d.rectangle([gx + 3, gy + 3, gx + grid - 4, gy + grid - 4], fill=c)
            d.rectangle([gx, gy, gx + grid - 1, gy + grid - 1], outline=(110, 124, 146), width=3)
            dh.rectangle([gx, gy, gx + grid - 1, gy + grid - 1], outline=65, width=4)
            # Sub-panels
            if rng.random() > 0.4:
                mid = gx + grid // 2
                d.line([(mid, gy + 4), (mid, gy + grid - 5)], fill=(138, 152, 174), width=2)
                dh.line([(mid, gy + 4), (mid, gy + grid - 5)], fill=85, width=2)
            # Corner rivets
            for bx, by in ((gx + 10, gy + 10), (gx + grid - 11, gy + 10), (gx + 10, gy + grid - 11), (gx + grid - 11, gy + grid - 11)):
                d.ellipse([bx - 2, by - 2, bx + 2, by + 2], fill=(140, 154, 175))
                dh.ellipse([bx - 2, by - 2, bx + 2, by + 2], fill=235)

    # Subtle industrial warning stripe band along one row
    d.rectangle([0, 768, size, 792], fill=(242, 184, 34))
    for sx in range(-64, size + 64, 48):
        d.polygon([(sx, 768), (sx + 22, 768), (sx + 2, 792), (sx - 20, 792)], fill=(38, 44, 58))

    img.save(OUT_DIR / "space_hull_albedo.png")

    # Convert height map to tangent-space normal map
    hp = hmap.filter(ImageFilter.GaussianBlur(radius=0.8)).load()
    norm = Image.new("RGB", (size, size), (128, 128, 255))
    npix = norm.load()
    strength = 2.6
    for y in range(size):
        ym = (y - 1) % size
        yp = (y + 1) % size
        for x in range(size):
            xm = (x - 1) % size
            xp = (x + 1) % size
            dx = (hp[xp, y] - hp[xm, y]) / 255.0 * strength
            dy = (hp[x, yp] - hp[x, ym]) / 255.0 * strength
            nx = -dx
            ny = dy
            nz = 1.0
            inv = 1.0 / math.sqrt(nx * nx + ny * ny + nz * nz)
            npix[x, y] = (
                int((nx * inv * 0.5 + 0.5) * 255),
                int((ny * inv * 0.5 + 0.5) * 255),
                int((nz * inv * 0.5 + 0.5) * 255),
            )
    norm.save(OUT_DIR / "space_hull_normal.png")


def build_space_solar() -> None:
    size = 512
    img = Image.new("RGB", (size, size), (14, 34, 96))
    d = ImageDraw.Draw(img)
    cell = 64
    for gy in range(0, size, cell):
        for gx in range(0, size, cell):
            shade = 8 if ((gx // cell + gy // cell) % 2 == 0) else 0
            d.rectangle([gx + 2, gy + 2, gx + cell - 3, gy + cell - 3], fill=(16 + shade, 48 + shade, 134 + shade))
            # Fine horizontal silicon micro-fingers
            for ry in range(gy + 8, gy + cell - 4, 8):
                d.line([(gx + 4, ry), (gx + cell - 5, ry)], fill=(52, 92, 178), width=1)
            d.rectangle([gx, gy, gx + cell - 1, gy + cell - 1], outline=(196, 214, 238), width=3)
    img.save(OUT_DIR / "space_solar_albedo.png")


def build_space_earth() -> None:
    w, h = 1024, 512
    img = Image.new("RGB", (w, h), (12, 54, 138))
    pix = img.load()

    def fbm(u: float, v: float) -> float:
        # Smooth periodic trigonometric noise (seamless in longitude u!)
        val = 0.0
        amp = 0.5
        for freq, phx, phy in ((1.0, 0.3, 0.7), (2.0, 1.9, 2.3), (4.0, 3.1, 0.4), (7.0, 0.8, 4.2), (11.0, 5.1, 1.5)):
            a = u * math.pi * 2.0 * freq + phx
            b = v * math.pi * freq + phy
            val += amp * math.sin(a + math.cos(b * 1.4)) * math.cos(b - math.sin(a * 0.7))
            amp *= 0.52
        return val

    for y in range(h):
        v = y / (h - 1)
        lat = abs(v - 0.5) * 2.0  # 0 equator .. 1 pole
        for x in range(w):
            u = x / w
            n = fbm(u, v)
            c = fbm(u + 0.37, v * 1.3 + 0.19)
            # Polar ice caps
            if lat > 0.80 + n * 0.08:
                col = (232, 244, 255)
            elif n > 0.12:
                # Lush green continents smoothly blending into warm ochre desert belt
                elev = min(1.0, (n - 0.12) / 0.45)
                lat_mask = max(0.0, 1.0 - abs(lat - 0.24) / 0.22)
                desert_raw = lat_mask * max(0.0, 1.0 - elev * 1.4) * max(0.0, (c + 0.12) * 2.4)
                dw = max(0.0, min(1.0, desert_raw))
                dw = dw * dw * (3.0 - 2.0 * dw)
                gr = 42 + elev * 88
                gg = 128 + elev * 46 - lat * 28
                gb = 52 + elev * 34
                dr = 202 + elev * 24
                dg = 172 + elev * 18
                db = 108 + elev * 14
                col = (
                    int(gr * (1.0 - dw) + dr * dw),
                    int(gg * (1.0 - dw) + dg * dw),
                    int(gb * (1.0 - dw) + db * dw),
                )
            else:
                # Deep ocean with bright turquoise continental shelf glow
                depth = max(0.0, min(1.0, (0.14 - n) / 0.55))
                col = (
                    int(10 + (1.0 - depth) * 28),
                    int(58 + (1.0 - depth) * 108),
                    int(142 + (1.0 - depth) * 86),
                )
            # Swirling translucent cloud bands
            swirl = fbm(u + math.sin(v * 6.0) * 0.08, v * 1.5)
            if swirl > 0.16:
                cw = min(0.88, (swirl - 0.16) * 2.1)
                col = (
                    int(col[0] * (1.0 - cw) + 245 * cw),
                    int(col[1] * (1.0 - cw) + 250 * cw),
                    int(col[2] * (1.0 - cw) + 255 * cw),
                )
            # Subtle bright azure limb atmosphere scatter
            pix[x, y] = col

    img = img.filter(ImageFilter.GaussianBlur(radius=0.6))
    img.save(OUT_DIR / "space_earth_albedo.png")


def build_space_gas_planet() -> None:
    w, h = 1024, 512
    img = Image.new("RGB", (w, h), (38, 62, 132))
    pix = img.load()
    palette = [
        (36, 48, 128),
        (58, 92, 186),
        (94, 152, 224),
        (146, 122, 218),
        (78, 198, 228),
        (46, 68, 156),
    ]
    for y in range(h):
        v = y / (h - 1)
        for x in range(w):
            u = x / w
            wave = math.sin(u * math.pi * 4.0 + v * 18.0) * 0.015 + math.cos(u * math.pi * 2.0 - v * 9.0) * 0.01
            t = (v + wave) * (len(palette) - 1) * 1.8
            idx = int(abs(t)) % len(palette)
            nxt = (idx + 1) % len(palette)
            frac = abs(t) - int(abs(t))
            c0, c1 = palette[idx], palette[nxt]
            pix[x, y] = (
                int(c0[0] * (1 - frac) + c1[0] * frac),
                int(c0[1] * (1 - frac) + c1[1] * frac),
                int(c0[2] * (1 - frac) + c1[2] * frac),
            )
    img.filter(ImageFilter.GaussianBlur(radius=1.0)).save(OUT_DIR / "space_gas_planet_albedo.png")


def build_banners() -> None:
    # Start/finish banner (1024x256)
    bw, bh = 1024, 256
    banner = Image.new("RGB", (bw, bh), (8, 18, 42))
    bem = Image.new("RGB", (bw, bh), (0, 0, 0))
    d = ImageDraw.Draw(banner)
    de = ImageDraw.Draw(bem)

    # Diagonal tech chevrons at both ends
    for i in range(6):
        x0 = 26 + i * 32
        col = (38, 224, 255) if i % 2 == 0 else (255, 196, 36)
        pts = [(x0, 26), (x0 + 22, 26), (x0 + 52, 128), (x0 + 22, 230), (x0, 230), (x0 + 30, 128)]
        d.polygon(pts, fill=col)
        de.polygon(pts, fill=(col[0] // 2, col[1] // 2, col[2] // 2))
        rx0 = bw - 26 - i * 32
        rpts = [(rx0, 26), (rx0 - 22, 26), (rx0 - 52, 128), (rx0 - 22, 230), (rx0, 230), (rx0 - 30, 128)]
        d.polygon(rpts, fill=col)
        de.polygon(rpts, fill=(col[0] // 2, col[1] // 2, col[2] // 2))

    # Top/bottom neon border bars
    d.rectangle([0, 0, bw, 16], fill=(42, 220, 255))
    d.rectangle([0, bh - 16, bw, bh], fill=(255, 196, 38))
    de.rectangle([0, 0, bw, 16], fill=(32, 175, 220))
    de.rectangle([0, bh - 16, bw, bh], fill=(200, 140, 20))

    f_big = _load_font(64)
    f_sub = _load_font(28)
    d.text((bw // 2, 108), "ORBITAL START", fill=(240, 250, 255), font=f_big, anchor="mm")
    d.text((bw // 2, 186), "COLONY RING // SECTOR 07", fill=(72, 228, 255), font=f_sub, anchor="mm")
    de.text((bw // 2, 108), "ORBITAL START", fill=(165, 225, 255), font=f_big, anchor="mm")
    de.text((bw // 2, 186), "COLONY RING // SECTOR 07", fill=(36, 170, 215), font=f_sub, anchor="mm")

    banner.save(OUT_DIR / "start_banner_space.png")
    bem.save(OUT_DIR / "start_banner_space_emissive.png")

    # Trackside billboard (1024x512)
    pw, ph = 1024, 512
    bb = Image.new("RGB", (pw, ph), (10, 18, 44))
    bbe = Image.new("RGB", (pw, ph), (0, 0, 0))
    db = ImageDraw.Draw(bb)
    dbe = ImageDraw.Draw(bbe)

    # Perspective neon horizon grid
    for y in range(280, ph, 28):
        db.line([(0, y), (pw, y)], fill=(26, 98, 178), width=2)
        dbe.line([(0, y), (pw, y)], fill=(12, 62, 128), width=2)
    for x in range(-200, pw + 200, 110):
        db.line([(pw // 2, 260), (x, ph)], fill=(26, 98, 178), width=2)

    # Glowing sun/orbital ring emblem
    db.ellipse([pw // 2 - 140, 55, pw // 2 + 140, 335], outline=(56, 224, 255), width=12)
    dbe.ellipse([pw // 2 - 140, 55, pw // 2 + 140, 335], outline=(28, 165, 210), width=12)
    # Stylized V-fin emblem in gold!
    vpts = [(pw // 2, 240), (pw // 2 - 190, 110), (pw // 2 - 145, 195), (pw // 2, 275), (pw // 2 + 145, 195), (pw // 2 + 190, 110)]
    db.polygon(vpts, fill=(255, 204, 42))
    dbe.polygon(vpts, fill=(195, 145, 22))
    db.polygon([(pw // 2 - 22, 220), (pw // 2 + 22, 220), (pw // 2 + 16, 285), (pw // 2 - 16, 285)], fill=(235, 48, 56))

    db.rectangle([0, 0, pw, 18], fill=(56, 224, 255))
    db.rectangle([0, ph - 18, pw, ph], fill=(235, 48, 56))
    db.text((pw // 2, 368), "MOBILE SUIT GP", fill=(246, 250, 255), font=_load_font(86), anchor="mm")
    db.text((pw // 2, 446), "SIDE-07 ORBITAL CIRCUIT", fill=(255, 206, 62), font=_load_font(38), anchor="mm")
    dbe.text((pw // 2, 368), "MOBILE SUIT GP", fill=(160, 220, 255), font=_load_font(86), anchor="mm")
    dbe.text((pw // 2, 446), "SIDE-07 ORBITAL CIRCUIT", fill=(175, 128, 28), font=_load_font(38), anchor="mm")

    bb.save(OUT_DIR / "billboard_space_colony.png")
    bbe.save(OUT_DIR / "billboard_space_colony_emissive.png")


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    build_space_deck()
    build_space_hull_and_normal()
    build_space_solar()
    build_space_earth()
    build_space_gas_planet()
    build_banners()
    print("[space_textures] generated all textures in", OUT_DIR)


if __name__ == "__main__":
    main()
