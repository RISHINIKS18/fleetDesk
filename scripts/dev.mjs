// Starts the API and the web app. If FleetDesk is already running, it says so instead of failing:
// a second copy would open the same local database (server/data) and could damage it.
import net from "node:net";
import { spawn } from "node:child_process";

const API = Number(process.env.PORT ?? 4000), WEB = 5173;
const busyOn = (port, host) => new Promise((done) => {
  const s = net.connect({ port, host });
  const end = (answer) => { s.destroy(); done(answer); };
  s.setTimeout(1000, () => end(false)).once("connect", () => end(true)).once("error", () => end(false));
});
const busy = async (port) => (await Promise.all([busyOn(port, "127.0.0.1"), busyOn(port, "::1")])).some(Boolean);

const [api, web] = await Promise.all([busy(API), busy(WEB)]);
if (api && web) {
  const ours = await fetch(`http://localhost:${WEB}/`).then((r) => r.text()).then((t) => t.includes("<title>FleetDesk</title>"), () => false);
  if (ours) {
    console.log(`\n  FleetDesk is already running. Open http://localhost:${WEB}\n`);
    process.exit(0);
  }
}
if (api || web) {
  console.error(`\n  Cannot start: port ${[api && API, web && WEB].filter(Boolean).join(" and ")} is already in use.`);
  console.error("  Close the other terminal where FleetDesk (or another app) is running, then try again.\n");
  process.exit(1);
}
const child = spawn('concurrently -k "npm run dev -w server" "npm run dev -w web"', { stdio: "inherit", shell: true });
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => child.kill(signal));
child.on("exit", (code) => process.exit(code ?? 0));
