"""App icons and skin thumbnails for the Buoy Runner PWA. Run headless:
  blender --background --factory-startup --python blender/build_icons.py
Outputs:
  assets/icons/icon-192.png, icon-512.png    bot fills most of the square
  assets/icons/icon-maskable-512.png         bot inside the 80% safe zone
  assets/icons/apple-touch-icon.png          180 px
  assets/thumbs/skin_<name>.png              192 px picker thumbnails (transparent)
"""
import os, sys, shutil, tempfile, traceback
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
import numpy as np
import buoy_common as bc
from mathutils import Vector

ICONS = os.path.join(bc.ROOT, "assets", "icons")
THUMBS = os.path.join(bc.ROOT, "assets", "thumbs")
SKINS = ["Engineer", "Racer", "Astronaut", "Explorer"]
BG_TOP, BG_BOTTOM = (0.62, 0.85, 0.95), (0.16, 0.56, 0.72)   # sky to sea, display sRGB

os.makedirs(ICONS, exist_ok=True)
os.makedirs(THUMBS, exist_ok=True)

bc.reset()
scene = bpy.context.scene
# Reuse the skinned model exactly as the game ships it.
bpy.ops.import_scene.gltf(filepath=os.path.join(bc.ROOT, "assets", "models", "buoy_bot.glb"))
root = bpy.data.objects["BuoyBot"]
skins = {s: bpy.data.objects["Skin_" + s] for s in SKINS}
parts = list(root.children_recursive)
lo, hi = bc.bounds(parts)
bc.setup_preview(lo, hi, size=1024)
target = Vector((0, 0, (lo[2] + hi[2]) / 2))
bc.view_from(target, "front")


def show_only(name):
    for k, s in skins.items():
        for o in [s] + list(s.children_recursive):
            o.hide_render = name is None or k != name


def load_rgba(path):
    img = bpy.data.images.load(path)
    w, h = img.size
    px = np.empty(w * h * 4, dtype=np.float32)
    img.pixels.foreach_get(px)
    bpy.data.images.remove(img)
    return px.reshape(h, w, 4)


def crop_to_alpha(a):
    ys, xs = np.nonzero(a[:, :, 3] > 0.02)
    return a[ys.min():ys.max() + 1, xs.min():xs.max() + 1]


def resize(a, w, h):
    """Box/bilinear resize through a temporary Blender image."""
    img = bpy.data.images.new("tmp", a.shape[1], a.shape[0], alpha=True, float_buffer=True)
    img.pixels.foreach_set(a.ravel())
    img.scale(w, h)
    out = np.empty(w * h * 4, dtype=np.float32)
    img.pixels.foreach_get(out)
    bpy.data.images.remove(img)
    return out.reshape(h, w, 4)


def save(a, path):
    img = bpy.data.images.new("out", a.shape[1], a.shape[0], alpha=True)
    img.pixels.foreach_set(np.clip(a, 0, 1).ravel())
    img.filepath_raw = path
    img.file_format = "PNG"
    img.save()
    bpy.data.images.remove(img)
    print("BUOY: wrote %s %d bytes" % (os.path.relpath(path, bc.ROOT), os.path.getsize(path)))


def compose(fg, size, fill, background=True):
    """Centre fg (cropped RGBA) on a size x size square, scaled to fill the square."""
    h, w = fg.shape[:2]
    s = fill * size / max(w, h)
    nw, nh = max(1, round(w * s)), max(1, round(h * s))
    small = resize(fg, nw, nh)
    out = np.zeros((size, size, 4), dtype=np.float32)
    if background:
        t = np.linspace(0, 1, size)[:, None]   # Blender rows go bottom to top
        for c in range(3):
            out[:, :, c] = BG_BOTTOM[c] + (BG_TOP[c] - BG_BOTTOM[c]) * t
        out[:, :, 3] = 1
    x0, y0 = (size - nw) // 2, (size - nh) // 2
    region = out[y0:y0 + nh, x0:x0 + nw]
    a = small[:, :, 3:4]
    region[:, :, :3] = small[:, :, :3] * a + region[:, :, :3] * (1 - a)
    region[:, :, 3:4] = a + region[:, :, 3:4] * (1 - a)
    return out


status = {}
tmp = tempfile.mkdtemp(prefix="buoy_icons_")
try:
    show_only(None)
    status["render"] = bc.render(os.path.join(tmp, "plain.png"))
    bot = crop_to_alpha(load_rgba(os.path.join(tmp, "plain.png")))
    save(compose(bot, 192, 0.86), os.path.join(ICONS, "icon-192.png"))
    save(compose(bot, 512, 0.86), os.path.join(ICONS, "icon-512.png"))
    save(compose(bot, 512, 0.62), os.path.join(ICONS, "icon-maskable-512.png"))
    save(compose(bot, 180, 0.80), os.path.join(ICONS, "apple-touch-icon.png"))

    scene.render.resolution_x = scene.render.resolution_y = 512
    for s in SKINS:
        show_only(s)
        p = os.path.join(tmp, s + ".png")
        bc.render(p)
        save(compose(crop_to_alpha(load_rgba(p)), 192, 0.92, background=False),
             os.path.join(THUMBS, "skin_%s.png" % s.lower()))
    status["icons"] = "ok"
except Exception:
    status["icons"] = "FAILED"
    traceback.print_exc()
shutil.rmtree(tmp, ignore_errors=True)
print("BUOY RESULT:", status)
