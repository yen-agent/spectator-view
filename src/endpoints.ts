// The demo and Studio must always join the same relay, including a self-hosted
// site with a reverse proxy for /api. Keep development traffic local.
const local = ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);
export const relayOrigin = (
  import.meta.env.VITE_API_URL ||
  (local
    ? location.protocol + "//" + location.hostname + ":8790"
    : location.origin)
).replace(/\/+$/, "");
