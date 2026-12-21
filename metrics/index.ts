import { DurableObject } from "cloudflare:workers";
import { events } from "../src/events";

export class Totals extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.storage.sql.exec(
      "CREATE TABLE IF NOT EXISTS totals(day TEXT, event TEXT, n INTEGER, PRIMARY KEY(day,event))",
    );
  }
  count(event: string) {
    this.ctx.storage.sql.exec(
      "INSERT INTO totals VALUES(date('now'),?,1) ON CONFLICT(day,event) DO UPDATE SET n=n+1",
      event,
    );
  }
  report() {
    return this.ctx.storage.sql
      .exec("SELECT * FROM totals ORDER BY day DESC,event LIMIT 1000")
      .toArray();
  }
}
export default {
  async fetch(req: Request, env: Env & { REPORT_KEY?: string }) {
    const u = new URL(req.url);
    const counters = env.TOTALS.getByName("daily");
    if (req.method === "GET" && u.pathname === "/report" && env.REPORT_KEY) {
      const encoder = new TextEncoder(),
        key = encoder.encode("Bearer " + env.REPORT_KEY),
        supplied = encoder.encode(req.headers.get("Authorization") ?? "");
      if (
        supplied.length === key.length &&
        crypto.subtle.timingSafeEqual(key, supplied)
      )
        return Response.json(await counters.report(), {
          headers: { "Cache-Control": "no-store" },
        });
    }
    const name = u.pathname.slice(1);
    if (
      req.method !== "POST" ||
      req.headers.get("Origin") !== env.STUDIO ||
      u.search ||
      Number(req.headers.get("content-length")) !== 0 ||
      req.headers.has("transfer-encoding") ||
      !(events as readonly string[]).includes(name)
    )
      return new Response(null, { status: 404 });
    // Bound requests per location without keying any counter on a visitor.
    if (!(await env.LIMIT.limit({ key: "studio" })).success)
      return new Response(null, { status: 429 });
    await counters.count(name);
    return new Response(null, {
      status: 204,
      headers: { "Access-Control-Allow-Origin": env.STUDIO },
    });
  },
};
