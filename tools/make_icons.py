#!/usr/bin/env python3
"""보이스 타이머 PWA 아이콘 생성기.

짙은 남색 판 위에 민트색 다이얼 링과 호박색 음성 파형을 그린다.
아이콘은 4배 슈퍼샘플링 후 LANCZOS로 줄인다.
실행: python3 tools/make_icons.py   (레포 루트 기준)
"""
import math
import os

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

OUT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "icons")
S = 3
BASE = 1024

BG_TOP = (13, 20, 32)
BG_BOT = (23, 33, 50)
TRACK = (32, 45, 62)
MINT = (52, 227, 198)
MINT_DIM = (30, 150, 133)
AMBER = (255, 192, 97)
WHITE = (232, 243, 250)


def px(v):
    return int(round(v * S))


def gradient_bg(size=BASE):
    n = size * S
    y = np.linspace(0, 1, n)[:, None]
    x = np.linspace(0, 1, n)[None, :]
    t = np.clip(0.55 * y + 0.45 * ((x + y) / 2), 0, 1)
    top = np.array(BG_TOP, dtype=np.float64)
    bot = np.array(BG_BOT, dtype=np.float64)
    arr = top[None, None, :] * (1 - t[..., None]) + bot[None, None, :] * t[..., None]
    # 민트 글로우(왼쪽 위에서 은은하게)
    cx, cy, r = 0.34, 0.30, 0.62
    d = np.sqrt((x - cx) ** 2 + (y - cy) ** 2) / r
    glow = np.clip(1 - d, 0, 1)[..., None] ** 2 * 0.20
    arr = arr + np.array(MINT, dtype=np.float64)[None, None, :] * glow
    arr = np.clip(arr, 0, 255).astype(np.uint8)
    return Image.fromarray(arr, "RGB").convert("RGBA")


def ring(d, cx, cy, r, width, color, start=None, end=None):
    box = [px(cx - r), px(cy - r), px(cx + r), px(cy + r)]
    if start is None:
        d.ellipse(box, outline=color, width=px(width))
    else:
        d.arc(box, start, end, fill=color, width=px(width))


def bar(d, cx, cy, w, h, color, radius=None):
    x0, x1 = px(cx - w / 2), px(cx + w / 2)
    y0, y1 = px(cy - h / 2), px(cy + h / 2)
    rr = px(radius if radius is not None else w / 2)
    d.rounded_rectangle([x0, y0, x1, y1], radius=rr, fill=color)


def draw_mark(img, cx=512, cy=512, scale=1.0, ring_only=False):
    d = ImageDraw.Draw(img)
    r = 330 * scale
    w = 58 * scale

    def X(v):
        return cx + (v - 512) * scale

    def Y(v):
        return cy + (v - 512) * scale

    # 다이얼 트랙
    ring(d, cx, cy, r, w, TRACK)
    # 진행 아크 (12시에서 시계방향 292도)
    d.arc([px(cx - r), px(cy - r), px(cx + r), px(cy + r)], -90, 202, fill=MINT, width=px(w))
    # 아크 끝 손잡이
    end = math.radians(202)
    dx, dy = cx + r * math.cos(end), cy + r * math.sin(end)
    d.ellipse([px(dx - w * 0.52), px(dy - w * 0.52), px(dx + w * 0.52), px(dy + w * 0.52)], fill=AMBER)

    if ring_only:
        return

    # 가운데 음성 파형
    heights = [78, 150, 232, 150, 78]
    widths = 46
    gap = 44
    total = len(heights) * widths + (len(heights) - 1) * gap
    start = 512 - total / 2 + widths / 2
    for i, h in enumerate(heights):
        bx = X(start + i * (widths + gap))
        color = AMBER if i == len(heights) // 2 else WHITE
        bar(d, bx, cy, widths * scale, h * scale, color)



def rounded_mask(size, radius_ratio=0.225):
    mask = Image.new("L", (px(size), px(size)), 0)
    d = ImageDraw.Draw(mask)
    r = int(px(size) * radius_ratio)
    d.rounded_rectangle([0, 0, px(size) - 1, px(size) - 1], radius=r, fill=255)
    return mask


def save(img, name, size):
    img = img.resize((size, size), Image.LANCZOS)
    path = os.path.join(OUT, name)
    img.save(path, optimize=True)
    print("wrote", path, f"{size}x{size}", os.path.getsize(path) // 1024, "KB")


def main():
    os.makedirs(OUT, exist_ok=True)

    # 둥근 모서리(any용)
    art = gradient_bg()
    draw_mark(art)
    art = art.filter(ImageFilter.GaussianBlur(0))  # no-op, keeps RGBA
    round_art = Image.new("RGBA", art.size, (0, 0, 0, 0))
    round_art.paste(art, (0, 0), rounded_mask(BASE))
    save(round_art, "icon-192.png", 192)
    save(round_art, "icon-512.png", 512)

    # maskable: 꽉 찬 배경 + 0.76 배율 아트
    mask_art = gradient_bg()
    draw_mark(mask_art, scale=0.74)
    save(mask_art, "icon-maskable-512.png", 512)

    # iOS 홈 화면 (둥글게 깎지 않음 — iOS가 직접 마스킹)
    ios_art = gradient_bg()
    draw_mark(ios_art, scale=0.92)
    save(ios_art, "apple-touch-icon-180.png", 180)

    # 파비콘
    fav = gradient_bg()
    draw_mark(fav, scale=0.94, ring_only=True)
    d = ImageDraw.Draw(fav)
    bar(d, px(512), px(512), 92 * S * 0.94, 300 * S * 0.94, AMBER)
    save(fav, "favicon-32.png", 32)
    save(fav, "favicon-180.png", 180)


if __name__ == "__main__":
    main()
