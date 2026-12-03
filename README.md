# Shatter Sling — Babylon.js

A 3v3 shield-core arena. Break an enemy shield, take the Shards it pays out, and
spend them on a shot that ignores shields. Built around the character that ships
with Quaternius' **Universal Animation Library** (CC0).

The character, its 53-bone skeleton and all 46 clips are authored together, so
nothing is retargeted: the glTF animations play directly on their own rig. The
character the game loads, `game-ready/character_rifle.glb`, adds one baked clip,
`Aim_Run_Loop`, for 47 in total.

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
bottom-left, and the deploy card bottom-right. Headings use Barlow Condensed and
body copy uses Nunito, both loaded from Google Fonts with system fallbacks, so an
offline build falls back to Arial Narrow and the system UI font.

## Files

| path | purpose |
| --- | --- |
| `index.html` | canvas, lobby, HUD, script wiring |
| `js/menu.js` | lobby pages, core picker, deploy, loading screen |
| `js/showcase.js` | lobby operator stage and hero camera |
| `js/main.js` | scene, lights, shadows, input, HUD wiring |
| `js/world.js` | blockout arena: floor, walls, stairs, tunnel, crates, colliders |
| `js/office.js` | the office building map: ten furnished rooms, destructible partitions, glass |
| `js/destruction.js` | chipping, breakable props, physical debris, thrown-prop hits |
| `js/quality.js` | low / balanced / ultra rendering profiles, post chain, AO, SSR, probe, dynamic resolution |
| `js/controller.js` | third-person capsule controller + spring-arm camera |
| `js/animations.js` | speed-driven blending of idle/walk/jog/sprint/jump/land |
| `js/footik.js` | per-foot ground probes, pelvis drop, 2-bone leg IK, foot leveling |
| `js/fx.js` | procedural muzzle flash, tracers, ricochets, surface sparks, dust, shells, dropped mags, ambient motes, grenade blasts, pixel dissolve |
| `js/juice.js` | floating damage numbers, damage-direction arc, hit vignette |
| `js/audio.js` | WebAudio bus: Kenney CC0 foley plus synthesised shots/blasts, distance falloff and stereo panning |
| `js/pickups.js` | dropped rifles, medkits and ammo crates: take with `E`, rifle swaps with the one in hand |
| `js/weapon.js` | four slots (rifle / pistol / knife / grenade), recoil + fov kick, shells, surface impacts, reload bar, grenade arc + blast, Shard shots on `Q` |
| `js/shields.js` | shield-core and Shard rules, pure logic |
| `js/battle.js` | 3v3 bots, Shard economy runtime, battle HUD |
| `vendor/babylon.js` | vendored Babylon UMD core build |
| `vendor/babylon.glTF2FileLoader.js` | Babylon UMD glTF/GLB loader |
| `assets/quaternius-mannequin.js` | `character_rifle.glb` as base64, for `file://` |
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

Clips are in-place and not retargeted. `js/animations.js` blends by speed and
scales playback by the distance covered per stride (including the slope), and
`js/footik.js` does the final per-foot placement on the ground.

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
reception, archive). `?map=arena` brings the blockout test arena back.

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

## Arena test

The scene is a third-person shooter test arena rather than a viewer: the mouse
aims the camera and the character always faces where the camera looks, so A/D
strafe and S backs up without turning the body. Everything is built from box
colliders so the movement can be measured.

- **Controls:** W/S forward and back, A/D strafe (camera-relative), Shift
  sprint, Space jump, T reset, R carry/throw, mouse look (click to capture, Esc to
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

Bots are plain silhouettes with a coloured shield bubble (bright while the
shield holds, a faint outline when broken) and a crystal that appears when they
are holding a Shard. The player gets the same crystal halo, and the HUD tracks
shield, health, Shards, core and round score.

`node tools/test-shards.cjs` covers the cores, the break economy, the anti-farm
guard, bypass shots and Siphon's leech (29 checks).

The match is local: two bot squads plus the player. There is no netcode — a
static `file://` build has no server to authorise it.

## Multiplayer

Open the game with a room name and the same room on a second machine — up to
eight operators, split across the two teams by arrival order:

```
https://opencodepers.github.io/FPS/?mp=main               # yourself
https://opencodepers.github.io/FPS/?mp=main&name=BRAVO    # anyone else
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

## Credits

Character and animations: Quaternius — Universal Animation Library
(quaternius.com), CC0 1.0. See `game-ready/CREDITS.txt`.

