import { getStore } from "@netlify/blobs";
import { createHash } from "node:crypto";

export default async (req) => {
  // Logins come from Netlify environment variables: USER1, PASS1, USER2, PASS2
  const env = process.env;
  const user = (req.headers.get("x-user") || "").toLowerCase();
  const sha = (t) => createHash("sha256").update(t).digest("hex");
  const match = [[env.USER1, env.PASS1], [env.USER2, env.PASS2]].some(([name, pass]) =>
    name && pass && name.trim().toLowerCase() === user && req.headers.get("x-key") === sha(`${user}:${pass}`));
  if (!match) return new Response("Unauthorized", { status: 401 });
  const store = getStore({ name: "paper", consistency: "strong" });
  const saved = await store.get(user, { type: "json" });
  if (req.method === "GET") return Response.json(saved);
  if (req.method !== "PUT") return new Response("Method not allowed", { status: 405 });
  const text = await req.text();
  if (text.length > 1e6) return new Response("Too large", { status: 413 });
  let next;
  try { next = JSON.parse(text); } catch { return new Response("Bad JSON", { status: 400 }); }
  if (typeof next?.u !== "number" || typeof next?.s !== "string") return new Response("Bad data", { status: 400 });
  if (saved && saved.u > next.u) return new Response("Newer copy exists", { status: 409 });
  await store.setJSON(user, next);
  return Response.json({ ok: true });
};

export const config = { path: "/api/sync" };
