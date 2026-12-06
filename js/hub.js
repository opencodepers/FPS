// The career hub: one overlay with four tabs — CAREER (level, stats,
// achievements), PASS (twenty claimable tiers), ARMOURY (operators, weapon
// skins, collections) and MODES (the mode picker). It only renders and calls
// back; the game modules own the state.
(() => {
  "use strict";

  const RANK_KEY = window.SPProfile ? window.SPProfile.key("shatter.rank.v1") : "shatter.rank.v1";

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
        '<button data-tab="loadout">LOADOUT</button>' +
        '<button data-tab="ranked">RANKED</button>' +
        '<button data-tab="social">SOCIAL</button>' +
        '<button data-tab="modes">MODES</button>' +
        '<button data-tab="guide">GUIDE</button>' +
        '<button data-tab="settings">SETTINGS</button>' +
        "</nav><section id=\"hub-body\"></section></div>";
      document.body.appendChild(root);
    }
    const body = root.querySelector("#hub-body");
    const title = root.querySelector("#hub-title");

    // Telekinesis: the second career, read from js/tk-stats.js.
    function tkBlock() {
      const tk = window.__tkStats;
      if (!tk) return "";
      const t = tk.line();
      const rows = t.challenges.map((c) =>
        '<li class="' + (c.done ? "on" : "") + '"><b>' + esc(c.label) + "</b>" +
        (c.done ? "<em>DONE</em>" : "<em>" + c.progress + "/" + c.goal + "</em>") + "</li>").join("");
      const mast = t.mastery.map((m) =>
        "<li><b>" + esc(m.label) + "</b><span>LV " + m.level + " \u00b7 " + m.xp + " XP</span></li>").join("");
      return '<div class="set-group"><h3>TELEKINESIS</h3><div class="hub-cols"><div><ul class="hub-kv">' +
        "<li><b>PROPS THROWN</b><span>" + t.thrown + "</span></li>" +
        "<li><b>PROP KILLS</b><span>" + t.kills + "</span></li>" +
        "<li><b>CAUGHT</b><span>" + t.catches + "</span></li>" +
        "<li><b>THINGS BROKEN</b><span>" + t.breaks + "</span></li>" +
        "<li><b>FAVOURITE</b><span>" + esc(t.favourite || "\u2014") + "</span></li>" +
        "<li><b>BEST THROW</b><span>" + Math.round(t.bestPower * 100) + "% " + esc(t.bestLabel || "") + "</span></li>" +
        "<li><b>TK GALLERY</b><span>" + (t.galleryBest || 0) + " PTS</span></li>" +
        "<li><b>RANKED BADGE</b><span>" + (t.badge ? "KINETIC" : "LOCKED") + "</span></li>" +
        "<li><b>SEASON TIER</b><span>" + t.seasonTier + "</span></li>" +
        '</ul></div><div><h4 class="set-sub">TODAY</h4><ul class="hub-rows">' + (rows || "<li><span>NONE</span></li>") +
        '</ul><h4 class="set-sub">PROP MASTERY</h4><ul class="hub-kv">' + mast + "</ul></div></div></div>";
    }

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
        "<div><h3>ACHIEVEMENTS</h3><ul class=\"hub-ach\">" + ach + "</ul>" + milestoneBlock() + "</div></div>" +
        tkBlock() + weeklyBlock()
      );
    }

    // Weekly challenges, milestones and prestige: the long-horizon layer on top
    // of the career, read from js/challenges.js.
    function weeklyBlock() {
      const ch = window.__challenges;
      if (!ch || !progress) return "";
      const c = progress.line();
      ch.refresh(c);
      const rows = ch.weekly(c).map((w) =>
        '<li class="' + (w.done ? "on" : "") + '"><b>' + esc(w.label) + "</b>" +
        (w.claimed ? "<em>CLAIMED</em>" : w.done ? '<button class="set-toggle" data-weekly="' + w.id + '">CLAIM</button>' : "<em>" + w.progress + "/" + w.goal + "</em>") + "</li>").join("");
      return '<h3>WEEKLY CHALLENGES</h3><ul class="hub-rows">' + (rows || "<li><span>LOADING</span></li>") + "</ul>";
    }

    // Milestones and prestige sit under achievements so the two career columns
    // end at roughly the same height instead of leaving a hollow right side.
    function milestoneBlock() {
      const ch = window.__challenges;
      if (!ch || !progress) return "";
      const c = progress.line();
      const ms = ch.milestones(c).filter((m) => m.done || m.progress > 0).slice(0, 6).map((m) =>
        '<li class="' + (m.done ? "on" : "") + '"><b>' + esc(m.label) + "</b>" +
        (m.claimed ? "<em>CLAIMED</em>" : m.done ? '<button class="set-toggle" data-milestone="' + m.id + '">CLAIM</button>' : "<em>" + m.progress + "/" + m.goal + "</em>") + "</li>").join("");
      const pr = ch.prestige(c);
      return '<h3>MILESTONES</h3><ul class="hub-rows">' + (ms || "<li><span>NONE YET</span></li>") + "</ul>" +
        '<h3>PRESTIGE</h3><p class="hub-note">' + pr.count + " STARS \u00b7 NEXT AT LEVEL " + pr.goal + "</p>" +
        (pr.can ? '<button class="hub-primary" data-prestige-career="1">TAKE PRESTIGE</button>' : "");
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

    // ---- ranked ladder ----------------------------------------------------
    function rankedView() {
      const comp = window.__competitive;
      if (!comp) return '<p class="hub-empty">NO RANKED DATA</p>';
      const l = comp.line();
      const p = comp.personal();
      const hist = l.history.slice(0, 8).map((e) =>
        '<li class="' + (e.win ? "win" : "loss") + '"><b>' + (e.win ? "WIN" : e.draw ? "DRAW" : "LOSS") +
        "</b><span>" + e.kills + "/" + e.deaths + " \u00b7 " + esc(e.mode) + "</span><em>" +
        (e.delta >= 0 ? "+" : "") + e.delta + "</em></li>").join("");
      const board = comp.leaderboard().map((r) =>
        '<li class="' + (r.self ? "is-on" : "") + '"><b>' + r.place + "</b><span>" + esc(r.name) +
        "</span><em>" + r.rating + " \u00b7 " + esc(r.rank) + "</em></li>").join("");
      const placement = l.placed ? ""
        : '<p class="hub-note">' + l.placementLeft + " PLACEMENT MATCHES LEFT \u2014 WINS MOVE FURTHER UNTIL YOU ARE RANKED.</p>";
      return (
        '<div class="hub-hero"><div class="hub-lvl" style="color:' + esc(l.rank.color) + '">' + esc(l.rank.name.slice(0, 3)) + '</div>' +
        "<div><b>" + esc(l.rank.label) + " \u00b7 " + l.rating + ' SR</b>' +
        '<span>PEAK ' + l.peak + " \u00b7 SEASON " + l.season + " \u00b7 STREAK " + l.streak + " (BEST " + l.bestStreak + ")</span>" +
        '<i class="hub-bar"><u style="width:' + Math.round((l.rank.into / l.rank.need) * 100) + '%"></u></i></div></div>' +
        placement +
        '<div class="hub-cols"><div><h3>FORM</h3><ul class="hub-kv">' +
        "<li><b>WINS / LOSSES</b><span>" + l.wins + " / " + l.losses + "</span></li>" +
        "<li><b>WIN RATE</b><span>" + l.winRate + "%</span></li>" +
        "<li><b>K/D</b><span>" + (p.kd == null ? "\u2014" : p.kd) + "</span></li>" +
        "<li><b>RECENT</b><span>" + esc(p.form || "\u2014") + "</span></li>" +
        "<li><b>AVG SR</b><span>" + (p.avgDelta == null ? "\u2014" : (p.avgDelta >= 0 ? "+" : "") + p.avgDelta) + "</span></li>" +
        '</ul><h3>RECENT SERIES</h3><ul class="hub-rows">' + (hist || '<li><span>NO SERIES YET</span></li>') + "</ul></div>" +
        '<div><h3>LEADERBOARD</h3><ul class="hub-rows">' + board + "</ul></div></div>"
      );
    }

    // ---- saved loadouts and attachments ----------------------------------
    function loadoutView() {
      const at = window.__attachments;
      if (!at) return '<p class="hub-empty">NO ARMOURY DATA</p>';
      const snap = at.snapshot();
      const cur = snap.slots[snap.active];
      const stats = cur.stats;
      const slotChips = snap.slots.map((s) =>
        '<button class="hub-chip ' + (s.active ? "is-on" : "") + '" data-loadout="' + s.index + '">' + (s.index + 1) + " " + esc(s.name) + "</button>").join("");
      const weapons = (window.SP_WEAPON_VARIANTS || []).map((v) =>
        '<button class="hub-chip ' + (v.id === cur.weapon ? "is-on" : "") + '" data-lgun="' + v.id + '">' + esc(v.name) + "</button>").join("");
      const slots = (at.SLOTS || []).map((slot) => {
        const list = at.catalogue(cur.weapon, slot);
        const chips = list.map((a) =>
          '<button class="hub-chip ' + (cur.attachments[slot] === a.id ? "is-on" : "") + '" data-attach="' + a.id + '">' + esc(a.name) + "</button>").join("");
        return '<h4 class="set-sub">' + esc(at.SLOT_LABEL[slot]) + "</h4><div class=\"hub-chips\">" + chips +
          '<button class="hub-chip" data-unequip="' + slot + '">NONE</button></div>';
      }).join("");
      const row = (label, value) => '<li><b>' + label + "</b><span>" + value + "</span></li>";
      const base = window.spHandling ? window.spHandling.sheet(cur.weapon) : stats;
      const cmp = at.compare(stats, base);
      const cmpRows = cmp.slice(0, 6).map((r) =>
        '<li><b>' + r.label + '</b><span class="' + (r.winner > 0 ? "up" : r.winner < 0 ? "down" : "") + '">' + r.a + " / " + r.b + "</span></li>").join("");
      return (
        '<p class="hub-note">ATTACHMENTS CHANGE HANDLING ONLY \u2014 NEVER DAMAGE. LOADOUTS APPLY ON THE NEXT DEPLOY.</p>' +
        '<div class="hub-chips">' + slotChips + '</div>' +
        '<h3>PRIMARY</h3><div class="hub-chips">' + weapons + "</div>" +
        '<div class="hub-cols"><div><h3>ATTACHMENTS</h3>' + slots + "</div>" +
        '<div><h3>' + esc(cur.name) + " STATS</h3><ul class=\"hub-kv\">" +
        row("MAGAZINE", stats.mag + " RND") + row("CADENCE", stats.rpm + " RPM") +
        row("RELOAD", stats.reload.toFixed(2) + "s") + row("TACTICAL", stats.tactical.toFixed(2) + "s") +
        row("ADS", stats.ads.toFixed(2) + "s") + row("SPRINT FIRE", stats.sprintToFire.toFixed(2) + "s") +
        row("MOBILITY", stats.move.toFixed(2) + "x") +
        '</ul><h3>VS STOCK (RIG / BASE)</h3><ul class="hub-kv">' + cmpRows + "</ul></div></div>"
      );
    }

    // ---- social -----------------------------------------------------------
    function socialView() {
      const soc = window.__social;
      if (!soc) return '<p class="hub-empty">NO SOCIAL DATA</p>';
      const party = soc.party();
      const friends = soc.friends();
      const recent = soc.recent(6);
      const friendRows = friends.length ? friends.map((f) =>
        '<li><b>' + esc(f.name) + '</b><span>FRIEND</span><em><button class="set-toggle" data-unfriend="' + esc(f.name) + '">REMOVE</button></em></li>').join("")
        : '<li><span>NO FRIENDS YET</span></li>';
      const recentRows = recent.length ? recent.map((r) =>
        '<li><b>' + esc(r.name) + '</b><span>' + r.matches + " MATCH" + (r.matches === 1 ? "" : "ES") + '</span><em>' +
        (r.friend ? "ADDED" : '<button class="set-toggle" data-friend="' + esc(r.name) + '">ADD</button>') +
        '<button class="set-toggle" data-report="' + esc(r.name) + '">REPORT</button></em></li>').join("")
        : '<li><span>NO RECENT PLAYERS</span></li>';
      const partyBox = party
        ? '<div class="hub-code"><small>PARTY CODE</small><b>' + esc(party.code) + '</b><span>' + party.members.length + " MEMBERS \u00b7 LEADER " + esc(party.leader) + '</span>' +
          '<div class="hub-chips"><button class="hub-chip" data-party="leave">LEAVE</button>' +
          party.invites.map((n) => '<button class="hub-chip" data-accept="' + esc(n) + '">ACCEPT ' + esc(n) + '</button>').join("") + "</div></div>"
        : '<div class="hub-code\"><small>NO PARTY</small><b>SOLO</b><span>CREATE A CODE OR JOIN ONE BELOW</span>' +
          '<div class="hub-chips"><button class="hub-chip" data-party="create">CREATE PARTY</button></div></div>';
      return (
        '<p class="hub-note">FRIENDS, PARTIES AND REPORTS STAY ON THIS DEVICE. A PARTY CODE IS THE MULTIPLAYER ROOM TO JOIN.</p>' +
        partyBox +
        '<div class="hub-cols"><div><h3>FRIENDS</h3><ul class="hub-rows">' + friendRows + '</ul></div>' +
        '<div><h3>RECENT PLAYERS</h3><ul class="hub-rows">' + recentRows + "</ul>" +
        '<div class="hub-chips"><input class="set-text" data-party-code maxlength="10" placeholder="PARTY CODE"><button class="hub-chip" data-party="join">JOIN</button></div></div></div>'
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
      const spawns = (window.SP_SPAWN_ZONES || []).map((z) =>
        '<button class="hub-chip ' + ((window.__spawnChoice || 0) === z.id ? "is-on" : "") + '" data-spawn="' + z.id + '" title="' + esc(z.blurb) + '">' + esc(z.name) + "</button>").join("");
      return '<p class="hub-note">MODES AND SPAWNS APPLY WHEN YOU DEPLOY FROM THE LOBBY.</p><div class="hub-ops">' + list + "</div>" +
        '<h3>SPAWN ZONE</h3><div class="hub-chips">' + spawns + "</div>";
    }

    function keybindRows() {
      if (!keys) return '<p class="hub-empty">NO KEYBIND DATA</p>';
      const map = keys.get();
      const note = '<p class="hub-note">Click rebind, then press a key or mouse button. Esc cancels, Ctrl+Z takes back a recent change.</p>';
      let group = "";
      return note + keys.actions().map((a) => {
        let head = "";
        if (a.group !== group) { group = a.group; head = '<h4 class="set-sub">' + group + "</h4>"; }
        const code = map[a.id];
        const active = binding === a.id;
        return head + '<div class="set-row"><b>' + sc(esc(a.label)) + '</b><span class="set-code' + (code ? "" : " off") + '">' +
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
      fov: 1, sharpness: 5,
      hitScale: 0.05, hitRotation: 1, hitDuration: 10, hitOpacity: 0.05,
      dmgScale: 0.05, dmgDuration: 50, lowHealthAt: 0.05,
      cxOpacity: 0.05, cxDot: 1, cxLength: 1, cxThickness: 1, cxGap: 1,
      cxOutline: 1, cxSpread: 0.05, cxAdsScale: 0.05, hudScale: 0.05,
    };

    function fmt(key, v) {
      if (key === "fov") return Math.round(v) + "\u00b0";
      if (key === "sharpness") return Math.round(v) + "%";
      if (key === "hitRotation") return Math.round(v) + "\u00b0";
      if (key === "hitDuration") return Math.round(v) + "ms";
      if (key === "dmgDuration") return (Number(v) / 1000).toFixed(2) + "s";
      if (key === "lowHealthAt") return Math.round(v * 100) + "% HP";
      if (/^(cxDot|cxLength|cxThickness|cxGap|cxOutline)$/.test(key)) return Math.round(v) + "px";
      if (/^(hitScale|dmgScale|cxAdsScale|hudScale|cxSpread)$/.test(key)) return Number(v).toFixed(2) + "x";
      if (key === "sensitivity" || key === "adsSensitivity" || key === "padSensitivity" || key === "carrySensitivity") return Number(v).toFixed(2) + "x";
      if (key === "padDeadzone" || key === "padTrigger") return Number(v).toFixed(2);
      return Math.round(v * 100) + "%";
    }

    // Labels are authored in caps; show them in sentence case, keeping acronyms.
    const sc = (t) => { const l = t.toLowerCase().replace(/^./, (m) => m.toUpperCase()); return l.replace(/\b(hud|ads|fov|hp|rt|lt|lb|rb)\b/gi, (m) => m.toUpperCase()); };
    const fill = (r, v) => { const p = ((v - r[0]) / ((r[1] - r[0]) || 1)) * 100; return Math.max(0, Math.min(100, p)).toFixed(1) + "%"; };

    // Plain-language guide: what a series asks of you, the moves the control
    // list cannot explain, and what each settings row actually changes.
    function guideView() {
      let target = 10;
      if (window.__battle && window.__battle.state) {
        try { const st = window.__battle.state(); if (st && st.target) target = st.target; } catch (e) { /* lobby */ }
      }
      const row = (label, text) =>
        '<div class="set-row"><b>' + esc(label) + '</b><span>' + esc(text) + "</span></div>";
      const keyGroups = () => {
        if (!keys) return "";
        const map = keys.get();
        const groups = [];
        for (const a of keys.actions()) {
          let g = groups.find((x) => x.name === a.group);
          if (!g) groups.push((g = { name: a.group, list: [] }));
          g.list.push(a);
        }
        return groups.map((g) =>
          '<h4 class="set-sub">' + esc(sc(g.name)) + '</h4><ul class="guide-keys">' +
          g.list.map((a) => '<li class="guide-key"><span>' + esc(sc(a.label)) + "</span><kbd>" +
            esc(keys.label(map[a.id] || a.def)) + "</kbd></li>").join("") + "</ul>").join("");
      };
      return '<p class="hub-note">Read from the live build: the round target, your current keybinds and the settings this panel writes to.</p>' +
        '<div class="guide">' +
          '<div class="set-group"><h3>HOW A SERIES WORKS</h3>' +
            row("Rounds", "First to " + target + " shatters takes the round. Take the majority of rounds to take the series.") +
            row("Shields", "Shields break before health, and a shattered shield is what opens a finisher.") +
            row("Going down", "A downed player is revived when a teammate stands within 3 m for 2.2 s. Otherwise you redeploy on a timer.") +
          "</div>" +
          '<div class="set-group"><h3>MOVEMENT</h3>' +
            row("Slide", "Sprint above 4.6 m/s and press Slide. It keeps your momentum for 0.9 s, can be steered, and jumping out of it gives a crouched takeoff.") +
            row("Carry", "Hold R while looking at a prop to pick it up; release to fling. The tag under the reticle names the prop and its weight.") +
            row("Aim", "Raise the weapon before firing on the move: the aim clip is what keeps the rifle pointed where the reticle is.") +
          "</div>" +
          '<div class="set-group"><h3>TELEKINESIS</h3>' +
            row("Grab", "Look at a prop and hold R. One prop at a time; crates and chairs carry at a walk, desks and panels are heavy and land short.") +
            row("Throw", "Release R. Holding longer charges the throw: the bar above your feet fills, and a full throw flies about twice as fast as a tap.") +
            row("Weight", "Light props fly furthest and hum highest. Heavy props fly slower, hit harder and rumble the pad more.") +
            row("Controllers", "On a pad, click and hold the right stick to grab, release to throw. On a touch screen, hold the GRAB button.") +
            row("Feedback", "A thrown prop that lands on a fighter gets its own marker, and the sound follows the material it hit.") +
            row("Props", "Barrels explode when they break. Extinguishers make smoke. The hanging lamps come off the ceiling.") +
            row("Pickups", "Press R at nothing next to a medkit, ammo crate or dropped rifle and it is pulled in and used.") +
            row("SHATTER", "A props-only mode: no guns, heavy throws, barrels decide rounds.") +
            row("Range", "Three target plates sit behind the spawn. Knock them down with a thrown crate to learn the arc.") +
            row("Flag", "In CTF, aim at the enemy flag from ten metres and press R to pull it to you.") +
          "</div>" +
          '<div class="set-group"><h3>SETTINGS, DECODED</h3>' +
            row("Field of view", "Horizontal degrees. Higher sees more of the room and shrinks targets; lower is tighter.") +
            row("Sharpness", "A 5-tap resolve pass stacked on the quality tier. RTX already resolves at 68% before it reaches the screen.") +
            row("Quality preset", "Auto reads the machine. Ultra and RTX add shadows, reflections and volumetrics; WebGL exposes no native RT cores or frame generation.") +
            row("Colourblind", "Daltonizes the frame: the difference a confusion matrix loses is pushed into channels you can still see.") +
            row("Hitmarkers", "An X is a normal hit, the larger X a headshot, the ring a shield hit. The test buttons fire each one.") +
            row("Dynamic spread", "Opens the reticle with movement and fire. Spread scale sets how far it opens; the ADS scale is separate.") +
            row("Outline", "A dark edge around the reticle so it reads against bright walls.") +
            row("HUD scale", "Scales and fades the match HUD only. The menu keeps its own size.") +
          "</div>" +
          '<div class="set-group"><h3>CONTROLS</h3>' + keyGroups() +
            '<p class="guide-note">Rebind any of these in Settings, Controls.</p>' +
          "</div>" +
        "</div>";
    }

    function settingsView() {
      if (!settings) return '<p class="hub-empty">NO SETTINGS DATA</p>';
      const s = settings.get();
      const toggle = (key, label) =>
        '<div class="set-row"><b>' + sc(label) + '</b><button class="set-toggle' + (s[key] ? " on" : "") + '" data-toggle="' + key + '">' + (s[key] ? "ON" : "OFF") + "</button></div>";
      const range = (key, label) => {
        const r = (settings.RANGES && settings.RANGES[key]) || [0, 1];
        const step = STEP[key] || 0.01;
        return '<label class="set-row"><b>' + sc(label) + '</b><input type="range" data-range="' + key + '" min="' + r[0] + '" max="' + r[1] + '" step="' + step + '" value="' + s[key] + '" style="--p:' + fill(r, s[key]) + '"><em>' + fmt(key, s[key]) + "</em></label>";
      };
      const color = (key, label) =>
        '<label class="set-row"><b>' + sc(label) + '</b><input type="color" class="set-color" data-color="' + key + '" value="' + s[key] + '"><em>' + s[key].toUpperCase() + "</em></label>";
      const seg = (key, label, opts) =>
        '<div class="set-row"><b>' + sc(label) + '</b><div class="set-seg">' + opts.map(([v, text]) =>
          '<button data-enum="' + key + '" data-value="' + v + '" class="' + (s[key] === v ? "is-on" : "") + '">' + text + "</button>").join("") + "</div></div>";

      const tabs = '<div class="set-tabs">' + SET_TABS.map(([id, label]) =>
        '<button data-set-tab="' + id + '" class="' + (setTab === id ? "is-on" : "") + '">' + label + "</button>").join("") + "</div>";

      function videoView() {
        const modes = ["auto", "potato", "low", "balanced", "ultra"];
        const qstate = window.__quality && window.__quality.state ? window.__quality.state() : null;
        if (qstate && qstate.rtxSupported) modes.push("rtx");
        const quality = '<div class="set-seg">' + modes.map((q) =>
          '<button data-quality="' + q + '" class="' + (s.quality === q ? "is-on" : "") + '" title="' +
          (q === "rtx" ? "Desktop-only RTX-class tier: dense ray-marched volumetrics, extra accent lights, glow, full-res sharpen and the strongest AO/SSR" : q === "ultra" ? "High-end appearance: 4K shadows, 512px reflections, full-rate AO/SSR, ray-marched volumetrics, dust" : q === "potato" ? "Integrated-graphics floor: 0.65x pixels, no post chain, 512px shadows, CSS-only vignette and grain" : q === "auto" ? "Detect a profile from this PC" : q + " quality") + '">' + (q === "rtx" ? "RTX" : q.toUpperCase()) + "</button>").join("") + "</div>";
        return '<div class="set-group"><h3>GRAPHICS</h3>' +
          '<p class="hub-note">Potato is the laptop floor: fewer pixels, no post chain, 512px shadows, CSS vignette instead of bloom. Ultra: 4K shadows, 512px reflections, ray-marched volumetrics, full-rate AO/SSR, dust. RTX (desktop) adds 1024px reflections, denser haze, glow and accent lights. WebGL exposes neither native RT cores nor frame generation. F8 shows the frame-time HUD in a match.</p>' +
          '<div class="set-row"><b>' + sc("QUALITY PRESET") + '</b>' + quality + "</div>" +
          range("fov", "FIELD OF VIEW") +
          range("sharpness", "SHARPNESS") +
          seg("colourblind", "COLOURBLIND", [["off", "OFF"], ["protanopia", "PROTAN"], ["deuteranopia", "DEUTAN"], ["tritanopia", "TRITAN"]]) +
          '<p class="hub-note">FOV is horizontal degrees. Sharpness stacks a 5-tap resolve pass on the tier (RTX already resolves its 68% scale). Colourblind daltonizes: the difference a confusion matrix loses is pushed into channels you still see.</p>' +
          toggle("motionBlur", "MOTION BLUR") +
          toggle("shafts", "SUN SHAFTS") +
          toggle("heat", "HEAT HAZE") +
          "</div>";
      }

      function combatView() {
        const test = (kind, label) => '<button class="set-test" data-test-hit="' + kind + '">' + label + "</button>";
        return '<p class="hub-note">All feedback is presentation only. It never changes damage.</p>' +
          '<div class="set-group"><h3>HIT CONFIRMATION</h3>' +
          '<div class="set-stage"><div class="hm-preview" id="hm-preview"></div><span>PREVIEW</span></div>' +
          toggle("hitmarkers", "HITMARKERS") +
          toggle("hitHeadMarker", "SEPARATE HEADSHOT MARKER") +
          toggle("hitElimMarker", "SEPARATE ELIMINATION MARKER") +
          toggle("hitSound", "HIT CONFIRMATION SOUND") +
          toggle("propMarkers", "PROP IMPACT MARKER") +
          range("hitScale", "MARKER SIZE") +
          range("hitRotation", "MARKER ROTATION") +
          range("hitDuration", "MARKER DURATION") +
          range("hitOpacity", "MARKER OPACITY") +
          color("hitColor", "NORMAL HIT COLOUR") +
          color("hitCritColor", "CRITICAL HIT COLOUR") +
          color("hitShieldColor", "SHIELD HIT COLOUR") +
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
          '<label class="set-row"><b>Elimination text</b><input type="text" class="set-text" data-text="eliminationText" maxlength="16" value="' + esc(s.eliminationText) + '"></label>' +
          "</div>";
      }

      function crosshairView() {
        return '<p class="hub-note">The reticle updates live. Spread still follows the weapon.</p>' +
          '<div class="set-group"><h3>CROSSHAIR</h3>' +
          '<div class="set-stage"><div id="cx-preview" class="cx-root"></div><span>PREVIEW</span></div>' +
          toggle("crosshair", "SHOW CROSSHAIR") +
          seg("cxShape", "SHAPE", [["cross", "CROSS"], ["dot", "DOT"], ["ring", "RING"], ["burst", "BURST"]] ) +
          color("cxColor", "COLOUR") +
          range("cxOpacity", "OPACITY") +
          range("cxDot", "DOT SIZE") +
          range("cxLength", "BAR LENGTH") +
          range("cxThickness", "BAR THICKNESS") +
          range("cxGap", "CENTER GAP") +
          range("cxOutline", "OUTLINE") +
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
          toggle("minimap", "MINIMAP") +
          toggle("tkHud", "TELEKINESIS HUD") +
          toggle("streamer", "STREAMER MODE") +
          range("shakeScale", "SCREEN SHAKE") +
          "</div>" +
          '<p class="hub-note">HUD scale and opacity apply to the match HUD. The menu always stays legible.</p>';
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
          '<p class="hub-note">A JUMP \u00b7 B SLIDE \u00b7 X ABILITY \u00b7 Y GRENADE \u00b7 LB SHARD \u00b7 RB FINISHER \u00b7 R3 GRAB (HOLD) \u00b7 RT FIRE \u00b7 LT AIM \u00b7 STICKS MOVE/LOOK \u00b7 D-PAD SLOTS \u00b7 BACK STATS.</p></div>' +
          '<div class="set-group"><h3>TELEKINESIS</h3>' +
          range("carrySensitivity", "CARRY SENSITIVITY") +
          toggle("grabToggle", "PRESS TO GRAB (NOT HOLD)") +
          toggle("carrySway", "CARRY SWAY") +
          '<p class="hub-note">Carry sensitivity is a multiplier on your look speed while a prop is held. With press-to-grab on, R picks the prop up and R again throws it.</p></div>';
      }

      const page = setTab === "video" ? videoView()
        : setTab === "crosshair" ? crosshairView()
        : setTab === "hud" ? hudView()
        : setTab === "audio" ? audioView()
        : setTab === "controls" ? controlsView()
        : combatView();

      const profs = (settings.profiles ? settings.profiles() : []).map((p) =>
        '<div class="hub-chips"><b style="min-width:64px">PROFILE ' + (p.index + 1) + '</b>' +
        '<button class="hub-chip" data-profile-save="' + p.index + '">SAVE</button>' +
        '<button class="hub-chip" data-profile-load="' + p.index + '"' + (p.saved ? "" : " disabled") + '>LOAD</button>' +
        '<span class="hub-note">' + (p.saved ? "SAVED" : "EMPTY") + "</span></div>").join("");
      return '<p class="hub-note">Saved on this device. Everything applies immediately.</p>' +
        '<div class="set-shell">' + tabs + '<div class="set-page">' + page +
        '<div class="set-group"><h3>SETTINGS PROFILES</h3>' + profs + "</div>" +
        '<button class="hub-primary" data-reset="1">RESET TO DEFAULTS</button></div></div>';
    }

    // The crosshair preview mirrors the live reticle; paint it after every
    // render and after every slider tick.
    function paintPreview() {
      if (tab !== "settings") return;
      const cx = body.querySelector("#cx-preview");
      if (cx && window.__crosshair && window.__crosshair.preview) window.__crosshair.preview(cx);
      const hm = body.querySelector("#hm-preview");
      if (hm && !hm.children.length && window.__combat) {
        window.__combat.hit({ root: hm, head: true, shield: false, quiet: true, hold: true });
      }
    }

    function render() {
      stopPadWatch();
      title.textContent = tab.toUpperCase();
      root.querySelectorAll("[data-tab]").forEach((b) => b.classList.toggle("is-on", b.dataset.tab === tab));
      body.innerHTML = tab === "career" ? careerView()
        : tab === "pass" ? passView()
        : tab === "armoury" ? armouryView()
        : tab === "loadout" ? loadoutView()
        : tab === "ranked" ? rankedView()
        : tab === "social" ? socialView()
        : tab === "guide" ? guideView()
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
      const profSave = t.closest("[data-profile-save]");
      if (profSave && settings && settings.saveProfile) { settings.saveProfile(profSave.dataset.profileSave); return render(); }
      const profLoad = t.closest("[data-profile-load]");
      if (profLoad && settings && settings.loadProfile) { settings.loadProfile(profLoad.dataset.profileLoad); return render(); }
      const loadoutBtn = t.closest("[data-loadout]");
      if (loadoutBtn && window.__attachments) { window.__attachments.setActive(Number(loadoutBtn.dataset.loadout)); return render(); }
      const lgun = t.closest("[data-lgun]");
      if (lgun && window.__attachments) {
        window.__attachments.setWeapon(lgun.dataset.lgun);
        try { localStorage.setItem("shatter.gun", lgun.dataset.lgun); } catch (err) { /* ignore */ }
        return render();
      }
      const attach = t.closest("[data-attach]");
      if (attach && window.__attachments) {
        const at = window.__attachments;
        const id = attach.dataset.attach;
        const found = (at.ATTACHMENTS || []).find((x) => x.id === id);
        if (found) {
          if (at.slot().attachments[found.slot] === id) at.unequip(found.slot);
          else at.equip(id);
        }
        return render();
      }
      const unequip = t.closest("[data-unequip]");
      if (unequip && window.__attachments) { window.__attachments.unequip(unequip.dataset.unequip); return render(); }
      const spawnBtn = t.closest("[data-spawn]");
      if (spawnBtn) {
        window.__spawnChoice = Number(spawnBtn.dataset.spawn) || 0;
        try { localStorage.setItem("shatter.spawn", String(window.__spawnChoice)); } catch (err) { /* ignore */ }
        return render();
      }
      const friendBtn = t.closest("[data-friend]");
      if (friendBtn && window.__social) { window.__social.addFriend(friendBtn.dataset.friend); return render(); }
      const unfriendBtn = t.closest("[data-unfriend]");
      if (unfriendBtn && window.__social) { window.__social.removeFriend(unfriendBtn.dataset.unfriend); return render(); }
      const reportBtn = t.closest("[data-report]");
      if (reportBtn && window.__social) { window.__social.report(reportBtn.dataset.report, "PLAYER REPORT"); return render(); }
      const acceptBtn = t.closest("[data-accept]");
      if (acceptBtn && window.__social) { window.__social.acceptInvite(acceptBtn.dataset.accept); return render(); }
      const partyBtn = t.closest("[data-party]");
      if (partyBtn && window.__social) {
        const action = partyBtn.dataset.party;
        if (action === "create") window.__social.createParty("YOU");
        else if (action === "leave") window.__social.leaveParty("YOU");
        else if (action === "join") {
          const input = body.querySelector("[data-party-code]");
          const result = window.__social.joinParty(input ? input.value : "", "YOU");
          if (!result.ok && input) input.value = "";
        }
        return render();
      }
      const weeklyBtn = t.closest("[data-weekly]");
      if (weeklyBtn && window.__challenges && progress) {
        window.__challenges.claim(weeklyBtn.dataset.weekly, progress.line(), (n) => progress.addXp(n));
        return render();
      }
      const milestoneBtn = t.closest("[data-milestone]");
      if (milestoneBtn && window.__challenges && progress) {
        window.__challenges.claimMilestone(milestoneBtn.dataset.milestone, progress.line(), (n) => progress.addXp(n));
        return render();
      }
      const careerPrestige = t.closest("[data-prestige-career]");
      if (careerPrestige && window.__challenges && progress) {
        window.__challenges.takePrestige(progress.line());
        return render();
      }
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
        r.style.setProperty("--p", fill([Number(r.min), Number(r.max)], Number(r.value)));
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
