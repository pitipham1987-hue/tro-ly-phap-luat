# Vẽ icon riêng của ứng dụng (cán cân công lý trên nền xanh) và xuất build/icon.ico + icon.png.
import sys
from PIL import Image, ImageDraw
S = 1024
img = Image.new('RGBA', (S, S), (0, 0, 0, 0))
d = ImageDraw.Draw(img)
d.rounded_rectangle([0, 0, S - 1, S - 1], radius=220, fill=(30, 58, 138, 255))
gold = (251, 191, 36, 255)
w = 60
d.line([(512, 190), (512, 830)], fill=gold, width=w)
d.line([(320, 830), (704, 830)], fill=gold, width=w)
d.line([(220, 350), (804, 350)], fill=gold, width=w)
d.ellipse([452, 130, 572, 250], fill=gold)
for cx in (220, 804):
    d.line([(cx, 350), (cx - 110, 580)], fill=gold, width=24)
    d.line([(cx, 350), (cx + 110, 580)], fill=gold, width=24)
    d.chord([cx - 140, 470, cx + 140, 690], 0, 180, fill=gold)
out = sys.argv[1]
img.save(out + '/icon.png')
img.save(out + '/icon.ico', sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])
print('ok')
