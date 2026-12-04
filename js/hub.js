// The career hub: one overlay with four tabs — CAREER (level, stats,
// achievements), PASS (twenty claimable tiers), ARMOURY (operators, weapon
// skins, collections) and MODES (the mode picker). It only renders and calls
// back; the game modules own the state.
(() => {
  "use strict";

  const RANK_KEY = "shatter.rank.v1";

  function readRank() {
    try { return Number(localStorage.getItem(RANK_KEY) || 0) || 0; } catch (e) { return 0; }
  }
  function writeRank(points) {
    try { localStorage.setItem(RANK_KEY, String(points)); } catch (e) { /* ignore */ }
  }

  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;" }[c]));

  function create(opts) {
    const o = opts || {};
    const progress = o.progress || null;
    const pass = o.pass || null;
    const loadout = o.loadout || null;
    const onMode = o.onMode || (() => {});
    const onEquip = o.onEquip || (() => {});
    const settings = o.settings || null;
    const keys = o.keys || null;
    let binding = null;
    let padWatch = 0;

    let tab = "career";
    let setTab = "combat";
    let root = document.getElementById("hub");
    if (!root) {
      root = document.createElement("div");
      root.id = "hub";
      root.hidden = true;
      root.innerHTML =
        '<div class="hub-panel" role="dialog" aria-label="Career">' +
        '<header><b>SHATTER SLING</b><span id="hub-title">CAREER</span><button id="hub-close" aria-label="Close">&times;</button></header>' +
        '<nav id="hub-tabs">' +
        '<button data-tab="career" class="is-on">CAREER</button>' +
        '<button data-tab="pass">SEASON</button>' +
        '<button data-tab="armoury">ARMOURY</button>' +
        '<button data-tab="modes">MODES</button>' +
        '<button data-tab="settings">SETTINGS</button>' +
        "</nav><section id=\"hub-body\"></section></div>";
      document.body.appendChild(root);
    }
    const body = root.querySelector("#hub-body");
    const title = root.querySelector("#hub-title");

    function careerView() {
      if (!progress) return "<p class=\"hub-empty\">NO CAREER DATA</p>";
      const c = progress.line();
      const rank = readRank();
      const ach = (progress.ACHIEVEMENTS || []).map((a) => {
        const got = c.achievements.indexOf(a.id) >= 0;
        return '<li class="' + (got ? "on" : "") + '">' + (got ? "✓ " : "· ") + esc(a.label) + "</li>";
      }).join("");
      const mastery = Object.keys(c.masters).map((w) => {
        const m = c.masters[w];
        return "<li><b>" + esc(w.toUpperCase()) + "</b><span>" + m.kills + " KILLS · " + m.heads + " HEAD</span></li>";
      }).join("");
      return (
        '<div class="hub-hero"><div class="hub-lvl">' + c.level + '</div><div><b>' + esc(c.title) + "</b>" +
        "<span>" + c.into + " / " + c.need + " XP TO LEVEL " + (c.level + 1) + "</span>" +
        '<i class="hub-bar"><u style="width:' + Math.round((c.into / c.need) * 100) + '%"></u></i></div></div>' +
        '<div class="hub-cols"><div><h3>STATS</h3><ul class="hub-kv">' +
        "<li><b>ELIMINATIONS</b><span>" + c.kills + "</span></li>" +
        "<li><b>HEADSHOTS</b><span>" + c.heads + "</span></li>" +
        "<li><b>MATCHES</b><span>" + c.matches + "</span></li>" +
        "<li><b>WINS</b><span>" + c.wins + "</span></li>" +
        "<li><b>RATING</b><span>" + rank + " · " + esc(window.rankFor ? window.rankFor(rank) : "BRONZE") + "</span></li>" +
        "<li><b>DAILY</b><span>" + esc(c.daily.label) + " · " + c.daily.progress + "/" + c.daily.goal + "</span></li>" +
        '</ul><h3>MASTERY</h3><ul class="hub-kv">' + mastery + "</ul></div>" +
        "<div><h3>ACHIEVEMENTS</h3><ul class=\"hub-ach\">" + ach + "</ul></div></div>"
      );
    }

    function passView() {
      if (!pass) return "<p class=\"hub-empty\">NO SEASON DATA</p>";
      const p = pass.progress();
      const claimable = pass.claimable().map((r) => r.id);
      const rewards = (pass.REWARDS || []).map((r) => {
        const claimed = pass.claimed().indexOf(r.id) >= 0;
        const open = r.tier <= p.tier;
        const canClaim = claimable.indexOf(r.id) >= 0;
        return '<li class="hub-reward ' + (claimed ? "claimed" : open ? "open" : "locked") + '">' +
          '<b>T' + r.tier + "</b><span>" + esc(r.label) + "</span>" +
          (claimed ? "<em>CLAIMED</em>" : canClaim ? '<button data-claim="' + r.id + '">CLAIM</button>' : "<em>LOCKED</em>") +
          "</li>";
      }).join("");
      return (
        '<div class="hub-hero"><div class="hub-lvl">' + p.tier + '</div><div><b>SEASON ' + (p.prestige + 1) + " · TIER " + p.tier + "/" + p.max + "</b>" +
        "<span>" + p.into + " / " + p.need + " XP TO THE NEXT TIER · " + p.shards + " SHARDS</span>" +
        '<i class="hub-bar"><u style="width:' + Math.round((p.into / p.need) * 100) + '%"></u></i></div></div>' +
        '<ul class="hub-pass">' + rewards + "</ul>" +
        (p.tier >= p.max ? '<button class="hub-primary" data-prestige="1">PRESTIGE</button>' : "")
      );
    }

    function armouryView() {
      if (!loadout) return "<p class=\"hub-empty\">NO ARMOURY DATA</p>";
      const op = loadout.operator();
      const ops = loadout.operators().map((x) => {
        const owned = loadout.state().owned.operators.indexOf(x.id) >= 0;
        return '<button class="hub-card ' + (x.id === op.id ? "is-on" : "") + '" data-op="' + x.id + '" ' + (owned ? "" : "disabled") + ">" +
          "<b>" + esc(x.name) + "</b><small>" + esc(x.role) + "</small><span>" + esc(x.blurb) + "</span>" +
          "<em>" + (owned ? "EQUIP" : "LVL " + x.unlock) + "</em></button>";
      }).join("");
      const skins = ["rifle", "pistol", "knife"].map((slot) => {
        const list = loadout.skinsFor(slot).map((s) => {
          const owned = loadout.ownsSkin(slot, s.id);
          const active = loadout.skinFor(slot).id === s.id;
          return '<button class="hub-skin ' + (active ? "is-on" : "") + '" data-skin="' + slot + ":" + s.id + '" ' + (owned ? "" : "disabled") + ">" +
            '<i style="background:' + esc(s.palette.body) + ";box-shadow:inset 0 -6px 0 " + esc(s.palette.accent) + '"></i>' +
            "<b>" + esc(s.name) + "</b></button>";
        }).join("");
        return "<h3>" + esc(slot.toUpperCase()) + "</h3><div class=\"hub-skins\">" + list + "</div>";
      }).join("");
      let gun = "ar";
      try { gun = localStorage.getItem("shatter.gun") || "ar"; } catch (e) { /* ignore */ }
      const primaries = (window.SP_WEAPON_VARIANTS || []).map((v) =>
        '<button class="hub-card ' + (v.id === gun ? "is-on" : "") + '" data-gun="' + v.id + '">' +
        "<b>" + esc(v.name) + "</b><small>" + esc(v.label) + "</small>" +
        "<span>" + v.ammo + " RND · " + v.damage + " DMG · " + esc(String(v.rate)) + "s</span>" +
        "<em>" + (v.auto ? "AUTO" : "SEMI") + "</em></button>"
      ).join("");
      const sets = loadout.collectionProgress().map((c) =>
        '<li><b>' + esc(c.name) + "</b><span>" + c.have + "/" + c.total + " · " + esc(c.bonus) + "</span></li>").join("");
      return (
        '<p class="hub-note">PRIMARY APPLIES ON THE NEXT MATCH.</p><div class="hub-ops">' + primaries + "</div>" +
        '<h3>OPERATORS</h3><div class="hub-ops">' + ops + "</div>" +
        '<h3>SKINS</h3><div class="hub-skinwrap">' + skins + "</div>" +
        '<h3>COLLECTIONS</h3><ul class="hub-kv">' + sets + "</ul>"
      );
    }

    function modesView() {
      const modes = window.SP_MODES || {};
      const order = window.SP_MODE_ORDER || Object.keys(modes);
      let current = "tdm";
      try { current = localStorage.getItem("shatter.mode") || "tdm"; } catch (e) { /* ignore */ }
      const list = order.map((id) => {
        const m = modes[id];
        if (!m) return "";
        return '<button class="hub-card ' + (id === current ? "is-on" : "") + '" data-mode="' + id + '">' +
          "<b>" + esc(m.name) + "</b><small>" + esc(m.short) + "</small><span>" + esc(m.desc) + "</span>" +
          "<em>" + (m.dummies ? "PRACTICE" : m.respawn === Infinity ? "NO RESPAWN" : "RESPAWN " + m.respawn + "s") + "</em></button>";
      }).join("");
      return '<p class="hub-note">MODES APPLY WHEN YOU DEPLOY FROM THE LOBBY.</p><div class="hub-ops">' + list + "</div>";
    }

    function keybindRows() {
      if (!keys) return '<p class="hub-empty">NO KEYBIND DATA</p>';
      const map = keys.get();
      const note = '<p class="hub-note">CLICK REBIND, THEN PRESS A KEY OR A MOUSE BUTTON. ESC CANCELS, CTRL+Z TAKES BACK A RECENT CHANGE.</p>';
      let group = "";
      return note + keys.actions().map((a) => {
        let head = "";
        if (a.group !== group) { group = a.group; head = '<h4 class="set-sub">' + group + "</h4>"; }
        const code = map[a.id];
        const active = binding === a.id;
        return head + '<div class="set-row"><b>' + esc(a.label) + '</b><span class="set-code' + (code ? "" : " off") + '">' +
          (active ? "PRESS A KEY" : esc(keys.label(code))) +
          '</span><button class="set-toggle' + (active ? " on" : "") + '" data-bind="' + a.id + '">' + (active ? "..." : "REBIND") + "</button></div>";
      }).join("");
    }

    // The controller diagram is drawn once on the standard Xbox layout; each
    // pad-key carries the action name from gamepad.js's held map.
    function padDiagram() {
      const key = (action, inner) => '<g class="pad-key" data-pad="' + action + '">' + inner + "</g>";
      const face = (action, letter, x, y) =>
        key(action, '<circle cx="' + x + '" cy="' + y + '" r="9"/><text x="' + x + '" y="' + y + '">' + letter + "</text>");
      return '<svg class="pad-map" viewBox="0 0 320 190" role="img" aria-label="Controller diagram: buttons light up as you press them">' +
        '<title>Controller</title>' +
        '<path class="pad-body" d="M52 44H268Q292 44 296 70L306 140Q310 168 290 176Q268 184 254 158L236 124H84L66 158Q52 184 30 176Q10 168 14 140L24 70Q28 44 52 44Z"/>' +
        key("ads", '<rect x="54" y="6" width="58" height="15" rx="4"/><text x="83" y="13.5">LT</text>') +
        key("fire", '<rect x="206" y="6" width="58" height="15" rx="4"/><text x="235" y="13.5">RT</text>') +
        key("shard", '<rect x="54" y="28" width="58" height="14" rx="4"/><text x="83" y="35">LB</text>') +
        key("finisher", '<rect x="206" y="28" width="58" height="14" rx="4"/><text x="235" y="35">RB</text>') +
        key("sprint", '<circle class="pad-stick" cx="100" cy="62" r="14"/><circle class="pad-stick-dot" cx="100" cy="62" r="7"/><text x="100" y="62">L3</text>') +
        key("interact", '<circle class="pad-stick" cx="224" cy="112" r="12"/><circle class="pad-stick-dot" cx="224" cy="112" r="6"/><text x="224" y="112">R3</text>') +
        key("slot1", '<rect x="92" y="78" width="16" height="18" rx="3"/>') +
        key("slot3", '<rect x="92" y="104" width="16" height="18" rx="3"/>') +
        key("slot4", '<rect x="78" y="92" width="18" height="16" rx="3"/>') +
        key("slot2", '<rect x="104" y="92" width="18" height="16" rx="3"/>') +
        face("grenade", "Y", 222, 54) +
        face("ability", "X", 205, 72) +
        face("slide", "B", 239, 72) +
        face("jump", "A", 222, 90) +
        key("stats", '<circle cx="154" cy="58" r="7"/><text x="154" y="58">V</text><text class="pad-cap" x="154" y="71">VIEW</text>') +
        key("start", '<circle cx="170" cy="58" r="7"/><text x="170" y="58">M</text><text class="pad-cap" x="170" y="71">MENU</text>') +
        '<circle class="pad-guide" cx="162" cy="92" r="10"/><path class="pad-logo" d="M162 86l6 6-6 6-6-6z"/>' +
        "</svg>";
    }

    function stopPadWatch() {
      if (padWatch) { cancelAnimationFrame(padWatch); padWatch = 0; }
    }

    // Poll a read-only snapshot each frame while SETTINGS is up. It never
    // advances edge state, so the match still sees each press exactly once.
    function watchPad() {
      stopPadWatch();
      const pads = window.__gamepads;
      const svg = body.querySelector(".pad-map");
      if (!svg || !pads || typeof pads.snapshot !== "function") return;
      const live = body.querySelector("#pad-live");
      const nodes = svg.querySelectorAll("[data-pad]");
      const tick = () => {
        if (!isOpen() || tab !== "settings" || !body.contains(svg)) { padWatch = 0; return; }
        const st = pads.snapshot();
        const held = st.held || {};
        nodes.forEach((el) => el.classList.toggle("is-down", !!held[el.dataset.pad]));
        if (live) {
          live.textContent = st.connected ? "GAMEPAD CONNECTED · PRESS A BUTTON" : "NO GAMEPAD DETECTED";
          live.className = "set-status" + (st.connected ? " on" : " off");
        }
        padWatch = requestAnimationFrame(tick);
      };
      padWatch = requestAnimationFrame(tick);
    }

    // ---- settings helpers -------------------------------------------------
    const SET_TABS = [
      ["video", "VIDEO"], ["combat", "COMBAT"], ["crosshair", "CROSSHAIR"],
      ["hud", "HUD"], ["audio", "AUDIO"], ["controls", "CONTROLS"],
    ];
    const STEP = {
      hitScale: 0.05, hitRotation: 1, hitDuration: 10, hitOpacity: 0.05,
      dmgScale: 0.05, dmgDuration: 50, lowHealthAt: 0.05,
      cxOpacity: 0.05, cxDot: 1, cxLength: 1, cxThickness: 1, cxGap: 1,
      cxOutline: 1, cxSpread: 0.05, cxAdsScale: 0.05, hudScale: 0.05,
    };

    function fmt(key, v) {
      if (key === "hitRotation") return Math.round(v) + "\u00b0";
      if (key === "hitDuration") return Math.round(v) + "ms";
      if (key === "dmgDuration") return (Number(v) / 1000).toFixed(2) + "s";
      if (key === "lowHealthAt") return Math.round(v * 100) + "% HP";
      if (/^(cxDot|cxLength|cxThickness|cxGap|cxOutline)$/.test(key)) return Math.round(v) + "px";
      if (/^(hitScale|dmgScale|cxAdsScale|hudScale|cxSpread)$/.test(key)) return Number(v).toFixed(2) + "x";
      if (key === "sensitivity" || key === "adsSensitivity" || key === "padSensitivity") return Number(v).toFixed(2) + "x";
      if (key === "padDeadzone" || key === "padTrigger") return Number(v).toFixed(2);
      return Math.round(v * 100) + "%";
    }

    function settingsView() {
      if (!settings) return '<p class="hub-empty">NO SETTINGS DATA</p>';
      const s = settings.get();
      const toggle = (key, label) =>
        '<div class="set-row"><b>' + label + '</b><button class="set-toggle' + (s[key] ? " on" : "") + '" data-toggle="' + key + '">' + (s[key] ? "ON" : "OFF") + "</button></div>";
      const range = (key, label) => {
        const r = (settings.RANGES && settings.RANGES[key]) || [0, 1];
        const step = STEP[key] || 0.01;
        return '<label class="set-row"><b>' + label + '</b><input type="range" data-range="' + key + '" min="' + r[0] + '" max="' + r[1] + '" step="' + step + '" value="' + s[key] + '"><em>' + fmt(key, s[key]) + "</em></label>";
      };
      const color = (key, label) =>
        '<label class="set-row"><b>' + label + '</b><input type="color" class="set-color" data-color="' + key + '" value="' + s[key] + '"><em>' + s[key].toUpperCase() + "</em></label>";
      const seg = (key, label, opts) =>
        '<div class="set-row"><b>' + label + '</b><div class="set-seg">' + opts.map(([v, text]) =>
          '<button data-enum="' + key + '" data-value="' + v + '" class="' + (s[key] === v ? "is-on" : "") + '">' + text + "</button>").join("") + "</div></div>";

      const tabs = '<div class="set-tabs">' + SET_TABS.map(([id, label]) =>
        '<button data-set-tab="' + id + '" class="' + (setTab === id ? "is-on" : "") + '">' + label + "</button>").join("") + "</div>";

      function videoView() {
        const quality = '<div class="set-seg">' + ["auto", "low", "balanced", "ultra"].map((q) =>
          '<button data-quality="' + q + '" class="' + (s.quality === q ? "is-on" : "") + '">' + q.toUpperCase() + "</button>").join("") + "</div>";
        return '<div class="set-group"><h3>GRAPHICS</h3>' +
          '<div class="set-row"><b>QUALITY PRESET</b>' + quality + "</div>" +
          toggle("motionBlur", "MOTION BLUR") +
          toggle("shafts", "SUN SHAFTS") +
          toggle("heat", "HEAT HAZE") +
          "</div>";
      }

      function combatView() {
        const test = (kind, label) => '<button class="set-test" data-test-hit="' + kind + '">' + label + "</button>";
        return '<p class="hub-note">ALL FEEDBACK IS PRESENTATION ONLY \u2014 IT NEVER CHANGES DAMAGE.</p>' +
          '<div class="set-group"><h3>HIT CONFIRMATION</h3>' +
          toggle("hitmarkers", "HITMARKERS") +
          toggle("hitHeadMarker", "SEPARATE HEADSHOT MARKER") +
          toggle("hitElimMarker", "SEPARATE ELIMINATION MARKER") +
          toggle("hitSound", "HIT CONFIRMATION SOUND") +
          range("hitScale", "MARKER SIZE") +
          range("hitRotation", "MARKER ROTATION") +
          range("hitDuration", "MARKER DURATION") +
          range("hitOpacity", "MARKER OPACITY") +
          color("hitColor", "NORMAL HIT COLOUR") +
          color("hitCritColor", "CRITICAL HIT COLOUR") +
          color("hitShieldColor", "SHIELD HIT COLOUR") +
          '<div class="set-stage"><div class="hm-preview" id="hm-preview"></div><span>PREVIEW</span></div>' +
          '<div class="set-actions">' + test("normal", "TEST HIT") + test("crit", "TEST HEADSHOT") +
          test("shield", "TEST SHIELD") + test("elim", "TEST ELIMINATION") + "</div></div>" +

          '<div class="set-group"><h3>DAMAGE NUMBERS</h3>' +
          toggle("dmgNumbers", "SHOW DAMAGE NUMBERS") +
          seg("dmgAnimation", "ANIMATION", [["float", "FLOAT"], ["pop", "POP"], ["minimal", "MINIMAL"]] ) +
          seg("dmgGrouping", "GROUPING", [["individual", "INDIVIDUAL"], ["combined", "COMBINED"]] ) +
          toggle("dmgTotal", "SHOW BURST TOTAL") +
          range("dmgScale", "NUMBER SIZE") +
          range("dmgDuration", "NUMBER DURATION") +
          color("dmgColor", "NORMAL DAMAGE COLOUR") +
          color("dmgCritColor", "CRITICAL DAMAGE COLOUR") +
          color("dmgShieldColor", "SHIELD DAMAGE COLOUR") +
          "</div>" +

          '<div class="set-group"><h3>OTHER TELLS</h3>' +
          toggle("enemyHealth", "ENEMY HEALTH AFTER A HIT") +
          toggle("dmgDirection", "INCOMING DAMAGE DIRECTION") +
          toggle("shieldBreakFx", "SHIELD BREAK NOTIFICATION") +
          toggle("lowHealthWarn", "LOW HEALTH WARNING") +
          range("lowHealthAt", "WARNING AT") +
          toggle("multikill", "MULTI-KILL ANNOUNCEMENTS") +
          toggle("killfeed", "KILL FEED") +
          '<label class="set-row"><b>ELIMINATION TEXT</b><input type="text" class="set-text" data-text="eliminationText" maxlength="16" value="' + esc(s.eliminationText) + '"></label>' +
          "</div>";
      }

      function crosshairView() {
        return '<p class="hub-note">THE RETICLE UPDATES LIVE. SPREAD STILL FOLLOWS THE WEAPON.</p>' +
          '<div class="set-group"><h3>CROSSHAIR</h3>' +
          toggle("crosshair", "SHOW CROSSHAIR") +
          seg("cxShape", "SHAPE", [["cross", "CROSS"], ["dot", "DOT"], ["ring", "RING"], ["burst", "BURST"]] ) +
          color("cxColor", "COLOUR") +
          range("cxOpacity", "OPACITY") +
          range("cxDot", "DOT SIZE") +
          range("cxLength", "BAR LENGTH") +
          range("cxThickness", "BAR THICKNESS") +
          range("cxGap", "CENTER GAP") +
          range("cxOutline", "OUTLINE") +
          '<div class="set-stage"><div id="cx-preview" class="cx-root"></div><span>PREVIEW</span></div>' +
          toggle("cxDynamic", "DYNAMIC SPREAD") +
          range("cxSpread", "SPREAD SCALE") +
          "</div>" +
          '<div class="set-group"><h3>AIMING DOWN SIGHTS</h3>' +
          range("cxAdsScale", "ADS SCALE") +
          color("cxAdsColor", "ADS COLOUR") +
          "</div>";
      }

      function hudView() {
        return '<div class="set-group"><h3>INTERFACE</h3>' +
          range("hudOpacity", "HUD OPACITY") +
          range("hudScale", "HUD SCALE") +
          "</div>" +
          '<p class="hub-note">HUD SCALE AND OPACITY APPLY TO THE MATCH HUD; THE MENU ALWAYS STAYS LEGIBLE.</p>';
      }

      function audioView() {
        return '<div class="set-group"><h3>AUDIO</h3>' +
          range("volume", "MASTER VOLUME") +
          range("sfx", "EFFECTS") +
          range("music", "MUSIC") +
          toggle("muted", "MUTE ALL") +
          "</div>";
      }

      function controlsView() {
        return '<div class="set-group"><h3>LOOK</h3>' +
          range("sensitivity", "MOUSE SENSITIVITY") +
          range("adsSensitivity", "ADS SENSITIVITY") +
          toggle("invertY", "INVERT LOOK") +
          "</div>" +
          '<div class="set-group"><h3>KEYBINDS</h3>' + keybindRows() +
          '<div class="set-actions">' +
          '<button class="set-toggle' + (keys && keys.canUndo() ? " on" : "") + '" data-undo-keys="1"' + (keys && keys.canUndo() ? "" : " disabled") + '>UNDO (CTRL+Z)</button>' +
          '<button class="hub-primary" data-reset-keys="1">RESET KEYS TO DEFAULTS</button>' +
          "</div></div>" +
          '<div class="set-group"><h3>GAMEPAD</h3>' +
          (() => {
            const pads = window.__gamepads;
            const on = !!(pads && pads.connected && pads.connected());
            return '<p class="set-status ' + (on ? "on" : "off") + '" id="pad-live">' + (on ? "GAMEPAD CONNECTED" : "NO GAMEPAD DETECTED") + "</p>";
          })() +
          padDiagram() +
          range("padSensitivity", "STICK SENSITIVITY") +
          range("padDeadzone", "STICK DEADZONE") +
          range("padTrigger", "TRIGGER THRESHOLD") +
          '<p class="hub-note">A JUMP \u00b7 B SLIDE \u00b7 X ABILITY \u00b7 Y GRENADE \u00b7 LB SHARD \u00b7 RB FINISHER \u00b7 RT FIRE \u00b7 LT AIM \u00b7 STICKS MOVE/LOOK \u00b7 D-PAD SLOTS \u00b7 BACK STATS.</p></div>';
      }

      const page = setTab === "video" ? videoView()
        : setTab === "crosshair" ? crosshairView()
        : setTab === "hud" ? hudView()
        : setTab === "audio" ? audioView()
        : setTab === "controls" ? controlsView()
        : combatView();

      return '<p class="hub-note">SAVED ON THIS DEVICE. EVERYTHING APPLIES IMMEDIATELY.</p>' +
        tabs + page +
        '<button class="hub-primary" data-reset="1">RESET TO DEFAULTS</button>';
    }

    // The crosshair preview mirrors the live reticle; paint it after every
    // render and after every slider tick.
    function paintPreview() {
      if (tab !== "settings") return;
      const cx = body.querySelector("#cx-preview");
      if (cx && window.__crosshair && window.__crosshair.preview) window.__crosshair.preview(cx);
      const hm = body.querySelector("#hm-preview");
      if (hm && !hm.children.length && window.__combat) {
        window.__combat.hit({ root: hm, head: true, shield: false, quiet: true });
      }
    }

    function render() {
      stopPadWatch();
      title.textContent = tab.toUpperCase();
      root.querySelectorAll("[data-tab]").forEach((b) => b.classList.toggle("is-on", b.dataset.tab === tab));
      body.innerHTML = tab === "career" ? careerView()
        : tab === "pass" ? passView()
        : tab === "armoury" ? armouryView()
        : tab === "settings" ? settingsView()
        : modesView();
      if (tab === "settings") {
        if (setTab === "controls") watchPad();
        paintPreview();
      }
    }

    function open(next) {
      if (next) tab = next;
      render();
      root.hidden = false;
      document.body.classList.add("hub-open");
      if (document.pointerLockElement) document.exitPointerLock();
      setTimeout(paintPreview, 0);
    }
    function close() {
      root.hidden = true;
      document.body.classList.remove("hub-open");
      // Never leave the game deaf because a bind capture was abandoned.
      binding = null;
      window.__bindingKey = null;
      stopPadWatch();
    }
    const isOpen = () => !root.hidden;

    root.addEventListener("click", (e) => {
      const t = e.target;
      if (t.closest("#hub-close")) return close();
      if (t === root) return close();
      const tabBtn = t.closest("[data-tab]");
      if (tabBtn) { tab = tabBtn.dataset.tab; return render(); }
      const setTabBtn = t.closest("[data-set-tab]");
      if (setTabBtn) { setTab = setTabBtn.dataset.setTab; return render(); }
      const enumBtn = t.closest("[data-enum]");
      if (enumBtn && settings) { settings.set(enumBtn.dataset.enum, enumBtn.dataset.value); return render(); }
      const testHit = t.closest("[data-test-hit]");
      if (testHit && window.__combat) {
        const kind = testHit.dataset.testHit;
        const host = body.querySelector("#hm-preview");
        window.__combat.hit({
          root: host, head: kind === "crit", shield: kind === "shield", kill: kind === "elim",
        });
        return;
      }
      const claim = t.closest("[data-claim]");
      if (claim && pass) {
        const r = pass.claim(claim.dataset.claim);
        if (r && r.kind === "operator" && loadout) loadout.unlockOperator(r.operator);
        if (r && r.kind === "skin" && loadout) loadout.unlockSkin(r.slot, r.skin);
        if (r && onEquip) onEquip(r);
        return render();
      }
      const prestige = t.closest("[data-prestige]");
      if (prestige && pass) { pass.prestige(); return render(); }
      const op = t.closest("[data-op]");
      if (op && loadout) { if (loadout.setOperator(op.dataset.op)) onEquip({ kind: "operator", operator: op.dataset.op }); return render(); }
      const skin = t.closest("[data-skin]");
      if (skin && loadout) {
        const [slot, id] = skin.dataset.skin.split(":");
        if (loadout.setSkin(slot, id)) onEquip({ kind: "skin", slot, skin: id });
        return render();
      }
      const bindBtn = t.closest("[data-bind]");
      if (bindBtn && keys) {
        binding = bindBtn.dataset.bind;
        window.__bindingKey = binding;
        return render();
      }
      const resetKeys = t.closest("[data-reset-keys]");
      if (resetKeys && keys) { keys.reset(); return render(); }
      const undoKeys = t.closest("[data-undo-keys]");
      if (undoKeys && keys) { keys.undo(); tab = "settings"; return render(); }
      const qualityBtn = t.closest("[data-quality]");
      if (qualityBtn && settings) { settings.set("quality", qualityBtn.dataset.quality); return render(); }
      const toggle = t.closest("[data-toggle]");
      if (toggle && settings) { settings.set(toggle.dataset.toggle, !settings.get()[toggle.dataset.toggle]); return render(); }
      const reset = t.closest("[data-reset]");
      if (reset && settings) { settings.reset(); return render(); }
      const gun = t.closest("[data-gun]");
      if (gun) {
        try { localStorage.setItem("shatter.gun", gun.dataset.gun); } catch (err) { /* ignore */ }
        setTimeout(() => location.reload(), 300);
        return render();
      }
      const mode = t.closest("[data-mode]");
      if (mode) {
        try { localStorage.setItem("shatter.mode", mode.dataset.mode); } catch (err) { /* ignore */ }
        window.__spModeId = mode.dataset.mode;
        onMode(mode.dataset.mode);
        return render();
      }
    });

    // Key capture runs in the capture phase and swallows the event, so the game
    // never sees a key that is only being assigned.
    addEventListener("keydown", (e) => {
      if (!binding) return;
      e.preventDefault();
      e.stopPropagation();
      if (e.code !== "Escape" && e.code !== "F5") {
        if (keys) keys.set(binding, e.code);
      }
      binding = null;
      window.__bindingKey = null;
      render();
    }, true);

    // Mouse buttons are bindable too: capture the click before the game sees it.
    addEventListener("mousedown", (e) => {
      if (!binding) return;
      e.preventDefault();
      e.stopPropagation();
      if (keys) keys.set(binding, "Mouse" + e.button);
      binding = null;
      window.__bindingKey = null;
      render();
    }, true);

    // Sliders update live without re-rendering (so the thumb does not jump).
    root.addEventListener("input", (e) => {
      if (!settings) return;
      const r = e.target.closest && e.target.closest("[data-range]");
      if (r) {
        settings.set(r.dataset.range, Number(r.value));
        const out = r.parentElement && r.parentElement.querySelector("em");
        if (out) out.textContent = fmt(r.dataset.range, Number(r.value));
        const cx = body.querySelector("#cx-preview");
        if (cx && window.__crosshair) window.__crosshair.preview(cx);
      }
      const c = e.target.closest && e.target.closest("[data-color]");
      if (c) {
        settings.set(c.dataset.color, c.value);
        const out = c.parentElement && c.parentElement.querySelector("em");
        if (out) out.textContent = String(c.value).toUpperCase();
        const cx = body.querySelector("#cx-preview");
        if (cx && window.__crosshair) window.__crosshair.preview(cx);
      }
      const txt = e.target.closest && e.target.closest("[data-text]");
      if (txt) settings.set(txt.dataset.text, txt.value);
    });

    addEventListener("keydown", (e) => {
      if (e.code === "KeyH" && !e.ctrlKey && !e.metaKey && !e.altKey) {
        // In the lobby only: mid-match H stays free for the game.
        if (!window.__spInMatch) { e.preventDefault(); isOpen() ? close() : open(); }
      }
      // O jumps straight to settings, which is what most lobby visits want.
      if (e.code === "KeyO" && !window.__spInMatch && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        open("settings");
      }
      // Ctrl+Z undoes a recently captured binding; the capture listener above
      // already consumed keys while one is being assigned.
      if ((e.ctrlKey || e.metaKey) && e.code === "KeyZ" && isOpen() && !binding && keys) {
        e.preventDefault();
        if (keys.undo()) { tab = "settings"; render(); }
      }
      if (e.code === "Escape" && isOpen()) close();
    });

    return { open, close, toggle: () => (isOpen() ? close() : open()), refresh: render, isOpen, readRank, writeRank };
  }

  window.createHub = create;
})();
