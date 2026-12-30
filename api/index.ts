// Vercel runs this file for every /api request. On your own computer server/src/index.ts is used instead.
import type { IncomingMessage, ServerResponse } from "node:http";
import { createApp } from "../server/src/app.js";
import { initDb } from "../server/src/db.js";
import { DEMO, seedDemo } from "../server/src/demo.js";

// Vercel is always HTTPS and puts exactly one proxy in front of the app.
process.env.COOKIE_SECURE ??= "true";
process.env.TRUST_PROXY ??= "1";

async function start() {
  // Vercel may run several copies, so all must share one login secret. The demo has public logins and made-up data,
  // so a fixed one is fine there. With a real database JWT_SECRET must be set.
  const secret = process.env.JWT_SECRET || (DEMO ? "fleetdesk-demo-only-not-for-real-data" : "");
  if (secret.length < 32) throw new Error("Set JWT_SECRET (at least 32 characters) in Vercel");
  if (DEMO) { await initDb("", "memory"); await seedDemo(); }
  else if (process.env.DATABASE_URL) await initDb();
  else throw new Error("Set DATABASE_URL in Vercel: files saved there do not last");
  return createApp(secret, DEMO);
}

let app: ReturnType<typeof start> | undefined;
export default async function handler(req: IncomingMessage, res: ServerResponse) {
  try {
    app ??= start();
    (await app)(req as any, res as any);
  } catch (error) {
    app = undefined; // try again on the next request
    console.error(error);
    res.statusCode = 500;
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify({ error: "The server could not start. Please try again." }));
  }
}
