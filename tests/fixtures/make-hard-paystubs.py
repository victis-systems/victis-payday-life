#!/usr/bin/env python3
"""Draws three made-up paystubs (no real person, employer or numbers) that are hard to read: small and speckled
(paystub-small-noisy.png), dark, tilted and blurred in a typewriter font (paystub-tilted-mono.png), and blurred with
heavy speckle (paystub-blurry-speckled.png). tests/ocr.test.cjs reads them with the app's reader. Needs Pillow and
the DejaVu, Liberation and FreeFont fonts. Run it only to change the pictures: they are kept in the repo."""
import json, os, random
from PIL import Image, ImageDraw, ImageFilter, ImageFont
OUT = os.path.dirname(os.path.abspath(__file__))
F = "/usr/share/fonts/truetype/"
random.seed(7)

def font(name, size): return ImageFont.truetype(F + name, size)

def page(rows, size=(1100, 900), bg=250, ink=25, fnt="dejavu/DejaVuSans.ttf", bold="dejavu/DejaVuSans-Bold.ttf", fs=24, lead=44, x0=50):
    img = Image.new("L", size, bg); d = ImageDraw.Draw(img); y = 40
    for r in rows:
        if r is None: y += lead // 2; continue
        if isinstance(r, str): r = [(r, 0, False)]
        for text, x, b in r:
            d.text((x0 + x, y), text, fill=ink, font=font(bold if b else fnt, fs))
        y += lead
    return img

def photo(img, angle=0, blur=0.0, noise=0, bgcol=90, pad=60, jpeg=None, scale=1.0, name="x"):
    if blur: img = img.filter(ImageFilter.GaussianBlur(blur))
    if noise:
        px = img.load(); w, h = img.size
        for _ in range(noise):
            x, y = random.randrange(w), random.randrange(h); px[x, y] = random.choice([0, 120, 255])
    big = Image.new("L", (img.width + 2 * pad, img.height + 2 * pad), bgcol); big.paste(img, (pad, pad))
    if angle: big = big.rotate(angle, fillcolor=bgcol, resample=Image.BICUBIC, expand=False)
    if scale != 1.0: big = big.resize((int(big.width * scale), int(big.height * scale)), Image.LANCZOS)
    if jpeg:  # the JPEG damage, kept in a PNG so the test needs no JPEG decoder
        import io
        b = io.BytesIO(); big.convert("RGB").save(b, "JPEG", quality=jpeg); big = Image.open(io.BytesIO(b.getvalue())).convert("L")
    path = os.path.join(OUT, name + ".png")
    big.save(path, optimize=True)
    return os.path.basename(path)

truth = {}
# ---- Paystubs (Payday Life). Fields as paystub.js returns them.
def stub(name, emp, period, paydate, reg, ot, tips, gross, deds, net, fnt, bold, fs=24, **ph):
    rows = [[(emp, 0, True)], "Earnings Statement", "Employee: Sample Worker      Check No. 20417",
            f"Pay Period: {period[0]} - {period[1]}     Pay Date: {paydate}", None,
            [("Earnings", 0, True), ("Rate", 330, True), ("Hours", 490, True), ("Current", 650, True)],
            [("Regular", 0, False), (reg[0], 330, False), (reg[1], 490, False), (reg[2], 650, False)]]
    if ot: rows.append([("Overtime", 0, False), (ot[0], 330, False), (ot[1], 490, False), (ot[2], 650, False)])
    if tips: rows.append([("Charged Tips", 0, False), (tips, 650, False)])
    rows.append([("Gross Pay", 0, True), (gross, 650, True)]); rows.append(None)
    for k, v in deds: rows.append([(k, 0, False), (v, 650, False)])
    rows.append([("Net Pay", 0, True), (net, 650, True)])
    img = page(rows, size=(1000, 120 + 44 * len(rows)), fnt=fnt, bold=bold, fs=fs)
    return photo(img, name=name, **ph)

def num(s): return float(s.replace(",", ""))
def mdy(s): m, d, y = s.split("/"); return f"{y}-{m}-{d}"
for (name, emp, per, pd, reg, ot, tips, gross, net, fnt, bold, ph) in [
    ("paystub-small-noisy", "NORTHSIDE MARKET CO", ("11/02/2026", "11/15/2026"), "11/20/2026", ("14.00", "80.00", "1,120.00"), None, None, "1,120.00", "953.12",
     "dejavu/DejaVuSerif.ttf", "dejavu/DejaVuSerif-Bold.ttf", dict(scale=0.62, noise=3000, blur=0.5)),
    ("paystub-tilted-mono", "HARBOR VIEW HOTEL", ("11/16/2026", "11/29/2026"), "12/04/2026", ("18.50", "72.00", "1,332.00"), ("27.75", "3.50", "97.13"), "62.10", "1,491.23", "1,198.64",
     "liberation/LiberationMono-Regular.ttf", "liberation/LiberationMono-Bold.ttf", dict(angle=2.2, blur=1.2, bgcol=60, jpeg=70)),
    ("paystub-blurry-speckled", "SUNSET CAFE LLC", ("11/01/2026", "11/14/2026"), "11/18/2026", ("12.75", "58.25", "742.69"), ("19.13", "2.00", "38.26"), "301.75", "1,082.70", "947.05",
     "freefont/FreeSans.ttf", "freefont/FreeSansBold.ttf", dict(angle=0.8, blur=1.6, noise=6000, scale=0.8)),
]:
    deds = [("Federal Income Tax", "-90.00"), ("Social Security", "-70.12"), ("Medicare", "-16.40")]
    f = stub(name, emp, per, pd, reg, ot, tips, gross, deds, net, fnt, bold, **ph)
    truth[f] = {"kind": "stub", "periodStart": mdy(per[0]), "periodEnd": mdy(per[1]), "payDate": mdy(pd), "regHours": num(reg[1]), "regRate": num(reg[0]),
                "otHours": num(ot[1]) if ot else None, "otRate": num(ot[0]) if ot else None, "tips": num(tips) if tips else None, "gross": num(gross), "net": num(net)}
print(json.dumps(truth, indent=1))
