// Account tests: creation, duplicate names, hashing, sign-in, rename, guest.
// The gate UI is DOM; js/account.js exports the rules as window.SPAccountCore,
// so this runs in plain Node with a storage and document stub.
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const store = new Map();
global.window = global;
global.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
};
global.document = {
  getElementById: () => null,
  querySelector: () => null,
  querySelectorAll: () => [],
  addEventListener() {},
  dispatchEvent() {},
  body: { classList: { add() {}, remove() {}, contains: () => false } },
};
global.CustomEvent = class CustomEvent {
  constructor(type, opts) { this.type = type; Object.assign(this, opts || {}); }
};

vm.runInThisContext(fs.readFileSync(path.join(__dirname, "..", "js", "profile.js"), "utf8"));
vm.runInThisContext(fs.readFileSync(path.join(__dirname, "..", "js", "account.js"), "utf8"));
const A = window.SPAccountCore;

let passed = 0;
function check(ok, label, detail) {
  if (!ok) {
    console.error("FAIL " + label + (detail ? "  (" + detail + ")" : ""));
    process.exitCode = 1;
    return;
  }
  passed++;
  console.log("PASS " + label + (detail ? "  (" + detail + ")" : ""));
}

const accounts = () => JSON.parse(store.get("shatter.accounts.v1") || "{}");

(async () => {
  check(A != null, "account rules are exported");
  check(A.session() === null, "no session on a fresh profile");
  check(typeof window.SPProfile === "object", "profile scope is exported");
  check(window.SPProfile.key("shatter.progress.v1") === "shatter.progress.v1", "no session keeps the old key");

  // The build before accounts kept one global save; it should move into the
  // first profile that signs in.
  store.set("shatter.progress.v1", JSON.stringify({ xp: 900, kills: 12 }));

  // ---- creation ----------------------------------------------------------
  const made = await A.create("Nova", "orbit-7");
  check(made.ok === true, "create with a valid name and password");
  check(A.session().type === "account" && A.session().display === "Nova", "creating signs the player in");
  check(store.get("shatter.name") === "Nova", "display name is shared with the game");
  check(window.SPProfile.id() === "u:nova", "the profile id is the login name");
  check(window.SPProfile.key("shatter.progress.v1") === "shatter.progress.v1::u:nova", "saves are scoped per account");
  check(window.SPProfile.adopt() === true, "the pre-account save is adopted once");
  check(JSON.parse(store.get("shatter.progress.v1::u:nova")).xp === 900, "legacy progress lands in the account save");
  check(window.SPProfile.adopt() === false, "the legacy save is only adopted once");

  const row = accounts().nova;
  check(!!row && row.user === "Nova", "account row is keyed by the lowercase username");
  check(row.salt.length === 32, "each account gets a 16-byte salt", row.salt);
  check(/^(pbkdf2|fnv1a):/.test(row.hash), "password is stored as a hash", row.hash.slice(0, 18));
  check(!JSON.stringify(accounts()).includes("orbit-7"), "the password never reaches storage");

  check((await A.create("nova", "another-1")).field === "user", "usernames are unique regardless of case");
  check((await A.create("Al", "long-enough")).field === "user", "short usernames are rejected");
  check((await A.create("Rook", "12345")).field === "pass", "short passwords are rejected");
  check((await A.create("guest one", "long-enough")).field === "user", "the guest prefix is reserved");
  check((await A.create("Rook", "orbit-7")).ok === true, "a second account can be made");
  check(accounts().rook.hash !== row.hash, "the same password hashes differently per salt");
  check(store.get("shatter.progress.v1::u:rook") === undefined, "a new account starts without the old save");

  // ---- sign out and back in ---------------------------------------------
  A.signOut();
  check(A.session() === null, "sign out clears the session");
  check(A.list().length === 2, "accounts survive sign out");

  const wrong = await A.signIn("nova", "not-the-password");
  check(wrong.ok === false, "a wrong password is refused");
  check(wrong.error === "WRONG USERNAME OR PASSWORD.", "the error does not reveal which field failed");

  const back = await A.signIn("NOVA", "orbit-7");
  check(back.ok === true, "sign-in ignores username case");
  check(A.session().display === "Nova", "sign-in restores the profile");

  // ---- rename ------------------------------------------------------------
  const renamed = A.rename("NOVA");
  check(renamed.ok === true && A.session().display === "NOVA", "rename updates the session");
  check(accounts().nova.display === "NOVA", "rename is saved on the account");
  check(store.get("shatter.name") === "NOVA", "rename reaches the game's name");

  A.signOut();
  await A.signIn("nova", "orbit-7");
  check(A.session().display === "NOVA", "the renamed profile comes back on the next sign-in");

  // ---- guest -------------------------------------------------------------
  A.signOut();
  const guest = A.guest();
  check(guest.type === "guest", "guest play needs no password");
  check(/^GUEST \d{4}$/.test(guest.display), "guest gets a readable name", guest.display);
  check(window.SPProfile.id() === "guest", "guest has its own profile slot");
  check(window.SPProfile.key("shatter.progress.v1") === "shatter.progress.v1::guest", "guest saves are separate from accounts");
  check(A.rename("GUEST ACE").ok === true, "a guest can rename");
  check(A.session().display === "GUEST ACE", "the guest name sticks");
  A.signOut();
  check(A.session() === null, "a guest session can be signed out");

  // ---- persistence -------------------------------------------------------
  await A.signIn("Nova", "orbit-7");
  const reloaded = vm.runInThisContext(
    fs.readFileSync(path.join(__dirname, "..", "js", "account.js"), "utf8"));
  void reloaded;
  check(A.session() !== null, "the session still resolves after a reload");
  check(window.SPProfile.key("shatter.progress.v1") === "shatter.progress.v1::u:nova", "a restored session points at the same save");

  // ---- password ----------------------------------------------------------
  const wrongCurrent = await A.changePassword("nope", "orbit-8");
  check(wrongCurrent.ok === false, "changing the password needs the current one");
  check(wrongCurrent.error === "CURRENT PASSWORD IS WRONG.", "the password error names the field");
  check((await A.changePassword("orbit-7", "123")).ok === false, "a short new password is refused");
  const changedPass = await A.changePassword("orbit-7", "orbit-8");
  check(changedPass.ok === true, "the password can be changed");
  A.signOut();
  check((await A.signIn("Nova", "orbit-7")).ok === false, "the old password stops working");
  check((await A.signIn("nova", "orbit-8")).ok === true, "the new password signs in");

  // ---- deletion ----------------------------------------------------------
  const removed = A.remove();
  check(removed.ok === true, "a profile can be deleted");
  check(A.session() === null, "deleting signs the profile out");
  check(accounts().nova === undefined, "the account row is gone");
  check(store.get("shatter.progress.v1::u:nova") === undefined, "deleting removes the profile's save");

  // ---- guest to account --------------------------------------------------
  A.guest();
  store.set("shatter.progress.v1::guest", JSON.stringify({ xp: 77 }));
  const carried = await A.create("Carry", "carry-1");
  check(carried.ok === true, "a guest can make an account");
  check(JSON.parse(store.get("shatter.progress.v1::u:carry")).xp === 77, "the guest save moves to the new account");
  check(window.SPProfile.id() === "u:carry", "the new account becomes the active profile");

  if (!process.exitCode) console.log("\nALL " + passed + " ACCOUNT CHECKS PASSED");
})();
