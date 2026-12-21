import { recoveryId, validRecoveryId } from "../sdk/recovery-wire";
import { unpackVideo } from "../sdk/video-packet";
import { DurableObject } from "cloudflare:workers";
import {
  validScene,
  unpackJpeg,
  isRaster,
  isViewFrame,
  MAX_FRAME_BYTES,
  type DisplayFrame,
  type Platform,
} from "../sdk/protocol";
type Role = "source" | "viewer";
type Meta = {
  id: string;
  pin: string;
  source: string;
  viewer: string | null;
  ready: boolean;
  platform?: Platform;
  audio?: boolean;
  binaryJpeg?: boolean;
  lightPreview?: boolean;
  viewV1?: boolean;
  codecs?: number;
  expiresAt: number;
};
type Attachment = {
  role: Role;
  id: string;
  lastMessage: number;
  count: number;
  recording?: number;
  window: number;
};
const json = (value: unknown, status = 200) =>
  Response.json(value, { status, headers: { "Cache-Control": "no-store" } });
const secret = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(32)), (v) =>
    v.toString(16).padStart(2, "0"),
  ).join("");
const hash = async (s: string) =>
  Array.from(
    new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)),
    ),
    (v) => v.toString(16).padStart(2, "0"),
  ).join("");
const equal = (a: string, b: string) =>
  a.length === b.length &&
  crypto.subtle.timingSafeEqual(
    new TextEncoder().encode(a),
    new TextEncoder().encode(b),
  );
export class RateLimit extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.storage.sql.exec(
      "CREATE TABLE IF NOT EXISTS limits (id TEXT PRIMARY KEY,n INTEGER,t INTEGER)",
    );
  }
  async allow(key: string, max: number) {
    const t = Math.floor(Date.now() / 60000),
      r = this.ctx.storage.sql
        .exec<{
          n: number;
          t: number;
        }>("SELECT n,t FROM limits WHERE id=?", key)
        .toArray()[0],
      n = r?.t === t ? r.n + 1 : 1;
    this.ctx.storage.sql.exec(
      "INSERT OR REPLACE INTO limits VALUES(?,?,?)",
      key,
      n,
      t,
    );
    await this.ctx.storage.setAlarm(Date.now() + 120000);
    return n <= max;
  }
  async alarm() {
    this.ctx.storage.sql.exec("DELETE FROM limits");
  }
}
export class CaptureRoom extends DurableObject<Env> {
  private latest:
    { type: "frame"; seq: number; scene: DisplayFrame } | ArrayBuffer | null =
    null;
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.storage.sql.exec(
      "CREATE TABLE IF NOT EXISTS session (id INTEGER PRIMARY KEY,data TEXT)",
    );
    ctx.setWebSocketAutoResponse(
      new WebSocketRequestResponsePair("ping", "pong"),
    );
  }
  private read() {
    const row = this.ctx.storage.sql
      .exec<{ data: string }>("SELECT data FROM session WHERE id=1")
      .toArray()[0];
    return row ? (JSON.parse(row.data) as Meta) : null;
  }
  private async save(meta: Meta) {
    this.ctx.storage.sql.exec(
      "INSERT OR REPLACE INTO session VALUES(1,?)",
      JSON.stringify(meta),
    );
    await this.ctx.storage.setAlarm(meta.expiresAt);
  }
  private live() {
    const m = this.read();
    return m && m.expiresAt > Date.now() ? m : null;
  }
  private sockets(role?: Role) {
    return this.ctx
      .getWebSockets()
      .filter(
        (ws) =>
          ws.readyState === 1 &&
          (!role || (ws.deserializeAttachment() as Attachment).role === role),
      );
  }
  private send(role: Role, value: unknown) {
    const message =
      value instanceof ArrayBuffer ? value : JSON.stringify(value);
    for (const ws of this.sockets(role))
      try {
        ws.send(message);
      } catch {}
  }
  private peer() {
    const state = {
      type: "peer",
      source: this.sockets("source").length > 0,
      viewer: this.sockets("viewer").length > 0,
    };
    this.send("source", state);
    this.send("viewer", state);
  }
  async reserve(pin: string, source: string, platform: Platform) {
    if (this.live()) return null;
    for (const ws of this.sockets()) ws.close(4001, "Session expired");
    this.latest = null;
    const m: Meta = {
      id: crypto.randomUUID(),
      pin,
      source,
      viewer: null,
      ready: false,
      platform,
      expiresAt: Date.now() + 3 * 60000,
    };
    await this.save(m);
    return { id: m.id, pin, expiresAt: m.expiresAt };
  }
  async join(viewer: string) {
    const m = this.live();
    if (!m) return json({ message: "PIN not found or expired." }, 404);
    if (m.viewer)
      return json(
        { message: "This recording session is already paired." },
        409,
      );
    if (!this.sockets("source").length)
      return json({ message: "Open the glasses app and retry." }, 409);
    m.viewer = viewer;
    m.expiresAt = Date.now() + 60 * 60000;
    await this.save(m);
    return json({
      id: m.id,
      pin: m.pin,
      expiresAt: m.expiresAt,
      platform: m.platform ?? "g2",
    });
  }
  async fetch(request: Request) {
    const m = this.live();
    if (!m) return json({ message: "Session expired." }, 410);
    const role = request.headers.get("X-Role") as Role,
      auth = request.headers.get("X-Auth") ?? "",
      id = request.headers.get("X-Session");
    if (
      id !== m.id ||
      !["source", "viewer"].includes(role) ||
      !m[role] ||
      !equal(m[role]!, auth)
    )
      return json({ message: "Invalid recording session." }, 401);
    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket")
      return json({ message: "WebSocket required." }, 426);
    for (const ws of this.sockets(role)) ws.close(4000, "Connected elsewhere");
    const pair = new WebSocketPair();
    this.ctx.acceptWebSocket(pair[1]);
    pair[1].serializeAttachment({
      role,
      id: m.id,
      lastMessage: 0,
      count: 0,
      window: Date.now(),
    } satisfies Attachment);
    this.peer();
    if (role === "viewer") this.send("source", { type: "resync" });
    if (role === "source" && m.ready && this.sockets("viewer").length)
      this.send("source", {
        type: "ready",
        audio: !!m.audio,
        binaryJpeg: !!m.binaryJpeg,
        lightPreview: !!m.lightPreview,
        viewV1: !!m.viewV1,
        codecs: m.codecs ?? 0,
      });
    return new Response(null, {
      status: 101,
      webSocket: pair[0],
      headers: {
        "Sec-WebSocket-Protocol":
          request.headers.get("X-Protocol") ?? "er-record.v1",
      },
    });
  }
  async webSocketMessage(ws: WebSocket, data: string | ArrayBuffer) {
    const a = ws.deserializeAttachment() as Attachment,
      m = this.live();
    if (!m || m.id !== a.id) {
      ws.close(4001, "Session expired");
      return;
    }
    if (
      typeof data === "string"
        ? data.length > MAX_FRAME_BYTES ||
          new TextEncoder().encode(data).length > MAX_FRAME_BYTES
        : data.byteLength > MAX_FRAME_BYTES
    ) {
      ws.close(1009, "Message too large");
      return;
    }
    const now = Date.now();
    if (now - a.window >= 1000) {
      a.window = now;
      a.count = 0;
    }
    if (++a.count > 55) {
      ws.close(1008, "Rate limit");
      return;
    }
    ws.serializeAttachment(a);
    if (typeof data !== "string") {
      const recovery = recoveryId(data);
      const body = recovery ? data.slice(8) : data;
      const packet = unpackJpeg(body) ?? unpackVideo(body);
      if (
        a.role !== "source" ||
        !m.ready ||
        m.platform !== "mrbd" ||
        !m.binaryJpeg ||
        !packet ||
        ("codec" in packet.scene && !((m.codecs ?? 0) & packet.scene.codec))
      ) {
        ws.close(1008, "Invalid binary display update");
        return;
      }
      if (recovery) {
        // Only the viewer that requested this exact take can receive its
        // delayed frames. Never cache or display them as live updates.
        for (const viewer of this.sockets("viewer"))
          if (
            (viewer.deserializeAttachment() as Attachment).recording ===
            recovery
          )
            viewer.send(data);
        return;
      }
      // A video delta cannot bootstrap a reconnect. The ready handshake
      // asks the live source for a new independent frame instead.
      this.relayFrame(data, packet.seq, !("codec" in packet.scene));
      return;
    }
    let v: any;
    try {
      v = JSON.parse(data);
    } catch {
      ws.close(1008, "Invalid JSON");
      return;
    }
    if (!v || typeof v !== "object") {
      ws.close(1008, "Invalid message");
      return;
    }
    if (a.role === "viewer") {
      if (v.type === "probe" && Number.isFinite(v.t0)) {
        this.send("source", { type: "probe", t0: v.t0 });
        return;
      }
      if (v.type === "audioEnabled" && m.ready) {
        m.audio = v.audio === true;
        m.lightPreview = m.platform === "mrbd" && v.lightPreview === true;
        await this.save(m);
        this.send("source", {
          type: "audioEnabled",
          audio: m.audio,
          lightPreview: m.lightPreview,
        });
        return;
      }
      if (v.type === "ready") {
        const lightPreview = m.platform === "mrbd" && v.lightPreview === true;
        const viewV1 = m.platform === "mrbd" && v.viewV1 === true;
        const binaryJpeg = m.platform === "mrbd" && v.binaryJpeg === true;
        const codecs =
          binaryJpeg && Number.isInteger(v.codecs) ? v.codecs & 7 : 0;
        if (
          (m.codecs ?? 0) !== codecs ||
          !m.ready ||
          m.audio !== (v.audio === true) ||
          !!m.lightPreview !== lightPreview ||
          !!m.viewV1 !== viewV1 ||
          !!m.binaryJpeg !== binaryJpeg
        ) {
          m.codecs = codecs;
          m.viewV1 = viewV1;
          m.lightPreview = lightPreview;
          m.binaryJpeg = binaryJpeg;
          m.audio = v.audio === true;
          m.ready = true;
          await this.save(m);
        }
        this.send("source", {
          type: "ready",
          audio: !!m.audio,
          binaryJpeg: !!m.binaryJpeg,
          lightPreview: !!m.lightPreview,
          viewV1: !!m.viewV1,
          codecs: m.codecs ?? 0,
        });
        this.send("source", { type: "resync" });
        if (this.latest instanceof ArrayBuffer) {
          if (binaryJpeg) ws.send(this.latest);
        } else if (this.latest && (viewV1 || !isViewFrame(this.latest.scene))) {
          ws.send(JSON.stringify(this.latest));
        }
      } else if (v.type === "ack" && Number.isSafeInteger(v.seq))
        this.send("source", { type: "ack", seq: v.seq });
      else if (v.type === "resync") {
        const disableCodec = [1, 2, 4].includes(v.disableCodec)
          ? v.disableCodec
          : undefined;
        let recovery;
        const id = v.recovery?.id,
          action = v.recovery?.action;
        if (
          m.ready &&
          m.binaryJpeg &&
          validRecoveryId(id) &&
          (action === "start" ||
            (id === a.recording && (action === "flush" || action === "cancel")))
        ) {
          a.recording = action === "cancel" ? undefined : id;
          ws.serializeAttachment(a);
          recovery = { id, action };
        }
        this.send("source", { type: "resync", disableCodec, recovery });
      } else if (v.type === "end") {
        await this.end();
      } else ws.close(1008, "Unsupported viewer message");
    } else {
      if (
        m.ready &&
        m.binaryJpeg &&
        v.type === "recovery" &&
        validRecoveryId(v.id) &&
        (v.state === "armed" || v.state === "done")
      ) {
        for (const viewer of this.sockets("viewer")) {
          const info = viewer.deserializeAttachment() as Attachment;
          if (info.recording !== v.id) continue;
          viewer.send(
            JSON.stringify({
              type: "recovery",
              id: v.id,
              state: v.state,
              limited: v.limited === true,
            }),
          );
          if (v.state === "done") {
            info.recording = undefined;
            viewer.serializeAttachment(info);
          }
        }
        return;
      }
      if (v.type === "clock" && [v.t0, v.t1, v.t2].every(Number.isFinite)) {
        this.send("viewer", { type: "clock", t0: v.t0, t1: v.t1, t2: v.t2 });
        return;
      }
      // An audio packet can still be in flight when Studio stops the take.
      if (!m.audio && (v.type === "audio" || v.type === "cue")) return;
      if (m.ready && m.audio && Number.isFinite(v.at)) {
        if (
          v.type === "cue" &&
          ["select", "success", "error"].includes(v.sound)
        ) {
          this.send("viewer", { type: "cue", sound: v.sound, at: v.at });
          return;
        }
        if (
          v.type === "audio" &&
          Number.isInteger(v.rate) &&
          v.rate >= 8000 &&
          v.rate <= 96000 &&
          typeof v.data === "string" &&
          v.data.length === 10924 &&
          /^[A-Za-z0-9+/]+=$/.test(v.data)
        ) {
          this.send("viewer", {
            type: "audio",
            rate: v.rate,
            data: v.data,
            at: v.at,
          });
          return;
        }
      }
      if (
        v.type === "frame" &&
        m.ready &&
        Number.isSafeInteger(v.seq) &&
        (m.platform === "mrbd"
          ? isRaster(v.scene) || (m.viewV1 && isViewFrame(v.scene))
          : validScene(v.scene))
      ) {
        this.relayFrame({ type: "frame", seq: v.seq, scene: v.scene }, v.seq);
      } else if (v.type === "heartbeat") {
        const measured =
          m.platform === "mrbd" &&
          Number.isSafeInteger(v.samples) &&
          v.samples >= 0 &&
          Number.isSafeInteger(v.buffered) &&
          v.buffered >= 0;
        this.send("viewer", {
          type: "heartbeat",
          at: now,
          ...(measured
            ? {
                samples: v.samples,
                buffered: v.buffered,
                limited: v.limited === true,
              }
            : {}),
        });
      } else if (v.type === "end") await this.end();
      else ws.close(1008, "Invalid display update");
    }
  }
  private relayFrame(
    frame: NonNullable<CaptureRoom["latest"]>,
    seq: number,
    cache = true,
  ) {
    this.latest = cache ? frame : null;
    this.send("viewer", frame);
    if (!this.sockets("viewer").length)
      this.send("source", { type: "ack", seq });
  }
  private async end() {
    this.send("viewer", { type: "ended" });
    for (const ws of this.sockets()) ws.close(4001, "Session ended");
    this.latest = null;
    this.ctx.storage.sql.exec("DELETE FROM session");
    await this.ctx.storage.deleteAlarm();
  }
  webSocketClose(ws: WebSocket, code: number) {
    try {
      ws.close(
        code >= 1000 && code < 5000 && ![1004, 1005, 1006, 1015].includes(code)
          ? code
          : 1000,
      );
    } catch {}
    this.peer();
  }
  webSocketError(ws: WebSocket) {
    try {
      ws.close(1011);
    } catch {}
    this.peer();
  }
  async alarm() {
    const m = this.live();
    if (m) {
      await this.ctx.storage.setAlarm(m.expiresAt);
      return;
    }
    await this.end();
  }
}
export default {
  async fetch(request: Request, env: Env) {
    const cors = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
      "Cache-Control": "no-store",
    };
    if (request.method === "OPTIONS")
      return new Response(null, { status: 204, headers: cors });
    let response: Response;
    try {
      const u = new URL(request.url),
        ip = request.headers.get("CF-Connecting-IP") ?? "local";
      if (u.pathname === "/api/health")
        response = json({ ok: true, protocol: 1 });
      else if (u.pathname === "/api/sessions" && request.method === "POST") {
        if (!(await env.LIMITS.getByName(await hash(ip)).allow("create", 10)))
          response = json(
            { message: "Too many sessions. Wait a minute." },
            429,
          );
        else {
          const token = secret(),
            auth = await hash(token);
          let session = null;
          for (let i = 0; i < 30 && !session; i++) {
            const value = crypto.getRandomValues(new Uint32Array(1))[0];
            if (value >= 4294960000) continue;
            const pin = String(value % 10000).padStart(4, "0");
            session = await env.ROOMS.getByName(pin).reserve(
              pin,
              auth,
              u.searchParams.get("platform") === "mrbd" ? "mrbd" : "g2",
            );
          }
          response = session
            ? json({ ...session, token }, 201)
            : json({ message: "No PIN available. Try again." }, 503);
        }
      } else {
        const path = /^\/api\/sessions\/(\d{4})\/(join|socket)$/.exec(
          u.pathname,
        );
        if (!path) response = json({ message: "Not found." }, 404);
        else if (path[2] === "join" && request.method === "POST") {
          if (!(await env.LIMITS.getByName(await hash(ip)).allow("join", 6)))
            response = json(
              { message: "Too many PIN attempts. Wait a minute." },
              429,
            );
          else {
            const token = secret();
            const r = await env.ROOMS.getByName(path[1]).join(
              await hash(token),
            );
            response = r.ok
              ? json({ ...((await r.json()) as object), token })
              : r;
          }
        } else if (path[2] === "socket" && request.method === "GET") {
          const protocols =
              request.headers
                .get("Sec-WebSocket-Protocol")
                ?.split(",")
                .map((p) => p.trim()) ?? [],
            auth = protocols.find((p) =>
              /^(source|viewer)\.[a-f0-9]{64}$/.test(p),
            );
          const protocol = protocols.find(
            (p) => p === "spectator.v1" || p === "er-record.v1",
          );
          if (!auth || !protocol)
            response = json({ message: "Authentication required." }, 401);
          else {
            const [role, token] = auth.split("."),
              headers = new Headers(request.headers);
            headers.set("X-Protocol", protocol);
            headers.set("X-Role", role);
            headers.set("X-Auth", await hash(token));
            headers.set("X-Session", u.searchParams.get("id") ?? "");
            response = await env.ROOMS.getByName(path[1]).fetch(
              new Request(request, { headers }),
            );
          }
        } else response = json({ message: "Method not allowed." }, 405);
      }
    } catch {
      response = json(
        { message: "Recorder service unavailable. Please reconnect." },
        503,
      );
    }
    if (response.status === 101) return response;
    const headers = new Headers(response.headers);
    for (const [k, v] of Object.entries(cors)) headers.set(k, v);
    return new Response(response.body, { status: response.status, headers });
  },
} satisfies ExportedHandler<Env>;
