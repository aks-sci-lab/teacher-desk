"""editors.cjs 전후 사진 비교: 장면마다 바뀐 점 비율(%)을 찍는다. python3 editors_diff.py <전 폴더> <후 폴더> [차이 사진 폴더]"""
import sys
from pathlib import Path

from PIL import Image, ImageChops

a, b = Path(sys.argv[1]), Path(sys.argv[2])
out = Path(sys.argv[3]) if len(sys.argv) > 3 else None
if out:
    out.mkdir(parents=True, exist_ok=True)
for f in sorted(a.glob('*.png')):
    g = b / f.name
    if not g.exists():
        print(f'{f.stem:16s} 뒤 사진 없음')
        continue
    x, y = Image.open(f).convert('RGB'), Image.open(g).convert('RGB')
    if x.size != y.size:
        print(f'{f.stem:16s} 크기 다름 {x.size} → {y.size}')
        continue
    d = ImageChops.difference(x, y).convert('L').point(lambda v: 255 if v > 24 else 0)
    n = sum(d.histogram()[255:])
    box = d.getbbox()
    print(f'{f.stem:16s} {100 * n / (x.size[0] * x.size[1]):6.2f}%  {box or ""}')
    if out and n:
        Image.composite(Image.new('RGB', x.size, (255, 0, 0)), y, d).save(out / f.name)
