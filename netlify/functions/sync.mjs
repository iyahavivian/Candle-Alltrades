import { createHash } from "node:crypto";
import { DEF, users, read, update, fresh, open, exit, tickers, candles } from "./bot.mjs";

export default async (req) => {
  const user = (req.headers.get("x-user") || "").toLowerCase();
  const ok = users().some(([u, p]) => u === user && req.headers.get("x-key") === createHash("sha256").update(`${u}:${p}`).digest("hex"));
  if (!ok) return new Response("Unauthorized", { status: 401 });
  if (req.method === "GET") return Response.json(await read(user));
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });
  const { cmd, k, v, sym, time } = await req.json();
  const T = ["stop", "close", "buy", "sell"].includes(cmd) ? await tickers() : {};
  const last = cmd === "buy" || cmd === "sell" ? (await candles(sym, (await read(user)).cfg.tf, 5)).at(-2) : null;
  const S = await update(user, (S) => {
    const shut = (p) => exit(S, p, T[p.sym]?.px, "Manual");
    if (cmd === "start") { S.running = true; S.paused = false; }
    if (cmd === "pause") { S.paused = !S.paused; S.wait = {}; }
    if (cmd === "stop") { [...S.ps].forEach(shut); S.running = false; S.wait = {}; }
    if (cmd === "close") S.ps.filter((p) => !time || (p.time === time && p.sym === sym)).forEach(shut);
    if (last) open(S, sym, cmd === "buy" ? 1 : -1, T[sym]?.px, last, "Manual");
    // settings never close trades: open trades keep their own stop, target, fee and expiry
    if (cmd === "cfg" && Object.hasOwn(DEF, k)) {
      S.cfg[k] = k === "max" ? Math.min(10, Math.max(1, +v || 1)) : v;
      S.wait = {};
      if (k === "start" && !S.trades.length && !S.ps.length) S.bal = +v;
    }
    if (cmd === "reset") Object.assign(S, fresh(S.cfg));
  });
  return Response.json(S);
};

export const config = { path: "/api/sync" };
