import { z } from "zod";
import { query } from "./db.js";
import { Fail } from "./errors.js";

export const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }); // YYYY-MM-DD

/* ---------- Trucks ---------- */

const Place = z.string().trim().max(60).transform((s) => {
  const t = s.replace(/\s+/g, " ");
  return t === t.toLowerCase() ? t.replace(/(^|[\s-])\p{L}/gu, (c) => c.toUpperCase()) : t;
});
const NearDate = z.iso.date("Choose a valid date").refine((d) => Math.abs(Date.parse(d) - Date.now()) < 366 * 86400_000, "This date is too far away. Please check it");
const State = z.object({
  status: z.enum(["free", "trip", "repair", "check"]),
  place: Place.default(""),
  product: z.string().trim().max(60).default(""),
  free_on: NearDate.nullish(),
  vehicle_type: z.string().trim().max(40).optional(),
  driver: z.string().trim().max(60).optional(),
  phone: z.string().trim().regex(/^(\+?\d[\d ]{8,14})?$/, "Check the phone number").optional(),
}).refine((s) => s.status === "check" || s.place, "Write the city name");
const PLATE = /^([A-Z]{2}\d{1,2}[A-Z]{0,3}\d{1,4}|\d{2}BH\d{4}[A-Z]{1,2})$/;

export type Truck = {
  vehicle_no: string; vehicle_type: string; driver: string; phone: string;
  status: "free" | "trip" | "repair" | "check"; place: string; product: string; free_on: string | null;
  why: "" | "never" | "late" | "newtrip"; updated_by: string | null; updated_at: string | null;
  last_trip: string | null; trips: number; own: boolean;
};

// A truck is any vehicle in the trip sheets plus any added by hand. Only what a person told us is stored;
// when that is missing or out of date we say "check" instead of guessing.
export async function listTrucks(company: number): Promise<Truck[]> {
  const rows = await query(
    `with last as (
       select distinct on (vehicle_no) vehicle_no, to_char(loading_date,'YYYY-MM-DD') loaded, destination, product, vehicle_type,
         (count(*) over (partition by vehicle_no))::int n
       from trips where company_id=$1 order by vehicle_no, trips.loading_date desc, id desc),
     t as (select trucks.*, users.name by_name from trucks left join users on users.id=trucks.updated_by where trucks.company_id=$1)
     select coalesce(t.vehicle_no,last.vehicle_no) vehicle_no, coalesce(nullif(t.vehicle_type,''),last.vehicle_type,'') vehicle_type,
       coalesce(t.driver,'') driver, coalesce(t.phone,'') phone, coalesce(t.own,false) own, t.status, t.place, t.product,
       to_char(t.free_on,'YYYY-MM-DD') free_on, to_char(t.status_on,'YYYY-MM-DD') status_on, t.updated_at, t.by_name,
       last.loaded, last.destination, last.product last_product, coalesce(last.n,0) trips
     from t full join last on last.vehicle_no=t.vehicle_no order by 1`, [company]);
  const now = today();
  return rows.map((r) => {
    const newer = r.loaded && (!r.status_on || r.loaded > r.status_on);
    const late = !newer && (r.status === "trip" || r.status === "repair") && r.free_on && r.free_on < now;
    const useTrip = newer || (r.status === "check" && !r.place);
    return {
      vehicle_no: r.vehicle_no, vehicle_type: r.vehicle_type, driver: r.driver, phone: r.phone,
      status: newer || late ? "check" : r.status,
      why: late ? "late" : newer ? (r.status_on ? "newtrip" : "never") : r.status === "check" ? "never" : "",
      place: (useTrip ? r.destination : r.place) ?? "", product: (useTrip ? r.last_product : r.product) ?? "",
      free_on: newer ? null : r.free_on, updated_by: r.by_name, updated_at: r.updated_at, last_trip: r.loaded, trips: r.trips, own: r.own,
    } as Truck;
  });
}

export async function saveTruck(company: number, user: number, vehicle: string, body: unknown, isNew = false) {
  const b = State.parse(body);
  let no = vehicle;
  if (isNew) {
    no = vehicle.toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (!PLATE.test(no)) throw new Fail(400, "Check the truck number. It should look like MH12AB1234");
  }
  const known = await query(
    `select 1 from trucks where company_id=$1 and regexp_replace(vehicle_no,'[^A-Z0-9]','','g')=regexp_replace($2,'[^A-Z0-9]','','g')
     union all select 1 from trips where company_id=$1 and regexp_replace(vehicle_no,'[^A-Z0-9]','','g')=regexp_replace($2,'[^A-Z0-9]','','g') limit 1`, [company, no]);
  if (isNew && known.length) throw new Fail(409, "This truck is already in your list");
  if (!isNew && !known.length) throw new Fail(404, "Truck not found");
  const busy = b.status === "trip" || b.status === "repair";
  await query(
    `insert into trucks(company_id,vehicle_no,status,place,product,free_on,status_on,updated_by,vehicle_type,driver,phone)
     values($1,$2,$3,$4,$5,$6,$7,$8,coalesce($9::text,''),coalesce($10::text,''),coalesce($11::text,''))
     on conflict(company_id,vehicle_no) do update set status=excluded.status, place=excluded.place, product=excluded.product,
       free_on=excluded.free_on, status_on=excluded.status_on, updated_by=excluded.updated_by, updated_at=now(),
       vehicle_type=coalesce($9::text,trucks.vehicle_type), driver=coalesce($10::text,trucks.driver), phone=coalesce($11::text,trucks.phone)`,
    [company, no, b.status, b.status === "check" ? "" : b.place, b.status === "trip" ? b.product : "", busy ? b.free_on ?? null : null, today(), user,
      b.vehicle_type ?? null, b.driver ?? null, b.phone ?? null]);
}

/** Own trucks have no hire, so their trips count in full and their costs come from expenses. */
export async function setOwn(company: number, user: number, vehicle: string, own: boolean) {
  if (!(await query("select 1 from trucks where company_id=$1 and vehicle_no=$2 union all select 1 from trips where company_id=$1 and vehicle_no=$2 limit 1", [company, vehicle])).length)
    throw new Fail(404, "Truck not found");
  await query(`insert into trucks(company_id,vehicle_no,status,status_on,updated_by,own) values($1,$2,'check',$3,$4,$5)
    on conflict(company_id,vehicle_no) do update set own=excluded.own`, [company, vehicle, today(), user, own]);
}

export async function removeTruck(company: number, vehicle: string) {
  if ((await query("select 1 from trips where company_id=$1 and vehicle_no=$2 limit 1", [company, vehicle])).length)
    throw new Fail(409, "This truck has saved trips, so it cannot be removed");
  if (!(await query("delete from trucks where company_id=$1 and vehicle_no=$2 returning 1", [company, vehicle])).length) throw new Fail(404, "Truck not found");
}

/* ---------- Profit and loss ---------- */

const optionalDate = z.iso.date().optional();
export const Range = z.object({ from: optionalDate, to: optionalDate });
const IN_RANGE = "company_id=$1 and ($2::date is null or trips.loading_date>=$2::date) and ($3::date is null or trips.loading_date<=$3::date)";
// Profit is freight minus truck hire minus expenses, before GST. An own truck needs no hire amount;
// any other trip without one is left out, because its cost is not known.
const COSTED = "costed";
const TRIPS = `(select trips.*, (total_hire>0 or exists(select 1 from trucks k where k.own and k.company_id=trips.company_id and k.vehicle_no=trips.vehicle_no)) costed from trips) trips`;
const SPENT = "from expenses where company_id=$1 and ($2::date is null or spent_on>=$2::date) and ($3::date is null or spent_on<=$3::date)";
const paise = (n: number) => Math.round(n * 100) / 100;
const P = "(total_freight-total_hire)";
const SUMS = `count(*)::int trips,
  coalesce(sum(total_freight) filter(where ${COSTED}),0)::float freight, coalesce(sum(total_hire),0)::float hire,
  coalesce(sum(${P}) filter(where ${COSTED}),0)::float profit,
  coalesce(sum(${P}) filter(where ${COSTED} and ${P}>0),0)::float gain,
  coalesce(sum(${P}) filter(where ${COSTED} and ${P}<0),0)::float loss,
  (count(*) filter(where ${COSTED} and ${P}<0))::int loss_trips`;
const GROUPS = {
  customer: "party", truck: "vehicle_no", route: "origin || ' → ' || destination", product: "product",
};

const EMPTY = { trips: 0, freight: 0, hire: 0, profit: 0, gain: 0, loss: 0, loss_trips: 0 };
function subtract(key: string, trips: any[], expenses: any[]) {
  const rows = new Map(trips.map((t) => [t[key], { ...t, expenses: 0 }]));
  for (const e of expenses) {
    const t = rows.get(e[key]) ?? { ...EMPTY, [key]: e[key] };
    rows.set(e[key], { ...t, expenses: e.expenses, profit: paise(t.profit - e.expenses) });
  }
  return [...rows.values()];
}

export async function dashboard(company: number, input: unknown) {
  const { from, to } = Range.parse(input);
  const args = [company, from ?? null, to ?? null];
  const [totals] = await query(
    `select ${SUMS}, coalesce(sum(total_freight+gst),0)::float billed, coalesce(sum(balance),0)::float balance,
       (count(*) filter(where not ${COSTED}))::int uncosted, coalesce(sum(total_freight) filter(where not ${COSTED}),0)::float uncosted_freight
     from ${TRIPS} where ${IN_RANGE}`, args);
  const spent = async (a: unknown[]) => (await query(`select coalesce(sum(amount),0)::float n ${SPENT}`, a))[0].n as number;
  totals.expenses = await spent(args);
  totals.profit = paise(totals.profit - totals.expenses);

  let previous = null;
  if (from && to && from <= to) {
    const day = 86400_000, span = Date.parse(to) - Date.parse(from) + day;
    const shift = (d: string) => new Date(Date.parse(d) - span).toISOString().slice(0, 10);
    const before = [company, shift(from), shift(to)];
    const [p] = await query(`select ${SUMS} from ${TRIPS} where ${IN_RANGE}`, before);
    previous = { profit: paise(p.profit - await spent(before)), trips: p.trips, days: span / day };
  }
  const unit = previous && previous.days <= 31 ? "day" : "month";
  const periods = subtract("start",
    await query(`select to_char(date_trunc('${unit}',trips.loading_date),'YYYY-MM-DD') start, ${SUMS} from ${TRIPS} where ${IN_RANGE} group by 1`, args),
    await query(`select to_char(date_trunc('${unit}',spent_on),'YYYY-MM-DD') start, sum(amount)::float expenses ${SPENT} group by 1`, args));
  periods.sort((a, b) => (a.start < b.start ? -1 : 1));
  const groups: Record<string, any[]> = {};
  for (const [name, sql] of Object.entries(GROUPS))
    groups[name] = await query(`select ${sql} name, ${SUMS} from ${TRIPS} where ${IN_RANGE} group by 1 order by profit desc, 1 limit 1000`, args);
  // Only the truck view can take expenses off, because an expense belongs to a truck and not to a customer.
  groups.truck = subtract("name", groups.truck, await query(`select vehicle_no name, sum(amount)::float expenses ${SPENT} and vehicle_no<>'' group by 1`, args));
  groups.truck.sort((a: any, b: any) => b.profit - a.profit);
  return { totals, previous, unit, periods, groups };
}

/* ---------- Expenses ---------- */

const Expense = z.object({
  spent_on: NearDate.refine((d) => d <= today(), "The date cannot be in the future"),
  kind: z.enum(["diesel", "toll", "driver", "repair", "other"], "Choose what the money was for"),
  vehicle_no: z.string().max(30).default(""),
  amount: z.number("Write the amount").positive("Write the amount").max(1e7, "This amount is too big. Please check it"),
  note: z.string().trim().max(80).default(""),
});
type Person = { id: number; company_id: number; role: "owner" | "staff" };
// Staff can fix their own mistake for one day. After that only the owner can remove an expense.
const MAY_DELETE = "($2='owner' or (expenses.user_id=$3 and expenses.created_at>now()-interval '24 hours'))";

export async function listExpenses(u: Person, input: any) {
  const { from, to } = Range.parse({ from: input.from || undefined, to: input.to || undefined });
  const page = Math.max(1, Math.floor(Number(input.page)) || 1);
  const where = (n: number) => `expenses.company_id=$1 and ($${n}='' or vehicle_no=$${n}) and ($${n + 1}::date is null or spent_on>=$${n + 1}::date) and ($${n + 2}::date is null or spent_on<=$${n + 2}::date)`;
  const args = [String(input.truck ?? "").slice(0, 30), from ?? null, to ?? null];
  const [sum] = await query(`select count(*)::int total, coalesce(sum(amount),0)::float amount from expenses where ${where(2)}`, [u.company_id, ...args]);
  const rows = await query(
    `select expenses.id, to_char(spent_on,'YYYY-MM-DD') spent_on, kind, vehicle_no, amount::float amount, note, users.name added_by, ${MAY_DELETE} can_delete
     from expenses join users on users.id=expenses.user_id where ${where(4)} order by expenses.spent_on desc, expenses.id desc limit 50 offset $7`,
    [u.company_id, u.role, u.id, ...args, (page - 1) * 50]);
  return { ...sum, rows };
}

export async function addExpense(u: Person, body: unknown) {
  const b = Expense.parse(body);
  if (b.vehicle_no && !(await query("select 1 from trucks where company_id=$1 and vehicle_no=$2 union all select 1 from trips where company_id=$1 and vehicle_no=$2 limit 1", [u.company_id, b.vehicle_no])).length)
    throw new Fail(404, "Truck not found");
  const [row] = await query("insert into expenses(company_id,user_id,spent_on,kind,vehicle_no,amount,note) values($1,$2,$3,$4,$5,$6,$7) returning id",
    [u.company_id, u.id, b.spent_on, b.kind, b.vehicle_no, b.amount, b.note]);
  return row as { id: number };
}

export async function removeExpense(u: Person, id: number) {
  if (!(await query(`delete from expenses where company_id=$1 and id=$4 and ${MAY_DELETE} returning 1`, [u.company_id, u.role, u.id, id])).length)
    throw new Fail(404, "Only the owner can remove this expense now");
}
