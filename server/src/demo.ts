import bcrypt from "bcryptjs";
import { tx } from "./db.js";
import { today } from "./fleet.js";

// Demo mode: fixed logins and fixed sample data, kept in memory. Nothing is read from or written to server/data,
// and every restart brings the same data back. Change true to false to use the real database again.
// It is always off when DATABASE_URL is set, so a real server can never show demo data by mistake.
export const DEMO = true && !process.env.DATABASE_URL;

const USERS = [
  { name: "Asha", email: "owner@fleetdesk.test", password: "Truck-105294", role: "owner" },
  { name: "Ravi", email: "staff@fleetdesk.test", password: "Truck-235821", role: "staff" },
];
// status: what the Trucks page shows today. days: free again after this many days. A "trip" truck takes city and product from its last trip.
const TRUCKS = [
  { no: "MH12KT4821", own: true, driver: "Suresh", status: "trip", days: 1 },
  { no: "MH14GH2207", own: false, driver: "Imran", status: "free", place: "Pune" },
  { no: "MH12RN9035", own: true, driver: "Ganesh", status: "free", place: "Mumbai" },
  { no: "GJ05BT6614", own: false, driver: "Mahesh", status: "trip", days: 2 },
  { no: "MH15EF3178", own: false, driver: "Anil", status: "trip", days: 0 },
  { no: "MH12QW7750", own: true, driver: "Prakash", status: "repair", place: "Nashik", days: 3 },
  { no: "MH09CU5526", own: false, driver: "Salim", status: "free", place: "Pune" },
  { no: "KA22MD8093", own: false, driver: "Basava", status: "trip", days: 4 },
  { no: "MH12TS1469", own: true, driver: "Vijay", status: "trip", days: 1 },
  { no: "MH31AP6342", own: false, driver: "Dinesh", status: "check" },
  { no: "GJ01XY2985", own: false, driver: "Bharat", status: "free", place: "Surat" },
  { no: "MH14LK5071", own: false, driver: "Nitin", status: "free", place: "Nagpur" },
  { no: "MH12VB3816", own: true, driver: "Ramesh", status: "free", place: "Pune" },
  { no: "TS09HJ7248", own: false, driver: "Yadav", status: "check" },
];
const CUSTOMERS = [
  ["Suryoday Cement Traders", "Cement"], ["Annapurna Grain House", "Rice"], ["Trimurti Steel Works", "Steel"],
  ["Rangoli Paint Depot", "Paint"], ["Vastra Textile Mills", "Cloth"],
];
const ROUTES: [string, string, number][] = [
  ["Pune", "Surat", 24000], ["Mumbai", "Nagpur", 42000], ["Ahmedabad", "Indore", 28000],
  ["Nashik", "Hyderabad", 46000], ["Kolhapur", "Bengaluru", 44000], ["Mumbai", "Delhi", 78000],
];
const TRANSPORTERS = ["Jai Roadlines", "Om Transport", "Sai Carriers"];
const HIRE = [0.8, 0.84, 0.78, 0.88, 0.82, 1.06, 0.79, 0.86, 0.9, 0.81, 1.03]; // share of freight paid as hire; above 1 is a loss trip
const FREIGHT = [1, 1.08, 0.95, 1.12, 1.03, 0.9, 1.05];
const TRIPS = 240;

export async function seedDemo() {
  const now = today();
  const ago = (days: number) => new Date(Date.parse(now) - days * 86400_000).toISOString().slice(0, 10);
  const hashes = await Promise.all(USERS.map((u) => bcrypt.hash(u.password, 12)));
  await tx(async (q) => {
    const [{ id: company }] = await q("insert into companies(name) values('Demo Transport') returning id");
    const users: number[] = [];
    for (const [i, u] of USERS.entries())
      users.push((await q("insert into users(company_id,name,email,password_hash,role) values($1,$2,$3,$4,$5) returning id", [company, u.name, u.email, hashes[i], u.role]))[0].id);

    // Oldest first, so LR numbers go up with the date.
    const last = new Map<string, { to: string; product: string }>();
    const trips = Array.from({ length: TRIPS }, (_, i) => {
      const truck = TRUCKS[i % TRUCKS.length], [party, product] = CUSTOMERS[(i * 3 + (i >> 3)) % 5], [origin, destination, base] = ROUTES[(i + (i >> 2)) % 6];
      const freight = Math.round((base * FREIGHT[i % 7]) / 100) * 100, hire = truck.own ? 0 : Math.round((freight * HIRE[i % 11]) / 100) * 100;
      const tds = Math.round(hire * 0.01), advance = Math.round((hire * 0.6) / 100) * 100;
      last.set(truck.no, { to: destination, product });
      return { lr_no: `LR-${2001 + i}`, loading_date: ago(TRIPS - 1 - i), vehicle_no: truck.no, party, origin, destination, product, vehicle_type: "Truck",
        transporter: truck.own ? "" : TRANSPORTERS[i % 3], freight, total_freight: freight, gst: Math.round(freight * 18) / 100, hire, total_hire: hire,
        tds, munsiana: 0, advance, balance: hire - advance - tds, own: truck.own };
    });
    const half = TRIPS / 2;
    for (const [n, part] of [trips.slice(0, half), trips.slice(half)].entries()) {
      const [batch] = await q("insert into batches(company_id,user_id,filename,row_count,created_at) values($1,$2,$3,$4,$5::date) returning id",
        [company, users[n], `trips-part-${n + 1}.xlsx`, part.length, part[part.length - 1].loading_date]);
      await q(`insert into trips(company_id,batch_id,lr_no,loading_date,vehicle_no,party,origin,destination,product,vehicle_type,transporter,freight,total_freight,gst,hire,total_hire,tds,munsiana,advance,balance)
        select $1,$2,lr_no,loading_date,vehicle_no,party,origin,destination,product,vehicle_type,transporter,freight,total_freight,gst,hire,total_hire,tds,munsiana,advance,balance
        from json_populate_recordset(null::trips, $3::text::json) order by lr_no`, [company, batch.id, JSON.stringify(part)]);
    }

    for (const t of TRUCKS) {
      const trip = last.get(t.no)!, going = t.status === "trip";
      await q("insert into trucks(company_id,vehicle_no,vehicle_type,driver,phone,status,place,product,free_on,status_on,updated_by,own) values($1,$2,'Truck',$3,'',$4,$5,$6,$7,$8,$9,$10)",
        [company, t.no, t.driver, t.status, going ? trip.to : t.place ?? "", going ? trip.product : "", t.days === undefined ? null : ago(-t.days), now, users[1], t.own]);
    }

    const expenses: object[] = [];
    const spend = (spent_on: string, kind: string, vehicle_no: string, amount: number, note = "") =>
      expenses.push({ company_id: company, user_id: users[expenses.length % 2], spent_on, kind, vehicle_no, amount: Math.round(amount / 10) * 10, note });
    for (const [i, t] of trips.entries()) if (t.own) {
      spend(t.loading_date, "diesel", t.vehicle_no, t.freight * 0.42);
      spend(t.loading_date, "toll", t.vehicle_no, t.freight * 0.07, `${t.origin} to ${t.destination}`);
      if (i % 9 === 0) spend(t.loading_date, "repair", t.vehicle_no, 6500, "Tyre and service");
    }
    for (let d = 5; d < TRIPS; d += 30) { spend(ago(d), "driver", "", 90000, "Driver salaries"); spend(ago(d + 1), "other", "", 12000, "Office rent"); }
    await q(`insert into expenses(company_id,user_id,spent_on,kind,vehicle_no,amount,note)
      select company_id,user_id,spent_on,kind,vehicle_no,amount,note from json_populate_recordset(null::expenses, $1::text::json)`, [JSON.stringify(expenses)]);
  });
}
