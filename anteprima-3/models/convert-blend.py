"""Converte occhiali_dark_havana.blend in un .glb leggero per il sito.
- cuoce il materiale procedurale dell'acetato in texture (avana scuro + variante ocra)
- cuoce l'occlusione ambientale (ao_*.png) per le ombre di contatto
- separa frame / temple_l / temple_r / lens_l / lens_r, con il perno delle aste sulla cerniera
- centra il modello, frontale rivolto verso +Z (glTF)."""
import bpy, sys, math, os
from mathutils import Vector, Matrix
args = sys.argv[sys.argv.index('--')+1:]
src, outdir = args[0], args[1]
RES_FRONT, RES_TEMPLE = 1024, 512
os.makedirs(outdir, exist_ok=True)
bpy.ops.wm.open_mainfile(filepath=src, load_ui=False)
sc = bpy.context.scene
vl = bpy.context.view_layer

for name in ['Fondale', 'Camera', 'Marcatura_dx', 'Marcatura_sx']:
    o = bpy.data.objects.get(name)
    if o: bpy.data.objects.remove(o, do_unlink=True)

def only(obj):
    for o in vl.objects: o.select_set(False)
    obj.select_set(True); vl.objects.active = obj

# v3: i naselli (acetato) entrano nel frontale prima di UV e bake
for o in vl.objects: o.select_set(False)
for n in ['Nasello_dx', 'Nasello_sx']:
    if n in bpy.data.objects: bpy.data.objects[n].select_set(True)
vl.objects.active = bpy.data.objects['Frontale']
bpy.data.objects['Frontale'].select_set(True)
bpy.ops.object.join()
ACETATE = ['Frontale', 'Asta_dx', 'Asta_sx']
# --- UV ---
for n in ACETATE:
    o = bpy.data.objects[n]; only(o)
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=0.004, scale_to_bounds=False)
    bpy.ops.uv.select_all(action='SELECT')
    bpy.ops.uv.pack_islands(margin=0.006, rotate=True)
    bpy.ops.object.mode_set(mode='OBJECT')

# --- bake setup: emissione = colore finale dell'acetato ---
sc.render.engine = 'CYCLES'
sc.cycles.device = 'CPU'
sc.cycles.samples = 8
sc.render.bake.margin = 8

def emit_setup(mat, ramp_stops=None, spot=(0.62, 0.25, 0.04)):
    nt = mat.node_tree
    N = nt.nodes
    ramp = N['Color Ramp.002']
    if ramp_stops:
        for e, (p, c) in zip(ramp.color_ramp.elements, ramp_stops):
            e.position = p; e.color = (*c, 1.0)
    mix = N.new('ShaderNodeMix'); mix.data_type = 'RGBA'; mix.blend_type = 'MIX'
    nt.links.new(N['Math'].outputs['Value'], mix.inputs['Factor'])
    nt.links.new(ramp.outputs['Color'], mix.inputs[6])
    mix.inputs[7].default_value = (*spot, 1.0)
    em = N.new('ShaderNodeEmission')
    nt.links.new(mix.outputs[2], em.inputs['Color'])
    out = N['Material Output']
    for l in list(out.inputs['Volume'].links): nt.links.remove(l)
    nt.links.new(em.outputs['Emission'], out.inputs['Surface'])
    img = N.new('ShaderNodeTexImage'); img.name = 'BAKE'
    for n in N: n.select = False
    img.select = True; N.active = img
    return img

def bake_variant(tag, ramp_stops=None, spot=(0.62, 0.25, 0.04)):
    saved = {}
    for mname in ['Acetato_Frontale', 'Acetato_Aste']:
        m = bpy.data.materials[mname]
        saved[mname] = m.copy()
    files = {}
    for mname in ['Acetato_Frontale', 'Acetato_Aste']:
        emit_setup(bpy.data.materials[mname], ramp_stops, spot)
    for oname, part in [('Frontale', 'frame'), ('Asta_dx', 'asta_dx'), ('Asta_sx', 'asta_sx')]:
        o = bpy.data.objects[oname]
        m = o.material_slots[0].material
        res = RES_FRONT if oname == 'Frontale' else RES_TEMPLE
        img = bpy.data.images.new(f'{tag}_{part}', res, res, alpha=False)
        m.node_tree.nodes['BAKE'].image = img
        only(o)
        bpy.ops.object.bake(type='EMIT')
        path = os.path.join(outdir, f'{tag}_{part}.png')
        img.filepath_raw = path; img.file_format = 'PNG'; img.save()
        files[part] = path
        print('BAKED', path)
    # ripristina i materiali originali
    for mname, copy in saved.items():
        m = bpy.data.materials[mname]
        m.user_remap(copy)
        bpy.data.materials.remove(m)
        copy.name = mname
    return files

avana = bake_variant('avana')
ocra = bake_variant('ocra',
    ramp_stops=[(0.44, (0.52, 0.25, 0.055)), (0.52, (0.42, 0.18, 0.035)), (0.58, (0.30, 0.11, 0.02)), (0.63, (0.17, 0.055, 0.012))],
    spot=(0.09, 0.03, 0.008))

# --- materiali semplici per il web ---
def acetate_mat(name, path):
    m = bpy.data.materials.new(name); m.use_nodes = True
    N = m.node_tree.nodes; bsdf = N['Principled BSDF']
    tex = N.new('ShaderNodeTexImage'); tex.image = bpy.data.images.load(path)
    m.node_tree.links.new(tex.outputs['Color'], bsdf.inputs['Base Color'])
    bsdf.inputs['Roughness'].default_value = 0.22
    bsdf.inputs['Coat Weight'].default_value = 1.0
    bsdf.inputs['Coat Roughness'].default_value = 0.05
    return m

bpy.data.objects['Frontale'].material_slots[0].material = acetate_mat('acetate_frame', avana['frame'])
bpy.data.objects['Asta_dx'].material_slots[0].material = acetate_mat('acetate_temple_dx', avana['asta_dx'])
bpy.data.objects['Asta_sx'].material_slots[0].material = acetate_mat('acetate_temple_sx', avana['asta_sx'])

# --- occlusione ambientale cotta (ombre di contatto: scanalature delle lenti, cerniere, naselli) ---
sc.world.light_settings.distance = 0.008   # 8 mm
sc.cycles.samples = 96
for oname, part in [('Frontale', 'frame'), ('Asta_dx', 'asta_dx'), ('Asta_sx', 'asta_sx')]:
    o = bpy.data.objects[oname]
    m = o.material_slots[0].material
    res = RES_FRONT if oname == 'Frontale' else RES_TEMPLE
    img = bpy.data.images.new(f'ao_{part}', res, res, alpha=False)
    node = m.node_tree.nodes.new('ShaderNodeTexImage'); node.image = img
    for n in m.node_tree.nodes: n.select = False
    node.select = True; m.node_tree.nodes.active = node
    only(o)
    bpy.ops.object.bake(type='AO')
    path = os.path.join(outdir, f'ao_{part}.png')
    img.filepath_raw = path; img.file_format = 'PNG'; img.save()
    m.node_tree.nodes.remove(node)
    print('BAKED', path)

lens = bpy.data.materials.new('lens'); lens.use_nodes = True
b = lens.node_tree.nodes['Principled BSDF']
b.inputs['Base Color'].default_value = (0.06, 0.13, 0.08, 1); b.inputs['Roughness'].default_value = 0.04
b.inputs['Alpha'].default_value = 0.88
lens.surface_render_method = 'BLENDED'
for n in ['Lente_0', 'Lente_1']:
    bpy.data.objects[n].material_slots[0].material = lens

metal = bpy.data.materials['Metallo_Argento']
slot = bpy.data.materials['Fessura']

# --- alleggerisce lenti e minuteria (prima dei modificatori) ---
for o in vl.objects:
    if o.type != 'MESH': continue
    ratio = 0.08 if o.name.startswith('Lente') else 0.3 if o.name.startswith(('Chiodino', 'Ribattino', 'Anima')) else None
    if ratio:
        d = o.modifiers.new('Dec', 'DECIMATE'); d.ratio = ratio
        o.modifiers.move(len(o.modifiers) - 1, 0)

# --- applica modificatori ---
meshes = [o for o in vl.objects if o.type == 'MESH']
for o in vl.objects: o.select_set(False)
for o in meshes: o.select_set(True)
vl.objects.active = meshes[0]
bpy.ops.object.convert(target='MESH')

# lenti: shading liscio, così il riflesso è una fascia morbida e non a faccette
for n in ['Lente_0', 'Lente_1']:
    o = bpy.data.objects[n]; only(o)
    bpy.ops.object.shade_smooth()

# --- centra e ruota: frontale verso -Y (diventa +Z in glTF) ---
fr = bpy.data.objects['Frontale']
bb = [fr.matrix_world @ Vector(c) for c in fr.bound_box]
center = Vector(((min(v.x for v in bb)+max(v.x for v in bb))/2, (min(v.y for v in bb)+max(v.y for v in bb))/2, (min(v.z for v in bb)+max(v.z for v in bb))/2))
T = Matrix.Rotation(math.pi, 4, 'Z') @ Matrix.Translation(-center)
for o in meshes:
    o.data.transform(T)
    o.data.update()

def hinge(side):
    o = bpy.data.objects[f'Nocca_{side}_1']
    vs = [v.co for v in o.data.vertices]
    return sum(vs, Vector()) / len(vs)

def join(name, parts, pivot=None):
    objs = [bpy.data.objects[p] for p in parts if p in bpy.data.objects]
    for o in vl.objects: o.select_set(False)
    for o in objs: o.select_set(True)
    vl.objects.active = objs[0]
    bpy.ops.object.join()
    j = vl.objects.active; j.name = name; j.data.name = name
    if pivot is not None:
        j.data.transform(Matrix.Translation(-pivot)); j.location = pivot
    return j

groups = {}
mesh_names = [o.name for o in meshes]
for side in ['dx', 'sx']:
    h = hinge(side)
    temple = ([f'Asta_{side}', f'Aletta_asta_{side}', f'Placca_asta_{side}', f'Nocca_{side}_1', f'Anima_{side}'] +
              [n for n in mesh_names if n.startswith(f'Chiodino_asta_{side}') or n.startswith(f'Ribattino_int_{side}')])
    tname = 'temple_l' if h.x < 0 else 'temple_r'
    groups[tname] = join(tname, temple, pivot=h)
lens_objs = {('lens_l' if (sum((v.co for v in bpy.data.objects[n].data.vertices), Vector()).x < 0) else 'lens_r'): n for n in ['Lente_0', 'Lente_1']}
for k, n in lens_objs.items(): groups[k] = join(k, [n])
frame_parts = [o.name for o in vl.objects if o.type == 'MESH' and o.name not in groups]
groups['frame'] = join('frame', frame_parts)

# shading liscio dove serve
for o in groups.values():
    for p in o.data.polygons: pass

for o in groups.values():
    bb = [Vector(c) for c in o.bound_box]
    print('PART', o.name, 'loc', tuple(round(x*1000,1) for x in o.location), 'verts', len(o.data.vertices),
          'mats', [s.material.name for s in o.material_slots])

for o in vl.objects: o.select_set(o.name in groups)
glb = os.path.join(outdir, 'averau.glb')
bpy.ops.export_scene.gltf(filepath=glb, export_format='GLB', use_selection=True, export_apply=True,
    export_yup=True, export_image_format='JPEG', export_jpeg_quality=86, export_cameras=False,
    export_lights=False, export_animations=False, export_texcoords=True, export_normals=True,
    export_extras=False)
print('EXPORTED', glb, os.path.getsize(glb))
