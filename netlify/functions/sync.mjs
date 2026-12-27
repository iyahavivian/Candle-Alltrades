import { getStore } from "@netlify/blobs";
import { createHash } from "node:crypto";

export default async (req) => {
  // Set USER1_PASS and USER2_PASS in Netlify to change the passwords
  const users = { user1: process.env.USER1_PASS || "PASS1", user2: process.env.USER2_PASS || "pass2" };
  const user = req.headers.get("x-user");
  if (!Object.hasOwn(users, user) || req.headers.get("x-key") !== createHash("sha256").update(`${user}:${users[user]}`).digest("hex"))
    return new Response("Unauthorized", { status: 401 });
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
