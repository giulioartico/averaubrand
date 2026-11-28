import sys, numpy as np
from OCP.STEPControl import STEPControl_Reader
from OCP.TopExp import TopExp_Explorer
from OCP.TopAbs import TopAbs_SOLID, TopAbs_FACE, TopAbs_REVERSED
from OCP.BRepMesh import BRepMesh_IncrementalMesh
from OCP.BRep import BRep_Tool
from OCP.TopLoc import TopLoc_Location
from OCP.TopoDS import TopoDS
def solids(path, defl=0.06):
    r = STEPControl_Reader(); r.ReadFile(path); r.TransferRoots(); shape = r.OneShape()
    BRepMesh_IncrementalMesh(shape, defl, False, 0.35, True)
    out = []
    ex = TopExp_Explorer(shape, TopAbs_SOLID)
    while ex.More():
        V=[];F=[]
        fe = TopExp_Explorer(ex.Current(), TopAbs_FACE)
        while fe.More():
            face = TopoDS.Face(fe.Current()); loc = TopLoc_Location()
            tri = BRep_Tool.Triangulation_s(face, loc)
            if tri is not None:
                T = loc.Transformation(); base = len(V)
                for i in range(1, tri.NbNodes()+1):
                    p = tri.Node(i).Transformed(T); V.append((p.X(),p.Y(),p.Z()))
                rev = face.Orientation() == TopAbs_REVERSED
                for i in range(1, tri.NbTriangles()+1):
                    a,b,c = tri.Triangle(i).Get()
                    F.append((base+a-1, base+c-1, base+b-1) if rev else (base+a-1, base+b-1, base+c-1))
            fe.Next()
        out.append((np.array(V), np.array(F)))
        ex.Next()
    return out
if __name__ == '__main__':
    import trimesh
    for i,(V,F) in enumerate(solids(sys.argv[1])):
        m = trimesh.Trimesh(V, F, process=True)
        print(i, len(m.vertices), len(m.faces), 'watertight', m.is_watertight, 'vol', round(m.volume,1))
        m.export(f'solid{i}.stl')
