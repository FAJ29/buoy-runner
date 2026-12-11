"""Buoy Bot base body, draft 1. Run headless by build_models.bat.
Outputs: assets/models/buoy_base.glb, assets/previews/buoy_base.png, blender/buoy_base.blend
"""
import os, sys, traceback
import bpy
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
GLB = os.path.join(ROOT, "assets", "models", "buoy_base.glb")
PNG = os.path.join(ROOT, "assets", "previews", "buoy_base.png")
BLEND = os.path.join(HERE, "buoy_base.blend")

print("BUOY: Blender", bpy.app.version_string)
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene


def material(name, color, rough=0.5, metal=0.0, emit=0.0):
    m = bpy.data.materials.new(name)
    try:
        m.use_nodes = True
    except Exception:
        pass
    nt = m.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    b = nt.nodes.new("ShaderNodeBsdfPrincipled")
    nt.links.new(b.outputs[0], out.inputs[0])
    rgba = (color[0], color[1], color[2], 1.0)
    vals = {"Base Color": rgba, "Roughness": rough, "Metallic": metal}
    if emit > 0:
        vals.update({"Emission Color": rgba, "Emission": rgba, "Emission Strength": emit})
    for k, v in vals.items():
        if k in b.inputs:
            try:
                b.inputs[k].default_value = v
            except Exception:
                pass
    m.diffuse_color = rgba
    return m


def finish(name, mat, parent, loc, scale=(1, 1, 1)):
    o = bpy.context.active_object
    o.name = name
    o.data.name = name
    o.location = loc
    o.scale = scale
    for p in o.data.polygons:
        p.use_smooth = True
    o.data.materials.append(mat)
    o.parent = parent
    return o


def sphere(name, mat, parent, loc, scale, r=1.0, seg=32, rings=16):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=seg, ring_count=rings, radius=r)
    return finish(name, mat, parent, loc, scale)


def cyl(name, mat, parent, loc, r, depth, verts=24):
    bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=r, depth=depth)
    return finish(name, mat, parent, loc)


def empty(name, parent, loc):
    o = bpy.data.objects.new(name, None)
    scene.collection.objects.link(o)
    o.location = loc
    o.parent = parent
    return o


ORANGE = material("Orange", (1.0, 0.35, 0.04), rough=0.45)
WHITE = material("White", (0.95, 0.95, 0.92), rough=0.6)
NAVY = material("Navy", (0.03, 0.05, 0.10), rough=0.2)
DARK = material("Dark", (0.10, 0.11, 0.13), rough=0.6)
CYAN = material("VisorGlow", (0.2, 0.9, 1.0), emit=4.0)
AMBER = material("BeaconGlow", (1.0, 0.8, 0.2), emit=5.0)

root = empty("BuoyBot", None, (0, 0, 0))

# Front of the character faces -Y.
sphere("Body", ORANGE, root, (0, 0, 0.75), (0.5, 0.5, 0.55))
bpy.ops.mesh.primitive_torus_add(major_radius=0.5, minor_radius=0.09,
                                 major_segments=48, minor_segments=16)
finish("FloatRing", WHITE, root, (0, 0, 0.60))
sphere("Visor", NAVY, root, (0, -0.42, 0.90), (0.30, 0.11, 0.13))
sphere("VisorBar", CYAN, root, (0, -0.525, 0.90), (0.17, 0.03, 0.03), seg=16, rings=8)

beacon = empty("Beacon", root, (0, 0, 1.29))
cyl("BeaconStem", DARK, beacon, (0, 0, 0.08), 0.03, 0.16, verts=12)
sphere("BeaconLamp", AMBER, beacon, (0, 0, 0.21), (0.07, 0.07, 0.07), seg=16, rings=8)

for side, x in (("L", 0.2), ("R", -0.2)):
    hip = empty("Hip_" + side, root, (x, 0, 0.31))
    cyl("Leg_" + side, DARK, hip, (0, 0, -0.11), 0.07, 0.22, verts=16)
    sphere("Foot_" + side, NAVY, hip, (0, -0.04, -0.24), (0.13, 0.18, 0.07), seg=16, rings=8)


def cycles_use_gpu():
    """Turn on Cycles GPU compute. Returns a device description, or a CPU note."""
    prefs = bpy.context.preferences.addons["cycles"].preferences
    for backend in ("OPTIX", "CUDA", "HIP", "ONEAPI"):
        try:
            prefs.compute_device_type = backend
            if hasattr(prefs, "refresh_devices"):
                prefs.refresh_devices()
            else:
                prefs.get_devices()
            gpus = [d for d in prefs.devices if d.type == backend]
            if not gpus:
                continue
            # Integrated GPUs ("AMD Radeon(TM) Graphics") use system RAM, so
            # skip them when a dedicated card is present.
            gpus = [d for d in gpus if not d.name.endswith("Graphics")] or gpus
            names = [d.name for d in gpus]
            for d in prefs.devices:
                d.use = d.type == backend and d.name in names
            scene.cycles.device = "GPU"
            return backend + " " + ", ".join(names)
        except Exception as ex:
            print("BUOY: Cycles", backend, "unavailable:", ex)
    scene.cycles.device = "CPU"
    return "CPU (no GPU backend found)"


def viewport_gpu():
    """Name of the GPU that EEVEE and Workbench draw on."""
    try:
        import gpu
        return "%s [%s]" % (gpu.platform.renderer_get(), gpu.platform.backend_type_get())
    except Exception as ex:
        return "unknown (%s)" % ex


status = {}
try:
    bpy.ops.wm.save_as_mainfile(filepath=BLEND)
    status["blend"] = "ok"
except Exception:
    status["blend"] = "FAILED"
    traceback.print_exc()

try:
    bpy.ops.export_scene.gltf(filepath=GLB, export_format="GLB", export_apply=True)
    status["glb"] = "ok %d bytes" % os.path.getsize(GLB)
except Exception:
    status["glb"] = "FAILED"
    traceback.print_exc()

# Preview render (optional; export above does not depend on it)
try:
    cam = bpy.data.objects.new("Cam", bpy.data.cameras.new("Cam"))
    scene.collection.objects.link(cam)
    cam.location = (2.2, -3.4, 1.7)
    cam.rotation_euler = (Vector((0, 0, 0.75)) - cam.location).to_track_quat("-Z", "Y").to_euler()
    scene.camera = cam
    for nm, loc, e in (("Key", (3, -4, 6), 4.0), ("Fill", (-4, -2, 3), 1.5)):
        L = bpy.data.objects.new(nm, bpy.data.lights.new(nm, "SUN"))
        L.data.energy = e
        scene.collection.objects.link(L)
        L.location = loc
        L.rotation_euler = (Vector((0, 0, 0.7)) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
    scene.render.resolution_x = 800
    scene.render.resolution_y = 800
    scene.render.film_transparent = True
    scene.render.image_settings.file_format = "PNG"
    scene.render.filepath = PNG
    done = False
    for eng in ("BLENDER_EEVEE", "BLENDER_EEVEE_NEXT", "CYCLES", "BLENDER_WORKBENCH"):
        try:
            scene.render.engine = eng
            device = None
            if eng == "CYCLES":
                scene.cycles.samples = 32
                device = cycles_use_gpu()
            bpy.ops.render.render(write_still=True)
            status["png"] = "ok via " + eng
            print("BUOY: render device", eng, "on", device or viewport_gpu())
            done = True
            break
        except Exception as ex:
            print("BUOY: engine", eng, "failed:", ex)
    if not done:
        status["png"] = "FAILED"
except Exception:
    status["png"] = "FAILED"
    traceback.print_exc()

print("BUOY RESULT:", status)
