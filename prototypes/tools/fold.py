"""Pli (direction B) : calcule la vraie forme d'un disque de papier a plis circulaires.

Une couronne plate est pliee alternativement en crete et en creux le long de cercles concentriques.
Plier contracte le rayon, mais la circonference des cercles ne change pas : la feuille doit se cambrer.
On minimise l'etirement du papier pour chaque angle de pli, par continuation depuis la feuille plate.
Chaque pli est une courbe de Fourier basse frequence ; seuls les coefficients sont exportes (quelques Ko).

    python fold.py > ../b/fold.json     (numpy, scipy, numba ; outils hors ligne, rien n'est livre au site)
"""
import json, sys
import numpy as np
from numba import njit
from scipy.optimize import minimize

NB, M, R0 = 14, 96, 0.2
ANGLES = [0, 14, 28, 42, 56, 70, 84, 98]
KX = [1, 3, 5, 7, 9]          # x : cos(k s), y : sin(k s)
KZ = [0, 2, 4, 6, 8]          # z : cos(k s)
NR = NB + 1
r = np.linspace(R0, 1, NR); w = r[1] - r[0]
s = np.arange(M) * 2 * np.pi / M; dth = 2 * np.pi / M
BX = np.array([np.cos(k * s) for k in KX]); BY = np.array([np.sin(k * s) for k in KX]); BZ = np.array([np.cos(k * s) for k in KZ])
nk = 5
E, L, K = [], [], []
idx = lambda i, j: i * M + j % M
for i in range(NR):
    for j in range(M):
        E.append((idx(i, j), idx(i, j + 1))); L.append(2 * r[i] * np.sin(dth / 2)); K.append(1.0)
        if i < NB:
            dg = np.sqrt(r[i] ** 2 + r[i + 1] ** 2 - 2 * r[i] * r[i + 1] * np.cos(dth))
            E += [(idx(i, j), idx(i + 1, j)), (idx(i, j), idx(i + 1, j + 1)), (idx(i, j + 1), idx(i + 1, j))]
            L += [w, dg, dg]; K += [1.0, .7, .7]
E, L, K = np.array(E), np.array(L), np.array(K)

@njit(cache=True)
def energy(p, E, L, K, d, kf):
    g = np.zeros_like(p); e = 0.0
    for k in range(len(E)):
        a, b = E[k]; v = p[a] - p[b]; l = np.sqrt(v[0]**2 + v[1]**2 + v[2]**2) + 1e-12
        c = (l - L[k]) / L[k]; e += K[k] * c * c; f = 2 * K[k] * c / L[k] / l
        g[a] += f * v; g[b] -= f * v
    for a in range(len(p) - 2 * M):
        b = a + 2 * M; v = p[a] - p[b]; l = np.sqrt(v[0]**2 + v[1]**2 + v[2]**2) + 1e-12
        c = (l - d) / d; e += kf * c * c; f = 2 * kf * c / d / l
        g[a] += f * v; g[b] -= f * v
    return e, g

reg = np.stack([np.array(KX) ** 4, np.array(KX) ** 4, np.array(KZ) ** 4]) * 2e-6 * M

def build(c):
    C = c.reshape(NR, 3, nk)
    return np.stack([C[:, 0] @ BX, C[:, 1] @ BY, C[:, 2] @ BZ], -1)

def fun(c, d, kf):
    C = c.reshape(NR, 3, nk)
    e, g = energy(build(c).reshape(-1, 3), E, L, K, d, kf); g = g.reshape(NR, M, 3)
    G = np.stack([g[..., 0] @ BX.T, g[..., 1] @ BY.T, g[..., 2] @ BZ.T], 1)
    return e + (C * C * reg).sum(), (G + 2 * C * reg).ravel()

C = np.zeros((NR, 3, nk)); C[:, 0, 0] = r; C[:, 1, 0] = r
flat = C.copy(); C[:, 2, 0] = np.where(np.arange(NR) % 2 == 0, 1, -1) * w * .12; C[:, 2, 1] = .12 * r ** 2
c, out = C.ravel(), [flat]
for a in ANGLES[1:]:
    d = 2 * w * np.cos(np.radians(a) / 2)
    q = minimize(fun, c, args=(d, .25), jac=True, method='L-BFGS-B', options=dict(maxiter=1500, maxcor=25)); c = q.x
    p = build(c); P = p.reshape(-1, 3)
    st = np.linalg.norm(P[E[:, 0]] - P[E[:, 1]], axis=1) / L - 1
    print(f'{a:3d} deg  etirement rms {np.sqrt((st**2).mean()):.4f}  boite {np.ptp(P, axis=0).round(2)}', file=sys.stderr, flush=True)
    o = c.reshape(NR, 3, nk).copy(); o[:, 2, 0] -= P[:, 2].mean(); out.append(o)
json.dump(dict(r0=R0, rings=NR, angles=ANGLES, kx=KX, kz=KZ, scale=1e4,
               c=[np.round(o * 1e4).astype(int).ravel().tolist() for o in out]), sys.stdout, separators=(',', ':'))
