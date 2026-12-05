// Social: friends, recent players, parties and reports. Everything is local to
// this device; a room code is the one thing that crosses machines, and it is
// just the multiplayer room name the lobby already joins.
//
// Pure logic plus a storage shim.
(() => {
  "use strict";

  const KEY = window.SPProfile ? window.SPProfile.key("shatter.social.v1") : "shatter.social.v1";
  const RECENT_MAX = 12;
  const REPORTS_MAX = 20;
  const CODE_RE = /^[A-Z0-9]{4,10}$/;

  const clean = (name) => String(name == null ? "" : name).trim().replace(/[<>]/g, "").slice(0, 18).toUpperCase();

  // Codes avoid vowels so a code can never spell a word by accident.
  const ALPHABET = "BCDFGHJKLMNPQRSTVWXYZ23456789";
  function makeCode(seed) {
    let n = Math.abs(Math.floor(seed || Date.now()));
    let out = "";
    for (let i = 0; i < 5; i++) {
      out += ALPHABET[n % ALPHABET.length];
      n = Math.floor(n / ALPHABET.length) + 7;
    }
    return out;
  }

  function create(opts) {
    const o = opts || {};
    const store = o.storage !== undefined
      ? o.storage
      : (() => { try { return window.localStorage; } catch (e) { return null; } })();
    const clock = o.now || (() => Date.now());

    const blank = () => ({ friends: [], recent: [], reports: [], party: null, seen: {} });
    let s = blank();

    function load() {
      try {
        const raw = store && store.getItem(KEY);
        if (!raw) return;
        const next = Object.assign(blank(), JSON.parse(raw));
        next.friends = Array.isArray(next.friends) ? next.friends.filter(Boolean).map(clean).filter(Boolean).slice(0, 40) : [];
        next.recent = Array.isArray(next.recent) ? next.recent.filter((r) => r && r.name).slice(0, RECENT_MAX) : [];
        next.reports = Array.isArray(next.reports) ? next.reports.slice(-REPORTS_MAX) : [];
        next.seen = next.seen && typeof next.seen === "object" ? next.seen : {};
        s = next;
      } catch (e) {
        s = blank();
      }
    }

    function save() {
      try { if (store) store.setItem(KEY, JSON.stringify(s)); } catch (e) { /* storage off */ }
    }

    // ---- friends ---------------------------------------------------------
    function friends() {
      return s.friends.map((name) => ({ name, online: false, lastSeen: s.seen[name] || null }));
    }

    function addFriend(name) {
      const n = clean(name);
      if (!n || s.friends.includes(n)) return false;
      s.friends.push(n);
      s.friends.sort();
      save();
      return true;
    }

    function removeFriend(name) {
      const n = clean(name);
      const i = s.friends.indexOf(n);
      if (i < 0) return false;
      s.friends.splice(i, 1);
      save();
      return true;
    }

    const isFriend = (name) => s.friends.includes(clean(name));

    // ---- recent players --------------------------------------------------
    function notePlayed(name, detail) {
      const n = clean(name);
      if (!n) return null;
      s.seen[n] = clock();
      const row = s.recent.find((r) => r.name === n);
      if (row) {
        row.at = clock();
        row.matches = (row.matches || 0) + 1;
        if (detail && detail.team != null) row.team = detail.team;
      } else {
        s.recent.unshift({ name: n, at: clock(), matches: 1, team: detail && detail.team != null ? detail.team : null });
      }
      s.recent = s.recent.slice(0, RECENT_MAX);
      save();
      return n;
    }

    function recent(limit) {
      const n = limit == null ? RECENT_MAX : Math.max(1, Math.round(limit));
      return s.recent.slice(0, n).map((r) => Object.assign({ friend: isFriend(r.name) }, r));
    }

    function clearRecent() {
      s.recent = [];
      save();
    }

    // ---- parties ---------------------------------------------------------
    // A party is a named room code; the lobby's multiplayer room of the same
    // name is what actually puts the players together.
    function party() {
      return s.party ? JSON.parse(JSON.stringify(s.party)) : null;
    }

    function createParty(leader) {
      const name = clean(leader) || "LEADER";
      const p = {
        code: makeCode(clock()),
        leader: name,
        members: [name],
        invites: [],
        createdAt: clock(),
      };
      s.party = p;
      save();
      return party();
    }

    function joinParty(code, name) {
      const c = String(code || "").toUpperCase().trim();
      const n = clean(name) || "OPERATOR";
      if (!CODE_RE.test(c)) return { ok: false, reason: "invalid code" };
      if (!s.party || s.party.code !== c) s.party = { code: c, leader: n, members: [], invites: [], createdAt: clock() };
      if (!s.party.members.includes(n)) s.party.members.push(n);
      save();
      return { ok: true, party: party() };
    }

    function leaveParty(name) {
      const n = clean(name);
      if (!s.party) return false;
      s.party.members = s.party.members.filter((m) => m !== n);
      // The party survives its leader: leadership passes to the next member
      // rather than kicking everyone back to the lobby.
      if (s.party.leader === n && s.party.members.length) s.party.leader = s.party.members[0];
      if (!s.party.members.length) s.party = null;
      save();
      return true;
    }

    function invite(name) {
      const n = clean(name);
      if (!s.party || !n) return false;
      if (!s.party.invites.includes(n) && !s.party.members.includes(n)) s.party.invites.push(n);
      save();
      return true;
    }

    function acceptInvite(name) {
      const n = clean(name);
      if (!s.party) return false;
      if (!s.party.invites.includes(n)) return false;
      s.party.invites = s.party.invites.filter((x) => x !== n);
      if (!s.party.members.includes(n)) s.party.members.push(n);
      save();
      return true;
    }

    // The lobby can read a invite from the URL, e.g. ?party=KX4PZ.
    function partyFromUrl(search) {
      const m = /[?&]party=([A-Za-z0-9]{4,10})/.exec(String(search || ""));
      return m ? m[1].toUpperCase() : null;
    }

    // ---- reports and profiles -------------------------------------------
    function report(name, reason) {
      const n = clean(name);
      if (!n) return false;
      s.reports.push({ name: n, reason: String(reason || "OTHER").slice(0, 24).toUpperCase(), at: clock() });
      s.reports = s.reports.slice(-REPORTS_MAX);
      save();
      return true;
    }

    function reports() {
      return s.reports.slice();
    }

    function profile(name) {
      const n = clean(name);
      if (!n) return null;
      const row = s.recent.find((r) => r.name === n) || null;
      return {
        name: n,
        friend: isFriend(n),
        matches: row ? row.matches || 1 : 0,
        lastSeen: s.seen[n] || null,
        reports: s.reports.filter((r) => r.name === n).length,
      };
    }

    load();
    return {
      friends, addFriend, removeFriend, isFriend,
      notePlayed, recent, clearRecent,
      party, createParty, joinParty, leaveParty, invite, acceptInvite, partyFromUrl,
      report, reports, profile,
      state: () => JSON.parse(JSON.stringify(s)),
    };
  }

  window.createSocial = create;
  window.spPartyCode = makeCode;
})();
