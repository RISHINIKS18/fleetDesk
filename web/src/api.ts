export class ApiError extends Error { constructor(message: string, public status: number, public wait = 0) { super(message); } }

export async function api<T = any>(path: string, body?: unknown, method = body ? "POST" : "GET"): Promise<T> {
  const form = body instanceof FormData;
  const res = await fetch(`/api${path}`, {
    method, headers: body && !form ? { "content-type": "application/json" } : {},
    body: form ? body : body ? JSON.stringify(body) : undefined,
  }).catch(() => { throw new ApiError("No internet, or the server is off. Nothing was changed.", 0); });
  const data = await res.json().catch(() => ({ error: "The server is not answering. Please try again." }));
  if (res.ok) return data;
  if (res.status === 401 && path !== "/login" && path !== "/me") window.dispatchEvent(new Event("signed-out"));
  const wait = res.status === 429 ? Number(res.headers.get("retry-after")) || 60 : 0;
  throw new ApiError(wait ? `${data.error} Please wait ${wait < 90 ? `${wait} seconds` : `${Math.ceil(wait / 60)} minutes`} and try again.` : data.error, res.status, wait);
}

export type Truck = {
  vehicle_no: string; vehicle_type: string; driver: string; phone: string;
  status: "free" | "trip" | "repair" | "check"; place: string; product: string; free_on: string | null;
  why: "" | "never" | "late" | "newtrip"; updated_by: string | null; updated_at: string | null; last_trip: string | null; trips: number; own: boolean;
};

export const money = (n: number | string) => {
  const v = Number(n);
  return (v < 0 ? "−₹" : "₹") + Math.abs(v).toLocaleString("en-IN", { minimumFractionDigits: v % 1 ? 2 : 0, maximumFractionDigits: 2 });
};
/** 1,20,000 -> ₹1.2 L. Used where space is tight; the full amount is always one hover or table away. */
export const short = (n: number) => {
  const a = Math.abs(n), s = n < 0 ? "−₹" : "₹", f = (x: number) => String(+x.toFixed(x < 10 ? 1 : 0));
  return s + (a >= 1e7 ? `${f(a / 1e7)} Cr` : a >= 1e5 ? `${f(a / 1e5)} L` : a >= 1e4 ? `${f(a / 1e3)}K` : Math.round(a).toLocaleString("en-IN"));
};
export const count = (n: number, word: string) => `${n.toLocaleString("en-IN")} ${word}${n === 1 ? "" : "s"}`;

export const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const showDate = (iso: string, year = true) => { const [y, m, d] = iso.split("-"); return `${+d} ${MONTHS[+m - 1]}${year ? ` ${y}` : ""}`; };
export const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
export const addDays = (iso: string, n: number) => new Date(Date.parse(iso) + n * 86400_000).toISOString().slice(0, 10);
export const whenText = (iso: string) => {
  const days = Math.round((Date.parse(iso) - Date.parse(today())) / 86400_000);
  return days === 0 ? "today" : days === 1 ? "tomorrow" : days === -1 ? "yesterday" : showDate(iso, false);
};
