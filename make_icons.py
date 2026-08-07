"""Genereer PWA-iconen voor HoofdpijnDagboek.
Maakt eenvoudige, herkenbare iconen (hoofd + puls) in blauwgroen.
Uitvoeren:  python make_icons.py
"""
from PIL import Image, ImageDraw

TEAL = (13, 148, 136)        # blauwgroen (theme_color)
TEAL_DARK = (15, 118, 110)
WHITE = (255, 255, 255)

def rounded(size, radius_ratio=0.22):
    """Maak een afgeronde vierkante achtergrond in blauwgroen."""
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    r = int(size * radius_ratio)
    d.rounded_rectangle([0, 0, size - 1, size - 1], radius=r, fill=TEAL)
    return img, d

def draw_symbol(img, d, size, maskable=False):
    """Teken een wit hoofd-silhouet met een pulslijn (hoofdpijn/gezondheid)."""
    s = size
    # Bij maskable extra binnenmarge (safe zone ~80%)
    scale = 0.62 if maskable else 0.74
    cx, cy = s * 0.5, s * 0.46
    r = s * 0.5 * scale * 0.62
    # Hoofd (cirkel)
    d.ellipse([cx - r, cy - r, cx + r, cy + r], outline=WHITE,
              width=max(2, int(s * 0.045)))
    # Pulslijn binnenin
    w = max(2, int(s * 0.045))
    y0 = cy
    pts = [
        (cx - r * 0.72, y0),
        (cx - r * 0.30, y0),
        (cx - r * 0.12, y0 - r * 0.55),
        (cx + r * 0.10, y0 + r * 0.55),
        (cx + r * 0.30, y0),
        (cx + r * 0.72, y0),
    ]
    d.line(pts, fill=WHITE, width=w, joint="curve")

def make(size, maskable=False):
    img, d = rounded(size, radius_ratio=0.001 if maskable else 0.22)
    if maskable:
        # Volledig gevulde achtergrond (geen afronding) voor maskable safe zone
        d.rectangle([0, 0, size, size], fill=TEAL)
    draw_symbol(img, d, size, maskable)
    return img

sizes = [72, 96, 128, 144, 152, 192, 384, 512]
for sz in sizes:
    make(sz).save(f"icons/icon-{sz}.png")
# Maskable variant (Android adaptive)
make(512, maskable=True).save("icons/icon-maskable-512.png")
# Apple touch icon (180) met volle achtergrond
make(180, maskable=True).save("icons/apple-touch-icon.png")
# Favicon
make(32).save("icons/favicon-32.png")
print("Iconen aangemaakt.")
