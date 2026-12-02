## Agent skills (always on)

Custom skill group written by the project owner. Always active in every session
and every agent, until "stop hyperlean" / "normal mode". Installed in
`.agents/skills/`:

- **hyperlean** (full) - always on: terse output, smallest complete change,
  scope contract, focused verification.
- **hyperslop** - anti-slop gate (code, UI, copy).
- **hypershell** - shell command discipline.
- **ponytail** - smallest complete change.
- **yagni** - scope discipline.
- **cavemenko** - terse replies.

Load `hyperlean` before editing anything in this repo. Entry points:

- `.agents/skills/hyperlean/SKILL.md` (mode: full)
- `.agents/skills/hyperslop/SKILL.md`
- `.agents/skills/hypershell/SKILL.md`
- `.agents/skills/ponytail/SKILL.md`, `.agents/skills/yagni/SKILL.md`, `.agents/skills/cavemenko/SKILL.md`

One copy serves every harness that reads this file - keep it that way; do not
duplicate or reword the skills.


## Project facts

- No build step. `index.html` + `js/*.js`, must work over `file://`:
  `assets/quaternius-mannequin.js` holds `game-ready/character_rifle.glb`
  (4.73 MB, 47 clips) as base64. Despite the filename it is the rifle
  character, not `quaternius_mannequin.glb` (3.23 MB, 46 clips).
- Dev server: `node server.mjs` -> http://localhost:5173 (no-store).
- Project name: **Shatter Sling** (brand shown as one word, `SHATTER` white +
  `SLING` violet). The old name was Shatter Point; no path or ID uses it.
- Verify: `node tools/test-controller.cjs` (69 checks) + `node --check js/*.js`.
- Lobby: `js/showcase.js` builds a ~15-mesh unlit stage at the spawn point and
  drives the hero camera; it disables the arena and battle meshes while the menu
  is open and restores only the ones that were visible. Lobby DOM/CSS lives in
  `index.html` (`#sp-lobby`) and `css/menu.css`. Core stats in the lobby read
  straight from `window.Shards.CORES`, so keep them derived, never hard-coded.
  The lobby camera is applied after `player.update()` in `js/main.js`, or the
  spring arm overwrites it.
- Shield/Shard mode: rules live in `js/shields.js` (pure, no Babylon, no DOM);
  bots + HUD in `js/battle.js`. Verify with `node tools/test-shards.cjs`
  (29 checks).
- Multiplayer runs on **Supabase Realtime**, not a game server: no Node process,
  no tables. `js/net.js` creates one client from `js/config.js` (project URL +
  anon key, public by design), uses presence on `shatter-lobby` for the room list
  and a `sh-<room>` channel per room for `state`/`hit` broadcasts at 15 Hz. A full
  room (>= 8 presence entries) is not listed and a 9th joiner is dropped. Teams
  are a stable hash of the client id, so they never flip when someone joins. The
  anon key belongs in the repo; the service_role key never does. Bots fill the
  seats no human occupies (`battle.setHumans`). No relay and no `test-net.cjs`
  any more; `server.mjs` is only a static dev server.
- Remote operators: `js/net.js` loads `game-ready/character_rifle.glb` once as an
  asset container and clones it per player (materials shared). Clip names must be
  matched exactly (`Idle_Loop`, `Aim_Run_Loop`): the GLB also ships
  `Crouch_Idle_Loop` and `A_TPose`, and a loose regex put every remote on his
  knees. The server caches `.glb` for a day so the clone does not refetch 4.7 MB.
- Carry/fling: `js/grab.js`, hold R. It moves the prop and the `arena.colliders`
  entry for that mesh together, so grabbing never leaves an invisible wall. The
  ground (`floor*`) is excluded. R used to be player reset; reset is now T.
- Character: `game-ready/character_rifle.glb` is generated. Never hand-edit it;
  regenerate with
  `"/c/Program Files/Blender Foundation/Blender 5.3/blender.exe" --background --factory-startup --python tools/blender/fit_rifle.py`
  then repack `assets/quaternius-mannequin.js` from it. The embedded copy is
  byte-identical to `character_rifle.glb`, so a repack is required after every
  regeneration or `file://` keeps serving the old character.
- Aim-run body motion is baked into the GLB as `Aim_Run_Loop`; the engine
  cross-fades to it from the frozen aim pose (`js/animations.js`).
- Rifle placement lives in `tools/blender/fit_rifle.py`: `RIFLE_NUDGE` is a
  rest-hand-local nudge (metres); `None` auto-solves the smallest shift that
  clears the forearm capsule. To place it by hand, open
  `game-ready/character_rifle.blend`, set the armature to Rest Position, move the
  rifle meshes (skinned 100% to `DEF-hand.R`), then re-export and repack.
- Bones: pelvis is `DEF-hips` (not `DEF-pelvis`); slices in
  `js/animations.js` (UPPER / LOWER / AIM_RUN) must match real bone names.
- Debug URL hooks: `?aim=1` (aim camera without a mouse), `?cammode=N`, `?hold=1`, `?run=1`, `?cam=x,y,z,tx,ty,tz`.

## Git

- Commit and push only when the user asks. Never commit or push on your own,
  and never bundle a commit into an unrelated request.
