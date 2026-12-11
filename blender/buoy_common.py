"""Shared pieces for the Buoy Bot Blender scripts (build_block.py, build_skins.py).

Units are metres, the front faces -Y and the feet stand on z=0.
Pivots for animation: BuoyBot (root), Beacon, ArmPivot_L/R, Hip_L/R.
"""
import os, traceback
from math import radians
import bpy, bmesh
from mathutils import Euler, Matrix, Vector

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)

W, D, H = 0.90, 0.75, 1.05   # body box
BOTTOM = 0.32                # underside of the body
TOP = BOTTOM + H
FRONT, BACK = -D / 2, D / 2
VISOR_Z = BOTTOM + 0.76 * H
BAND_Z = BOTTOM + 0.4 * H
SHOULDER_Z = BOTTOM + 0.66 * H


def reset():
    print("BUOY: Blender", bpy.app.version_string)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.preferences.filepaths.save_version = 0  # no .blend1 backups
    return bpy.context.scene


def srgb(hex_code):
    """'#RRGGBB' to the linear RGB that Blender materials expect."""
    out = []
    for i in (1, 3, 5):
        c = int(hex_code[i:i + 2], 16) / 255
        out.append(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4)
    return (*out, 1.0)


def material(name, hex_code, rough=0.5, emit=0.0, alpha=1.0):
    m = bpy.data.materials.new(name)
    if m.node_tree is None:
        m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    b = nt.nodes.new("ShaderNodeBsdfPrincipled")
    nt.links.new(b.outputs[0], out.inputs[0])
    rgba = srgb(hex_code)
    b.inputs["Roughness"].default_value = rough
    if emit > 0:
        # Black base, and colour divided by strength so the brightest channel
        # does not clip to white: the glow keeps its hue.
        b.inputs["Base Color"].default_value = (0, 0, 0, 1)
        b.inputs["Emission Color"].default_value = (*[c / emit for c in rgba[:3]], 1)
        b.inputs["Emission Strength"].default_value = emit
    else:
        b.inputs["Base Color"].default_value = rgba
    if alpha < 1:
        b.inputs["Alpha"].default_value = alpha
        for attr, val in (("surface_render_method", "BLENDED"), ("blend_method", "BLEND")):
            try:
                setattr(m, attr, val)
            except Exception:
                pass
    m.diffuse_color = (*rgba[:3], alpha)
    return m


def _object(name, bm, mat, parent, loc, smooth=False):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    if smooth:
        for p in me.polygons:
            p.use_smooth = True
    if mat:
        me.materials.append(mat)
    o = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(o)
    o.location = loc
    o.parent = parent
    return o


def block(name, mat, parent, size, loc, bevel=0.0, segments=2, tilt=0.0, rot=(0, 0, 0)):
    """Box with real dimensions baked into the mesh (object scale stays 1).
    loc is relative to parent. tilt (radians, about Y) and rot (degrees XYZ)
    are baked into the mesh, so the object keeps a clean rotation."""
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0, matrix=Matrix.Diagonal((*size, 1)))
    if bevel > 0:
        bmesh.ops.bevel(bm, geom=list(bm.edges), offset=bevel, segments=segments,
                        profile=0.5, affect="EDGES")
    bm.transform(Euler([radians(a) for a in rot]).to_matrix().to_4x4()
                 @ Matrix.Rotation(tilt, 4, "Y"))
    return _object(name, bm, mat, parent, loc)


def cylinder(name, mat, parent, radius, depth, loc, sides=8, axis="Z"):
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=sides, radius1=radius,
                          radius2=radius, depth=depth)
    if axis == "X":
        bm.transform(Matrix.Rotation(radians(90), 4, "Y"))
    elif axis == "Y":
        bm.transform(Matrix.Rotation(radians(90), 4, "X"))
    return _object(name, bm, mat, parent, loc)


def dome(name, mat, parent, radius, loc, cut_below, segments=16, rings=10):
    """Sphere with everything below local z=cut_below removed (open bottom)."""
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=segments, v_segments=rings, radius=radius)
    bmesh.ops.bisect_plane(bm, geom=list(bm.verts) + list(bm.edges) + list(bm.faces),
                           plane_co=(0, 0, cut_below), plane_no=(0, 0, 1), clear_inner=True)
    return _object(name, bm, mat, parent, loc, smooth=True)


def empty(name, parent, loc=(0, 0, 0)):
    o = bpy.data.objects.new(name, None)
    o.empty_display_size = 0.1
    bpy.context.scene.collection.objects.link(o)
    o.location = loc
    o.parent = parent
    return o


def cut(target, cutter):
    """Subtract cutter from target, then delete the cutter."""
    mod = target.modifiers.new("Cut", "BOOLEAN")
    mod.operation = "DIFFERENCE"
    mod.solver = "EXACT"
    mod.object = cutter
    bpy.context.view_layer.objects.active = target
    bpy.ops.object.modifier_apply(modifier=mod.name)
    bpy.data.meshes.remove(cutter.data)  # also removes the object


def meshes(objs):
    return [o for o in objs if o.type == "MESH"]


def triangles(objs):
    return sum(len(p.vertices) - 2 for o in meshes(objs) for p in o.data.polygons)


def bounds(objs):
    bpy.context.view_layer.update()
    pts = [o.matrix_world @ v.co for o in meshes(objs) for v in o.data.vertices]
    return ([min(p[i] for p in pts) for i in range(3)],
            [max(p[i] for p in pts) for i in range(3)])


def build_body():
    """Builds the plain Buoy Bot and returns {'root', 'beacon', 'parts'}."""
    orange = material("Orange", "#FF6A00", rough=0.45)
    white = material("White", "#F4F4EE", rough=0.6)
    navy = material("Navy", "#0B1730", rough=0.3)
    dark = material("Dark", "#2A2E36", rough=0.6)
    cyan = material("VisorGlow", "#19E6FF", emit=3.0)
    amber = material("BeaconGlow", "#FFB000", emit=3.0)

    root = empty("BuoyBot", None)
    body = block("Body", orange, root, (W, D, H), (0, 0, BOTTOM + H / 2), bevel=0.04)
    block("FloatBand", white, root, (W + 0.06, D + 0.06, 0.14), (0, 0, BAND_Z), bevel=0.025)

    # One visor slot: cut 0.08 deep, lined with navy that sits 0.03 behind the front.
    cut(body, block("VisorCut", None, root, (0.55, 0.16, 0.16), (0, FRONT, VISOR_Z)))
    block("Visor", navy, root, (0.55, 0.05, 0.16), (0, FRONT + 0.055, VISOR_Z))
    block("VisorBar", cyan, root, (0.43, 0.02, 0.035), (0, FRONT + 0.025, VISOR_Z))

    # Tall stem so hats can sit on top and the lamp still clears them.
    beacon = empty("Beacon", root, (0, 0, TOP))
    block("BeaconStem", dark, beacon, (0.06, 0.06, 0.20), (0, 0, 0.09))
    block("BeaconLamp", amber, beacon, (0.12, 0.12, 0.12), (0, 0, 0.24), bevel=0.015)

    for side, s in (("L", 1), ("R", -1)):
        # Paddle runs outward from the shoulder, slightly forward, sloping down.
        arm = empty("ArmPivot_" + side, root, (s * (W / 2 + 0.02), -0.08, SHOULDER_Z))
        slope = radians(30)
        reach = Matrix.Rotation(s * slope, 3, "Y") @ Vector((s * 0.21, 0, 0))
        block("Arm_" + side, orange, arm, (0.48, 0.34, 0.17), reach, bevel=0.045,
              tilt=s * slope)

        hip = empty("Hip_" + side, root, (s * 0.21, 0, BOTTOM + 0.01))
        block("Leg_" + side, orange, hip, (0.22, 0.22, 0.25), (0, 0, -0.125), bevel=0.02)
        block("Foot_" + side, navy, hip, (0.28, 0.36, 0.11),
              (0, -0.04, -(BOTTOM + 0.01) + 0.055), bevel=0.025)

    parts = list(root.children_recursive)
    lo, hi = bounds(parts)
    print("BUOY: body %.2f x %.2f x %.2f m, feet at z=%.3f, %d triangles" % (
        hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2], lo[2], triangles(parts)))
    return {"root": root, "beacon": beacon, "parts": parts}


def save_and_export(blend, glb, status):
    try:
        bpy.ops.wm.save_as_mainfile(filepath=blend)
        status["blend"] = "ok"
    except Exception:
        status["blend"] = "FAILED"
        traceback.print_exc()
    try:
        bpy.ops.export_scene.gltf(filepath=glb, export_format="GLB", export_apply=True)
        status["glb"] = "ok %d bytes" % os.path.getsize(glb)
    except Exception:
        status["glb"] = "FAILED"
        traceback.print_exc()


def setup_preview(lo, hi, size=800):
    """Camera, lights and ambient world framing the box lo..hi."""
    scene = bpy.context.scene
    target = Vector((0, 0, (lo[2] + hi[2]) / 2))
    cam = bpy.data.objects.new("Cam", bpy.data.cameras.new("Cam"))
    scene.collection.objects.link(cam)
    cam.location = target + Vector((1.7, -3.0, 0.75))
    cam.rotation_euler = (target - cam.location).to_track_quat("-Z", "Y").to_euler()
    scene.camera = cam
    for nm, loc, e in (("Key", (3, -4, 6), 2.5), ("Fill", (-4, -3, 2), 1.0)):
        L = bpy.data.objects.new(nm, bpy.data.lights.new(nm, "SUN"))
        L.data.energy = e
        scene.collection.objects.link(L)
        L.location = loc
        L.rotation_euler = (target - Vector(loc)).to_track_quat("-Z", "Y").to_euler()

    world = bpy.data.worlds.new("Ambient")
    scene.world = world
    if world.node_tree is None:
        world.use_nodes = True
    wt = world.node_tree
    wt.nodes.clear()
    bg = wt.nodes.new("ShaderNodeBackground")
    bg.inputs["Color"].default_value = (0.3, 0.3, 0.3, 1)
    bg.inputs["Strength"].default_value = 1.0
    wt.links.new(bg.outputs[0], wt.nodes.new("ShaderNodeOutputWorld").inputs[0])

    scene.view_settings.view_transform = "Standard"
    scene.render.resolution_x = size
    scene.render.resolution_y = size
    scene.render.film_transparent = True
    scene.render.image_settings.file_format = "PNG"
    return target


def view_from(target, side="front"):
    """Point the preview camera and both suns at the figure from the front 3/4
    (default) or from the mirrored rear 3/4."""
    flip = Vector((-1, -1, 1)) if side == "back" else Vector((1, 1, 1))
    cam = bpy.context.scene.camera
    cam.location = target + Vector((1.7, -3.0, 0.75)) * flip
    cam.rotation_euler = (target - cam.location).to_track_quat("-Z", "Y").to_euler()
    for nm, loc in (("Key", (3, -4, 6)), ("Fill", (-4, -3, 2))):
        L = bpy.data.objects[nm]
        L.location = Vector(loc) * flip
        L.rotation_euler = (target - L.location).to_track_quat("-Z", "Y").to_euler()


def cycles_use_gpu():
    """Turn on Cycles GPU compute. Returns a device description, or a CPU note."""
    scene = bpy.context.scene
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


ENGINES = ["BLENDER_EEVEE", "BLENDER_EEVEE_NEXT", "CYCLES", "BLENDER_WORKBENCH"]


def render(path):
    """GPU-first render to path. Returns 'ok via ENGINE' or 'FAILED'.
    An engine that fails is dropped, so later renders skip it."""
    scene = bpy.context.scene
    scene.render.filepath = path
    for eng in list(ENGINES):
        try:
            scene.render.engine = eng
            device = None
            if eng == "CYCLES":
                scene.cycles.samples = 32
                device = cycles_use_gpu()
            bpy.ops.render.render(write_still=True)
            print("BUOY: render device", eng, "on", device or viewport_gpu(),
                  "->", os.path.basename(path))
            return "ok via " + eng
        except Exception as ex:
            print("BUOY: engine", eng, "failed:", ex)
            ENGINES.remove(eng)
    return "FAILED"
