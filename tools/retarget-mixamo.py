"""Retarget a Mixamo FBX clip onto the game's DEF-* rig and export a GLB.

The Quaternius clips are left as-is: the new action is appended to the same
armature, then every action is exported. Mixamo is Y-up, so the source armature
is stood upright before world-space Copy Transforms constraints are baked.

Root travel and scale are dropped after the bake (the controller owns movement),
but the pelvis (DEF-hips) translation is kept: Mixamo crouches, slides and rolls
put their pose height there, and without it the body floats at standing height.

Usage:
  blender -b -P tools/retarget-mixamo.py -- <mixamo.fbx> <character.glb> <out.glb> <ClipName>
"""
import os
import sys

import bpy

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
if len(argv) != 4:
    raise SystemExit("expected: <mixamo.fbx> <character.glb> <out.glb> <ClipName>")
src_fbx, dst_glb, out_glb, clip_name = argv
src_fbx = os.path.abspath(src_fbx)
dst_glb = os.path.abspath(dst_glb)
out_glb = os.path.abspath(out_glb)

# ---- import the game character -------------------------------------------
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=dst_glb)
target = next(o for o in bpy.data.objects if o.type == "ARMATURE")
target.name = "GameRig"
# Re-running this tool must not stack duplicate Mixamo actions in the output.
for a in list(bpy.data.actions):
    if a.name.startswith("Mixamo_"):
        bpy.data.actions.remove(a)

# ---- import Mixamo -------------------------------------------------------
bpy.ops.import_scene.fbx(filepath=src_fbx)
source = next(o for o in bpy.data.objects if o.type == "ARMATURE" and o != target)
source.name = "MixamoRig"
# The Mixamo export carries its own skinned mesh. Leave it for now; the final
# cleanup keeps every mesh that belongs to the game rig and drops the rest.

# Stand the rig up if it came in lying down. Blender's FBX importer normally
# rotates a Mixamo armature +90 deg X already, so the quarter turn is only for
# imports that did not: adding it twice lays the character on its face, and
# then the clip's forward travel lands in the height channel (a 6 m "hip drop"
# that is really the slide's ground distance). Probe the hips-to-head axis.
# Do NOT scale the armature object: Copy Transforms would bake the scale into
# every target bone. Rotations are unitless, so the source can retarget at its
# own size.
hips_probe = next((source.pose.bones[n] for n in ("mixamorig:Hips", "mixamorigHips", "Hips")
                   if source.pose.bones.get(n)), None)
head_probe = next((source.pose.bones[n] for n in ("mixamorig:Head", "mixamorigHead", "Head")
                   if source.pose.bones.get(n)), None)
if hips_probe and head_probe:
    up = (source.matrix_world @ head_probe.head).z - (source.matrix_world @ hips_probe.head).z
    print("UP AXIS CHECK", round(up, 3))
    if up <= 0.05:
        source.rotation_euler[0] += 1.5707963267948966
source.location = target.location
bpy.context.view_layer.update()

# ---- map the two humanoids ----------------------------------------------
# Mixamo has four bones per finger; this rig has three. The fourth is the tip
# and has no equivalent.
PAIRS = {
    "Hips": "DEF-hips",
    "Spine": "DEF-spine.001",
    "Spine1": "DEF-spine.002",
    "Spine2": "DEF-spine.003",
    "Neck": "DEF-neck",
    "Head": "DEF-head",
    "LeftShoulder": "DEF-shoulder.L",
    "LeftArm": "DEF-upper_arm.L",
    "LeftForeArm": "DEF-forearm.L",
    "LeftHand": "DEF-hand.L",
    "RightShoulder": "DEF-shoulder.R",
    "RightArm": "DEF-upper_arm.R",
    "RightForeArm": "DEF-forearm.R",
    "RightHand": "DEF-hand.R",
    "LeftUpLeg": "DEF-thigh.L",
    "LeftLeg": "DEF-shin.L",
    "LeftFoot": "DEF-foot.L",
    "LeftToeBase": "DEF-toe.L",
    "RightUpLeg": "DEF-thigh.R",
    "RightLeg": "DEF-shin.R",
    "RightFoot": "DEF-foot.R",
    "RightToeBase": "DEF-toe.R",
}
for side, suffix in (("Left", ".L"), ("Right", ".R")):
    for src_name, dst_name in (
        ("Thumb1", "thumb.01"), ("Thumb2", "thumb.02"), ("Thumb3", "thumb.03"),
        ("Index1", "f_index.01"), ("Index2", "f_index.02"), ("Index3", "f_index.03"),
        ("Middle1", "f_middle.01"), ("Middle2", "f_middle.02"), ("Middle3", "f_middle.03"),
        ("Ring1", "f_ring.01"), ("Ring2", "f_ring.02"), ("Ring3", "f_ring.03"),
        ("Pinky1", "f_pinky.01"), ("Pinky2", "f_pinky.02"), ("Pinky3", "f_pinky.03"),
    ):
        PAIRS[f"{side}Hand{src_name}"] = f"DEF-{dst_name}{suffix}"

def find_source_bone(name):
    # Mixamo exports name bones "mixamorig:Hips"; some re-exported/converted
    # files drop the colon or the prefix entirely, so accept all three.
    for candidate in ("mixamorig:" + name, "mixamorig" + name, name):
        bone = source.data.bones.get(candidate)
        if bone:
            return bone
    return None


mapped = []
for src_name, dst_name in PAIRS.items():
    sb = find_source_bone(src_name)
    tb = target.data.bones.get(dst_name)
    if sb and tb:
        mapped.append((sb.name, tb.name))
    elif not sb:
        print("MISSING SOURCE", src_name)
    else:
        print("MISSING TARGET", dst_name)
print("MAPPED", len(mapped), "of", len(PAIRS))

# ---- bake the Mixamo action onto the game rig ----------------------------
scene = bpy.context.scene
scene.render.fps = 30
start, end = 1, 47
src_action = source.animation_data.action if source.animation_data else None
if src_action:
    start, end = (int(round(v)) for v in src_action.frame_range)
    print("SOURCE", src_action.name, start, end)

# ---- pelvis height -------------------------------------------------------
# The raw baked hips location is the source rig's own space: Mixamo is in
# centimetres and the clip carries metres of root travel, so copying it
# straight over threw the body 6 m out of the map. What a crouch or a slide
# actually needs is the hip HEIGHT over time, in the target's own units. Read
# it from the source in world space, scale it to the target's rest hip height
# and feed it to the pelvis through a world-space Copy Location on Z only.
hips_src = next((source.pose.bones[n] for n in ("Hips", "mixamorig:Hips", "mixamorigHips")
                 if source.pose.bones.get(n)), None)
hips_dst = target.pose.bones.get("DEF-hips")
hip_empty = None
if hips_src and hips_dst:
    src_z = {}
    for f in range(start, end + 1):
        scene.frame_set(f)
        src_z[f] = (source.matrix_world @ hips_src.head).z
    scene.frame_set(start)
    target_rest_z = (target.matrix_world @ hips_dst.head).z
    ref = src_z[start]
    scale = target_rest_z / ref if abs(ref) > 1e-4 else 1.0
    hip_keys = [(f, target_rest_z + (src_z[f] - ref) * scale) for f in range(start, end + 1)]
    print("HIP HEIGHT", round(min(z for _, z in hip_keys), 3), round(max(z for _, z in hip_keys), 3),
          "scale", round(scale, 3))
    hip_empty = bpy.data.objects.new("HipHeight", None)
    bpy.context.collection.objects.link(hip_empty)
    for f, z in hip_keys:
        hip_empty.location = (0.0, 0.0, z)
        hip_empty.keyframe_insert("location", index=2, frame=f)

bpy.ops.object.select_all(action="DESELECT")
target.select_set(True)
bpy.context.view_layer.objects.active = target
bpy.ops.object.mode_set(mode="POSE")
bpy.ops.pose.select_all(action="SELECT")

if hip_empty and hips_dst:
    c = hips_dst.constraints.new("COPY_LOCATION")
    c.name = "mixamoHipHeight"
    c.target = hip_empty
    c.use_x = False
    c.use_y = False
    c.use_z = True
    c.target_space = "WORLD"
    c.owner_space = "WORLD"

for src_bone, dst_bone in mapped:
    pb = target.pose.bones[dst_bone]
    c = pb.constraints.new("COPY_TRANSFORMS")
    c.name = "mixamoRetarget"
    c.target = source
    c.subtarget = src_bone
    c.target_space = "WORLD"
    c.owner_space = "WORLD"

target.animation_data_create()
action = bpy.data.actions.new(clip_name)
action.use_fake_user = True
target.animation_data.action = action
# Blender 5 actions are slotted; give the armature its slot explicitly.
try:
    if not action.slots:
        slot = action.slots.new(id_type="OBJECT", name=target.name)
    else:
        slot = action.slots[0]
    target.animation_data.action_slot = slot
except Exception as err:
    print("SLOT", err)

scene.frame_start = start
scene.frame_end = end
bpy.ops.nla.bake(
    frame_start=start,
    frame_end=end,
    step=1,
    only_selected=False,
    visual_keying=True,
    clear_constraints=True,
    clear_parents=False,
    use_current_action=True,
    bake_types={"POSE"},
)
bpy.ops.object.mode_set(mode="OBJECT")
if hip_empty:
    bpy.data.objects.remove(hip_empty, do_unlink=True)
action.name = clip_name
action.use_fake_user = True
curves = 0
for layer in action.layers:
    for strip in layer.strips:
        for bag in getattr(strip, "channelbags", []):
            # The controller owns travel, so root motion is dropped - but the
            # PELVIS height is pose, not travel. Stripping it too made crouches
            # and slides keep their leg rotations while the body stayed at
            # standing height (a floating knee-lift instead of a slide), which
            # is exactly what a Mixamo clip with hip drop needs. Keep DEF-hips
            # location; drop every other translation and all scale.
            for fc in list(bag.fcurves):
                keep_hips = fc.data_path.startswith('pose.bones["DEF-hips"].location')
                if fc.data_path.endswith(".scale") or (fc.data_path.endswith(".location") and not keep_hips):
                    bag.fcurves.remove(fc)
            curves += len(bag.fcurves)
print("BAKED", action.name, curves, "curves (pelvis location kept)")

# ---- keep only the game character, then export --------------------------
def under_target(obj):
    cur = obj
    while cur:
        if cur == target:
            return True
        cur = cur.parent
    return False

for o in list(bpy.data.objects):
    if o.type in {"ARMATURE", "MESH"} and not under_target(o):
        bpy.data.objects.remove(o, do_unlink=True)
print("KEPT", [(o.name, o.parent.name if o.parent else None) for o in bpy.data.objects if o.type == "MESH"])

# The imported Mixamo action is still in bpy.data.actions; it would otherwise
# be exported as a second, unusable armature clip.
for a in list(bpy.data.actions):
    if "mixamo.com" in a.name and a != action:
        bpy.data.actions.remove(a)

bpy.ops.object.select_all(action="SELECT")
bpy.ops.export_scene.gltf(
    filepath=out_glb,
    export_format="GLB",
    export_animations=True,
    export_animation_mode="ACTIONS",
)
print("RETARGETED", out_glb, action.name)
