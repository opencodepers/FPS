// Static server + one dependency-free WebSocket relay for the 3v3 rooms.
// Usage: node server.mjs   ->  http://localhost:5173
// Multiplayer room: ws://<host>/ws?room=<code>
//
// No npm packages: the handshake and the frames are done by hand, so the same
// file runs on a free Node web tier or on localhost with nothing installed.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, resolve, sep } from "node:path";
import { createHash } from "node:crypto";

const ROOT = resolve(process.cwd());
const PORT = Number(process.env.PORT || 5173);
const WS_GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
const MAX_PLAYERS = 8;
const SNAP_MS = 66;        // ~15 Hz relay rate
const MAX_FRAME = 4096;    // bytes; anything larger is a broken client
const MSG_BUDGET = 90;     // messages per socket per second (flood guard)

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".glb": "model/gltf-binary",
  ".gltf": "model/gltf+json",
  ".bin": "application/octet-stream",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".txt": "text/plain; charset=utf-8",
  ".ico": "image/x-icon",
};

const server = createServer(async (req, res) => {
  try {
    const urlPath = decodeURIComponent((req.url || "/").split("?")[0]);
    const rel = urlPath === "/" ? "/index.html" : urlPath;
    if (urlPath === "/rooms") {
      // Open rooms only: a full room is not listed, so the lobby cannot offer a
      // seat that does not exist.
      const list = [];
      for (const [code, set] of rooms) {
        if (!set.size || set.size >= MAX_PLAYERS) continue;
        list.push({ code, players: set.size, max: MAX_PLAYERS });
      }
      list.sort((a, b) => b.players - a.players || a.code.localeCompare(b.code));
      res.writeHead(200, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
      res.end(JSON.stringify(list));
      return;
    }
    const file = resolve(join(ROOT, rel));
    if (file !== ROOT && !file.startsWith(ROOT + sep)) {
      res.writeHead(403, { "content-type": "text/plain" }).end("forbidden");
      return;
    }
    const data = await readFile(file);
    // Code and models carry a ?v= stamp, so they can be cached hard: the remote
    // operators load the same GLB the player already fetched.
    const ext = extname(file).toLowerCase();
    const cacheable = ext === ".glb" || ext === ".gltf" || ext === ".bin" || ext === ".png" || ext === ".jpg";
    res.writeHead(200, {
      "content-type": MIME[ext] || "application/octet-stream",
      "cache-control": cacheable ? "public, max-age=86400" : "no-store",
    });
    res.end(data);
  } catch {
    res.writeHead(404, { "content-type": "text/plain" }).end("not found");
  }
});

// ---------------------------------------------------------------- websocket
// rooms: code -> Set(client). A client is one operator: identity plus the last
// state it reported, which is what gets relayed to the rest of the room.
const rooms = new Map();
let nextId = 1;

function roomFor(code) {
  let set = rooms.get(code);
  if (!set) {
    set = new Set();
    rooms.set(code, set);
  }
  return set;
}

function frame(payload, opcode = 0x1) {
  const data = Buffer.isBuffer(payload) ? payload : Buffer.from(String(payload));
  const len = data.length;
  let head;
  if (len < 126) {
    head = Buffer.from([0x80 | opcode, len]);
  } else if (len < 65536) {
    head = Buffer.alloc(4);
    head[0] = 0x80 | opcode;
    head[1] = 126;
    head.writeUInt16BE(len, 2);
  } else {
    head = Buffer.alloc(10);
    head[0] = 0x80 | opcode;
    head[1] = 127;
    head.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([head, data]);
}

function push(client, text) {
  if (!client.open) return;
  try {
    client.socket.write(frame(text));
  } catch {
    client.open = false;
  }
}

const clamp = (v, lo, hi) => (Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : 0);

// Room codes and names come from the URL: keep them short and printable.
const safe = (text, max, fallback) => {
  const out = String(text || "").replace(/[^A-Za-z0-9 _-]/g, "").trim().slice(0, max);
  return out || fallback;
};

function leave(client) {
  if (!client.room) return;
  client.room.delete(client);
  const text = JSON.stringify({ t: "bye", id: client.id });
  for (const other of client.room) push(other, text);
  client.room = null;
}

function onText(client, text) {
  if (!client.joined) return;
  if (--client.budget < 0) return;      // flood guard, refilled every snapshot
  let msg;
  try {
    msg = JSON.parse(text);
  } catch {
    return;
  }
  if (!msg || typeof msg !== "object") return;

  if (msg.t === "s") {
    const p = Array.isArray(msg.p) ? msg.p : [0, 0, 0];
    client.pos = [clamp(p[0], -200, 200), clamp(p[1], -50, 50), clamp(p[2], -200, 200)];
    client.yaw = clamp(msg.y, -Math.PI * 4, Math.PI * 4);
    client.shield = clamp(msg.s, 0, 1000);
    client.hp = clamp(msg.h, 0, 1000);
    client.down = msg.d ? 1 : 0;
    client.core = safe(msg.k, 12, client.core);
    return;
  }

  if (msg.t === "hit") {
    // Damage is decided by the two clients (same shield rules on both ends);
    // the relay only bounds it so a bad client cannot send 10k.
    const target = [...client.room].find((c) => c.id === msg.to);
    if (!target || target === client) return;
    push(target, JSON.stringify({
      t: "hit",
      from: client.id,
      dmg: Math.round(clamp(msg.dmg, 1, 60)),
      by: msg.by ? 1 : 0,
    }));
  }
}

function attach(socket, client) {
  socket.on("data", (chunk) => {
    client.buf = Buffer.concat([client.buf, chunk]);
    while (client.buf.length >= 2) {
      const first = client.buf[0];
      const second = client.buf[1];
      const opcode = first & 0x0f;
      const masked = (second & 0x80) !== 0;
      let len = second & 0x7f;
      let off = 2;
      if (len === 126) {
        if (client.buf.length < 4) return;
        len = client.buf.readUInt16BE(2);
        off = 4;
      } else if (len === 127) {
        if (client.buf.length < 10) return;
        len = Number(client.buf.readBigUInt64BE(2));
        off = 10;
      }
      const need = off + (masked ? 4 : 0) + len;
      if (len > MAX_FRAME) {
        socket.destroy();
        return;
      }
      if (client.buf.length < need) return;
      let payload;
      if (masked) {
        const key = client.buf.subarray(off, off + 4);
        off += 4;
        payload = Buffer.allocUnsafe(len);
        for (let i = 0; i < len; i++) payload[i] = client.buf[off + i] ^ key[i & 3];
      } else {
        payload = client.buf.subarray(off, off + len);
      }
      client.buf = client.buf.subarray(need);
      if (opcode === 0x8) {
        socket.destroy();
        return;
      }
      if (opcode === 0x9) {
        socket.write(frame(payload, 0xa));
        continue;
      }
      if (opcode === 0x1) onText(client, payload.toString("utf8"));
    }
  });
  socket.on("close", () => {
    client.open = false;
    leave(client);
  });
  socket.on("error", () => {
    client.open = false;
    leave(client);
  });
}

server.on("upgrade", (req, socket) => {
  const url = new URL(req.url || "/", "http://localhost");
  const key = req.headers["sec-websocket-key"];
  if (url.pathname !== "/ws" || !key) {
    socket.destroy();
    return;
  }
  const accept = createHash("sha1").update(key + WS_GUID).digest("base64");
  socket.write(
    "HTTP/1.1 101 Switching Protocols\r\n" +
    "Upgrade: websocket\r\n" +
    "Connection: Upgrade\r\n" +
    "Sec-WebSocket-Accept: " + accept + "\r\n\r\n"
  );
  socket.setNoDelay(true);

  const code = safe(url.searchParams.get("room"), 12, "main").toLowerCase();
  const set = roomFor(code);
  if (set.size >= MAX_PLAYERS) {
    socket.write(frame(JSON.stringify({ t: "full" })));
    socket.destroy();
    return;
  }

  socket._client = {
    id: nextId++,
    name: safe(url.searchParams.get("name"), 14, "OPERATOR"),
    team: set.size % 2,
    core: "aegis",
    pos: [0, 0, 0],
    yaw: 0,
    shield: 100,
    hp: 100,
    down: 0,
    joined: true,
    open: true,
    budget: MSG_BUDGET,
    buf: Buffer.alloc(0),
    socket,
    room: set,
  };
  set.add(socket._client);
  attach(socket, socket._client);
  push(socket._client, JSON.stringify({ t: "you", id: socket._client.id, team: socket._client.team }));
});

// One tick for every room: refill the flood budget and relay everybody's last
// reported state. Snapshot text is serialised once per room, not per player.
setInterval(() => {
  for (const [code, set] of rooms) {
    if (!set.size) {
      rooms.delete(code);
      continue;
    }
    const players = [];
    for (const c of set) {
      c.budget = MSG_BUDGET;
      players.push({
        id: c.id, team: c.team, n: c.name, k: c.core,
        p: c.pos.map((v) => Math.round(v * 100) / 100),
        y: Math.round(c.yaw * 1000) / 1000,
        s: c.shield, h: c.hp, d: c.down,
      });
    }
    const data = frame(JSON.stringify({ t: "snap", p: players }));
    for (const c of set) {
      if (!c.open) continue;
      try {
        c.socket.write(data);
      } catch {
        c.open = false;
      }
    }
  }
}, SNAP_MS).unref();

server.listen(PORT, () => {
  console.log("Shatter Sling running: http://localhost:" + PORT);
});
