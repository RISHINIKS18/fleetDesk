import crypto from "node:crypto";
import { createApp } from "./app.js";
import { initDb } from "./db.js";
import { DEMO, seedDemo } from "./demo.js";

const secret = process.env.JWT_SECRET ?? (process.env.NODE_ENV === "production" ? "" : crypto.randomBytes(32).toString("hex"));
if (secret.length < 32) throw new Error("Set JWT_SECRET (at least 32 characters)");
if (DEMO) { await initDb("", "memory"); await seedDemo(); }
else await initDb();
const port = Number(process.env.PORT ?? 4000);
createApp(secret, DEMO).listen(port, (error?: Error) => {
  if (error) throw error; // e.g. the port is already in use
  console.log(`API on http://localhost:${port}${DEMO ? " (demo data, see server/src/demo.ts)" : ""}`);
});
