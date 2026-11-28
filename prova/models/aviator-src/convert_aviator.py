"""Converte AVERAU_AVIATOR_STAMPA_3D.stp (Rhino, mm, Z in alto, Y verso la nuca)
in un .glb con la stessa struttura del modello Classico:
nodi frame / temple_l / temple_r (perno sulla cerniera) / lens_l / lens_r, unità in metri,
asse Y in alto, Z verso chi guarda. Le lenti non sono nel file di stampa: si ricavano
dai fori del frontale.

uso: python3 convert_aviator.py file.stp avana.jpg uscita.glb
"""
import sys, json
import numpy as np, cv2, trimesh
from PIL import Image
sys.path.insert(0, '.')
from tess import solids  # noqa: E402

stp, tex_path, out = sys.argv[1:4]
parts = solids(stp, 0.12)  # [frontale, asta sinistra (x minore), asta destra]
parts.sort(key=lambda p: np.ptp(p[0][:, 0]))  # le aste sono le più strette in x
temples = sorted(parts[:2], key=lambda p: p[0][:, 0].mean())
frame_V, frame_F = parts[2]

fx0, fx1 = frame_V[:, 0].min(), frame_V[:, 0].max()
fy0, fy1 = frame_V[:, 1].min(), frame_V[:, 1].max()
fz0, fz1 = frame_V[:, 2].min(), frame_V[:, 2].max()
C = np.array([(fx0 + fx1) / 2, (fy0 + fy1) / 2, (fz0 + fz1) / 2])

def to_gltf(V):
    """Rhino (x, y in profondità, z su), mm  →  glTF (x, y su, z verso chi guarda), m"""
    d = V - C
    return np.stack([d[:, 0], d[:, 2], -d[:, 1]], 1) / 1000.0

UV_SPAN = 0.15  # 150 mm per tutta la texture
def planar_uv(P, axes):
    a, b = axes
    return np.stack([P[:, a] / UV_SPAN + 0.5, P[:, b] / UV_SPAN + 0.5], 1)

def mesh(V, F, uv, mat):
    m = trimesh.Trimesh(V, F, process=False)
    m.visual = trimesh.visual.TextureVisuals(uv=uv, material=mat)
    return m

# texture vera caricata dal sito (models/textures/aviator_*.jpg): nel glb solo un segnaposto
tex = Image.new('RGB', (4, 4), (90, 50, 20))
def acetate(name):
    return trimesh.visual.material.PBRMaterial(name=name, baseColorTexture=tex, metallicFactor=0.0, roughnessFactor=0.32)

scene = trimesh.Scene()

# ---------- frontale ----------
P = to_gltf(frame_V)
scene.add_geometry(mesh(P, frame_F, planar_uv(P, (0, 1)), acetate('acetate_frame')), node_name='frame', geom_name='frame')

# ---------- aste: perno sulla cerniera (fronte dell'asta, a metà spessore) ----------
info = {}
for side, (V, F) in zip(['l', 'r'], temples):
    P = to_gltf(V)
    front = P[P[:, 2] > P[:, 2].max() - 0.004]           # primi 4 mm
    pivot = np.array([P[:, 0].mean(), (front[:, 1].min() + front[:, 1].max()) / 2, P[:, 2].max()])
    # direzione del tratto dritto (fino a ~100 mm dalla cerniera)
    mid = P[np.abs(P[:, 2] - (pivot[2] - 0.095)) < 0.002]
    tip = np.array([mid[:, 0].mean(), (mid[:, 1].min() + mid[:, 1].max()) / 2, pivot[2] - 0.095])
    d = tip - pivot
    info[f'temple_{side}'] = {'pivot_mm': (pivot * 1000).round(2).tolist(), 'dir': (d / np.linalg.norm(d)).round(4).tolist()}
    L = P - pivot
    T = np.eye(4); T[:3, 3] = pivot
    scene.add_geometry(mesh(L, F, planar_uv(P, (2, 1)), acetate(f'acetate_temple_{side}')),
                       node_name=f'temple_{side}', geom_name=f'temple_{side}', transform=T)

# ---------- lenti: fori del frontale, visti da davanti ----------
RES = 0.05  # mm per pixel
Pm = to_gltf(frame_V) * 1000
x0, y0 = Pm[:, 0].min() - 2, Pm[:, 1].min() - 2
W = int((Pm[:, 0].max() + 2 - x0) / RES); H = int((Pm[:, 1].max() + 2 - y0) / RES)
img = np.zeros((H, W), np.uint8)
tri = ((Pm[frame_F][:, :, :2] - [x0, y0]) / RES)
tri[:, :, 1] = H - tri[:, :, 1]
cv2.fillPoly(img, np.round(tri).astype(np.int32), 255)
holes = 255 - img
n, lab, stats, cent = cv2.connectedComponentsWithStats(holes, 4)
lens_ids = [i for i in range(1, n) if stats[i, cv2.CC_STAT_AREA] * RES * RES > 400
            and stats[i, cv2.CC_STAT_LEFT] > 0 and stats[i, cv2.CC_STAT_TOP] > 0
            and stats[i, cv2.CC_STAT_LEFT] + stats[i, cv2.CC_STAT_WIDTH] < W]
lens_ids = sorted(lens_ids, key=lambda i: -stats[i, cv2.CC_STAT_AREA])[:2]  # i due fori più grandi
lens_ids.sort(key=lambda i: cent[i, 0])
print('fori', [round(stats[i, cv2.CC_STAT_AREA] * RES * RES) for i in range(1, n)], file=sys.stderr)

# profondità del frontale (mm): faccia anteriore e posteriore
z_front, z_back = Pm[:, 2].max(), Pm[:, 2].min()
LENS_TUCK = 0.7    # la lente entra 0,7 mm sotto il bordo (scanalatura)
LENS_Z = (z_front + z_back) / 2   # a metà spessore del frontale
DOME = 1.6         # bombatura della lente (mm)
for side, i in zip(['l', 'r'], lens_ids):
    mask = (lab == i).astype(np.uint8) * 255
    mask = cv2.dilate(mask, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (int(2 * LENS_TUCK / RES) | 1,) * 2))
    cnt = max(cv2.findContours(mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)[0], key=cv2.contourArea)[:, 0, :].astype(np.float64)
    # contorno ricampionato a 160 punti, in mm
    seg = np.r_[0, np.cumsum(np.linalg.norm(np.diff(np.r_[cnt, cnt[:1]], axis=0), axis=1))]
    t = np.linspace(0, seg[-1], 161)[:-1]
    bx = np.interp(t, seg, np.r_[cnt[:, 0], cnt[0, 0]]); by = np.interp(t, seg, np.r_[cnt[:, 1], cnt[0, 1]])
    B = np.stack([bx * RES + x0, (H - by) * RES + y0], 1)
    c = B.mean(0)
    R, NB = 12, len(B)
    verts, uvs = [], []
    ymin, ymax = B[:, 1].min(), B[:, 1].max()
    def add(p, rho):
        verts.append([p[0], p[1], LENS_Z + DOME * (1 - rho * rho)])
    add(c, 0)
    for r in range(1, R + 1):
        f = r / R
        for p in B: add(c + (p - c) * f, f)
    idx = []
    for j in range(NB): idx.append((0, 1 + j, 1 + (j + 1) % NB))
    for r in range(1, R):
        a, b = 1 + (r - 1) * NB, 1 + r * NB
        for j in range(NB):
            j2 = (j + 1) % NB
            idx += [(a + j, b + j, b + j2), (a + j, b + j2, a + j2)]
    LV = np.array(verts) / 1000.0
    lm = trimesh.Trimesh(LV, np.array(idx), process=False)
    if lm.face_normals[:, 2].mean() < 0: lm.invert()
    lm.visual = trimesh.visual.TextureVisuals(uv=np.zeros((len(LV), 2)), material=trimesh.visual.material.PBRMaterial(name='lens', baseColorFactor=[30, 45, 35, 230], roughnessFactor=0.05))
    scene.add_geometry(lm, node_name=f'lens_{side}', geom_name=f'lens_{side}')
    info[f'lens_{side}'] = {'center_mm': [round(c[0], 2), round(c[1], 2)], 'top_mm': round(ymax, 2), 'bottom_mm': round(ymin, 2),
                            'width_mm': round(np.ptp(B[:, 0]), 2), 'back_mm': round(LENS_Z, 2), 'front_mm': round(LENS_Z + DOME, 2)}

# ponte: punto più alto dell'arco tra le lenti, sul retro
xs = np.abs(Pm[:, 0]) < 1.5
info['bridge'] = {'under_mm': round(float(Pm[xs & (Pm[:, 1] < info['lens_l']['top_mm'])][:, 1].min()), 2) if (xs & (Pm[:, 1] < info['lens_l']['top_mm'])).any() else None,
                  'back_mm': round(float(z_back), 2)}
info['frame'] = {'width_mm': round(float(np.ptp(Pm[:, 0])), 1), 'height_mm': round(float(np.ptp(Pm[:, 1])), 1), 'depth_mm': round(float(np.ptp(Pm[:, 2])), 1)}
scene.export(out, include_normals=True)
print(json.dumps(info, indent=1))
