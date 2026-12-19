"""Generate the DeepSeek sidebar extension icons (blue rounded square + DS)."""

from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
ICONS = ROOT / "icons"
ICONS.mkdir(exist_ok=True)

BASE = 512
TOP = (110, 139, 255)
BOTTOM = (59, 85, 230)


def gradient(size: int) -> Image.Image:
    image = Image.new("RGB", (size, size))
    pixels = image.load()
    for y in range(size):
        ratio = y / (size - 1)
        r = round(TOP[0] + (BOTTOM[0] - TOP[0]) * ratio)
        g = round(TOP[1] + (BOTTOM[1] - TOP[1]) * ratio)
        b = round(TOP[2] + (BOTTOM[2] - TOP[2]) * ratio)
        for x in range(size):
            pixels[x, y] = (r, g, b)
    return image


def load_font(size: int) -> ImageFont.FreeTypeFont:
    candidates = [
        "C:/Windows/Fonts/segoeuib.ttf",
        "C:/Windows/Fonts/arialbd.ttf",
        "C:/Windows/Fonts/segoeui.ttf",
    ]
    for candidate in candidates:
        try:
            return ImageFont.truetype(candidate, size)
        except OSError:
            continue
    return ImageFont.load_default()


mask = Image.new("L", (BASE, BASE), 0)
ImageDraw.Draw(mask).rounded_rectangle([0, 0, BASE - 1, BASE - 1], radius=132, fill=255)

base_image = gradient(BASE).convert("RGBA")
base_image.putalpha(mask)

draw = ImageDraw.Draw(base_image)
font = load_font(250)
text = "DS"
bbox = draw.textbbox((0, 0), text, font=font)
text_width = bbox[2] - bbox[0]
text_height = bbox[3] - bbox[1]
x = (BASE - text_width) / 2 - bbox[0]
y = (BASE - text_height) / 2 - bbox[1] - 8
draw.text((x, y), text, font=font, fill=(255, 255, 255, 255))

# Small white chat-bubble accent in the lower-right corner.
draw.ellipse([356, 356, 428, 428], fill=(255, 255, 255, 255))
draw.ellipse([378, 378, 406, 406], fill=(77, 107, 254, 255))

for size in (16, 32, 48, 128):
    icon = base_image.resize((size, size), Image.LANCZOS)
    icon.save(ICONS / f"icon{size}.png")

print("icons written to", ICONS)
