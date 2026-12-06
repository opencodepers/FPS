# Shatterstring — Babylon.js

A 3v3 shield-core arena. Break an enemy shield, take the Shards it pays out, and
spend them on a shot that ignores shields. Built around the character that ships
with Quaternius' **Universal Animation Library** (CC0).

The character, its 53-bone skeleton and all 46 clips are authored together, so
the library plays directly on its own rig and nothing is retargeted at runtime.
The character the game loads, `game-ready/character_rifle.glb`, adds one baked
clip, `Aim_Run_Loop`, for 47 in total. Mixamo clips are retargeted onto the same
skeleton offline (see [Mixamo clips](#mixamo-clips)), so either library plays on
the character.

## Run

```bash
npm start
# http://localhost:5173
```

No install step and no bundler: Babylon is vendored as a classic UMD script, so
the page also opens by double-clicking `index.html`. `file://` builds a Blob URL
from `assets/quaternius-mannequin.js`, which holds a base64 copy of
`game-ready/character_rifle.glb` (4.73 MB, byte-identical).

## Lobby

The lobby is the same Babylon scene, not a second renderer. While the player is in
the menu, `js/showcase.js` parks the operator on a small unlit set at the spawn
point: a dark floor, a violet platform ring, nine light bars and three orbiting
Shard splinters, plus a slow three-quarter camera drift so he never looks frozen.
He plays the existing `Idle_Loop`.

The set is eight unlit meshes, with no lights, shaders or render targets of its
own: it re-aims and tints the scene's existing sun and fill for the menu and puts
both back on deploy, so a match costs exactly what it did before. The only
per-frame work while the menu is up is the ring pulse and the camera drift. The arena, bots and weapon dummies are switched off
while it is up, so the menu costs less to draw than the arena it replaces.
Deploying restores exactly the meshes that were visible before, so a disabled
mesh stays disabled, and puts the original light intensities back.

The lobby chrome is plain HTML/CSS over the canvas: season and quests on the
left, the shield-core picker and its live stat block under them, the squad box
bottom-left, and the deploy card bottom-right. The interface uses two bundled
faces: Namaku by Khurasan for headings, buttons and big numbers (CC BY-ND 3.0;
attribution in `fonts/Namaku-LICENSE.txt`), and Outfit for body copy, HUD labels
and small print (SIL OFL 1.1; `fonts/Outfit-OFL.txt`). Both are embedded as data
URIs in `fonts/namaku.css` and `fonts/outfit.css` so they also load from
`file://`, with system fallbacks for missing glyphs.

## Files

| path | purpose |
| --- | --- |
| `index.html` | canvas, lobby, HUD, script wiring |
| `js/menu.js` | lobby pages, core picker, deploy, loading screen |
| `js/showcase.js` | lobby operator stage and hero camera |
| `js/main.js` | scene, lights, shadows, input, HUD wiring |
| `js/world.js` | blockout arena: floor, walls, stairs, tunnel, crates, colliders |
| `js/office.js` | the office building map: ten furnished rooms, destructible partitions, glass |
| `js/island.js` | the island map: beach terrain, resort building, Namaqualand scan trees and rocks |
| `js/destruction.js` | chipping, breakable props, physical debris, thrown-prop hits |
| `js/tracks.js` | terrain decals: gait-deep footprints, weapon-sized surface impacts, dirt spray, dust, blast scorch, slide trails, ripples |
| `js/quality.js` | low / balanced / ultra rendering profiles, post chain, AO, SSR, probe, dynamic resolution |
| `js/controller.js` | third-person capsule controller + spring-arm camera |
| `js/animations.js` | speed-driven blending of idle/walk/jog/sprint/jump/land |
| `js/footik.js` | per-foot ground probes, pelvis drop, 2-bone leg IK, foot leveling |
| `js/fx.js` | procedural muzzle flash, tracers, ricochets, surface sparks, dust, shells, dropped mags, ambient motes, grenade blasts, pixel dissolve |
| `js/juice.js` | floating damage numbers, damage-direction arc, hit vignette |
| `js/audio.js` | WebAudio bus: Kenney CC0 foley plus synthesised shots/blasts, distance falloff and stereo panning |
| `js/pickups.js` | dropped rifles, medkits and ammo crates: take with `E`, rifle swaps with the one in hand |
| `js/weapon.js` | four slots (rifle / pistol / knife / grenade), recoil + fov kick, shells, surface impacts, reload bar, grenade arc + blast, Shard shots on `Q`, weapon inspect on `I` |
| `js/shields.js` | shield-core and Shard rules, pure logic |
| `js/battle.js` | 3v3 bots, Shard economy runtime, battle HUD |
| `vendor/babylon.js` | vendored Babylon UMD core build |
| `vendor/babylon.glTF2FileLoader.js` | Babylon UMD glTF/GLB loader |
| `assets/quaternius-mannequin.js` | `character_rifle.glb` as base64, for `file://` |
| `assets/nama/` | CC0 Namaqualand photogrammetry scans: trees, boulders, cliffs, sand and rock maps, Goegap HDR |
| `assets/water/` | Babylon's water bump map (Apache-2.0), tiled as the island's ripple normals |
| `game-ready/character_rifle.glb` | what the game loads: character + skeleton + 47 clips, rifle baked onto `DEF-hand.R` |
| `game-ready/quaternius_mannequin.glb` | source character + skeleton + 46 clips, no rifle |
| `game-ready/pirate_rifle.glb` | stylized rifle source, baked into `character_rifle.glb` |
| `audio/` | 17 CC0 impact/footstep samples by Kenney, plus `LICENSE-kenney.txt` |
| `tools/stride.cjs` | measures a clip's authored ground speed from its keyframes |
| `tools/pack-character.mjs` | packs the source glTF into that GLB |
| `tools/anim-src/quaternius/` | CC0 source glTF, bin and license |
| `server.mjs` | dependency-free static server |

## Animation

Every clip in the free Standard release is available from the HUD's CLIP menu:
idle (plain, talking, torch), jog, sprint, walk, walk formal, crouch walk/idle,
jump start/loop/land, push, swim, roll, sit, pick up, punch, pistol
aim/idle/shoot/reload, sword attacks/idle, spell, dance, death, hits, interact.

Clips are in-place. `js/animations.js` blends by speed and scales playback by
the distance covered per stride (including the slope), and `js/footik.js` does
the final per-foot placement on the ground. `Jump_Start` plays as the takeoff
beat before the airborne loop. The power slide is `Slide_RT`, a Mesh2Motion
animation merged in by `tools/merge-m2m.py`: the merge gives it a real pelvis
track from foot contact, so the hips sit at 0.10 m with the sole on the floor
for the whole loop. `Crouch_Fwd_Loop` keeps the crouch legs through a
slide-jump takeoff; `Slide_Start_RT`, `Slide_Exit_RT`, `Crouch_Idle_RT` and
`Crouch_Walk_RT` ride along in the GLB for a phased slide and a crouch state.

### Mesh2Motion clips

[app.mesh2motion.org/retarget](https://app.mesh2motion.org/retarget/) retargets
its CC0 library onto this rig in the browser. Export as GLB, either Contents
option - both carry rotations only and leave the hips at standing height, so the
export has to go through the merge:

```bash
blender -b -P tools/merge-m2m.py -- game-ready/character_rifle.glb assets/mesh2motion/<export>.glb <out.glb>
```

It matches bones after stripping punctuation (`DEF-spine.001` on the game rig is
`DEF-spine001` in the export), bakes each `*_RT` action onto the rig, and writes
the pelvis height from the lowest foot joint (0.10 m contact, measured from the
grounded slide) instead of the missing source translation. Root travel and scale
are dropped; the controller owns movement.

### Mixamo clips

The skeleton is Rigify-style (`DEF-*`), so a Mixamo clip needs one offline pass:

1. `tools/prep-mixamo.py` strips the character down to a plain bind-pose mesh
   and writes the FBX to upload to Mixamo's Auto-Rigger.
2. Download the animated FBX and run the retargeter:

   ```bash
   blender -b -P tools/retarget-mixamo.py -- <clip.fbx> game-ready/character_rifle.glb <out.glb> <ClipName>
   ```

   It maps every `mixamorig:*` bone (three-bone fingers included), bakes the
   pose onto `DEF-*` in world space with Copy Transforms, and appends the action
   to the rig.
3. Root motion and scale are dropped because the controller owns travel, but the
   **pelvis translation is kept** - that is the pose height. Clips that lower the
   body (slides, crouches, rolls) stay grounded; stripping it puts their leg
   rotations back at standing hip height, which reads as a floating knee-lift.

The walk clip's stance phase covers 1.05 m/s of ground, measured with
`node tools/stride.cjs`, so it plays at ~1.9x while the controller walks at
2.0 m/s: the feet stay in step with the floor instead of skating. Holding S
plays the locomotion clips backwards (negative speed ratio), so backing up
steps backwards instead of moon-walking forwards.

## Graphics

The look is one pipeline with three profiles (`js/quality.js`), not a fixed pile
of effects. `?quality=low|balanced|ultra` picks one, **G** cycles them in game,
and without either the game guesses from the device (weak laptop or mobile →
low, everything else → balanced).

| | low | balanced | ultra |
| --- | --- | --- | --- |
| resolution | 0.77x | 1x | 1.18x |
| baked fill (probe → PBR) | — | 0.32 | 0.5 |
| SSAO | — | 12 samples @ 0.5 | 24 @ 0.75 |
| screen-space reflections | — | — | on |
| bloom / grain / grade | subtle / — / — | on / 0.045 / violet-warm | on / 0.06 / violet-warm |
| depth of field | — | aiming only | aiming only |
| shadows | low filter | PCF | high filter |

What each profile buys: PBR materials everywhere, an ACES tone-mapped HDR
chain, a violet-shadow / warm-highlight colour grade, bloom that makes the
muzzle flash and tracers read as light, film grain, subtle chromatic aberration
and vignette, plus `SSAO2` for contact shadows in the creases of the furniture
and behind desks. On ultra, `SSRRenderingPipeline` adds polished-floor and
glass reflections (WebGL2 only, feature-detected).

Instead of expensive real-time GI, the map bakes a `ReflectionProbe` once on
load and feeds it to every PBR material as their environment: that is the
bounce fill, the ambient tint and the reflected colour, paid for once. Shadows,
deferring to the same principle, are a static shadow map plus PCF filtering —
nothing in the map moves.

Performance is defended in two ways. Dynamic resolution moves the internal
scale between the profile's floor and ceiling as frames are gained or lost, and
if the game sits under 34 fps for three seconds it sheds the heaviest thing
first (SSR → SSAO → grain/chromatic aberration → the low profile). `window.__quality.state()`
reports the profile, the current resolution scale, the measured fps and how many
effects have been shed.

The Namaqualand test map (`demo.html`) runs the same profiles with `env: false`,
so the Goegap HDR sky that lights its scans is left alone; it takes the camera
effects and the resolution ladder, and **G** cycles it there too.

Deliberately not switched on: real-time ray tracing, motion blur, volumetric
light shafts, wet surfaces, water, wind and terrain displacement. Each needs
assets or a full-scene pass this build has no source for, and the brief was
quality without a frame-rate cliff.

## Map: the office

The default map is an indoor office building (`js/office.js`), the same 46 m
footprint as the blockout arena: a central corridor with five rooms either side
(server room, records, cubicle floor, break room, stock, conference, mailroom,
reception, archive). `?map=arena` brings the blockout test arena back, and
`?map=island` (or the PLAY · ISLAND RESORT link in the lobby) is the outdoor
map described below.

Everything in it is destroyable. Partitions are separate panels, furniture is
made of a few boxes merged into one mesh, and all of it is registered with
`js/destruction.js`: a rifle round chips it, four rounds open a hole, glass goes
in one, a grenade wrecks the room in a six-metre radius. Breaking a prop removes
its collider from `arena.colliders` — the same array the controller, the bots
and the grenades read — so a smashed panel is a doorway and not an invisible
wall. What is left behind is physical debris: pieces fall, bounce, settle and
stay on the floor (170 at most, oldest recycled). Chairs, lamps, monitors and
cartons are light props: they rock when a shot passes them or a blast goes off
nearby, and a thrown prop counts as a weapon, damaging whatever it lands on.

Nothing floats: a light prop is scanned a few times a second for the surface
under it, so taking or breaking the carton under a stack drops the one above
onto what is left — the floor, a desk or the next carton — with gravity, a
small bounce of dust and its collider travelling with it. A prop that is being
carried or thrown belongs to `js/grab.js` and is skipped until it lands, and a
released prop settles on the floor instead of hovering where it was picked up.

`?map=arena` gets the same treatment: the crates, the low cover, the tunnel
shell and the two ledges are destructible, and the stacked crates obey the same
support rule, so taking the bottom crate drops the one on top. Nothing in that
map's geometry changed — the controller test still measures the same 52
colliders.

Open the console and `window.__destruction.state()` reports props, broken props,
debris and how many light props are registered.

## Map: the island

The island (`js/island.js`, `?map=island`) is the outdoor map: 80 m of playable
ground, twice the arena across, on a sand island about 116 m wide. Open grass, a
beach that falls away into the water, and a two-storey resort at the north end
with an open colonnade, a bar, a balcony and a roof deck you can reach by its
stairs.

Its shape is one height function, not a heightmap: flat to 38 m from the centre,
then a smooth beach down to the waterline at about 50 m. The walking surface
(`slopes`), the foot IK and both ground meshes all read that same function, so
there is no invisible step between what you see and what you stand on. The water
is scenery: an invisible ring at the waterline stops the player, and the bots
walk the flat 80 m inside it.

The sea is a lit PBR surface, not a blue plane. The shallows are almost clear:
a radial colour and transparency gradient keeps the water at a third opacity
where it meets the beach, so the sand, the seabed and the caustics read straight
through it, then saturates to turquoise, teal and deep blue-green as it drops
off. A tiled ripple normal map scrolls underneath, so the reflection probe's
sky shows at grazing angles and the sun breaks into sparkle; clear coat keeps
the horizon bright and the seabed runs on under the water so there is no hole
into the void.

Caustics are generated once as a tileable net of thin veins and added on top of
the sand, shimmering on a slow Lissajous path. Two drifting bands of procedural
foam are cut off exactly at the waterline by the rising beach. The invisible
boundary sits a few metres out, so the player can wade knee-deep: steps in the
water answer with a ring and white water instead of a footprint, landings throw
a bigger splash, and a round that lands below the surface splashes instead of
digging a divot. A grenade that goes off over the shallows throws a big splash
instead of leaving scorch on the sand.

Nothing on this map is low-poly filler. The trees, the boulders and the cliff
backdrop are the same CC0 Namaqualand photogrammetry scans the demo map uses
(`assets/nama`), streamed in after the map is already playable; their trunk and
rock colliders are appended to the shared list, which the controller and bots
read live. Trees and bushes are the only scans that are not frozen: each one has
its own wind phase and spring, so the trees flex at the trunk, a bush leans away
from a passing body, and an explosion throws the nearby foliage out and lets it
spring back. The building is designed in the same box-and-PBR language as the
office (concrete, timber deck, metal rails, glass), with window bands, a
colonnade, balcony balustrades, roof vents, a water tank and sandbag cover.

It breaks like the other maps: wall panels, window glass, the bar, tables,
chairs, planters, crates, barrels and sandbags are all registered with
`js/destruction.js`, so a smashed panel is an opening and a thrown barrel hurts.

## Movement

Movement is responsive first and cinematic second, and every rule applies to the
player and the bots equally.

- **Sprint anticipation:** Shift builds lean and widens the FOV ahead of the
  speed, so the run starts with a push instead of a ramp; releasing it eases
  back down.
- **Slide:** Shift + Ctrl drops into a power slide (rebindable in SETTINGS). The heading is
  committed, a 14% kick keeps the sprint's momentum, friction takes it away and
  a jump out of the slide carries that momentum into the air. The body drops and
  leans back; the camera lowers and pulls out a little.
- **Mantle:** jumping into a ledge between knee and chest height pulls the body
  up onto it, as long as there is room to stand. Walking into a wall still just
  stops you, so the stairs and step tests behave exactly as before.
- **Camera:** a stride bob (vertical plus lateral sway) scaled by speed and
  mostly removed while aiming, a landing dip proportional to fall speed, and the
  existing spring arm, shoulder swap and collision pull-in. The camera never
  touches the body's position.

## Terrain reactions

The ground keeps evidence of what happened on it (`js/tracks.js`). All of it is
a pooled quad with a generated alpha texture and a lifetime, so nothing is
allocated during a fight and old marks recycle instead of piling up forever.

- **Footprints** in sand and dirt: one probe per stride decides the surface and
  the print is dropped under the foot. The left and right boot print on their own
  lines (with a slight toe-out and a little jitter in angle, spacing and size),
  and the gait sets the depth: a walk leaves a small, faint print that fades in
  about nine seconds, a sprint presses a larger, darker one that lasts over
  fifteen. Both use two sole masks so the tread never repeats exactly.
- **Bullet impacts:** the weapon sets the size (a pistol digs wider than a rifle,
  a blade only scratches) and the surface sets the mark: sand and dirt take a
  crater with dirt thrown along the round's path, wood splinters along it, metal
  chips and concrete scars and cracks. A small dust cloud blooms over the hit and
  hangs for a couple of seconds, and `impactBurst` still throws the surface's own
  sparks on top.
- **Blast marks:** a grenade casts down from its own position, leaves a scorch
  and a wide crater on whatever is under it, then the normal destruction pass
  wrecks the props in the radius.
- **Slide trails:** a slide ploughs paired scuff marks along the ground while the
  body is low.
- **Landing impacts:** a hard landing on sand leaves a divot, on top of the dust.
- **Reactive grass:** the island's 260 grass tufts are instanced. Each has its
  own wind phase, rate and amplitude, so the field never sways as one sheet; a
  body inside 2.4 m parts the clump away from it and drags it along with a
  sprint, and every blade springs back at its own stiffness when it leaves.
- **Breakable street furniture:** the island's fences, signs and bins are merged
  destructible props, so shooting one knocks it apart into the usual debris.

Not in this pass: rain, puddles, snow compression, mud and permanent ground
deformation. Those need a deformable surface (or a shader) the current flat
terrain contract does not have, and none of the three maps has a snow or mud
surface to show them on yet.

## Arena test

The scene is a third-person shooter test arena rather than a viewer: the mouse
aims the camera and the character always faces where the camera looks, so A/D
strafe and S backs up without turning the body. Everything is built from box
colliders so the movement can be measured.

- **Controls:** W/S forward and back, A/D strafe (camera-relative), Shift
  sprint, Shift + Ctrl slide, Space jump, T reset, R carry/throw, mouse look (click to capture, Esc to
  release), hold right mouse to aim, V swaps the aiming shoulder, U cycles the
  camera, 1-4 pick rifle/pistol/knife/grenade, E drags a downed body or takes
  the nearest medkit, ammo crate or dropped rifle (taking one leaves yours on
  the floor), M mutes audio.
- **Hit reactions:** every fighter (player and bots) shares the same three
  stages. A hit costs balance (stumble: slower legs, body roll, camera shake),
  a heavy hit drops a knee for about a second, and a blast knocks the body off
  its feet, launches it, then it stands back up. Deaths keep their momentum,
  bounce off walls, lie on the floor and burst into pixels; the rifle is
  dropped where the body fell.
- **Aim:** holding right mouse eases the spring arm in from 4.3 m to 1.75 m
  over the right shoulder, raises the pivot to the head and narrows the field
  of view from 0.8 to 0.62 rad. Releasing it eases back out; the same rates
  are used both ways, so the switch is one smooth move.
- **Rifle:** `placeGun` in `js/main.js` puts the rifle at the right hand's
  world position but keeps it level with the body and pointing where the body
  points, so the grip does not twist with the wrist. The character stands in
  the pack's pistol-aim stance (`Pistol_Aim_Neutral`).
- **Feel numbers:** walk 2.0 m/s, sprint 7.4 m/s (jog blends in through
  acceleration), gravity 22 m/s²,
  jump ≈ 1.3 m, auto step-up 0.45 m, acceleration 30 m/s², ground friction
  26 m/s².
- **Course:** open sprint lane from spawn, two stair flights (17 rises) to a
  3.02 m tower and catwalk, 2 m wide tunnel with a low ceiling, crate stacks,
  low cover, a 2.4 m jump gap between two 1.2 m ledges, a 3-step staging
  area near spawn, a 6 m ramp to a 1.2 m landing on the west side, and a low
  sloped rock in the north open area.
- **Stairs:** 7 in rise / 11 in tread (0.178 / 0.279 m, so 2R + T = 0.635 m =
  25 in), uniform bottom to top: eight rises, a 1.2 m landing, nine more rises,
  with handrails, posts, a baluster per nosing and nosing strips. The
  controller follows the tread under the capsule centre, so 0.28 m treads work
  at walk and sprint speeds, walls and crates still block, and step changes are
  eased visually over ~0.1 s instead of popping.
- **Foot IK:** `js/footik.js` runs after the animation and before drawing.
  It casts a short downward ray under each heel and ball and plants each foot
  on the surface beneath it with a 2-bone hip/knee/ankle solve, so standing
  with one foot on a step or ledge and the other on the floor is a real
  stance. When a planted leg cannot reach its surface the pelvis sinks (up to
  0.45 m) and the foot stays there; only a foot beyond that reach (for example
  one over a 3 m drop) is slid back onto the platform at its height. Feet are
  rotated onto the surface normal, including the ramp and rock planes. The
  swing foot keeps the clip while moving, so walking does not turn into
  dragging.
- **Edges:** the controller samples a four-point stance footprint. The centre
  may pass an edge while a foot is still on it, but only when the drop below
  the centre is within the 0.45 m leg reach (a step straddle). On a tall ledge
  or the side of the ramp the support is withdrawn and the body falls, so it
  never hovers on one leg with the other dangling in the air. Leaving a ledge
  never shoves the capsule sideways.
- **Camera:** spring arm 4.3 m, orbits with the mouse and pulls in when a wall,
  ceiling, the ramp or the rock blocks the line to the character; the arm never
  passes through a sloped surface, top or side. **U** cycles three camera
  modes — chase (behind), front (facing the character) and side — and the mode
  yaw is eased at 9 Hz so the view swings around the body instead of cutting.
  The HUD shows the active mode next to `CAM`.

`node tools/test-controller.cjs` runs the headless checks: walk/sprint/jump,
wall collision, stair geometry, climbing and descending, climb/lean, slow
timesteps, step blocks, camera, camera-locked facing and strafing, and foot IK
on the floor, a tread and airborne feet.

### Foot IK limits

The solver plants the support foot and, while standing, the other foot too, so
a step straddle is held rather than skipped. The pelvis drop is capped at
0.45 m (a deep lunge), which keeps the stretch believable without letting the
body sink through the floor; a foot further down than that is placed back on
the platform. It follows planar surfaces — flat box tops and the ramp/rock
planes — and tips each sole onto the surface normal; curved or multi-faceted
tops are not supported. It corrects position and foot angle, not full sole
warping. The pack has no
lateral strafe clips, so A/D plays the forward locomotion clips while the body
keeps the camera heading; dedicated strafe animations would remove the
sidestep skating. Mocap contact events, additive breathing, aim/look-at offsets
and motion matching are not part of this locomotion test scene.

## Shield cores and Shards

`js/shields.js` holds the rules (no Babylon, no DOM); `js/battle.js` runs the 3v3
skirmish on top of them. Break an enemy shield and you earn Shards; a Shard buys
one shot from a weapon that ignores shields entirely (`Q`).

| core | shield | rebuild | Shards per break | Shard damage | movement |
| --- | --- | --- | --- | --- | --- |
| FRACTURE | 34 | 0.9 s delay, then 26/s | 3 | 27 | +6% |
| AEGIS | 70 | 3.0 s delay, then 15/s | 2 | 45 | — |
| BASTION | 150 | 5.5 s delay, then 9/s | 1 | 81 | −16% |
| SIPHON | 74 | none: leeches 40% of shield damage dealt | 1 at half shield, 1 at break | 56 | — |

Shards are paid only for direct enemy weapon damage of at least 4, at most once
per 2 s per victim, so traps, splash and chip damage cannot be farmed. A bypass
shot never touches the shield, so it never breaks it and never pays Shards —
which is what makes the shield you pick a tempo choice rather than a stat.

A break opens a **2.4 s exposed window**: follow-up health damage is amplified
by 25%, and a Shard shot into an exposed target is amplified by 35%. The HUD
counts the window down in the shield-state label. Breaks inside a **5 s chain**
pay bonus Shards — +1 for the second and +2 from the third — with a `XN` chip in
the HUD, so switching targets during a push is rewarded instead of farming one
shield. Siphon's half-shield payment does not count as a chain break.

Bots are plain silhouettes with a faceted, body-hugging shield shell (bright
while the shield holds, a faint outline when broken) and a crystal that appears
when they are holding a Shard. The player gets the same crystal halo, and the
HUD tracks shield, health, Shards, core, chain, exposure and round score.

`node tools/test-shards.cjs` covers the cores, the break economy, the anti-farm
guard, bypass shots, the exposed window, break chains and Siphon's leech (44 checks).

The match is local: two bot squads plus the player. There is no netcode — a
static `file://` build has no server to authorise it.

Hits use damage zones: above the shoulders is a headshot (×1.6), below the knee
a glancing hit (×0.8); the rest of the body is the baseline round.

## Career

`js/progress.js` is the career: XP and levels, per-weapon mastery, one daily
objective, achievements and titles. It is plain logic plus a storage shim — no
Babylon and no DOM — so the same rules run in the game and in the tests.

| what | points | notes |
| --- | --- | --- |
| body kill | 40 XP | 55 for a headshot kill |
| hit | 2 XP | counts toward mastery accuracy |
| series won / lost | 120 / 45 XP | recorded when a series ends |
| daily objective | 150 XP | one per UTC day, picked from the date |
| achievement | 80 XP | seven of them, each paid once |

A level needs `150 + 70 × (level − 1)` XP. Titles follow the level: ROOKIE,
SLINGER (3), BREAKER (5), SHATTERER (8), MYTHIC (12). The HUD shows level and
title, progress to the next level, and the daily's progress; a level-up or an
achievement pops the toast. Everything is saved to `localStorage` under
`shatter.progress.v1`, so it survives a reload and works over `file://`.

The daily rotates between 20 rifle kills, 6 headshots, a series win, 12 pistol
hits and 30 broken shields. Mastery tracks kills, headshots, shots and hits per
weapon (rifle, pistol, knife, grenade, shard) and is what the WEAPON MASTER
achievement reads.

`node tools/test-progress.cjs` covers the XP curve, level-ups and titles,
mastery, the daily, achievements, persistence and reset (34 checks).

Press **H** in the lobby (or **CAREER** in the pause menu) for the career hub;
**O** opens its SETTINGS tab directly. Settings are saved per device under
`shatter.settings.v1` and apply immediately: graphics preset (AUTO/LOW/
BALANCED/ULTRA/RTX), horizontal FOV, sharpening, a colourblind correction
(protanopia/deuteranopia/tritanopia daltonization), motion blur, sun shafts,
heat haze, master/effects/music
volume, mute, mouse sensitivity, invert look, HUD opacity and rebindable keys.
The hub reads the lobby brand tokens from `css/menu.css` (palette, Namaku
display and Outfit body type, cut corners), so menu, hub, settings and match
overlays share one identity; the panel is plain HTML/CSS with no framework.

SETTINGS is split into VIDEO / COMBAT / CROSSHAIR / HUD / AUDIO / CONTROLS.
COMBAT owns the hit confirmations (normal, headshot, shield and elimination
markers, each with size, rotation, duration, opacity and colour), the damage
numbers (size, lifetime, float/pop/minimal animation, per-kind colours,
individual or combined grouping and a burst total), the enemy health readout,
the incoming-damage arc, the shield-break flash, the low-health warning, the
multi-kill announcements, the kill feed and the elimination banner text. Every
setting changes presentation only: damage maths and hit registration never read
it. `js/combat.js` draws the markers and notifications, `js/juice.js` owns the
damage numbers and the directional arc.

CROSSHAIR is a live editor: shape (cross / dot / ring / burst), dot size, bar
length and thickness, centre gap, outline, colour, opacity, dynamic spread and a
separate ADS scale and tint, previewed in the panel. `js/crosshair.js` builds
the reticle from those values; the weapon still writes `--bloom` each frame, so
spread keeps following the gun. Both modules read `window.__settings` at call
time, and every cosmetic value is also pushed to the document as a CSS variable.

`node tools/test-combat.cjs` covers marker precedence, the crosshair painting
and the settings the two modules depend on (26 checks).

`js/keybinds.js` owns the input map (`shatter.keys.v1`). Defaults are WASD,
Shift, Space, Ctrl, F, Q, G, X, B, E, Tab, U, V, T, M and P, plus **1-4** for the
weapon slots and **left / right mouse** for fire and aim. SETTINGS lists every
action by group and captures a new input on click — a key **or a mouse button**
(`Mouse0`–`Mouse4`, shown as LMB / MMB / RMB / MOUSE 4 / MOUSE 5). Assigning an
input another action holds displaces it, Escape cancels, and the game ignores
input while a bind is being captured. The weapon-slot chips in the HUD show the
bound keys, and the handler refuses to fire while the lobby is up. Every change
is undoable for a minute with **Ctrl+Z** (or the UNDO button), and RESET KEYS TO
DEFAULTS restores the original map; the reset itself can be undone as well.

### Gamepad

`js/gamepad.js` polls the first connected pad once a frame using the standard
mapping, with stick and trigger deadzones and edge detection for one-shot
actions. Sticks move and aim, **RT** fires, **LT** aims down sights, **A** jumps,
**B** slides, **X** uses the ability, **Y** cycles grenade payloads, **LB**
spends a Shard, **RB** finishes a downed target, **L3** sprints, **R3**
interacts, **BACK** opens live stats and the **D-pad** picks slots 1–4. Rumble is
sent where the browser exposes a vibration actuator. It works at the same time
as mouse and keyboard: whichever input moves last wins that frame.

SETTINGS tunes the pad live: **stick sensitivity**, **stick deadzone**
(0.05–0.40) and **trigger threshold** (0.10–0.80), plus a status line that reads
CONNECTED / NO GAMEPAD DETECTED and a controller diagram that lights each button
and stick as it is held. The diagram reads a *snapshot*, which never advances the
edge state, so it cannot swallow a press the match is waiting for. Mouse aim has its own **sensitivity** and a
separate **ADS sensitivity** multiplier, so aiming down sights can be slower
than hip fire without changing the base. A connect or unplug mid-match flashes
GAMEPAD CONNECTED / GAMEPAD DISCONNECTED in the HUD for a couple of seconds.

`js/audio.js` routes every sound through the effects bus and adds a quiet,
procedural music pad on its own bus, with both under the master gain and
compressor. The saved mix is applied on the first user gesture, since browsers
do not create an audio context before one.

Press **H** again for the rest of the hub:
CAREER stats and achievements, the twenty-tier SEASON pass with claimable
rewards and prestige, the ARMOURY (operators, weapon skins, collections and the
primary weapon), and the mode picker.

## Modes

`js/modes.js` holds the rules; the match reads one session at build time, so a
mode is picked in the hub and applies on the next deploy.

| mode | rule |
| --- | --- |
| TEAM DEATHMATCH | first squad to 10, best of three |
| FREE FOR ALL | first to 15, everyone hostile |
| GUN GAME | a kill upgrades pistol → rifle → shotgun → DMR → knife |
| RANKED | TDM with a rating, `±40` a series, ranks BRONZE–SHATTERED |
| LOW GRAVITY | faster feet, rotating modifier slot |
| TRAINING | instant respawns, no score |
| BATTLE ROYALE | no respawns, closing ring, first to clear five bots |
| CAPTURE THE FLAG | take the enemy flag from its base and carry it home, three captures |
| EXTRACTION | hold the case for thirty seconds to bank it, two banks |

Flags and the extraction case are real props spawned by the match; bots fight
over the space but do not carry objectives yet.

## Operators, skins and gadgets

`js/operators.js` defines six operators with movement/shield/reload/damage
modifiers and a two-colour skin library per slot. Three matching skins complete
a set and add a bonus, and all of it feeds `window.__loadout.mods()`.

`js/gadgets.js` is the gadget layer: four grenade payloads (frag, flash, EMP,
smoke), three ability definitions, suppression with decay, revive and finisher
range rules, and blind timers. **G** cycles the grenade payload in game; frags
crater and wreck the room while flash stumbles bots and EMP drains shields
(`battle.gadgetBlast`). Near misses raise suppression.

`js/ai-roles.js` gives bots personalities — rusher, flanker, anchor, support —
with cover scoring, flank points, reposition triggers and aim spread. Battle
uses the role for fire cadence and accuracy.

`docs/WEAPON-SPEC.md` is the weapon art pipeline: benchmark rifle, shared
material library, design rules and the quality checklist. `js/weapon-style.js`
is its executable half (four variants, skins, materials).

`node tools/test-meta.cjs` covers modes, the pass, loadout, gadgets and AI roles
(70 checks).

## Match feel

- **Round intro**: a card names the mode, core and round, then fades.
- **Killcam**: on death the camera takes the killer's eye for 1.8 s, then orbits
the nearest living teammate (spectator) until redeploy.
- **Downed and revive**: a death puts you down for ten seconds instead of
outright; a teammate within 3.2 m revives you at 45 HP after 2.2 s, otherwise
you redeploy. The revive prompt shows progress or the redeploy countdown.
- **Finisher** (**V**): a wounded enemy (under 30% HP) within 2.8 m takes a
Shatter Drop — slow motion, shard burst, credited elimination.
- **Abilities** (**X**): DASH (`boostPlayer`), BARRIER (55% damage soak while
up) and PULSE (marks every enemy for four seconds). Cooldowns live in
`js/gadgets.js` and are ticked by the weapon.
- **Live stats** (**TAB**): eliminations, deaths, accuracy, streak, level, rating
and mode.
- **Series end**: a victory/defeat screen with the score line, elims/deaths/
accuracy/best streak, and REMATCH / BACK TO LOBBY.
- Haptics fire on eliminations and deaths where the browser supports it.

## Atmosphere

BALANCED and ULTRA add camera motion blur. ULTRA also adds a heat-haze pass
(horizontal refraction strongest at the horizon) and screen-space sun shafts
(12 taps back toward the sun, bright pixels only). Sand wets when water is
thrown over it (`island.wet`), dropping roughness from 0.97 to 0.42 and
darkening the albedo, then dries over several seconds.

## Multiplayer

Open the game with a room name and the same room on a second machine — up to
eight operators, split across the two teams by arrival order:

```
https://opencodepers.github.io/shatterstring/?mp=main               # yourself
https://opencodepers.github.io/shatterstring/?mp=main&name=BRAVO    # anyone else
```

There is no game server. Multiplayer runs on **Supabase Realtime**: a room is a
channel, presence says who is in which room (that is the lobby's server list, so
a full room simply stops being offered), broadcast carries each player's
position, facing, shield and health at 15 Hz, and hits ride the same channel.
PLAY joins the room selected in the list and bots fill the seats no human takes.
Without a room (and always over `file://`) nothing connects: the game is the
single-player aim range with bots, exactly as before. `js/config.js` holds the
project URL and the anon key; the anon key is public by design, the service_role
key must never appear in this repo.

Remote players are real operators, not placeholders: `js/net.js` loads the same
character GLB once as an asset container and clones it per player (shared
materials and textures), playing `Idle_Loop` while still and `Aim_Run_Loop`
while moving, with a team-coloured ring at the feet and a nameplate.

Nothing is adjudicated by a server: both ends run the same `js/shields.js` rules
and the victim applies the damage it is sent, which keeps the whole thing inside
Supabase's free tier but trusts the clients.

Hosting is static, so GitHub Pages is enough: `.github/workflows/pages.yml`
publishes the repo root on every push to `main` (`.nojekyll` keeps the asset
folders intact). `node server.mjs` is still there for local work and serves the
same files, but multiplayer does not use it.

## Carry and fling

Anything in the arena can be picked up: look at it, hold **R** to carry it in
front of the camera, release **R** to throw it. There is no physics engine behind
this — one kinematic body at a time, gravity and a little bounce after release,
and the collider entry for that mesh travels with it (`js/grab.js`), so nothing is
left floating in the air as an invisible wall. Player reset moved from R to **T**.

## Systems

Beyond the individual features, the game now has the systems that hold a match
together. All of it is local-first and works over `file://`; the multiplayer
caveats are listed at the end.

### Match flow

`js/matchflow.js` owns the shape of a match: an eight-second warmup where the
range is open and the score is not, a 3-2-1 deployment count, live play, a beat
between rounds, and the series card. `js/battle.js` asks `flow.canStart()` before
it spawns a round, so the warmup is a real phase rather than a timer with a
label. The lobby's MODES tab also picks a **spawn zone** (FORWARD / CENTER /
REAR), which rotates the pair you start on. The old round intro, killcam,
spectator orbit, revive, finisher and REMATCH card are unchanged and now sit on
top of the flow.

### Weapon identity

`js/handling.js` gives every weapon a distinct identity instead of a damage
number: cadence, a per-shot **recoil pattern** that wraps and resets after a
pause, tactical and empty reload times, sprint-to-fire, aim time, swap time,
firing mode, spread, mobility, velocity, sound profile and mastery challenges.
The rifle climbs left then right; the SMG is fast and loose; the shotgun's seven
pellets and pump cycle make a miss expensive; the DMR pays for its one clean
shot. `Y` is a manual reload: reloading before the magazine is dry is shorter
and keeps the chambered round. Firing out of a sprint is refused with a
SPRINTING — SETTLE tell instead of silently doing nothing.

`js/attachments.js` adds five attachment slots (optic, muzzle, magazine, grip,
stock), compatibility per weapon, and three saved loadouts. Attachments move handling only — recoil, spread, aim, reload, magazine and mobility — never damage
or hit registration. The LOADOUT tab previews the rig against the stock weapon,
so an attachment's trade-off is visible before a match.

### Ranked

`js/competitive.js` is the ladder: Elo with placement matches (five, K=44, then
K=28), divisions inside each tier, soft seasonal resets, win streaks, a 40-result
history, personal form and a local leaderboard. RANKED series feed it through
`battle.js`; the RANKED tab shows rating, peak, division progress, form and the
last eight series. `window.rankFor` from `js/modes.js` still exists for older
callers.

### Social

`js/social.js` holds friends, recent players, parties, invites, profiles and
reports. Everything is stored on this device; a party code is the same string
the multiplayer room uses, so a code is enough to put people together once they
join that room. Reports are a local moderation log, not a server queue.

### Weekly challenges and prestige

`js/challenges.js` reads the career's totals and never edits them. Three weekly
objectives rotate deterministically from the ISO week, progress is a difference
against the week's starting totals (so nothing double-counts), and claims pay
XP once. Eight career milestones and a prestige star every ten levels sit on the
same panel.

### Acoustic space

`js/audio-space.js` decides what a surface sounds like, whether the listener is
in a room or outdoors, how much a wall takes out of a blast, and whether a round
passed close enough to whiz. `js/audio.js` routes it: a parallel feedback-delay
send gives the effects bus a room tail (tight indoors, long and quiet on the
island), weapon reloads have their own magazine/bolt sounds, and explosions are
low-passed and quietened by their occluders.

### Bots

Bots keep their four personalities and add a retreat rule (a hurt non-rusher
breaks contact), difficulty that scales gently with career level (TRAINING stays
deliberately forgiving), and lobbed grenades in the 7–18 m band with a
GRENADE INCOMING tell and a visible fuse before the blast.

### Interface

A minimap (`js/minimap.js`) draws the squad, enemies and the player's facing on
a 2D canvas; it is a HUD setting. SETTINGS also saves three named profiles, and
the HUD tab has the MINIMAP toggle. The live stats sheet, kill feed, damage
numbers, hitmarkers and crosshair editor are unchanged.

### What is deliberately not here

Server-authoritative combat, lag compensation, matchmaking, anti-cheat and
voice chat need a game server; this build publishes as static files on GitHub
Pages and runs multiplayer on Supabase Realtime with client-adjudicated damage.
Character customisation (operators beyond the existing loadout, outfits, emotes,
victory poses) was excluded from this pass. Weapon inspect animations and a
scoped reticle overlay are not implemented; swap time, ADS time and sprint-to-
fire are modelled in `js/handling.js` but the baked rifle has no inspect clip.

## Credits

Character and animations: Quaternius — Universal Animation Library
(quaternius.com), CC0 1.0. See `game-ready/CREDITS.txt`.

