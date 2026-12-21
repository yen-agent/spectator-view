import { readFile } from "node:fs/promises";
const origin = process.env.COUNTS_URL;
if (!origin || new URL(origin).protocol !== "https:")
  throw Error(
    "Set COUNTS_URL to your own HTTPS metrics Worker before requesting a report.",
  );
const key =
  process.env.REPORT_KEY ||
  (await readFile(".dev.vars.metrics", "utf8")).trim();
const res = await fetch(new URL("/report", origin), {
  headers: { Authorization: "Bearer " + key },
  redirect: "error",
});
if (!res.ok) throw Error("Could not read counts (" + res.status + ")");
console.table(await res.json());
