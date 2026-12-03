# SHATTER POINT — weapon art specification

Every gun in the game is built to this document. The point is not that each
weapon is impressive on its own; it is that a player can tell two guns belong to
the same game from across the room. `js/weapon-style.js` is the executable half
of this file: the same numbers, the same material roles, one palette per skin.

## 1. Master weapon

`AR-9` (`variant: "ar"`) is the benchmark. Nothing enters the armoury until it
reads as a stablemate of the AR-9:

| property | rule |
| --- | --- |
| silhouette | one strong body line, one under-barrel line, no floating parts |
| bevel | `0.006 m`, 2 segments — every hard edge catches the same highlight |
| sight line | iron sights at `0.052 m`; optics sit on the rail, never through the body |
| magazine | mouth `0.062 m` wide, raked to match the grip |
| grip rake | `−0.28 rad`, shared by pistol and knife |
| detail density | rivets/panels only where a hand or a sling would touch |
| accent | at most 14% of the silhouette (emissive/trim), never a full-body colour |

## 2. Shared material library

Five roles, one PBR recipe each. Skins recolour the roles; they never change
roughness or metallicness, so wear stays consistent across the set.

| role | metallic | roughness | used for |
| --- | --- | --- | --- |
| metal | 0.95 | 0.34 | barrels, bolts, slides, blades |
| polymer | 0.05 | 0.72 | bodies, handguards, mag bodies |
| rubber | 0.02 | 0.90 | grips, butt pads, caps |
| glass | 0.10 | 0.08 | optics, lenses |
| paint | 0.15 | 0.55 | painted furniture, accents |

Wear is a scalar on the skin (`0`–`0.6`): it lifts roughness, never adds dirt
decals that fight the mannequin look.

## 3. Colour

Each skin supplies exactly two colours: `body` and `accent`. Accents are trim,
sights, magazine floor-plates and hazard stripes. No skin is allowed a third.

| skin | body | accent | wear |
| --- | --- | --- | --- |
| FACTORY (rifle) | `#3c424a` | `#d9a53f` | 0.22 |
| EMBER | `#4a2a22` | `#ff7a3c` | 0.34 |
| TIDE | `#22434a` | `#57d6c6` | 0.18 |
| FACTORY (pistol) | `#40454c` | `#c9d2dc` | 0.26 |
| SALT FLATS | `#8d8778` | `#e6dcc4` | 0.42 |
| VOID | `#171a20` | `#8d6cff` | 0.12 |
| RUST (knife) | `#6b3a24` | `#c98b52` | 0.55 |
| GILDED | `#8a6a2a` | `#f5d47a` | 0.10 |

## 4. Variants

Same style, different role. Numbers live in `VARIANTS`.

| id | name | ammo | cycle | damage | recoil | range |
| --- | --- | --- | --- | --- | --- | --- |
| ar | AR-9 | 30 | 0.115 s | 26 | 1.0 | 1.0 |
| smg | VX-4 | 36 | 0.075 s | 17 | 0.72 | 0.8 |
| shotgun | M12 | 8 | 0.62 s | 64 | 1.7 | 0.45 |
| sniper | LR-7 | 6 | 0.78 s | 82 | 1.9 | 1.4 |

Damage is modified by operator (`damage`), collection bonus and hit zone
(`×1.6` head, `×0.8` low). A new variant must sit inside these bands; a DMR that
out-DPSes the AR at close range breaks the ladder.

## 5. Attachments and mounting

One rail height (`0.019 m`), one sight line, one magazine mouth. Attachments are
authored against those three numbers so any optic fits any weapon without a
per-gun socket. Because the viewmodel is baked into the mannequin, attachments
change the HUD stat block rather than the mesh until a socketed model ships.

## 6. Quality control checklist

A weapon is rejected if any answer is "no":

1. Does it read as the AR-9's sibling in silhouette and bevel?
2. Does it use only the five shared material roles?
3. Are there at most two colours, with accents under 14%?
4. Does it respect sight line, rail height and magazine mouth?
5. Does it stay inside its variant's damage/range band?
6. Does every skin keep the wear scalar (no dirt decals)?
7. Do the pistol/knife props pick up the equipped skin through
   `window.spApplySkin`?

## 7. Pipeline

1. Concepts are generated against this document, not from a free prompt.
2. The chosen concept is blocked to the bevel/sight/mag numbers above.
3. Materials are assigned by role from the shared library.
4. The variant is added to `VARIANTS` and to `js/progress.js` mastery keys.
5. `node tools/test-meta.cjs` and `tools/test-progress.cjs` must pass.
6. Batch review: every new weapon is compared side-by-side with the AR-9 under
   the same sky and the same skin.
