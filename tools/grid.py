# stitch tools/out/<prefix>_<a..b>.png into a grid: python3 tools/grid.py prefix a b cols out.png [cell]
import sys
from PIL import Image
pre, a, b, cols, out = sys.argv[1], int(sys.argv[2]), int(sys.argv[3]), int(sys.argv[4]), sys.argv[5]
cell = int(sys.argv[6]) if len(sys.argv) > 6 else 360
ims = [Image.open(f'tools/out/{pre}_{i}.png').resize((cell, cell)) for i in range(a, b + 1)]
rows = (len(ims) + cols - 1) // cols
g = Image.new('RGB', (cell * cols, cell * rows))
for i, im in enumerate(ims): g.paste(im, ((i % cols) * cell, (i // cols) * cell))
g.save(out)
