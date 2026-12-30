import ExcelJS from "exceljs";

// Field -> accepted column headings. Edit here when a client uses other names.
export const COLUMNS = {
  lr_no: ["LR No", "LR Number", "Slip No"],
  loading_date: ["Loading Date", "Date"],
  vehicle_no: ["Vehicle No", "Truck No"],
  party: ["Billing Party Name", "Customer Name", "Party"],
  origin: ["Origin", "From"],
  destination: ["Destination", "To"],
  vehicle_type: ["Vehicle Type TOV", "Vehicle Type"],
  product: ["Product", "Product Name", "Material", "Material Name", "Goods", "Commodity", "Item"],
  transporter: ["Beneficiary Name", "Truck Owner", "Transporter"],
  freight: ["Freight"],
  detention: ["Detention"],
  loading: ["Loading Charges"],
  unloading: ["Unloading Charges"],
  point: ["Point Charges", "Point Charhes"],
  sheet_total_freight: ["Total Freight"],
  hire: ["Hire", "Truck Hire"],
  hire_detention: ["Detention Charge"],
  hamali_loading: ["Hamali Loading"],
  hamali_unloading: ["Hamali Unloading"],
  additional: ["Additional Charges"],
  sheet_total_hire: ["Total Hire"],
  munsiana: ["Thappi & Munsiana", "Munsiana"],
  tds: ["TDS Amount", "TDS"],
  advance: ["ATH Paid", "Advance"],
} as const;
type Field = keyof typeof COLUMNS;
const REQUIRED: Field[] = ["lr_no", "loading_date", "vehicle_no", "party", "origin", "destination", "freight"];
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

export interface Trip {
  lr_no: string; loading_date: string; vehicle_no: string; party: string; origin: string; destination: string;
  vehicle_type: string; product: string; transporter: string; freight: number; total_freight: number; gst: number;
  hire: number; total_hire: number; tds: number; munsiana: number; advance: number; balance: number;
}
export interface Row { row: number; trip: Trip; errors: string[]; warnings: string[] }

function value(cell: ExcelJS.Cell): unknown {
  const v = cell.value as any;
  if (v && typeof v === "object" && !(v instanceof Date)) {
    if ("result" in v) return v.result;
    if ("richText" in v) return v.richText.map((r: any) => r.text).join("");
    if ("text" in v) return v.text;
    return "formula" in v || "sharedFormula" in v ? undefined : v;
  }
  return v;
}

export function toDate(v: unknown): string | null {
  if (v instanceof Date) return isNaN(+v) ? null : v.toISOString().slice(0, 10);
  const s = String(v ?? "").trim();
  let y: number, m: number, d: number, hit: RegExpMatchArray | null;
  if ((hit = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/))) [y, m, d] = [+hit[1], +hit[2], +hit[3]];
  else if ((hit = s.match(/^(\d{1,2})[-/ ]([A-Za-z]{3}|\d{1,2})[-/ ](\d{2}|\d{4})$/))) {
    d = +hit[1];
    m = /\d/.test(hit[2]) ? +hit[2] : "janfebmaraprmayjunjulaugsepoctnovdec".indexOf(hit[2].toLowerCase()) / 3 + 1;
    y = +hit[3] + (hit[3].length === 2 ? 2000 : 0);
  } else return null;
  const out = new Date(Date.UTC(y, m - 1, d));
  return Number.isInteger(m) && out.getUTCMonth() === m - 1 && out.getUTCDate() === d ? out.toISOString().slice(0, 10) : null;
}

const round = (n: number) => Math.round(n * 100) / 100;

export async function parseWorkbook(buffer: Buffer): Promise<{ sheet: string; rows: Row[]; unmapped: string[] }> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer as any);

  // Pick the sheet and header row (within the first 10) that match the most columns.
  let best: { ws: ExcelJS.Worksheet; header: number; map: Map<Field, number> } | null = null;
  for (const ws of wb.worksheets) {
    for (let r = 1; r <= Math.min(10, ws.rowCount); r++) {
      const names = new Map<string, number>();
      ws.getRow(r).eachCell((c, i) => { const k = norm(String(value(c) ?? "")); if (k && !names.has(k)) names.set(k, i); });
      const map = new Map<Field, number>();
      for (const [field, aliases] of Object.entries(COLUMNS)) {
        const col = aliases.map((a) => names.get(norm(a))).find(Boolean);
        if (col) map.set(field as Field, col);
      }
      if (!best || map.size > best.map.size) best = { ws, header: r, map };
    }
  }
  const missing = REQUIRED.filter((f) => !best?.map.has(f));
  if (!best || missing.length) throw new Error(`Missing columns: ${missing.map((f) => COLUMNS[f][0]).join(", ")}`);
  const { ws, header, map } = best;

  const rows: Row[] = [];
  const seen = new Set<string>();
  for (let r = header + 1; r <= ws.rowCount; r++) {
    const get = (f: Field) => (map.has(f) ? value(ws.getRow(r).getCell(map.get(f)!)) : undefined);
    const text = (f: Field) => String(get(f) ?? "").trim();
    if (!text("lr_no") && !text("vehicle_no")) continue;

    const errors: string[] = [], warnings: string[] = [];
    const num = (f: Field) => {
      const raw = text(f).replace(/[,₹\s]/g, "");
      if (!raw || raw === "-") return 0;
      const n = Number(raw);
      if (!Number.isFinite(n)) { errors.push(`${COLUMNS[f][0]} is not a number`); return 0; }
      return n;
    };
    for (const f of REQUIRED) if (!text(f)) errors.push(`${COLUMNS[f][0]} is empty`);
    const date = toDate(get("loading_date"));
    if (!date && text("loading_date")) errors.push("Loading Date is not a valid date");

    const freight = num("freight");
    let totalFreight = freight + num("detention") + num("loading") + num("unloading") + num("point");
    const sheetFreight = num("sheet_total_freight");
    if (sheetFreight && sheetFreight !== totalFreight) {
      warnings.push(`Using the sheet's Total Freight (${sheetFreight}); listed charges add up to ${totalFreight}`);
      totalFreight = sheetFreight;
    }
    const hire = num("hire");
    let totalHire = hire + num("hire_detention") + num("hamali_loading") + num("hamali_unloading") + num("additional");
    const sheetHire = num("sheet_total_hire");
    if (sheetHire && sheetHire !== totalHire) {
      warnings.push(`Using the sheet's Total Hire (${sheetHire}); listed charges add up to ${totalHire}`);
      totalHire = sheetHire;
    }
    const tds = text("tds") ? num("tds") : Math.round(hire * 0.01);
    const munsiana = num("munsiana");
    let advance = num("advance");
    if (advance < 0) { warnings.push("Negative ATH Paid treated as no advance"); advance = 0; }
    const balance = round(totalHire - advance - tds - munsiana);
    if (totalHire > 0 && balance < 0) errors.push(`Advance and deductions exceed hire by ${-balance}`);
    if ([freight, totalFreight, hire, totalHire, tds, munsiana].some((n) => n < 0)) errors.push("Amounts cannot be negative");

    const lr = text("lr_no");
    if (lr && seen.has(lr.toUpperCase())) errors.push("LR No is repeated in this file");
    seen.add(lr.toUpperCase());

    rows.push({
      row: r, errors, warnings,
      trip: {
        lr_no: lr.toUpperCase(), loading_date: date ?? "", vehicle_no: text("vehicle_no").toUpperCase().replace(/\s/g, ""),
        party: text("party"), origin: text("origin"), destination: text("destination"),
        vehicle_type: text("vehicle_type"), product: text("product"), transporter: text("transporter"),
        freight, total_freight: round(totalFreight), gst: round(totalFreight * 0.18),
        hire, total_hire: round(totalHire), tds, munsiana, advance, balance: totalHire ? balance : 0,
      },
    });
  }
  return { sheet: ws.name, rows, unmapped: Object.keys(COLUMNS).filter((f) => !map.has(f as Field)).map((f) => COLUMNS[f as Field][0]) };
}

export async function templateWorkbook(): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Trips");
  const names = Object.entries(COLUMNS).filter(([f]) => !f.startsWith("sheet_")).map(([, a]) => a[0] as string);
  ws.addRow(names).font = { bold: true };
  ws.columns.forEach((c) => (c.width = 20));
  return Buffer.from(await wb.xlsx.writeBuffer());
}
