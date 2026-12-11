"""Buoy Bot block body, draft 2 (no skin). Run headless:
  blender --background --factory-startup --python blender/build_block.py
Outputs: assets/models/buoy_block.glb, assets/previews/buoy_block.png, blender/buoy_block.blend
Shared geometry and render code lives in buoy_common.py.
"""
import os, sys, traceback
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import buoy_common as bc

GLB = os.path.join(bc.ROOT, "assets", "models", "buoy_block.glb")
PNG = os.path.join(bc.ROOT, "assets", "previews", "buoy_block.png")
BLEND = os.path.join(bc.HERE, "buoy_block.blend")

bc.reset()
bot = bc.build_body()

status = {}
bc.save_and_export(BLEND, GLB, status)
try:
    bc.setup_preview(*bc.bounds(bot["parts"]))
    status["png"] = bc.render(PNG)
except Exception:
    status["png"] = "FAILED"
    traceback.print_exc()
print("BUOY RESULT:", status)
