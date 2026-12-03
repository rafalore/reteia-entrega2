#!/usr/bin/env python3
"""Genera logos, favicons e iconos PWA de Reteia con contraste garantizado."""
import math
import os
from PIL import Image, ImageDraw

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT_ICONS = os.path.join(ROOT, 'public', 'icons')
OUT_BRAND = os.path.join(ROOT, 'public', 'brand')
OUT_STATIC = os.path.join(ROOT, 'public', 'static')
OUT_FAVICON = os.path.join(ROOT, 'public', 'static', 'favicon.svg')

for d in (OUT_ICONS, OUT_BRAND, OUT_STATIC):
    os.makedirs(d, exist_ok=True)

BLUE = (37, 99, 235)      # #2563EB
VIOLET = (124, 58, 237)   # #7C3AED
WHITE = (255, 255, 255)
DARK_BG = (0, 8, 26)      # #00081A
LIGHT_BG = (248, 250, 252)  # #F8FAFC


def hex_to_rgb(h):
    h = h.lstrip('#')
    return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))


def interpolate(a, b, t):
    return tuple(int(a[i] + (b[i] - a[i]) * t) for i in range(3))


def draw_network_r(draw, cx, cy, radius, color1, color2, thickness, node_radius):
    """Dibuja una R estilizada como grafo neuronal."""
    # Puntos de control que forman una R
    points = [
        (-0.55, -0.85), (-0.15, -0.85), (0.25, -0.55), (0.25, -0.15),
        (-0.05, 0.05), (0.45, 0.85),
        (-0.15, 0.05), (-0.55, 0.85), (-0.55, -0.85),
        (0.0, -0.35), (0.0, 0.35),
    ]
    pts = [(cx + x * radius, cy + y * radius) for x, y in points]

    # Aristas con gradiente de color
    edges = [
        (0, 1), (1, 2), (2, 3), (3, 4), (4, 5),
        (4, 6), (6, 7), (7, 8), (8, 0),
        (0, 9), (9, 4), (4, 10), (10, 7),
        (1, 9), (9, 3), (6, 10), (2, 9), (5, 10),
    ]
    for i, (a, b) in enumerate(edges):
        t = i / max(1, len(edges) - 1)
        color = interpolate(color1, color2, t)
        draw.line([pts[a], pts[b]], fill=color, width=thickness)

    # Nodos
    for i, p in enumerate(pts):
        t = i / max(1, len(pts) - 1)
        color = interpolate(color1, color2, t)
        r = node_radius
        draw.ellipse([p[0] - r, p[1] - r, p[0] + r, p[1] + r], fill=WHITE, outline=color, width=max(1, thickness // 2))


def make_icon(size, bg, logo_color1, logo_color2, padding_pct=0.18, maskable=False):
    img = Image.new('RGBA', (size, size), bg if not maskable else (*DARK_BG, 255))
    draw = ImageDraw.Draw(img)
    if maskable:
        # Fondo seguro para maskable: margen 10% alrededor
        margin = int(size * 0.1)
        draw.rounded_rectangle([margin, margin, size - margin, size - margin], radius=size // 8, fill=DARK_BG)
    radius = int(size * (0.5 - padding_pct))
    thickness = max(2, size // 48)
    node_radius = max(3, size // 42)
    draw_network_r(draw, size // 2, size // 2, radius, logo_color1, logo_color2, thickness, node_radius)
    return img


def make_favicon_ico():
    sizes = [16, 32, 48, 64]
    imgs = []
    for s in sizes:
        img = Image.new('RGBA', (s, s), (*DARK_BG, 255))
        draw = ImageDraw.Draw(img)
        draw_network_r(draw, s // 2, s // 2, int(s * 0.34), BLUE, VIOLET, max(1, s // 32), max(2, s // 24))
        imgs.append(img.convert('RGBA'))
    imgs[0].save(os.path.join(OUT_STATIC, 'favicon.ico'), format='ICO', sizes=[(s, s) for s in sizes])


def make_favicon_svg():
    svg = '''<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="100" height="100">
  <rect width="100" height="100" rx="16" fill="#00081A"/>
  <defs>
    <linearGradient id="g" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#2563EB"/>
      <stop offset="100%" stop-color="#7C3AED"/>
    </linearGradient>
  </defs>
  <g stroke="url(#g)" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" fill="none">
    <path d="M25 18 L45 18 L65 33 L65 53 L48 65 L78 88 M48 65 L28 88 L28 18 M48 32 L28 52 L62 52"/>
  </g>
  <circle cx="25" cy="18" r="4" fill="#fff" stroke="#2563EB" stroke-width="2"/>
  <circle cx="45" cy="18" r="4" fill="#fff" stroke="#2563EB" stroke-width="2"/>
  <circle cx="65" cy="33" r="4" fill="#fff" stroke="#2563EB" stroke-width="2"/>
  <circle cx="65" cy="53" r="4" fill="#fff" stroke="#7C3AED" stroke-width="2"/>
  <circle cx="48" cy="65" r="4" fill="#fff" stroke="#7C3AED" stroke-width="2"/>
  <circle cx="28" cy="52" r="4" fill="#fff" stroke="#7C3AED" stroke-width="2"/>
  <circle cx="62" cy="52" r="4" fill="#fff" stroke="#7C3AED" stroke-width="2"/>
  <circle cx="78" cy="88" r="4" fill="#fff" stroke="#7C3AED" stroke-width="2"/>
  <circle cx="28" cy="88" r="4" fill="#fff" stroke="#7C3AED" stroke-width="2"/>
</svg>'''
    with open(OUT_FAVICON, 'w', encoding='utf-8') as f:
        f.write(svg)


def make_logo_white_webp():
    # Logo blanco puro para fondos oscuros (sidebar)
    size = 256
    img = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    draw_network_r(draw, size // 2, size // 2, int(size * 0.35), WHITE, WHITE, 5, 7)
    out = os.path.join(OUT_BRAND, 'logo-blanco.webp')
    img.save(out, 'WEBP', lossless=True)


def make_logo_dark_webp():
    # Logo a color para fondos claros
    size = 256
    img = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    draw_network_r(draw, size // 2, size // 2, int(size * 0.35), BLUE, VIOLET, 5, 7)
    out = os.path.join(OUT_BRAND, 'logo-oscuro.webp')
    img.save(out, 'WEBP', lossless=True)


def main():
    # Iconos "any" con fondo claro para máxima visibilidad en cualquier contexto
    for size in (192, 512):
        img = make_icon(size, (*LIGHT_BG, 255), BLUE, VIOLET, padding_pct=0.18, maskable=False)
        img.save(os.path.join(OUT_ICONS, f'reteia-{size}x{size}.png'), 'PNG')

    # Iconos maskable con fondo oscuro de marca
    for size in (192, 512):
        img = make_icon(size, (*DARK_BG, 255), BLUE, VIOLET, padding_pct=0.22, maskable=True)
        img.save(os.path.join(OUT_ICONS, f'reteia-maskable-{size}x{size}.png'), 'PNG')

    make_favicon_ico()
    make_favicon_svg()
    make_logo_white_webp()
    make_logo_dark_webp()
    print('Assets de marca generados:')
    for d in (OUT_ICONS, OUT_BRAND, OUT_STATIC):
        for f in sorted(os.listdir(d)):
            if 'reteia' in f or 'favicon' in f or 'logo-' in f:
                print(' ', os.path.join(d, f))


if __name__ == '__main__':
    main()
