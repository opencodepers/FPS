"""Make a Mixamo Auto-Rigger upload from the game character.

Mixamo rejects .glb and it rejects already-rigged meshes. This strips the
armature, weapon and animation data, applies transforms, and writes a binary
FBX containing only the character mesh in its bind pose.

Usage:
  blender -b -P tools/prep-mixamo.py -- game-ready/character_rifle.glb assets/mixamo/upload.fbx
"""
import os
import sys

import bpy

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
if len(argv) != 2:
    raise SystemExit("expected: <character.glb> <out.fbx>")
src = os.path.abspath(argv[0])
out = os.path.abspath(argv[1])
os.makedirs(os.path.dirname(out), exist_ok=True)

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)

# The weapon is baked into the hand bone. Auto-Rigger wants one character mesh.
# The character is the only mesh using the mannequin body/joint materials; the
# rifle, scope, straps and helper icosphere all have to go.
def is_character(obj):
    mats = {m.name for m in obj.data.materials if m}
    return bool(mats & {"M_Main", "M_Joints"})

for obj in list(bpy.data.objects):
    if obj.type != "MESH" or not is_character(obj):
        bpy.data.objects.remove(obj, do_unlink=True)

meshes = [o for o in bpy.data.objects if o.type == "MESH"]
if not meshes:
    raise SystemExit("no mesh survived the import")

for obj in meshes:
    obj.animation_data_clear()
    obj.parent = None
    obj.matrix_parent_inverse.identity()
    obj.hide_set(False)
    obj.hide_viewport = False
    obj.hide_render = False

bpy.ops.object.select_all(action="DESELECT")
for obj in meshes:
    obj.select_set(True)
bpy.context.view_layer.objects.active = meshes[0]
bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)

bpy.ops.export_scene.fbx(
    filepath=out,
    use_selection=True,
    object_types={"MESH"},
    apply_scale_options="FBX_SCALE_ALL",
    add_leaf_bones=False,
    bake_anim=False,
    path_mode="COPY",
    embed_textures=True,
)

print("MIXAMO_FBX", out)
print("MESHES", ", ".join(o.name for o in meshes))
