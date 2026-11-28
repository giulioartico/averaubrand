# Texture procedurali per l'Aviator: tartarugato (Avana) e miele (Ocra)
import numpy as np, cv2
rng = np.random.default_rng(7)
N = 1280
def noise(scale, seed):
    r = np.random.default_rng(seed).random((scale, scale)).astype(np.float32)
    return cv2.resize(r, (N, N), interpolation=cv2.INTER_CUBIC)
def fbm(seed, base=6, oct=5):
    out = np.zeros((N, N), np.float32); a = 1; tot = 0
    for o in range(oct):
        out += a * noise(base * 2**o, seed + o); tot += a; a *= 0.5
    return out / tot
yy, xx = np.mgrid[0:N, 0:N].astype(np.float32)
def warped(seed, stretch=1.0):
    w1 = fbm(seed + 10, 10); w2 = fbm(seed + 20, 10)
    mx = (xx + (w1 - 0.5) * 140 * stretch) % N; my = (yy + (w2 - 0.5) * 140) % N
    f = fbm(seed, 16)
    return cv2.remap(f, mx, my, cv2.INTER_LINEAR, borderMode=cv2.BORDER_REFLECT)
def ramp(v, stops):
    xs = np.array([s[0] for s in stops]); cs = np.array([s[1] for s in stops], np.float32)
    out = np.zeros(v.shape + (3,), np.float32)
    for c in range(3): out[..., c] = np.interp(v, xs, cs[:, c])
    return out
hexc = lambda h: [int(h[i:i+2], 16) / 255 for i in (1, 3, 5)]
def norm(v): v = (v - v.min()) / (v.max() - v.min()); return v

# Avana: base quasi nera, macchie ambrate a vortice (come la texture cotta del modello Classico)
v = norm(warped(1)[128:1152, 128:1152]); d = norm(fbm(99, 40, 3)[128:1152, 128:1152])
v = np.clip(v * 0.85 + d * 0.15, 0, 1)
tort = ramp(v, [(0, hexc('#0b0503')), (0.48, hexc('#1c0d05')), (0.58, hexc('#3d1e0a')), (0.68, hexc('#7a4214')), (0.76, hexc('#b8742a')), (0.84, hexc('#e3a54e')), (1, hexc('#5a2e0e'))])
cv2.imwrite('aviator_avana.jpg', cv2.cvtColor((tort ** (1/1.0) * 255).astype(np.uint8), cv2.COLOR_RGB2BGR), [cv2.IMWRITE_JPEG_QUALITY, 88])

# Ocra: miele con venature più chiare e più scure
v = norm(warped(5)[128:1152, 128:1152])
honey = ramp(v, [(0, hexc('#7a4a17')), (0.35, hexc('#b07728')), (0.55, hexc('#c98f3b')), (0.72, hexc('#e2b465')), (0.85, hexc('#c2852f')), (1, hexc('#8a5419'))])
cv2.imwrite('aviator_ocra.jpg', cv2.cvtColor((honey * 255).astype(np.uint8), cv2.COLOR_RGB2BGR), [cv2.IMWRITE_JPEG_QUALITY, 88])
print('ok')
