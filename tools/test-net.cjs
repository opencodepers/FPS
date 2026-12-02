// Relay test: real sockets against server.mjs, no dependencies.
// node tools/test-net.cjs
const net = require("node:net");
const path = require("node:path");
const crypto = require("node:crypto");
const { spawn } = require("node:child_process");

const PORT = 5311;
let passed = 0;
let failed = 0;

function check(name, ok, detail) {
  if (ok) {
    passed++;
    console.log("PASS " + name + (detail ? "  (" + detail + ")" : ""));
  } else {
    failed++;
    console.log("FAIL " + name + (detail ? "  (" + detail + ")" : ""));
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function maskFrame(text) {
  const data = Buffer.from(text);
  const mask = crypto.randomBytes(4);
  const len = data.length;
  let head;
  if (len < 126) {
    head = Buffer.from([0x81, 0x80 | len]);
  } else {
    head = Buffer.alloc(4);
    head[0] = 0x81;
    head[1] = 0x80 | 126;
    head.writeUInt16BE(len, 2);
  }
  const body = Buffer.alloc(len);
  for (let i = 0; i < len; i++) body[i] = data[i] ^ mask[i & 3];
  return Buffer.concat([head, mask, body]);
}

// Minimal client: handshake, masked frames out, unmasked frames in.
function client(room, name) {
  return new Promise((resolve, reject) => {
    const sock = net.connect(PORT, "127.0.0.1");
    const msgs = [];
    const waiters = [];
    let buf = Buffer.alloc(0);
    let open = false;

    const api = {
      msgs,
      send: (obj) => sock.write(maskFrame(JSON.stringify(obj))),
      latest(type) {
        const list = msgs.filter((m) => m.t === type);
        return list.length ? list[list.length - 1] : null;
      },
      waitFor(type, ms = 3000) {
        const hit = msgs.find((m) => m.t === type && !m._seen);
        if (hit) {
          hit._seen = true;
          return Promise.resolve(hit);
        }
        return new Promise((res, rej) => {
          const timer = setTimeout(() => rej(new Error("timeout: " + type)), ms);
          waiters.push({ type, res, timer });
        });
      },
      close: () => sock.destroy(),
    };

    sock.on("connect", () => {
      const key = crypto.randomBytes(16).toString("base64");
      sock.write(
        "GET /ws?room=" + room + "&name=" + name + " HTTP/1.1\r\n" +
        "Host: 127.0.0.1\r\n" +
        "Upgrade: websocket\r\n" +
        "Connection: Upgrade\r\n" +
        "Sec-WebSocket-Key: " + key + "\r\n" +
        "Sec-WebSocket-Version: 13\r\n\r\n"
      );
    });

    sock.on("data", (chunk) => {
      buf = Buffer.concat([buf, chunk]);
      if (!open) {
        const end = buf.indexOf("\r\n\r\n");
        if (end < 0) return;
        const head = buf.subarray(0, end).toString();
        buf = buf.subarray(end + 4);
        if (!/ 101 /.test(head)) {
          reject(new Error(head.split("\r\n")[0]));
          return;
        }
        open = true;
        resolve(api);
      }
      while (buf.length >= 2) {
        const opcode = buf[0] & 0x0f;
        let len = buf[1] & 0x7f;
        let off = 2;
        if (len === 126) {
          if (buf.length < 4) return;
          len = buf.readUInt16BE(2);
          off = 4;
        } else if (len === 127) {
          if (buf.length < 10) return;
          len = Number(buf.readBigUInt64BE(2));
          off = 10;
        }
        if (buf.length < off + len) return;
        const payload = buf.subarray(off, off + len);
        buf = buf.subarray(off + len);
        if (opcode !== 0x1) continue;
        let msg;
        try {
          msg = JSON.parse(payload.toString("utf8"));
        } catch {
          continue;
        }
        msgs.push(msg);
        for (let i = waiters.length - 1; i >= 0; i--) {
          if (waiters[i].type !== msg.t) continue;
          msg._seen = true;
          clearTimeout(waiters[i].timer);
          waiters[i].res(msg);
          waiters.splice(i, 1);
        }
      }
    });
    sock.on("error", reject);
  });
}

function startServer() {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ["server.mjs"], {
      cwd: path.join(__dirname, ".."),
      env: { ...process.env, PORT: String(PORT) },
      stdio: ["ignore", "pipe", "pipe"],
    });
    const timer = setTimeout(() => reject(new Error("server did not start")), 8000);
    child.stdout.on("data", (d) => {
      if (!/running/.test(d.toString())) return;
      clearTimeout(timer);
      resolve(child);
    });
    child.stderr.on("data", (d) => process.stderr.write(d));
  });
}

(async () => {
  const server = await startServer();
  let a = null;
  let b = null;
  let c = null;
  try {
    a = await client("lobby-test", "ALPHA");
    const youA = await a.waitFor("you");
    check("first operator gets an id", Number.isInteger(youA.id) && youA.id > 0, "id=" + youA.id);
    check("first operator lands on team 0", youA.team === 0, "team=" + youA.team);

    b = await client("lobby-test", "BRAVO");
    const youB = await b.waitFor("you");
    check("second operator lands on team 1", youB.team === 1, "team=" + youB.team);

    a.send({ t: "s", p: [1.5, 0, -2.25], y: 10, s: 70, h: 100, d: 0, k: "aegis" });
    b.send({ t: "s", p: [-3, 0, 8], y: -1, s: 45, h: 90, d: 0, k: "bastion" });
    await sleep(220);

    const snapB = b.latest("snap");
    check("room snapshot holds both operators", !!snapB && snapB.p.length === 2, "players=" + (snapB ? snapB.p.length : 0));
    const seenA = snapB && snapB.p.find((p) => p.id === youA.id);
    check("reported position is relayed", !!seenA && seenA.p[0] === 1.5 && seenA.p[2] === -2.25);
    check("reported shield is relayed", !!seenA && seenA.s === 70);
    check("name is carried to the other client", !!seenA && seenA.n === "ALPHA");

    a.send({ t: "hit", to: youB.id, dmg: 13, by: 0 });
    const hit = await b.waitFor("hit");
    check("damage reaches the target", hit.from === youA.id && hit.dmg === 13 && hit.by === 0,
      "from=" + hit.from + " dmg=" + hit.dmg);

    a.send({ t: "hit", to: youB.id, dmg: 9999, by: 1 });
    const clamped = await b.waitFor("hit");
    check("damage is clamped at the relay", clamped.dmg === 60 && clamped.by === 1, "dmg=" + clamped.dmg);

    a.send({ t: "hit", to: 999999, dmg: 10, by: 0 });
    await sleep(150);
    check("a hit on a missing operator is dropped", b.msgs.filter((m) => m.t === "hit").length === 2);

    c = await client("other-room", "CHARLIE");
    await c.waitFor("you");
    await sleep(200);
    const snapC = c.latest("snap");
    check("rooms are isolated", !!snapC && snapC.p.length === 1, "players=" + (snapC ? snapC.p.length : 0));

    b.close();
    b = null;
    await sleep(260);
    const snapAfter = a.latest("snap");
    check("leaving removes the operator", !!snapAfter && snapAfter.p.length === 1,
      "players=" + (snapAfter ? snapAfter.p.length : 0));

    // The lobby list must never offer a seat in a room that is already full.
    const extras = [];
    for (let i = 0; i < 7; i++) extras.push(await client("lobby-test", "FILL" + i));
    await sleep(300);
    const rooms = await (await fetch("http://127.0.0.1:" + PORT + "/rooms")).json();
    check("a full room is not listed", !rooms.some((r) => r.code === "lobby-test"),
      "listed=" + rooms.map((r) => r.code + ":" + r.players).join(","));
    check("open rooms stay listed", rooms.some((r) => r.code === "other-room"));
    for (const extra of extras) extra.close();
  } catch (err) {
    failed++;
    console.log("FAIL " + (err && err.message ? err.message : err));
  } finally {
    if (a) a.close();
    if (b) b.close();
    if (c) c.close();
    server.kill();
  }

  console.log(passed + "/" + (passed + failed) + " checks passed");
  process.exit(failed ? 1 : 0);
})();
