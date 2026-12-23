"""Draw the app icons (mortise-and-tenon mark on navy). Run: python3 -I scripts/make-icons.py"""

from pathlib import Path

from PIL import Image, ImageDraw

NAVY = (27, 42, 65, 255)
WOOD = (214, 170, 120, 255)
WOOD_DARK = (150, 105, 62, 255)
WHITE = (255, 255, 255, 255)
OUT = Path(__file__).resolve().parent.parent / "public" / "icons"


def draw(size: int, maskable: bool) -> Image.Image:
    scale = 4  # supersample for smooth edges
    s = size * scale
    img = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    if maskable:
        d.rectangle([0, 0, s, s], fill=NAVY)
        inset = s * 0.2  # keep the mark inside the maskable safe zone
    else:
        d.rounded_rectangle([0, 0, s - 1, s - 1], radius=s * 0.18, fill=NAVY)
        inset = s * 0.14
    box = s - 2 * inset

    def r(x0, y0, x1, y1, **kw):
        d.rectangle([inset + x0 * box, inset + y0 * box, inset + x1 * box, inset + y1 * box], **kw)

    # Leg (vertical) with a mortise, apron (horizontal) with a tenon entering it.
    r(0.62, 0.0, 0.88, 1.0, fill=WOOD)
    r(0.62, 0.30, 0.74, 0.62, fill=WOOD_DARK)  # mortise opening
    r(0.04, 0.30, 0.56, 0.62, fill=WOOD)  # apron
    r(0.56, 0.38, 0.70, 0.54, fill=WHITE)  # tenon, shown entering the mortise
    return img.resize((size, size), Image.LANCZOS)


OUT.mkdir(parents=True, exist_ok=True)
draw(192, False).save(OUT / "icon-192.png")
draw(512, False).save(OUT / "icon-512.png")
draw(512, True).save(OUT / "icon-maskable-512.png")
draw(180, True).convert("RGB").save(OUT / "apple-touch-icon.png")
print("icons written to", OUT)
