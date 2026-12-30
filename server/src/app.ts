import express, { type NextFunction, type Request, type Response } from "express";
import cookieParser from "cookie-parser";
import helmet from "helmet";
import multer from "multer";
import jwt from "jsonwebtoken";
import bcrypt from "bcryptjs";
import path from "node:path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { query, tx } from "./db.js";
import { Fail } from "./errors.js";
import { createLimits } from "./limits.js";
import { addExpense, dashboard, listExpenses, listTrucks, Range, removeExpense, removeTruck, saveTruck, setOwn } from "./fleet.js";
import { parseWorkbook, templateWorkbook, type Trip } from "./trips.js";

type User = { id: number; company_id: number; name: string; email: string; role: "owner" | "staff"; company: string };
declare global { namespace Express { interface Request { user: User } } }

const Email = z.string().trim().toLowerCase().pipe(z.email("Enter a valid email"));
const Password = z.string().min(8, "Password needs at least 8 characters").max(72);
const Name = z.string().trim().min(2, "Name is too short").max(80);
const TRIP_FIELDS = ["lr_no","loading_date","vehicle_no","party","origin","destination","vehicle_type","product","transporter",
  "freight","total_freight","gst","hire","total_hire","tds","munsiana","advance","balance"] as const;
const SELECT = `select ${TRIP_FIELDS.map((f) => (f === "loading_date" ? "to_char(loading_date,'YYYY-MM-DD') loading_date" : f)).join(",")} from trips`;

export function createApp(secret: string, demo = false) {
  const app = express();
  // Behind a proxy or load balancer, set TRUST_PROXY to how many there are, or rate limits see everyone as one visitor.
  app.set("trust proxy", Number(process.env.TRUST_PROXY) || false);
  const limits = createLimits();
  app.use(helmet({ contentSecurityPolicy: { directives: { upgradeInsecureRequests: null } } }));
  app.use("/api", limits.everyone);
  app.use(express.json({ limit: "100kb" }), cookieParser());
  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 25 * 1024 * 1024 } });

  const signIn = (res: Response, id: number) =>
    res.cookie("session", jwt.sign({ id }, secret, { expiresIn: "12h" }), {
      httpOnly: true, sameSite: "strict", secure: process.env.COOKIE_SECURE === "true", maxAge: 12 * 3600_000,
    });
  const auth = async (req: Request, _res: Response, next: NextFunction) => {
    let id: number;
    try { id = (jwt.verify(req.cookies.session, secret) as { id: number }).id; }
    catch { throw new Fail(401, "Please log in"); }
    const [user] = await query<User>(
      "select u.id,u.company_id,u.name,u.email,u.role,c.name company from users u join companies c on c.id=u.company_id where u.id=$1 and u.active", [id]);
    if (!user) throw new Fail(401, "Please log in");
    req.user = user;
    next();
  };
  const owner = (req: Request, _res: Response, next: NextFunction) => {
    if (req.user.role !== "owner") throw new Fail(403, "Only the owner can do this");
    next();
  };

  app.post("/api/register", limits.register, async (req, res) => {
    const b = z.object({ company: Name, name: Name, email: Email, password: Password }).parse(req.body);
    const hash = await bcrypt.hash(b.password, 12);
    const id = await tx(async (q) => {
      if ((await q("select 1 from users where email=$1", [b.email])).length) throw new Fail(409, "This email already has an account");
      const [c] = await q("insert into companies(name) values($1) returning id", [b.company]);
      const [u] = await q("insert into users(company_id,name,email,password_hash,role) values($1,$2,$3,$4,'owner') returning id", [c.id, b.name, b.email, hash]);
      return u.id as number;
    });
    signIn(res, id).json({ ok: true });
  });
  app.post("/api/login", limits.login, limits.loginEmail, async (req, res) => {
    const b = z.object({ email: Email, password: z.string().max(72) }).parse(req.body);
    const [u] = await query("select id,password_hash from users where email=$1 and active", [b.email]);
    if (!u || !(await bcrypt.compare(b.password, u.password_hash))) throw new Fail(401, "Wrong email or password");
    signIn(res, u.id).json({ ok: true });
  });
  app.post("/api/logout", (_req, res) => { res.clearCookie("session").json({ ok: true }); });
  app.get("/api/me", auth, (req, res) => { res.json({ ...req.user, demo }); });

  app.get("/api/template", auth, limits.download, async (_req, res) => { res.attachment("trip-template.xlsx").send(await templateWorkbook()); });

  // mode=preview only checks the file; mode=import saves the rows that pass.
  app.post("/api/upload", auth, limits.upload, upload.single("file"), async (req, res) => {
    if (!req.file || !/\.xlsx$/i.test(req.file.originalname)) throw new Fail(400, "Choose an .xlsx file");
    const parsed = await parseWorkbook(req.file.buffer).catch((e) => {
      throw new Fail(400, e.message.startsWith("Missing columns") ? e.message : "Could not read this Excel file");
    });
    const existing = new Set((await query("select lr_no from trips where company_id=$1", [req.user.company_id])).map((t) => t.lr_no));
    for (const r of parsed.rows) if (existing.has(r.trip.lr_no)) r.errors.push("Already uploaded earlier");
    const good = parsed.rows.filter((r) => !r.errors.length);
    let imported = 0;
    if (req.query.mode === "import") {
      if (!good.length) throw new Fail(400, "No valid rows to import");
      await tx(async (q) => {
        const [batch] = await q("insert into batches(company_id,user_id,filename,row_count) values($1,$2,$3,$4) returning id",
          [req.user.company_id, req.user.id, req.file!.originalname, good.length]);
        const cols = ["company_id", "batch_id", ...TRIP_FIELDS];
        for (let i = 0; i < good.length; i += 500) {
          const params: unknown[] = [];
          const values = good.slice(i, i + 500).map(({ trip }) => {
            const row = [req.user.company_id, batch.id, ...TRIP_FIELDS.map((f) => trip[f as keyof Trip])];
            return `(${row.map((v) => `$${params.push(v)}`).join(",")})`;
          });
          await q(`insert into trips(${cols.join(",")}) values ${values.join(",")}`, params);
        }
      });
      imported = good.length;
    }
    res.json({
      sheet: parsed.sheet, unmapped: parsed.unmapped, total: parsed.rows.length, valid: good.length, imported,
      invalid: parsed.rows.length - good.length,
      problems: parsed.rows.filter((r) => r.errors.length || r.warnings.length).slice(0, 200)
        .map((r) => ({ row: r.row, lr_no: r.trip.lr_no, errors: r.errors, warnings: r.warnings })),
    });
  });

  // Profit and loss is for the owner only.
  app.get("/api/dashboard", auth, owner, async (req, res) => { res.json(await dashboard(req.user.company_id, req.query)); });

  app.get("/api/trucks", auth, async (req, res) => { res.json(await listTrucks(req.user.company_id)); });
  app.post("/api/trucks", auth, limits.write, async (req, res) => {
    await saveTruck(req.user.company_id, req.user.id, String(req.body?.vehicle_no ?? "").slice(0, 30), req.body, true);
    res.json({ ok: true });
  });
  app.put("/api/trucks/:no", auth, limits.write, async (req, res) => {
    await saveTruck(req.user.company_id, req.user.id, String(req.params.no), req.body);
    res.json({ ok: true });
  });
  // Own or hired changes the profit, so only the owner decides it.
  app.patch("/api/trucks/:no", auth, owner, limits.write, async (req, res) => {
    const { own } = z.object({ own: z.boolean() }).parse(req.body);
    await setOwn(req.user.company_id, req.user.id, String(req.params.no), own);
    res.json({ ok: true });
  });
  app.delete("/api/trucks/:no", auth, owner, limits.write, async (req, res) => {
    await removeTruck(req.user.company_id, String(req.params.no));
    res.json({ ok: true });
  });

  app.get("/api/expenses", auth, async (req, res) => { res.json(await listExpenses(req.user, req.query)); });
  app.post("/api/expenses", auth, limits.write, async (req, res) => { res.json(await addExpense(req.user, req.body)); });
  app.delete("/api/expenses/:id", auth, limits.write, async (req, res) => {
    await removeExpense(req.user, Number(req.params.id) || 0);
    res.json({ ok: true });
  });

  const search = (req: Request) => {
    const { from, to } = Range.parse({ from: req.query.from || undefined, to: req.query.to || undefined });
    const like = `%${String(req.query.q ?? "").slice(0, 120).replace(/[\\%_]/g, "\\$&")}%`;
    const loss = req.query.only === "loss" && req.user.role === "owner" ? "and total_hire>0 and total_freight<total_hire" : "";
    return {
      where: `where company_id=$1 and (lr_no ilike $2 or vehicle_no ilike $2 or party ilike $2 or transporter ilike $2 or product ilike $2
        or origin || ' → ' || destination ilike $2) and ($3::date is null or trips.loading_date>=$3::date) and ($4::date is null or trips.loading_date<=$4::date) ${loss}`,
      params: [req.user.company_id, like, from ?? null, to ?? null],
    };
  };
  app.get("/api/trips", auth, async (req, res) => {
    const { where, params } = search(req);
    const page = Math.max(1, Math.floor(Number(req.query.page)) || 1);
    const [c] = await query(`select count(*)::int n from trips ${where}`, params);
    const rows = await query(`${SELECT.replace(" from trips", ", exists(select 1 from trucks k where k.own and k.company_id=trips.company_id and k.vehicle_no=trips.vehicle_no) own from trips")} ${where} order by trips.loading_date desc, id desc limit 50 offset $5`, [...params, (page - 1) * 50]);
    res.json({ rows, total: c.n, page });
  });
  app.patch("/api/trips/:lr", auth, limits.write, async (req, res) => {
    const b = z.object({ product: z.string().trim().max(60) }).parse(req.body);
    const saved = await query("update trips set product=$1 where company_id=$2 and lr_no=$3 returning 1", [b.product, req.user.company_id, req.params.lr]);
    if (!saved.length) throw new Fail(404, "Trip not found");
    res.json({ ok: true });
  });
  app.get("/api/export.csv", auth, limits.download, async (req, res) => {
    const { where, params } = search(req);
    const rows = await query(`${SELECT} ${where} order by trips.loading_date, id`, params);
    // Prefix cells that a spreadsheet would run as a formula.
    const cell = (v: unknown) => { let s = String(v ?? ""); if (/^[=+\-@\t\r]/.test(s) && isNaN(Number(s))) s = "'" + s; return `"${s.replace(/"/g, '""')}"`; };
    res.attachment("trips.csv").send([TRIP_FIELDS.join(","), ...rows.map((r) => TRIP_FIELDS.map((f) => cell(r[f])).join(","))].join("\n"));
  });

  app.get("/api/batches", auth, async (req, res) => {
    res.json(await query("select b.id,b.filename,b.row_count,b.created_at,u.name uploaded_by from batches b join users u on u.id=b.user_id where b.company_id=$1 order by b.id desc limit 100", [req.user.company_id]));
  });
  app.delete("/api/batches/:id", auth, owner, limits.write, async (req, res) => {
    const gone = await query("delete from batches where id=$1 and company_id=$2 returning id", [Number(req.params.id) || 0, req.user.company_id]);
    if (!gone.length) throw new Fail(404, "Upload not found");
    res.json({ ok: true });
  });

  app.get("/api/users", auth, owner, async (req, res) => {
    res.json(await query("select id,name,email,role,active from users where company_id=$1 order by id", [req.user.company_id]));
  });
  app.post("/api/users", auth, owner, limits.write, async (req, res) => {
    const b = z.object({ name: Name, email: Email, password: Password }).parse(req.body);
    if ((await query("select 1 from users where email=$1", [b.email])).length) throw new Fail(409, "This email already has an account");
    await query("insert into users(company_id,name,email,password_hash,role) values($1,$2,$3,$4,'staff')",
      [req.user.company_id, b.name, b.email, await bcrypt.hash(b.password, 12)]);
    res.json({ ok: true });
  });
  app.patch("/api/users/:id", auth, owner, limits.write, async (req, res) => {
    const b = z.object({ active: z.boolean() }).parse(req.body);
    await query("update users set active=$1 where id=$2 and company_id=$3 and role='staff'", [b.active, Number(req.params.id) || 0, req.user.company_id]);
    res.json({ ok: true });
  });

  app.use("/api", () => { throw new Fail(404, "Not found"); });
  const web = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../web/dist");
  if (fs.existsSync(web)) app.use(express.static(web));

  app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof z.ZodError) return void res.status(400).json({ error: err.issues[0].message });
    if (err instanceof multer.MulterError) return void res.status(400).json({ error: "File is too large (25 MB limit)" });
    const status = err.status ?? 500;
    if (status === 500) console.error(err);
    res.status(status).json({ error: status === 500 ? "Something went wrong" : err.message });
  });
  return app;
}
