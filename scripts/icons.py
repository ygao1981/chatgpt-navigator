"""Generate local toolbar PNGs from the same simple bookmark mark used in the UI."""
from pathlib import Path
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[1]
for size in (16, 32, 48, 128):
    scale = 4
    canvas = Image.new("RGBA", (size * scale, size * scale), (0, 0, 0, 0))
    draw = ImageDraw.Draw(canvas)
    factor = size * scale / 32
    points = [(9, 27), (9, 7), (10, 5), (22, 5), (23, 7), (23, 27), (16, 22), (9, 27)]
    draw.line([(round(x * factor), round(y * factor)) for x, y in points], fill="#707070", width=max(2, round(2.2 * factor)), joint="curve")
    canvas.resize((size, size), Image.Resampling.LANCZOS).save(ROOT / "assets" / "icons" / f"icon{size}.png")
