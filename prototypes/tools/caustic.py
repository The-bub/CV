"""Verre (direction C) : calcule la surface qui range une lumiere uniforme en esperluette.

Transport optimal entre une plaque uniformement eclairee et l'image voulue. L'inconnue est un potentiel phi, qui est
aussi, a une constante pres, l'epaisseur du verre : det(I + D2 phi) * cible(x + grad phi) = 1 (Monge-Ampere),
resolu par point fixe amorti et noyau de Poisson (DCT), du flou vers le net.

    python caustic.py fraunces-italic.ttf ../c/lens.bin
        (numpy, scipy, pillow ; fraunces-italic.ttf = instance opsz 144, wght 360 de la fonte deja dans le site)
Le glyphe vient de Fraunces (SIL OFL 1.1, @fontsource-variable/fraunces, dependance existante du projet).
"""
import gzip, struct, sys
import numpy as np
from PIL import Image, ImageDraw, ImageFont
from scipy.fft import dctn, idctn
from scipy.ndimage import gaussian_filter, map_coordinates

W, H, S = 208, 260, 8
FLOOR, HALO, FILL = 0.045, 0.10, 0.80
STEP = 0.004

def glyph(path):
    im = Image.new('L', (W * S, H * S), 0); d = ImageDraw.Draw(im)
    size = 2000; b = d.textbbox((0, 0), '&', font=ImageFont.truetype(path, size))
    size = int(size * min(W * S * FILL / (b[2] - b[0]), H * S * FILL / (b[3] - b[1])))
    f = ImageFont.truetype(path, size); b = d.textbbox((0, 0), '&', font=f)
    d.text(((W * S - b[2] - b[0]) / 2, (H * S - b[3] - b[1]) / 2), '&', font=f, fill=255)
    return np.asarray(im.resize((W, H), Image.LANCZOS), float) / 255

g = glyph(sys.argv[1])
yy, xx = np.mgrid[0:H, 0:W]
target = g + FLOOR + HALO * gaussian_filter(g, 11); target /= target.mean()
lap = (2 * np.cos(np.pi * np.arange(W) / W) - 2)[None, :] + (2 * np.cos(np.pi * np.arange(H) / H) - 2)[:, None]; lap[0, 0] = 1

def poisson(f):
    F = dctn(f, type=2, norm='ortho') / lap; F[0, 0] = 0
    return idctn(F, type=2, norm='ortho')

def derivs(p):
    P = np.pad(p, 1, mode='edge')
    return ((P[1:-1, 2:] - P[1:-1, :-2]) / 2, (P[2:, 1:-1] - P[:-2, 1:-1]) / 2,
            P[1:-1, 2:] - 2 * p + P[1:-1, :-2], P[2:, 1:-1] - 2 * p + P[:-2, 1:-1],
            (P[2:, 2:] - P[2:, :-2] - P[:-2, 2:] + P[:-2, :-2]) / 4)

phi = np.zeros((H, W))
for sigma, steps in [(16, 150), (8, 150), (4, 250), (2, 400), (1, 600), (.5, 1500)]:
    rho = gaussian_filter(target, sigma); rho /= rho.mean()
    for _ in range(steps):
        gx, gy, a, b, c = derivs(phi)
        r = map_coordinates(rho, [yy + gy, xx + gx], order=1, mode='nearest')
        res = ((1 + a) * (1 + b) - c * c) * r - 1; res -= res.mean()
        phi -= .5 / max(1, np.percentile(r, 98)) * poisson(res)
    print(f'flou {sigma:4} : residu {np.sqrt((res**2).mean()):.1e}, deplacement max {np.hypot(gx, gy).max():.0f} cellules', file=sys.stderr)

q = np.round((phi - phi.min()) / STEP).astype(np.int64)
r = q.copy(); r[:, 1:] -= q[:, :-1]; r[1:, :] -= q[:-1, :]; r[1:, 1:] += q[:-1, :-1]
head = r[0, :].copy(), r[:, 0].copy()
inner = r[1:, 1:]; assert abs(inner).max() < 32767, abs(inner).max()
# plans separes : octets forts puis octets faibles, ca se compresse mieux
z = ((inner << 1) ^ (inner >> 63)).astype(np.uint16)
raw = struct.pack('<HHf', W, H, STEP) + head[0].astype('<i4').tobytes() + head[1].astype('<i4').tobytes() + (z >> 8).astype('u1').tobytes() + (z & 255).astype('u1').tobytes()
open(sys.argv[2], 'wb').write(gzip.compress(raw, 9, mtime=0))
