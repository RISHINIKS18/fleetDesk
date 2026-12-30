import type { Request } from "express";
import { ipKeyGenerator, rateLimit } from "express-rate-limit";

const MINUTE = 60_000;
const ip = (req: Request) => ipKeyGenerator(req.ip ?? "");
const person = (req: Request) => `user:${req.user.id}`;

// Counts live in this process. If you run several copies of the server, give rateLimit a shared store.
// The reply carries a Retry-After header, which the web app turns into "please wait 40 seconds".
export function createLimits() {
  const limit = (minutes: number, max: number, error: string, keyGenerator: (req: Request) => string, skipSuccessfulRequests = false) =>
    rateLimit({ windowMs: minutes * MINUTE, limit: max, message: { error }, keyGenerator, skipSuccessfulRequests });
  return {
    // Before login we only know the address. A whole office can share one, so this is generous.
    everyone: limit(1, 600, "The app is getting too many requests.", ip),
    register: limit(60, 10, "Too many new accounts from this place.", ip),
    // Only wrong passwords count, so a busy office logging in every morning is never blocked.
    login: limit(15, 50, "Too many wrong passwords.", ip, true),
    loginEmail: limit(15, 8, "Too many wrong passwords.", (req) => `${ip(req)}:${String(req.body?.email ?? "").trim().toLowerCase().slice(0, 200)}`, true),
    // After login each person has their own allowance. Use these after `auth`.
    write: limit(1, 40, "You are saving too fast.", person),
    upload: limit(10, 30, "Too many Excel files in a short time.", person),
    download: limit(5, 15, "Too many downloads in a short time.", person),
  };
}
