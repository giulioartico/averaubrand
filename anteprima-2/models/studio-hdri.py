"""Studio fotografico renderizzato in Cycles come panorama equirettangolare (HDR).
Le posizioni sono date in coordinate three.js (y in alto, occhiale rivolto verso +z):
blender = (x, -z, y)."""
import bpy, sys, math, os
from mathutils import Vector
args = sys.argv[sys.argv.index('--')+1:]
out = args[0]; W = int(args[1]); samples = int(args[2]); marker = len(args) > 3 and args[3] == 'marker'

bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'
sc.cycles.samples = samples; sc.cycles.use_denoising = True
sc.render.resolution_x = W; sc.render.resolution_y = W // 2; sc.render.resolution_percentage = 100
sc.view_settings.view_transform = 'Standard'
sc.render.image_settings.file_format = 'HDR'
sc.render.filepath = out

def B(p): return Vector((p[0], -p[2], p[1]))

# mondo: buio leggermente blu (Notte)
w = bpy.data.worlds.new('W'); sc.world = w; w.use_nodes = True
w.node_tree.nodes['Background'].inputs['Color'].default_value = (0.0035, 0.005, 0.009, 1)
w.node_tree.nodes['Background'].inputs['Strength'].default_value = 1

def emitter_mat(name, color, strength, soft=0.35):
    """emissione con bordo sfumato, come il diffusore di una softbox"""
    m = bpy.data.materials.new(name); m.use_nodes = True
    nt = m.node_tree; N = nt.nodes; L = nt.links
    for n in list(N): N.remove(n)
    tc = N.new('ShaderNodeTexCoord'); sep = N.new('ShaderNodeSeparateXYZ')
    L.new(tc.outputs['UV'], sep.inputs[0])
    def edge(sock):
        a = N.new('ShaderNodeMath'); a.operation = 'SUBTRACT'; a.inputs[1].default_value = 0.5
        L.new(sock, a.inputs[0])
        b = N.new('ShaderNodeMath'); b.operation = 'ABSOLUTE'; L.new(a.outputs[0], b.inputs[0])
        return b.outputs[0]
    mx = N.new('ShaderNodeMath'); mx.operation = 'MAXIMUM'
    L.new(edge(sep.outputs['X']), mx.inputs[0]); L.new(edge(sep.outputs['Y']), mx.inputs[1])
    mr = N.new('ShaderNodeMapRange'); mr.interpolation_type = 'SMOOTHSTEP'
    mr.inputs['From Min'].default_value = 0.5 - soft; mr.inputs['From Max'].default_value = 0.5
    mr.inputs['To Min'].default_value = 1.0; mr.inputs['To Max'].default_value = 0.0
    L.new(mx.outputs[0], mr.inputs['Value'])
    mul = N.new('ShaderNodeMath'); mul.operation = 'MULTIPLY'; mul.inputs[1].default_value = strength
    L.new(mr.outputs['Result'], mul.inputs[0])
    em = N.new('ShaderNodeEmission'); em.inputs['Color'].default_value = (*color, 1)
    L.new(mul.outputs[0], em.inputs['Strength'])
    o = N.new('ShaderNodeOutputMaterial'); L.new(em.outputs[0], o.inputs['Surface'])
    return m

def softbox(name, direction, dist, w, h, strength, color=(1, 1, 1), soft=0.35, roll=0):
    d = Vector(direction).normalized()
    pos = B(d * dist)
    bpy.ops.mesh.primitive_plane_add(size=1, location=pos)
    o = bpy.context.active_object; o.name = name
    o.scale = (w, h, 1)
    # il piano guarda verso l'origine
    o.rotation_euler = (-pos).to_track_quat('Z', 'Y').to_euler()
    o.rotation_euler.rotate_axis('Z', roll)
    o.data.materials.append(emitter_mat(name, color, strength, soft))
    return o

# softbox principale: grande, in alto a sinistra, davanti (luce calda neutra)
softbox('key', (-0.75, 0.65, 0.75), 3.0, 2.4, 1.7, 36, (1.0, 0.97, 0.93))
# striscia alta: la linea di luce lunga sul bordo superiore della montatura
softbox('top', (0.0, 1.0, 0.28), 2.6, 3.2, 0.42, 26, (1.0, 0.99, 0.97), soft=0.3)
# striscia verticale a destra
softbox('right', (1.0, 0.18, 0.25), 2.8, 0.5, 2.2, 18, (0.97, 0.99, 1.0), soft=0.3)
# controluce dietro, freddo
softbox('rim', (-0.35, 0.45, -1.0), 3.0, 1.4, 0.5, 14, (0.92, 0.97, 1.0))
# pannello di riempimento davanti, basso e tenue (non lascia le lenti nere)
softbox('fill', (0.1, -0.35, 1.0), 3.2, 2.6, 0.9, 0.8, (1.0, 0.98, 0.95), soft=0.5)
# pannello basso a sinistra, tenue
softbox('kick', (-1.0, -0.1, -0.2), 3.0, 0.6, 1.6, 4, (1.0, 0.95, 0.9))

# pavimento grigio scuro che raccoglie un po' di luce
bpy.ops.mesh.primitive_plane_add(size=30, location=B((0, -1.4, 0)))
fl = bpy.context.active_object
fm = bpy.data.materials.new('floor'); fm.use_nodes = True
pb = fm.node_tree.nodes['Principled BSDF']
pb.inputs['Base Color'].default_value = (0.03, 0.03, 0.034, 1); pb.inputs['Roughness'].default_value = 0.8
fl.data.materials.append(fm)

if marker:  # verifica orientamento: rosso a +z (davanti), verde a +x
    softbox('mz', (0, 0, 1), 2, 0.3, 0.3, 50, (1, 0, 0), soft=0.05)
    softbox('mx', (1, 0, 0), 2, 0.3, 0.3, 50, (0, 1, 0), soft=0.05)

# camera panoramica nell'origine, guarda verso +X di blender (= +x three), z in alto
cd = bpy.data.cameras.new('pano'); cd.type = 'PANO'
cd.panorama_type = 'EQUIRECTANGULAR'
cam = bpy.data.objects.new('pano', cd); sc.collection.objects.link(cam)
cam.rotation_euler = (math.radians(90), 0, math.radians(-90))
sc.camera = cam
bpy.ops.render.render(write_still=True)
print('HDRI', out, os.path.getsize(out))
