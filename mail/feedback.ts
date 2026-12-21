type Feedback = { email: string; name: string; message: string };

export function parseFeedback(value: unknown): Feedback | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const { email, name = "", message } = value as Record<string, unknown>;
  if (
    typeof email !== "string" ||
    typeof name !== "string" ||
    typeof message !== "string"
  )
    return null;
  if (
    email.length > 254 ||
    name.length > 100 ||
    message.length > 4000 ||
    /[\r\n\0]/.test(email + name) ||
    message.includes("\0")
  )
    return null;
  const address = email.trim();
  const [local, domain, ...extra] = address.split("@");
  if (
    !local ||
    !domain ||
    extra.length ||
    local.length > 64 ||
    local.startsWith(".") ||
    local.endsWith(".") ||
    local.includes("..") ||
    !/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+$/i.test(local) ||
    !domain.includes(".") ||
    domain
      .split(".")
      .some((part) => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(part)) ||
    !message.trim()
  )
    return null;
  return { email: address, name: name.trim(), message: message.trim() };
}

export type Destinations = {
  ALIAS: string;
  PRIMARY_INBOX: string;
  SECONDARY_INBOX?: string;
  SECONDARY_VERIFIED: string;
};

// Direct mail and the Studio form must use the same verified recipients.
export function feedbackInboxes(env: Destinations) {
  const alias = env.ALIAS.trim().toLowerCase();
  const targets = new Set<string>();
  for (const address of [
    env.PRIMARY_INBOX,
    env.SECONDARY_VERIFIED === "true" ? env.SECONDARY_INBOX : undefined,
  ]) {
    const to = address?.trim().toLowerCase();
    if (to && to !== alias) targets.add(to);
  }
  return [...targets];
}

type FeedbackEnv = Destinations & {
  STUDIO: string;
  EMAIL: SendEmail;
  FEEDBACK_LIMIT: RateLimit;
};

export async function feedback(
  request: Request,
  env: FeedbackEnv,
): Promise<Response> {
  const url = new URL(request.url);
  if (
    url.pathname !== "/feedback" ||
    url.search ||
    request.headers.get("Origin") !== env.STUDIO
  )
    return new Response(null, { status: 404 });
  const headers = {
    "Access-Control-Allow-Origin": env.STUDIO,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Cache-Control": "no-store",
    Vary: "Origin",
  };
  const result = (status: number) => new Response(null, { status, headers });
  if (request.method === "OPTIONS") return result(204);
  if (request.method !== "POST") return result(405);
  if (
    request.headers.get("Content-Type")?.split(";")[0].trim().toLowerCase() !==
    "application/json"
  )
    return result(415);
  const bytes = Number(request.headers.get("Content-Length"));
  if (!bytes || bytes > 24576) return result(413);
  const key = request.headers.get("CF-Connecting-IP") || "unknown";
  if (!(await env.FEEDBACK_LIMIT.limit({ key })).success) return result(429);
  const data = parseFeedback(await request.json().catch(() => null));
  if (!data) return result(400);
  // Each delivery is separate. Neither the destination list nor mail service
  // errors are returned to the browser. The form cannot choose a recipient.
  const deliveries = await Promise.allSettled(
    feedbackInboxes(env).map(async (to) =>
      env.EMAIL.send({
        from: { name: "Spectator View", email: env.ALIAS },
        to,
        subject: "Spectator View feedback",
        replyTo: data.email,
        text:
          [data.name && "Name: " + data.name, "Email: " + data.email]
            .filter(Boolean)
            .join("\n") +
          "\n\n" +
          data.message,
      }),
    ),
  );
  return result(deliveries.some((d) => d.status === "fulfilled") ? 204 : 502);
}
