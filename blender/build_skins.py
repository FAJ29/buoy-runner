"""Buoy Bot with four skins. Run headless:
  blender --background --factory-startup --python blender/build_skins.py
Outputs:
  assets/models/buoy_bot.glb    body plus Skin_Engineer, Skin_Racer, Skin_Astronaut,
                                Skin_Explorer (all visible; the game hides the unused ones)
  assets/previews/skin_<name>.png, assets/previews/skins_lineup.png
  blender/buoy_bot.blend
Each Skin_<Name> empty sits at the root origin under BuoyBot and holds only that
skin's accessories, so toggling the empty's visibility switches the skin.
"""
import os, sys, traceback
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
import buoy_common as bc
from buoy_common import W, D, TOP, FRONT, BACK, VISOR_Z, BAND_Z, block, cylinder, dome, material

GLB = os.path.join(bc.ROOT, "assets", "models", "buoy_bot.glb")
PREVIEWS = os.path.join(bc.ROOT, "assets", "previews")
LINEUP = os.path.join(PREVIEWS, "skins_lineup.png")
LINEUP_BACK = os.path.join(PREVIEWS, "skins_lineup_back.png")
BLEND = os.path.join(bc.HERE, "buoy_bot.blend")

bc.reset()
bot = bc.build_body()
root = bot["root"]


def engineer(s):
    yellow = material("HatYellow", "#FFC400", rough=0.4)
    brown = material("PouchBrown", "#7A4A22", rough=0.7)
    steel = material("Steel", "#9AA3AD", rough=0.35)
    block("HardHat", yellow, s, (W + 0.06, D + 0.06, 0.13), (0, 0, TOP + 0.045), bevel=0.04)
    block("HatRidge", yellow, s, (0.10, D + 0.08, 0.04), (0, 0, TOP + 0.115), bevel=0.015)
    block("HatBrim", yellow, s, (W + 0.06, 0.13, 0.03), (0, FRONT - 0.085, TOP - 0.005),
          bevel=0.01)
    pouch_z = BAND_Z - 0.04
    block("ToolPouch", brown, s, (0.18, 0.10, 0.17), (0.25, FRONT - 0.08, pouch_z), bevel=0.02)
    block("PouchFlap", brown, s, (0.19, 0.11, 0.04), (0.25, FRONT - 0.083, pouch_z + 0.085),
          bevel=0.012)
    block("Wrench", steel, s, (0.035, 0.035, 0.20), (0.31, FRONT - 0.07, pouch_z + 0.08))
    block("WrenchHead", steel, s, (0.08, 0.04, 0.05), (0.31, FRONT - 0.07, pouch_z + 0.19))


def racer(s):
    blue = material("HelmetBlue", "#2D5BFF", rough=0.3)
    vent = material("VentDark", "#111522", rough=0.6)
    smoke = material("ShadesSmoke", "#0A0C12", rough=0.08, alpha=0.55)
    frame = material("ShadesFrame", "#15171C", rough=0.4)
    block("AeroShell", blue, s, (W + 0.04, D + 0.09, 0.12), (0, 0.02, TOP + 0.04),
          bevel=0.05, segments=3)
    block("AeroTail", blue, s, (0.56, 0.26, 0.07), (0, BACK + 0.11, TOP - 0.01),
          bevel=0.025, rot=(-18, 0, 0))
    for i, x in enumerate((-0.27, -0.13, 0.13, 0.27)):
        block("Vent_%d" % i, vent, s, (0.07, D - 0.05, 0.014), (x, 0.02, TOP + 0.103))
    # White racing stripe down the middle of the helmet.
    stripe = material("RacingStripe", "#F4F4EE", rough=0.3)
    block("RacingStripe", stripe, s, (0.12, D + 0.08, 0.016), (0, 0.02, TOP + 0.104))
    block("ShadesLens", smoke, s, (W - 0.06, 0.02, 0.21), (0, FRONT - 0.03, VISOR_Z))
    block("ShadesBar", frame, s, (W - 0.05, 0.035, 0.035), (0, FRONT - 0.03, VISOR_Z + 0.115))
    for side, x in (("L", 1), ("R", -1)):
        # Short arms from the frame ends back to the bevelled corner of the body.
        block("ShadesArm_" + side, frame, s, (0.03, 0.06, 0.03),
              (x * (W / 2 - 0.04), FRONT - 0.005, VISOR_Z + 0.115))


def astronaut(s):
    glass = material("BubbleGlass", "#CFEFFF", rough=0.04, alpha=0.18)
    white = material("SuitWhite", "#F2F4F7", rough=0.5)
    grey = material("SuitGrey", "#8A94A3", rough=0.5)
    cyan = bpy.data.materials["VisorGlow"]
    # A 1.0 m dome cannot enclose the 0.9 x 0.75 head, so it sits on top of it
    # like a helmet on a collar ring, with the beacon inside.
    cylinder("HelmetCollar", white, s, 0.50, 0.07, (0, 0, TOP + 0.02), sides=16)
    dome("BubbleHelmet", glass, s, 0.48, (0, 0, TOP + 0.05), cut_below=0.0)
    pack_z = 0.98
    block("AirPack", white, s, (0.56, 0.20, 0.56), (0, BACK + 0.10, pack_z), bevel=0.04)
    for side, x in (("L", 1), ("R", -1)):
        cylinder("AirTank_" + side, grey, s, 0.07, 0.44, (x * 0.16, BACK + 0.24, pack_z),
                 sides=8)
    block("PackLight", cyan, s, (0.10, 0.02, 0.04), (0, BACK + 0.205, pack_z + 0.20))


def explorer(s):
    khaki = material("HatKhaki", "#C8A464", rough=0.8)
    band = material("HatBand", "#5A3A1E", rough=0.7)
    green = material("PackGreen", "#4F7A3A", rough=0.75)
    dgreen = material("PackDarkGreen", "#365628", rough=0.75)
    mat_tan = material("BedrollTan", "#D8C79A", rough=0.85)
    block("WideBrim", khaki, s, (W + 0.26, D + 0.27, 0.03), (0, 0, TOP + 0.02), bevel=0.012)
    block("HatCrown", khaki, s, (0.64, 0.56, 0.13), (0, 0, TOP + 0.10), bevel=0.04)
    block("HatBand", band, s, (0.66, 0.58, 0.035), (0, 0, TOP + 0.06))
    pack_z = 0.90  # low enough that the bedroll clears the hat brim
    block("Backpack", green, s, (0.56, 0.22, 0.60), (0, BACK + 0.11, pack_z), bevel=0.04)
    block("PackPocket", dgreen, s, (0.36, 0.06, 0.22), (0, BACK + 0.24, pack_z - 0.12),
          bevel=0.02)
    block("PackFlap", dgreen, s, (0.58, 0.24, 0.06), (0, BACK + 0.115, pack_z + 0.27),
          bevel=0.02)
    cylinder("Bedroll", mat_tan, s, 0.08, 0.66, (0, BACK + 0.12, pack_z + 0.38), sides=8,
             axis="X")


SKINS = [("Engineer", engineer), ("Racer", racer), ("Astronaut", astronaut),
         ("Explorer", explorer)]
skins = {}
for name, make in SKINS:
    s = bc.empty("Skin_" + name, root)
    make(s)
    skins[name] = s
    print("BUOY: skin %s %d triangles, %d parts" % (
        name, bc.triangles(s.children_recursive), len(s.children)))

status = {}
bc.save_and_export(BLEND, GLB, status)

try:
    every = list(root.children_recursive)
    import shutil, tempfile
    import numpy as np

    def show_only(name):
        for other, s in skins.items():
            for o in [s] + list(s.children_recursive):
                o.hide_render = name is not None and other != name

    def stitch(paths, dest, key):
        """The middle 640 px of each 800 px preview, side by side."""
        crops = []
        for p in paths:
            img = bpy.data.images.load(p)
            w, h = img.size
            px = np.empty(w * h * 4, dtype=np.float32)
            img.pixels.foreach_get(px)
            crops.append(px.reshape(h, w, 4)[:, 80:w - 80])
            bpy.data.images.remove(img)
        strip = np.concatenate(crops, axis=1)
        out = bpy.data.images.new(key, strip.shape[1], strip.shape[0], alpha=True)
        out.pixels.foreach_set(strip.ravel())
        out.filepath_raw = dest
        out.file_format = "PNG"
        out.save()
        status[key] = "ok %dx%d" % (strip.shape[1], strip.shape[0])

    target = bc.setup_preview(*bc.bounds(every))
    front, back = [], []
    tmp = tempfile.mkdtemp(prefix="buoy_back_")  # rear renders are only for the lineup
    for name, _ in SKINS:
        show_only(name)
        bc.view_from(target, "front")
        path = os.path.join(PREVIEWS, "skin_%s.png" % name.lower())
        status["skin_" + name.lower()] = bc.render(path)
        front.append(path)
        bc.view_from(target, "back")
        path = os.path.join(tmp, "back_%s.png" % name.lower())
        bc.render(path)
        back.append(path)
    show_only(None)
    stitch(front, LINEUP, "lineup")
    stitch(back, LINEUP_BACK, "lineup_back")
    shutil.rmtree(tmp, ignore_errors=True)
except Exception:
    status["previews"] = "FAILED"
    traceback.print_exc()

print("BUOY RESULT:", status)
