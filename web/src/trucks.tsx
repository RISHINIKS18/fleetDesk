import { useState, type FormEvent } from "react";
import { addDays, api, count, showDate, today, whenText, type Truck } from "./api";
import { Icon, type IconName } from "./icons";
import { Confirm, Dialog, Field, Loading, Problem, Title, toast, useData } from "./ui";

export type Status = Truck["status"];
export const STATUS: Record<Status, { label: string; icon: IconName }> = {
  free: { label: "Free", icon: "check" },
  trip: { label: "On trip", icon: "truck" },
  repair: { label: "In repair", icon: "repair" },
  check: { label: "Please check", icon: "question" },
};
export const ORDER: Status[] = ["free", "trip", "repair", "check"];
export const Badge = ({ status }: { status: Status }) => <span className={`badge ${status}`}><Icon name={STATUS[status].icon} />{STATUS[status].label}</span>;

export const freeBy = (t: Truck, day: string) => t.status === "free" || ((t.status === "trip" || t.status === "repair") && !!t.free_on && t.free_on <= day);
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
/** Unique, most used first, so spelling stays the same and people can tap instead of type. */
export const common = (list: string[]) => {
  const seen = new Map<string, { name: string; n: number }>();
  for (const x of list) if (x) { const k = x.toLowerCase(), e = seen.get(k); if (e) e.n++; else seen.set(k, { name: x, n: 1 }); }
  return [...seen.values()].sort((a, b) => b.n - a.n).map((e) => e.name);
};

const why = (t: Truck) =>
  t.why === "late" ? `It was to be free ${whenText(t.free_on!)}. Where is it now?`
    : t.last_trip ? `Last loaded ${showDate(t.last_trip, false)}${t.place ? ` for ${t.place}` : ""}. Where is it now?` : "Where is it now?";
const ago = (iso: string) => {
  const m = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60_000));
  return m < 1 ? "just now" : m < 60 ? `${m} min ago` : m < 1440 ? count(Math.floor(m / 60), "hour") + " ago" : count(Math.floor(m / 1440), "day") + " ago";
};

const NEED = [["", "Any time"], ["0", "Today"], ["1", "Tomorrow"], ["3", "In 3 days"], ["7", "In a week"]] as const;

export function Trucks({ params, owner }: { params: string; owner: boolean }) {
  const start = new URLSearchParams(params);
  const { data, error, load } = useData<Truck[]>("/trucks");
  const [status, setStatus] = useState<Status | "">((start.get("status") as Status) || "");
  const [need, setNeed] = useState(start.get("need") ?? "");
  const [place, setPlace] = useState(start.get("place") ?? "");
  const [q, setQ] = useState("");
  const [edit, setEdit] = useState<{ truck: Truck; to: Status }>();
  const [adding, setAdding] = useState(false);
  const [remove, setRemove] = useState<Truck>();
  const setOwn = (t: Truck, own: boolean) => api(`/trucks/${encodeURIComponent(t.vehicle_no)}`, { own }, "PATCH").then(() => {
    load(); toast(`${t.vehicle_no} is now ${own ? "our own" : "a hired"} truck`);
  }, (x) => toast(x.message, { bad: true }));
  const [limit, setLimit] = useState(60);

  if (!data) return <><Title text="Trucks" />{error ? <Problem retry={load}>{error}</Problem> : <Loading />}</>;
  const places = common(data.map((t) => t.place)), products = common(data.map((t) => t.product));
  const inScope = data.filter((t) =>
    (!need || freeBy(t, addDays(today(), +need))) && (!place || same(t.place, place)) &&
    (!q || [t.vehicle_no, t.driver, t.place, t.product].some((x) => x.toLowerCase().includes(q.toLowerCase().trim())) || t.vehicle_no.includes(q.toUpperCase().replace(/[^A-Z0-9]/g, "") || "~")));
  const shown = inScope.filter((t) => !status || t.status === status);
  const clear = () => { setStatus(""); setNeed(""); setPlace(""); setQ(""); };
  const filtered = status || need || place || q;

  return (
    <>
      <Title text="Trucks" help="See where each truck is and when it is free. Press a colour button on the truck to update it.">
        <button className="primary" onClick={() => setAdding(true)}><Icon name="plus" />Add truck</button>
      </Title>
      {error && <Problem retry={load}>{error}</Problem>}
      {data.length > 0 && <section className="card filters">
        <div className="group" role="group" aria-label="When do you need a truck?">
          <span className="label">When do you need a truck?</span>
          <div className="pills">{NEED.map(([v, l]) => <button key={v} aria-pressed={need === v} onClick={() => setNeed(v)}>{l}</button>)}</div>
        </div>
        <label className="group"><span className="label">City</span>
          <select value={place} onChange={(e) => setPlace(e.target.value)}><option value="">All cities</option>{(place && !places.some((p) => same(p, place)) ? [place, ...places] : places).map((p) => <option key={p}>{p}</option>)}</select></label>
        <label className="group grow"><span className="label">Find</span>
          <span className="search"><Icon name="search" /><input type="search" placeholder="Truck number, driver or product" value={q} onChange={(e) => setQ(e.target.value)} /></span></label>
      </section>}
      {data.length > 0 && <div className="tabs" role="group" aria-label="Show trucks">
        <button aria-pressed={!status} onClick={() => setStatus("")}>All <b>{inScope.length}</b></button>
        {ORDER.map((s) => <button key={s} className={s} aria-pressed={status === s} onClick={() => setStatus(s)}><Icon name={STATUS[s].icon} />{STATUS[s].label} <b>{inScope.filter((t) => t.status === s).length}</b></button>)}
      </div>}
      {!data.length && <section className="card empty"><Icon name="truck" /><h2>No trucks yet</h2><p>Add a truck, or upload your trips and the trucks will come by themselves.</p>
        <button className="primary" onClick={() => setAdding(true)}><Icon name="plus" />Add truck</button></section>}
      {data.length > 0 && !shown.length && <section className="card empty"><Icon name="search" /><p>No trucks match what you chose.</p>{filtered && <button className="blue" onClick={clear}>Show all trucks</button>}</section>}

      <div className="trucks">{shown.slice(0, limit).map((t) => (
        <article key={t.vehicle_no} className={`truck ${t.status}`}>
          <div className="top"><span><span className="plate">{t.vehicle_no}</span>{t.own && <b className="own">Own</b>}</span><Badge status={t.status} /></div>
          {t.status === "check" ? <p className="fact"><Icon name="question" /><span>{why(t)}</span></p> : <>
            <p className="fact"><Icon name="pin" /><span>{t.status === "trip" ? "Going to " : "At "}<b>{t.place}</b></span></p>
            {t.status !== "free" && <p className="fact"><Icon name="clock" /><span>{t.free_on ? <>Free <b>{whenText(t.free_on)}</b></> : "Free date not known"}</span></p>}
          </>}
          {(t.status === "trip" || (t.status === "check" && t.product)) && <p className="fact"><Icon name="box" /><span>{t.product ? <>{t.status === "trip" ? "Carrying " : "Last carried "}<b>{t.product}</b></> : "Product not written"}</span></p>}
          <small className="by">{[t.vehicle_type, t.driver].filter(Boolean).join(" · ")}{(t.vehicle_type || t.driver) && <br />}{t.updated_at && t.status !== "check" ? `Updated ${ago(t.updated_at)}${t.updated_by ? ` by ${t.updated_by}` : ""}` : ""}</small>
          <div className="acts">
            <button className="soft green" onClick={() => setEdit({ truck: t, to: "free" })}><Icon name="check" />Free</button>
            <button className="soft blue" onClick={() => setEdit({ truck: t, to: "trip" })}><Icon name="truck" />On trip</button>
            <button className="soft orange" onClick={() => setEdit({ truck: t, to: "repair" })}><Icon name="repair" />Repair</button>
          </div>
          {(t.phone || owner) && <div className="more">
            {t.phone && <a className="link" href={`tel:${t.phone.replace(/\s/g, "")}`}><Icon name="phone" />Call {t.driver || "driver"}</a>}
            {owner && <button className="link" onClick={() => setOwn(t, !t.own)}>{t.own ? "Change to hired truck" : "This is our own truck"}</button>}
            {owner && !t.trips && <button className="link red" onClick={() => setRemove(t)}>Remove truck</button>}
          </div>}
        </article>
      ))}</div>
      {shown.length > limit && <button onClick={() => setLimit(limit + 60)}>Show more trucks</button>}

      {edit && <StatusForm {...edit} places={places} products={products} close={() => setEdit(undefined)} saved={load} />}
      {adding && <AddTruck owner={owner} places={places} close={() => setAdding(false)} saved={() => { clear(); load(); }} />}
      {remove && <Confirm title={`Remove ${remove.vehicle_no}?`} yes="Yes, remove" no="No, keep it" close={() => setRemove(undefined)}
        run={async () => { await api(`/trucks/${encodeURIComponent(remove.vehicle_no)}`, undefined, "DELETE"); toast(`${remove.vehicle_no} removed`); load(); }}>This truck has no saved trips. You can add it again later.</Confirm>}
    </>
  );
}

/** Tap a suggestion or type. Suggestions keep city and product names spelled one way. */
function Pick({ label, value, set, options, required, placeholder }: { label: string; value: string; set: (v: string) => void; options: string[]; required?: boolean; placeholder: string }) {
  return (
    <div className="pick">
      <Field label={label} value={value} onChange={(e) => set(e.target.value)} required={required} maxLength={60} placeholder={placeholder} />
      {options.length > 0 && <div className="pills">{options.slice(0, 5).map((o) => <button type="button" key={o} aria-pressed={same(o, value)} onClick={() => set(o)}>{o}</button>)}</div>}
    </div>
  );
}

const FORM = {
  free: { title: "is free", place: "Which city is it in?", colour: "primary", save: "Save as Free" },
  trip: { title: "is going on a trip", place: "Which city is it going to?", colour: "blue", save: "Save as On trip" },
  repair: { title: "is in repair", place: "Which city is it in?", colour: "orange", save: "Save as In repair" },
  check: { title: "", place: "", colour: "primary", save: "Save" },
};
const DAYS = [["0", "Today"], ["1", "Tomorrow"], ["2", "2 days"], ["3", "3 days"], ["5", "5 days"], ["7", "1 week"]] as const;

function StatusForm({ truck, to, places, products, close, saved }: { truck: Truck; to: Status; places: string[]; products: string[]; close: () => void; saved: () => void }) {
  const f = FORM[to], now = today();
  const [place, setPlace] = useState(to === "trip" && truck.status !== "trip" ? "" : truck.place);
  const [product, setProduct] = useState(truck.status === "trip" ? truck.product : "");
  const [freeOn, setFreeOn] = useState(truck.status === to && truck.free_on && truck.free_on >= now ? truck.free_on : "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const url = `/trucks/${encodeURIComponent(truck.vehicle_no)}`;
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setError("");
    try {
      await api(url, { status: to, place, product, free_on: freeOn || null }, "PUT");
      saved(); close();
      // A late truck is shown as "check"; going back to its old trip details brings that same question back.
      const before = truck.why === "late" ? { status: "trip", place: truck.place, product: truck.product, free_on: truck.free_on }
        : { status: truck.status, place: truck.place, product: truck.product, free_on: truck.free_on };
      toast(`${truck.vehicle_no}: ${STATUS[to].label}`, { undo: () => api(url, before, "PUT").then(() => { saved(); toast("Changed back"); }, (x) => toast(x.message, { bad: true })) });
    } catch (x) { setError((x as Error).message); setBusy(false); }
  };
  return (
    <Dialog title={<><span className="plate">{truck.vehicle_no}</span> {f.title}</>} close={close} busy={busy}>
      <form onSubmit={submit}>
        <Pick label={f.place} value={place} set={setPlace} options={to === "trip" ? places : common([truck.place, truck.place, ...places])} required placeholder="City name" />
        {to === "trip" && <Pick label="What is it carrying?" value={product} set={setProduct} options={products} placeholder="Cement, rice, steel…" />}
        {to !== "free" && <div className="pick">
          <span className="label">{to === "trip" ? "When will it be free again?" : "When will it be ready?"}</span>
          <div className="pills">
            {DAYS.map(([n, l]) => <button type="button" key={n} aria-pressed={freeOn === addDays(now, +n)} onClick={() => setFreeOn(addDays(now, +n))}>{l}</button>)}
            <button type="button" aria-pressed={!freeOn} onClick={() => setFreeOn("")}>Don't know</button>
          </div>
          <Field label="Or choose a date" type="date" min={now} max={addDays(now, 360)} value={freeOn} onChange={(e) => setFreeOn(e.target.value)} />
        </div>}
        {error && <Problem>{error}</Problem>}
        <div className="buttons"><button type="button" disabled={busy} onClick={close}>Cancel</button><button className={f.colour} disabled={busy}><Icon name={STATUS[to].icon} />{busy ? "Saving…" : f.save}</button></div>
      </form>
    </Dialog>
  );
}

function AddTruck({ owner, places, close, saved }: { owner: boolean; places: string[]; close: () => void; saved: () => void }) {
  const [place, setPlace] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault(); setBusy(true); setError("");
    const { own, ...v } = Object.fromEntries(new FormData(e.currentTarget));
    try {
      await api("/trucks", { ...v, place, status: "free" });
      if (own) await api(`/trucks/${String(v.vehicle_no).toUpperCase().replace(/[^A-Z0-9]/g, "")}`, { own: true }, "PATCH");
      toast("Truck added"); saved(); close(); }
    catch (x) { setError((x as Error).message); setBusy(false); }
  };
  return (
    <Dialog title="Add truck" close={close} busy={busy}>
      <form onSubmit={submit}>
        <Field label="Truck number" name="vehicle_no" placeholder="MH12AB1234" required maxLength={20} autoCapitalize="characters" autoComplete="off" className="caps" />
        <Pick label="Which city is it in now?" value={place} set={setPlace} options={places} required placeholder="City name" />
        {owner && <label className="tick"><input type="checkbox" name="own" />This is our own truck, not hired</label>}
        <div className="two"><Field label="Driver name (if you want)" name="driver" maxLength={60} /><Field label="Driver phone (if you want)" name="phone" type="tel" maxLength={16} /></div>
        {error && <Problem>{error}</Problem>}
        <div className="buttons"><button type="button" disabled={busy} onClick={close}>Cancel</button><button className="primary" disabled={busy}><Icon name="plus" />{busy ? "Saving…" : "Add truck"}</button></div>
      </form>
    </Dialog>
  );
}
