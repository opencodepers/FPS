// Per-profile saves.
//
// Career, loadouts, season pass, challenges, rank and friends belong to the
// signed-in profile; graphics, keybinds, mode and the last weapon belong to the
// device. This module sits in front of the saving modules (it loads first) and
// hands them a scoped key, e.g. "shatter.progress.v1::u:nova".
//
// The save that shipped before accounts was one global set of keys. It is moved
// into the first profile that signs in, once, so nobody loses their level.
(() => {
  "use strict";

  const SESSION = "shatter.session.v1";
  const ADOPTED = "shatter.save.adopted.v1";

  // Everything a profile owns. Keep in sync with the modules that save it.
  const SCOPED = [
    "shatter.progress.v1",
    "shatter.loadout.v1",
    "shatter.pass.v1",
    "shatter.challenges.v1",
    "shatter.competitive.v1",
    "shatter.social.v1",
    "shatter.rank.v1",
  ];

  function session() {
    try {
      const raw = localStorage.getItem(SESSION);
      return raw ? JSON.parse(raw) : null;
    } catch (e) {
      return null;
    }
  }

  // Accounts use the login name, so renaming the display name keeps the save.
  // Guests share one guest save; a random guest name is not a login.
  function id() {
    const s = session();
    if (!s) return "";
    if (s.type === "guest") return s.name ? "guest" : "";
    return s.user ? "u:" + String(s.user).toLowerCase() : "";
  }

  function key(base) {
    const who = id();
    return who ? base + "::" + who : base;
  }

  function adopt() {
    const who = id();
    if (!who) return false;
    try {
      if (localStorage.getItem(ADOPTED)) return false;
      localStorage.setItem(ADOPTED, who);
      for (const base of SCOPED) {
        const legacy = localStorage.getItem(base);
        if (legacy == null || localStorage.getItem(base + "::" + who) != null) continue;
        localStorage.setItem(base + "::" + who, legacy);
      }
      return true;
    } catch (e) {
      return false;
    }
  }

  // A session restored on load gets the pre-account save before any module reads.
  adopt();

  window.SPProfile = { id, key, adopt, scoped: SCOPED.slice() };
})();
