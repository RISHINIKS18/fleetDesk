import { test } from "node:test";
import assert from "node:assert/strict";
import ExcelJS from "exceljs";
import { initDb } from "./db.js";
import { createApp } from "./app.js";
import { seedDemo } from "./demo.js";
import { today } from "./fleet.js";

const HEAD = ["LR.No.","Loading Date","Billing Party Name","Vehicle No","Origin","Destination","Freight","Loading Charges","Total Freight","Beneficiary Name","Hire","Hamali Loading","Total Hire","TDS Amount","ATH Paid","Material"];
async function sheet(rows: unknown[][]) {
  const wb = new ExcelJS.Workbook(); const ws = wb.addWorksheet("Data");
  ws.addRow(["Total"]); ws.addRow(HEAD); rows.forEach((r) => ws.addRow(r));
  return Buffer.from(await wb.xlsx.writeBuffer());
}
const good = ["MCS-1","24-Dec-26","Sample Ltd","MH00 AB 1234","Ahmedabad","Jhagadia",19000,1600,20600,"Sample Roadlines",17500,1600,19100,175,18925,"Cement"];
const bad = ["MCS-2","31-Feb-26","","MH00AB1235","A","B",100,0,100,"X",100,0,100,1,500];

type Call = (path: string, cookie?: string, body?: unknown, method?: string) => Promise<{ status: number; cookie: string; retry: string | null; data: any }>;
async function withApp(run: (call: Call) => Promise<void>) {
  await initDb("", "memory");
  const server = createApp("x".repeat(32)).listen(0);
  const base = `http://localhost:${(server.address() as any).port}/api`;
  const call: Call = async (path, cookie = "", body, method = body ? "POST" : "GET") => {
    const form = body instanceof FormData;
    const res = await fetch(base + path, { method, headers: { cookie, ...(body && !form ? { "content-type": "application/json" } : {}) }, body: form ? body : body ? JSON.stringify(body) : undefined });
    return { status: res.status, cookie: res.headers.get("set-cookie")?.split(";")[0] ?? "", retry: res.headers.get("retry-after"), data: await res.json() };
  };
  try { await run(call); } finally { server.close(); }
}
const upload = async (...rows: unknown[][]) => { const f = new FormData(); f.append("file", new Blob([new Uint8Array(await sheet(rows))]), "t.xlsx"); return f; };
const register = (call: Call, email = "o@example.com") => call("/register", "", { company: "Demo Fleet", name: "Owner", email, password: "test-password-1" }).then((r) => r.cookie);
const day = (n: number) => new Date(Date.parse(today()) + n * 86400_000).toISOString().slice(0, 10);

test("login, upload, totals and permissions", async () => {
  await initDb("", "memory");
  const server = createApp("x".repeat(32)).listen(0);
  const base = `http://localhost:${(server.address() as any).port}/api`;
  const call = async (path: string, cookie = "", body?: unknown, method = body ? "POST" : "GET") => {
    const form = body instanceof FormData;
    const res = await fetch(base + path, { method, headers: { cookie, ...(body && !form ? { "content-type": "application/json" } : {}) }, body: form ? body : body ? JSON.stringify(body) : undefined });
    return { status: res.status, cookie: res.headers.get("set-cookie")?.split(";")[0] ?? "", data: await res.json() as any };
  };
  try {
    assert.equal((await call("/trips")).status, 401);
    const owner = (await call("/register", "", { company: "Demo Fleet", name: "Owner", email: "o@example.com", password: "test-password-1" })).cookie;
    const file = await sheet([good, bad]);
    const form = () => { const f = new FormData(); f.append("file", new Blob([new Uint8Array(file)]), "t.xlsx"); return f; };
    const preview = (await call("/upload?mode=preview", owner, form())).data;
    assert.deepEqual([preview.valid, preview.invalid, preview.imported], [1, 1, 0]);
    assert.equal((await call("/upload?mode=import", owner, form())).data.imported, 1);
    const { totals } = (await call("/dashboard", owner)).data;
    assert.deepEqual([totals.trips, totals.billed, totals.hire, totals.profit, totals.balance], [1, 24308, 19100, 1500, 0]);
    assert.equal((await call("/upload?mode=preview", owner, form())).data.valid, 0);

    await call("/users", owner, { name: "Staff", email: "s@example.com", password: "test-password-2" });
    const staff = (await call("/login", "", { email: "s@example.com", password: "test-password-2" })).cookie;
    const [batch] = (await call("/batches", staff)).data;
    assert.equal((await call(`/batches/${batch.id}`, staff, undefined, "DELETE")).status, 403);

    const other = (await call("/register", "", { company: "Other Fleet", name: "Other", email: "x@example.com", password: "test-password-3" })).cookie;
    assert.equal((await call("/trips", other)).data.total, 0);
    assert.equal((await call(`/batches/${batch.id}`, other, undefined, "DELETE")).status, 404);
    assert.equal((await call(`/batches/${batch.id}`, owner, undefined, "DELETE")).status, 200);
    assert.equal((await call("/dashboard", owner)).data.totals.trips, 0);
  } finally { server.close(); }
});

test("profit and loss splits gains, losses and trips with no hire", () => withApp(async (call) => {
  const owner = await register(call);
  const trip = (lr: string, date: string, freight: number, hire: number) => [lr, date, "Party", "MH01AA1111", "Pune", "Surat", freight, 0, freight, "X", hire, 0, hire, 0, 0, "Steel"];
  await call("/upload?mode=import", owner, await upload(trip("A", "2026-11-05", 1000, 700), trip("B", "2026-12-05", 1000, 1200), trip("C", "2026-12-06", 500, 0)));
  const all = (await call("/dashboard", owner)).data;
  assert.deepEqual([all.totals.gain, all.totals.loss, all.totals.profit, all.totals.loss_trips, all.totals.uncosted], [300, -200, 100, 1, 1]);
  assert.equal(all.unit, "month"); assert.equal(all.periods.length, 2);
  const december = (await call("/dashboard?from=2026-12-01&to=2026-12-30", owner)).data;
  assert.deepEqual([december.totals.profit, december.previous.profit, december.unit], [-200, 300, "day"]);
  assert.deepEqual((await call("/trips?only=loss", owner)).data.rows.map((t: any) => t.lr_no), ["B"]);
  assert.equal((await call("/trips?q=" + encodeURIComponent("Pune → Surat"), owner)).data.total, 3);
  assert.equal((await call("/trips?q=%25", owner)).data.total, 0);
  await call("/users", owner, { name: "Staff", email: "s@example.com", password: "test-password-2" });
  const staff = (await call("/login", "", { email: "s@example.com", password: "test-password-2" })).cookie;
  assert.equal((await call("/dashboard", staff)).status, 403);
}));

test("truck status, place and product", () => withApp(async (call) => {
  const owner = await register(call), other = await register(call, "x@example.com");
  const one = async (no: string) => (await call("/trucks", owner)).data.find((t: any) => t.vehicle_no === no);
  await call("/upload?mode=import", owner, await upload(good));
  let t = await one("MH00AB1234");
  // Uploaded today or later than the last update: we do not know, so we ask.
  assert.deepEqual([t.status, t.why, t.place, t.product], ["check", "never", "Jhagadia", "Cement"]);

  const old = [...good]; old[0] = "MCS-9"; old[1] = "01-Jan-26"; old[3] = "MH00AB9999";
  await call("/upload?mode=import", owner, await upload(old));
  assert.equal((await call("/trucks/MH00AB9999", owner, { status: "trip", place: "new  delhi", product: "Rice", free_on: day(2) }, "PUT")).status, 200);
  t = await one("MH00AB9999");
  assert.deepEqual([t.status, t.place, t.product, t.free_on, t.updated_by], ["trip", "New Delhi", "Rice", day(2), "Owner"]);
  await call("/trucks/MH00AB9999", owner, { status: "trip", place: "Pune", free_on: day(-1) }, "PUT");
  t = await one("MH00AB9999"); assert.deepEqual([t.status, t.why], ["check", "late"]);

  assert.equal((await call("/trucks", owner, { vehicle_no: "truck one", status: "free", place: "Pune" })).status, 400);
  assert.equal((await call("/trucks", owner, { vehicle_no: "mh 00 ab 9999", status: "free", place: "Pune" })).status, 409);
  assert.equal((await call("/trucks", owner, { vehicle_no: "mh 12 zz 1", status: "free", place: "" })).status, 400);
  assert.equal((await call("/trucks", owner, { vehicle_no: "mh 12 zz 1", status: "free", place: "Pune", driver: "Ravi" })).status, 200);
  await call("/trucks/MH12ZZ1", owner, { status: "repair", place: "Pune" }, "PUT");
  assert.equal((await one("MH12ZZ1")).driver, "Ravi");

  assert.equal((await call("/trucks", other)).data.length, 0);
  assert.equal((await call("/trucks/MH12ZZ1", other, { status: "free", place: "Pune" }, "PUT")).status, 404);
  assert.equal((await call("/trucks/MH00AB9999", owner, undefined, "DELETE")).status, 409);
  assert.equal((await call("/trucks/MH12ZZ1", owner, undefined, "DELETE")).status, 200);

  await call("/trips/MCS-1", owner, { product: "Steel" }, "PATCH");
  assert.equal((await call("/trips?q=steel", owner)).data.total, 1);
}));

test("rate limits", () => withApp(async (call) => {
  const owner = await register(call), other = await register(call, "x@example.com");
  const login = (email: string, password: string) => call("/login", "", { email, password });
  for (let i = 0; i < 12; i++) assert.equal((await login("x@example.com", "test-password-1")).status, 200); // correct logins never count
  for (let i = 0; i < 8; i++) assert.equal((await login("o@example.com", "wrong")).status, 401);
  const blocked = await login("O@example.com ", "wrong");
  assert.equal(blocked.status, 429); assert.ok(Number(blocked.retry) > 0); assert.match(blocked.data.error, /Too many/);
  assert.equal((await login("x@example.com", "test-password-1")).status, 200); // another account still works

  let last = 0;
  for (let i = 0; i < 41; i++) last = (await call("/trips/none", owner, { product: "x" }, "PATCH")).status;
  assert.equal(last, 429);
  assert.equal((await call("/trips/none", other, { product: "x" }, "PATCH")).status, 404); // limits are per person
  assert.equal((await call("/trips", owner)).status, 200); // reading still works
}));

test("own trucks and expenses", () => withApp(async (call) => {
  const owner = await register(call), other = await register(call, "x@example.com");
  await call("/users", owner, { name: "Staff", email: "s@example.com", password: "test-password-2" });
  const staff = (await call("/login", "", { email: "s@example.com", password: "test-password-2" })).cookie;
  const trip = (lr: string, truck: string, freight: number, hire: number) => [lr, today(), "Party", truck, "Pune", "Surat", freight, 0, freight, "X", hire, 0, hire, 0, 0, "Steel"];
  await call("/upload?mode=import", owner, await upload(trip("A", "MH01AA1111", 1000, 700), trip("B", "MH01AA2222", 5000, 0), trip("C", "MH01AA3333", 900, 0)));
  const board = async (q = "") => (await call("/dashboard" + q, owner)).data;
  assert.deepEqual([(await board()).totals.profit, (await board()).totals.uncosted], [300, 2]);

  assert.equal((await call("/trucks/MH01AA2222", staff, { own: true }, "PATCH")).status, 403);
  assert.equal((await call("/trucks/MH01AA2222", other, { own: true }, "PATCH")).status, 404);
  assert.equal((await call("/trucks/MH01AA2222", owner, { own: true }, "PATCH")).status, 200);
  await call("/trucks/MH01AA2222", staff, { status: "free", place: "Pune" }, "PUT"); // a status change keeps it "own"
  assert.deepEqual([(await board()).totals.profit, (await board()).totals.uncosted], [5300, 1]);
  assert.deepEqual((await call("/trips", owner)).data.rows.filter((t: any) => t.own).map((t: any) => t.lr_no), ["B"]);

  const add = (body: object, who = staff) => call("/expenses", who, { spent_on: today(), kind: "diesel", vehicle_no: "MH01AA2222", amount: 2000.5, ...body });
  const first = await add({});
  assert.equal(first.status, 200);
  await add({ vehicle_no: "", kind: "other", amount: 100 }, owner);
  await add({ spent_on: day(-40), amount: 50 });
  for (const wrong of [{ amount: 0 }, { amount: -5 }, { amount: 2e7 }, { spent_on: day(2) }, { kind: "gold" }]) assert.equal((await add(wrong)).status, 400);
  assert.equal((await add({ vehicle_no: "MH99ZZ9999" })).status, 404);

  const all = await board();
  assert.deepEqual([all.totals.expenses, all.totals.profit], [2150.5, 3149.5]);
  assert.equal(all.periods.reduce((n: number, p: any) => n + p.profit, 0), 3149.5);
  assert.equal(all.groups.truck.find((g: any) => g.name === "MH01AA2222").profit, 2949.5);
  assert.equal((await board(`?from=${today()}&to=${today()}`)).totals.profit, 3199.5);

  const list = (await call("/expenses", staff)).data;
  assert.deepEqual([list.total, list.amount, list.rows.map((r: any) => r.can_delete)], [3, 2150.5, [false, true, true]]);
  assert.equal((await call("/expenses?truck=MH01AA2222", staff)).data.total, 2);
  assert.equal((await call("/expenses", other)).data.total, 0);
  assert.equal((await call(`/expenses/${list.rows[0].id}`, staff, undefined, "DELETE")).status, 404); // written by the owner
  assert.equal((await call(`/expenses/${first.data.id}`, other, undefined, "DELETE")).status, 404);
  assert.equal((await call(`/expenses/${first.data.id}`, staff, undefined, "DELETE")).status, 200);
}));

test("demo data", () => withApp(async (call) => {
  await seedDemo();
  const login = async (email: string, password: string) => (await call("/login", "", { email, password })).cookie;
  const owner = await login("owner@fleetdesk.test", "Truck-105294"), staff = await login("staff@fleetdesk.test", "Truck-235821");
  const all = (await call("/dashboard", owner)).data;
  assert.ok(all.totals.profit > 0 && all.totals.loss_trips > 0 && all.totals.expenses > 0);
  assert.deepEqual([all.totals.trips, all.totals.uncosted], [240, 0]);
  const trucks = (await call("/trucks", staff)).data;
  const n = (s: string) => trucks.filter((t: any) => t.status === s).length;
  assert.deepEqual([n("free"), n("trip"), n("repair"), n("check")], [6, 5, 1, 2]);
  assert.ok(trucks.every((t: any) => t.status !== "trip" || (t.product && t.place && t.free_on)));
  assert.equal((await call("/dashboard", staff)).status, 403);
}));
