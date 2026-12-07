#!/usr/bin/env python3
"""Draws a made-up paystub (no real person, employer or numbers) as tests/fixtures/paystub.png, for the one
real photo-reading test in tests/ocr.test.cjs. Needs Pillow and the DejaVu fonts. Run it only to change the
picture: the PNG is kept in the repo so the tests don't need Python."""
import os
from PIL import Image, ImageDraw, ImageFilter, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
FONT = "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"
BOLD = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"

rows = [
    (BOLD, 34, "MAPLE STREET DINER LLC", 0),
    (FONT, 26, "Earnings Statement", 0),
    (FONT, 24, "Employee: Sample Worker      Check No. 10482", 0),
    (FONT, 24, "Pay Period: 11/10/2026 - 11/23/2026     Pay Date: 11/27/2026", 0),
    (None, 0, "", 0),
    (BOLD, 24, "Earnings", 0), (BOLD, 24, "Rate", 330), (BOLD, 24, "Hours", 490), (BOLD, 24, "Current", 650), (BOLD, 24, "YTD", 850),
    (FONT, 24, "Regular", 0), (FONT, 24, "15.00", 330), (FONT, 24, "72.50", 490), (FONT, 24, "1,087.50", 650), (FONT, 24, "22,410.00", 850),
    (FONT, 24, "Overtime", 0), (FONT, 24, "22.50", 330), (FONT, 24, "4.00", 490), (FONT, 24, "90.00", 650), (FONT, 24, "512.25", 850),
    (FONT, 24, "Charged Tips", 0), (FONT, 24, "210.35", 650), (FONT, 24, "4,118.40", 850),
    (BOLD, 24, "Gross Pay", 0), (BOLD, 24, "1,387.85", 650), (BOLD, 24, "27,040.65", 850),
    (None, 0, "", 0),
    (FONT, 24, "Federal Income Tax", 0), (FONT, 24, "-110.00", 650),
    (FONT, 24, "Social Security", 0), (FONT, 24, "-86.05", 650),
    (FONT, 24, "Medicare", 0), (FONT, 24, "-20.12", 650),
    (BOLD, 26, "Net Pay", 0), (BOLD, 26, "1,171.68", 650),
]

img = Image.new("L", (1100, 900), 250)
d = ImageDraw.Draw(img)
y = 40
for font, size, text, x in rows:
    if font is None:
        y += 24
        continue
    if x == 0 and text:
        y += 44
    d.text((50 + x, y), text, fill=25, font=ImageFont.truetype(font, size))
# A little blur and a slight tilt, like a phone photo.
img = img.filter(ImageFilter.GaussianBlur(0.7)).rotate(0.6, fillcolor=250, resample=Image.BICUBIC)
img.save(os.path.join(HERE, "paystub.png"), optimize=True)
print("wrote tests/fixtures/paystub.png")
