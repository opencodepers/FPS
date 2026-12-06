"""Merge Mesh2Motion retargeted clips onto the game character, grounded.

Mesh2Motion exports rotations only: its slide and crouch clips leave the hips
at standing height (0.92 m) while the feet are drawn up at 0.9 m, so the body
floats. The rotations themselves are the authored pose, so the missing piece is
pelvis height. This tool derives it from foot contact: for every frame the
lowest foot/toe joint is placed on the ground by moving DEF-hips, then the whole
pose is baked onto the game rig.

Bone names are matched after stripping punctuation, so `DEF-spine.001` (game)
matches `DEF-spine001` (Mesh2Motion export).

Usage:
  blender -b -P tools/merge-m2m.py -- <character.glb> <mesh2motion.glb> <out.glb>
"""
import os
import sys

import bpy

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
if len(argv) != 3:
    raise SystemExit("expected: <character.glb> <mesh2motion.glb> <out.glb>")
char_glb, clip_glb, out_glb = (os.path.abspath(p) for p in argv)

FOOT_BONES = ("DEF-foot.L", "DEF-foot.R", "DEF-toe.L", "DEF-toe.R")

# Height of the lowest foot joint with the sole planted. Measured from the
# grounded Mixamo slide in the shipped character (toes sit at 0.10 m when the
# hips are at 0.25 m), so grounding a rotation-only clip to this constant puts
# a slide at ~0.11 m and a crouch idle at ~0.54 m instead of standing height.
CONTACT = 0.14


def norm(name):
    return "".join(ch for ch in name.lower() if ch.isalnum())


# ---- the game character ---------------------------------------------------
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=char_glb)
target = next(o for o in bpy.data.objects if o.type == "ARMATURE")
target.name = "GameRig"

# ---- the Mesh2Motion clips ------------------------------------------------
before = set(bpy.data.objects)
before_actions = set(bpy.data.actions)
bpy.ops.import_scene.gltf(filepath=clip_glb)
source = next(o for o in bpy.data.objects if o.type == "ARMATURE" and o not in before)
print("SOURCE", source.name, "actions", [a.name for a in bpy.data.actions])

# The animation file carries its own copy of the character; drop it.
for o in list(bpy.data.objects):
    if o.type == "MESH" and o not in before:
        bpy.data.objects.remove(o, do_unlink=True)

pairs = []
missing = []
for tb in target.data.bones:
    sb = next((b for b in source.data.bones if norm(b.name) == norm(tb.name)), None)
    if sb:
        pairs.append((sb.name, tb.name))
    else:
        missing.append(tb.name)
print("MAPPED", len(pairs), "MISSING", ",".join(missing[:6]))

# ---- rest measurements ----------------------------------------------------
scene = bpy.context.scene
scene.render.fps = 30
source.animation_data_clear()
bpy.context.view_layer.update()


def foot_bones(rig):
    wanted = {norm(n) for n in FOOT_BONES}
    return [pb for pb in rig.pose.bones if norm(pb.name) in wanted]


def foot_min_z(rig):
    zs = [(rig.matrix_world @ pb.head).z for pb in foot_bones(rig)]
    return min(zs) if zs else 0.0


rest_foot = foot_min_z(source)
hips_src = source.pose.bones.get("DEF-hips")
hips_dst = target.pose.bones.get("DEF-hips")
rest_hip = (target.matrix_world @ hips_dst.head).z if hips_dst else 0.0
print("REST foot", round(rest_foot, 3), "hip", round(rest_hip, 3),
      "foot bones", len(foot_bones(source)))

# ---- bake each clip -------------------------------------------------------
# Only the actions that came in with this export; re-running the merge must
# not pick up the clips it wrote into the character on the previous run.
clips = [a for a in bpy.data.actions if a not in before_actions and "_RT" in a.name]
if not clips:
    raise SystemExit("no *_RT actions in " + clip_glb)

for clip in clips:
    source.animation_data_create()
    try:
        source.animation_data.action = clip
        if hasattr(source.animation_data, "action_slot") and clip.slots:
            source.animation_data.action_slot = clip.slots[0]
    except Exception as err:  # Blender version differences
        print("SLOT", err)

    start, end = (int(round(v)) for v in clip.frame_range)
    # Imports of an already-merged file arrive as "Slide_RT.001"; the clip's
    # real name is everything before the numeric suffix.
    clip_name = clip.name.split(".")[0]
    # Free the name so the baked action can carry the exact clip name, and drop
    # the version this tool wrote last time (if any) so clips don't stack up.
    clip.name = clip_name + "_src"
    for stale in list(bpy.data.actions):
        if stale.name == clip_name:
            bpy.data.actions.remove(stale)
    print("CLIP", clip_name, start, end)

    # Pelvis height from foot contact: the lowest foot joint goes to the rest
    # height, and the hips follow it down. Standing frames therefore get a zero
    # offset, while crouch and slide frames drop the body onto the floor.
    lift = []
    for f in range(start, end + 1):
        scene.frame_set(f)
        lift.append(rest_hip + (CONTACT - foot_min_z(source)))
    print("  HIP HEIGHT", round(min(lift), 3), round(max(lift), 3))

    empty = bpy.data.objects.new("HipHeight", None)
    bpy.context.collection.objects.link(empty)
    for i, z in enumerate(lift):
        empty.location = (0.0, 0.0, z)
        empty.keyframe_insert("location", index=2, frame=start + i)

    bpy.ops.object.select_all(action="DESELECT")
    target.select_set(True)
    bpy.context.view_layer.objects.active = target
    bpy.ops.object.mode_set(mode="POSE")
    bpy.ops.pose.select_all(action="SELECT")

    for src_bone, dst_bone in pairs:
        pb = target.pose.bones[dst_bone]
        c = pb.constraints.new("COPY_TRANSFORMS")
        c.name = "m2m"
        c.target = source
        c.subtarget = src_bone
        c.target_space = "WORLD"
        c.owner_space = "WORLD"

    c = hips_dst.constraints.new("COPY_LOCATION")
    c.name = "m2mHipHeight"
    c.target = empty
    c.use_x = False
    c.use_y = False
    c.use_z = True
    c.target_space = "WORLD"
    c.owner_space = "WORLD"

    target.animation_data_create()
    action = bpy.data.actions.new(clip_name)
    action.use_fake_user = True
    target.animation_data.action = action
    try:
        slot = action.slots.new(id_type="OBJECT", name=target.name) if not action.slots else action.slots[0]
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
    bpy.data.objects.remove(empty, do_unlink=True)
    action.name = clip_name
    action.use_fake_user = True

    # Root travel/scale stay out; the pelvis keeps its height curve.
    for layer in action.layers:
        for strip in layer.strips:
            for bag in getattr(strip, "channelbags", []):
                for fc in list(bag.fcurves):
                    hips_loc = fc.data_path.startswith('pose.bones["DEF-hips"].location')
                    if fc.data_path.endswith(".scale") or (fc.data_path.endswith(".location") and not hips_loc):
                        bag.fcurves.remove(fc)
    print("  BAKED", action.name)

# ---- keep only the game character, then export ---------------------------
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
# Imported source actions would export as extra, unusable armature clips.
for a in list(bpy.data.actions):
    if a.name.endswith("_src"):
        bpy.data.actions.remove(a)

bpy.ops.object.select_all(action="SELECT")
bpy.ops.export_scene.gltf(
    filepath=out_glb,
    export_format="GLB",
    export_animations=True,
    export_animation_mode="ACTIONS",
)
print("MERGED", out_glb, "clips", len([a for a in bpy.data.actions if a.name.endswith("_RT")]))
