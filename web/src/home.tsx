import { useState } from "react";
import { addDays, count, money, MONTHS, short, showDate, today, whenText, type Truck } from "./api";
import { Icon, type IconName } from "./icons";
import { common, freeBy, ORDER, STATUS } from "./trucks";
import { Loading, Problem, Title, useData } from "./ui";

type Sums = { trips: number; freight: number; hire: number; profit: number; gain: number; loss: number; loss_trips: number; expenses?: number };
type Group = "customer" | "truck" | "route" | "product";
type Data = {
  totals: Sums & { expenses: number; billed: number; balance: number; uncosted: number; uncosted_freight: number };
  previous: { profit: number; trips: number; days: number } | null;
  unit: "day" | "month"; periods: (Sums & { start: string })[]; groups: Record<Group, (Sums & { name: string })[]>;
};
type Go = (to: string) => void;
type Range = { id: string; from: string; to: string };

const monthEnd = (iso: string) => { const [y, m] = iso.split("-").map(Number); return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10); };
const monthsBack = (iso: string, n: number) => { const [y, m] = iso.split("-").map(Number); return new Date(Date.UTC(y, m - 1 - n, 1)).toISOString().slice(0, 10); };
function ranges(): (Range & { label: string })[] {
  const to = today(), [y, m] = to.split("-").map(Number);
  return [
    { id: "month", label: "This month", from: monthsBack(to, 0), to },
    { id: "last", label: "Last month", from: monthsBack(to, 1), to: monthEnd(monthsBack(to, 1)) },
    { id: "quarter", label: "3 months", from: monthsBack(to, 2), to },
    { id: "year", label: "This year (from April)", from: `${m >= 4 ? y : y - 1}-04-01`, to },
    { id: "all", label: "All time", from: "", to: "" },
  ];
}
const tripsLink = (range: Range, more: Record<string, string>) => "trips?" + new URLSearchParams({ ...more, ...(range.from && { from: range.from, to: range.to }) });

export function OwnerHome({ go }: { go: Go }) {
  const all = ranges();
  const [range, setRange] = useState<Range>(all[0]);
  const { data, error, busy, load } = useData<Data>(`/dashboard?${range.from ? `from=${range.from}&to=${range.to}` : ""}`);
  const trucks = useData<Truck[]>("/trucks");
  const picked = !all.some((r) => r.id === range.id);
  const t = data?.totals, change = data?.previous?.trips ? t!.profit - data.previous.profit : null;
  return (
    <>
      <Title text="Home" help="Your money and your trucks, at one look.">
        <button className="primary" onClick={() => go("upload")}><Icon name="upload" />Upload Excel</button>
      </Title>
      <div className="pills range" role="group" aria-label="Choose dates">
        {all.map((r) => <button key={r.id} aria-pressed={range.id === r.id} onClick={() => setRange(r)}>{r.label}</button>)}
        {picked && <button aria-pressed onClick={() => setRange(all[3])}>{MONTHS[+range.from.slice(5, 7) - 1]} {range.from.slice(0, 4)}<Icon name="close" /></button>}
      </div>
      {error && <Problem retry={load}>{error}</Problem>}
      {!data && !error && <Loading />}
      {data && t && <div className={`stack${busy ? " stale" : ""}`}>
        <div className="kpis">
          <section className={`hero-kpi ${t.profit < 0 ? "is-loss" : ""}`}>
            <span>{t.profit < 0 ? "Total loss" : "Total profit"} <small>before GST</small></span>
            <b>{money(Math.round(Math.abs(t.profit)))}</b>
            {t.freight > 0 && <p>{t.profit < 0 ? "You lost" : "You kept"} ₹{Math.abs(t.profit / t.freight * 100).toFixed(1)} from every ₹100 of freight.</p>}
            {change !== null && <p className="delta"><Icon name={change < 0 ? "down" : "up"} />{short(Math.abs(change))} {change < 0 ? "less" : "more"} than the {data.previous!.days} days before</p>}
          </section>
          <Tile label="Freight earned" value={short(t.freight)} full={money(t.freight)} note={`From ${count(t.trips - t.uncosted, "trip")}`} colour="blue" icon="sheet" onClick={() => go(tripsLink(range, {}))} />
          <Tile label="Truck hire" value={short(t.hire)} full={money(t.hire)} note="Cost of trucks" colour="orange" icon="truck" onClick={() => go(tripsLink(range, {}))} />
          <Tile label="Expenses" value={short(t.expenses)} full={money(t.expenses)} note="Diesel, toll, salary" colour="orange" icon="fuel" onClick={() => go("expenses?" + new URLSearchParams(range.from ? { from: range.from, to: range.to } : {}))} />
          <Tile label="Lost on bad trips" value={short(Math.abs(t.loss))} full={money(Math.abs(t.loss))} note={t.loss_trips ? `See ${count(t.loss_trips, "loss trip")}` : "No loss trips"} colour="red" icon="down" onClick={() => go(tripsLink(range, { only: "loss" }))} />
          <Tile label="Balance to pay" value={short(t.balance)} full={money(t.balance)} note="To truck owners" colour="yellow" icon="clock" onClick={() => go(tripsLink(range, {}))} />
          <Tile label="Trips" value={t.trips.toLocaleString("en-IN")} full={count(t.trips, "trip")} note="See all trips" colour="green" icon="pin" onClick={() => go(tripsLink(range, {}))} />
        </div>
        {t.uncosted > 0 && <p className="notice warn"><Icon name="question" />{count(t.uncosted, "trip")} worth {money(t.uncosted_freight)} {t.uncosted === 1 ? "has" : "have"} no truck hire in Excel, so {t.uncosted === 1 ? "it is" : "they are"} not counted in profit. If a truck is your own, press “This is our own truck” on the Trucks page.</p>}
      </div>}

      <div className="split wide-left">
        {data && <PeriodChart data={data} range={range} stale={busy} pick={(start) => setRange({ id: start, from: start, to: monthEnd(start) < today() ? monthEnd(start) : today() })} go={go} />}
        {trucks.data && <Fleet trucks={trucks.data} go={go} />}
      </div>
      <div className="split wide-left">
        {data && <Breakdown data={data} stale={busy} open={(name) => go(tripsLink(range, { q: name }))} />}
        {trucks.data && <OnRoad trucks={trucks.data} go={go} />}
      </div>
      {trucks.error && <Problem retry={trucks.load}>{trucks.error}</Problem>}
    </>
  );
}

function Tile({ label, value, full, note, colour, icon, onClick }: { label: string; value: string; full: string; note: string; colour: string; icon: IconName; onClick: () => void }) {
  return (
    <button className="tile" title={full} onClick={onClick}>
      <i className={`chip ${colour}`}><Icon name={icon} /></i><span>{label}</span><b>{value}</b><small>{note}<Icon name="next" /></small>
    </button>
  );
}

function niceStep(span: number) {
  const raw = span / 4, p = 10 ** Math.floor(Math.log10(raw || 1));
  return ([1, 2, 5, 10].find((k) => k * p >= raw) ?? 10) * p;
}

function PeriodChart({ data, range, stale, pick, go }: { data: Data; range: Range; stale: boolean; pick: (start: string) => void; go: Go }) {
  const [at, setAt] = useState<number>();
  const byStart = new Map(data.periods.map((p) => [p.start, p]));
  const day = data.unit === "day";
  // Show empty days and months too, so gaps in work are visible.
  const first = range.from || data.periods[0]?.start, last = range.to || data.periods.at(-1)?.start;
  const starts: string[] = [];
  if (first && last) for (let d = first; d <= last && starts.length < 240; d = day ? addDays(d, 1) : monthsBack(d, -1)) starts.push(d);
  const rows = starts.map((s) => byStart.get(s) ?? { start: s, trips: 0, freight: 0, hire: 0, profit: 0, gain: 0, loss: 0, loss_trips: 0, expenses: 0 });
  const spent = (r: Sums) => r.expenses ?? 0;
  const hi = Math.max(0, ...rows.map((r) => r.gain)), lo = Math.min(0, ...rows.map((r) => r.loss - spent(r)));
  const step = niceStep(hi - lo), top = Math.ceil(hi / step) * step, bottom = Math.floor(lo / step) * step, span = top - bottom || 1;
  const ticks: number[] = []; for (let v = bottom; v <= top + step / 2; v += step) ticks.push(v);
  const name = (s: string, long = false) => day ? showDate(s, long) : `${MONTHS[+s.slice(5, 7) - 1]}${long || s.slice(5, 7) === "01" ? ` ${s.slice(0, 4)}` : ""}`;
  const every = Math.ceil(rows.length / 8), tip = at === undefined ? undefined : rows[at];
  const pct = (v: number) => `${(v / span) * 100}%`;
  return (
    <section className={`card${stale ? " stale" : ""}`}>
      <div className="cardhead"><div><h2>Profit and loss by {day ? "day" : "month"}</h2><p className="mute">{day ? "Press a day to see its trips." : "Press a month to look inside it."}</p></div>
        <ul className="legend"><li><i className="gain" />Profit trips</li><li><i className="loss" />Loss trips</li><li><i className="spent" />Expenses</li></ul></div>
      {!data.periods.length ? <p className="none">No trips in these dates. Choose other dates above.</p> : <>
        <div className="plot" onMouseLeave={() => setAt(undefined)}>
          {ticks.map((v) => <div key={v} className={`grid${v === 0 ? " zero" : ""}`} style={{ bottom: pct(v - bottom) }}><span>{short(v)}</span></div>)}
          <div className="cols">{rows.map((r, i) => (
            <button key={r.start} aria-label={`${name(r.start, true)}: profit ${money(r.gain)}, loss ${money(-r.loss)}, expenses ${money(spent(r))}, ${count(r.trips, "trip")}`}
              onMouseEnter={() => setAt(i)} onFocus={() => setAt(i)} onBlur={() => setAt(undefined)}
              onClick={() => day ? go("trips?" + new URLSearchParams({ from: r.start, to: r.start })) : pick(r.start)}>
              {r.gain > 0 && <i className="gain" style={{ bottom: pct(-bottom), height: pct(r.gain) }} />}
              {r.loss < 0 && <i className="loss" style={{ top: pct(top), height: pct(-r.loss) }} />}
              {spent(r) > 0 && <i className="spent" style={{ top: pct(top - r.loss), height: pct(spent(r)) }} />}
              {i % every === 0 && <span className={(i / every) % 2 ? "extra" : ""}>{name(r.start)}</span>}
            </button>
          ))}</div>
          {tip && <div className="tip" style={{ left: `clamp(90px, ${((at! + .5) / rows.length) * 100}%, calc(100% - 90px))` }}>
            <b>{name(tip.start, true)}</b><span><i className="gain" />Profit trips <em>{money(tip.gain)}</em></span><span><i className="loss" />Loss trips <em>{money(tip.loss)}</em></span><span><i className="spent" />Expenses <em>{money(-spent(tip))}</em></span>
            <span>Left with you <em>{money(tip.profit)}</em></span><small>{count(tip.trips, "trip")}</small></div>}
        </div>
        <details><summary>See as a table</summary><div className="scroll"><table>
          <thead><tr><th>{day ? "Day" : "Month"}</th><th className="n">Trips</th><th className="n">Profit trips</th><th className="n">Loss trips</th><th className="n">Expenses</th><th className="n">Left with you</th></tr></thead>
          <tbody>{data.periods.map((r) => <tr key={r.start}><td>{name(r.start, true)}</td><td className="n">{r.trips}</td><td className="n">{money(r.gain)}</td><td className="n">{money(r.loss)}</td><td className="n">{money(-spent(r))}</td><td className="n strong">{money(r.profit)}</td></tr>)}</tbody>
        </table></div></details>
      </>}
    </section>
  );
}

const TABS: [Group, string][] = [["customer", "Customer"], ["truck", "Truck"], ["route", "Route"], ["product", "Product"]];
function Breakdown({ data, stale, open }: { data: Data; stale: boolean; open: (name: string) => void }) {
  const [tab, setTab] = useState<Group>("customer");
  const [worst, setWorst] = useState(false);
  const list = data.groups[tab].filter((g) => g.freight > 0 || g.hire > 0 || g.expenses);
  const rows = (worst ? [...list].reverse() : list).slice(0, 7);
  const max = Math.max(1, ...rows.map((r) => Math.abs(r.profit)));
  return (
    <section className={`card${stale ? " stale" : ""}`}>
      <div className="cardhead"><h2>Where the money comes from</h2>
        <div className="pills small" role="group" aria-label="Order"><button aria-pressed={!worst} onClick={() => setWorst(false)}>Best first</button><button aria-pressed={worst} onClick={() => setWorst(true)}>Worst first</button></div></div>
      <div className="tabs" role="group" aria-label="Show profit by">{TABS.map(([id, l]) => <button key={id} aria-pressed={tab === id} onClick={() => setTab(id)}>{l}</button>)}</div>
      {!rows.length ? <p className="none">No trips in these dates.</p> : <ul className="bars">{rows.map((r) => (
        <li key={r.name}><button disabled={!r.name} onClick={() => open(r.name)} title={`Freight ${money(r.freight)}, hire ${money(r.hire)}${r.expenses ? `, expenses ${money(r.expenses)}` : ""}`}>
          <span className="name">{r.name || "Product not written"}<small>{count(r.trips, "trip")}</small></span>
          <span className="track"><i className={r.profit < 0 ? "loss" : "gain"} style={{ width: `${Math.abs(r.profit) / max * 100}%` }} /></span>
          <b>{r.profit < 0 && <small>Loss </small>}{money(Math.round(Math.abs(r.profit)))}</b></button></li>
      ))}</ul>}
      {data.totals.expenses > 0 && <small>{tab === "truck" ? "Expenses written for a truck are taken off here." : "Expenses are not taken off here. See Truck for that."}</small>}
      {list.length > rows.length && <small>Showing {rows.length} of {list.length}.</small>}
    </section>
  );
}

function Fleet({ trucks, go }: { trucks: Truck[]; go: Go }) {
  const by = ORDER.map((s) => ({ s, n: trucks.filter((t) => t.status === s).length }));
  const free = trucks.filter((t) => t.status === "free");
  const cities = common(free.map((t) => t.place)).slice(0, 5);
  const tomorrow = trucks.filter((t) => t.status !== "free" && freeBy(t, addDays(today(), 1))).length;
  return (
    <section className="card fleet">
      <div className="cardhead"><h2>{count(trucks.length, "truck")}</h2><a className="link" href="#trucks">See all</a></div>
      {trucks.length > 0 && <div className="segments" aria-hidden="true">{by.filter((b) => b.n).map((b) => <i key={b.s} className={b.s} style={{ flexGrow: b.n }} />)}</div>}
      <div className="statuses">{by.map(({ s, n }) => <button key={s} className={s} onClick={() => go(`trucks?status=${s}`)}><Icon name={STATUS[s].icon} /><b>{n}</b><span>{STATUS[s].label}</span></button>)}</div>
      <div><h3>Free trucks by city</h3>
        {cities.length ? <ul className="cities">{cities.map((c) => <li key={c}><button onClick={() => go("trucks?" + new URLSearchParams({ status: "free", place: c }))}><Icon name="pin" />{c}<b>{free.filter((t) => t.place.toLowerCase() === c.toLowerCase()).length}</b></button></li>)}</ul>
          : <p className="mute">No truck is marked free now.</p>}</div>
      {tomorrow > 0 && <button className="soft blue" onClick={() => go("trucks?need=1")}><Icon name="clock" />{tomorrow} more free by tomorrow</button>}
    </section>
  );
}

function OnRoad({ trucks, go }: { trucks: Truck[]; go: Go }) {
  const road = trucks.filter((t) => t.status === "trip").sort((a, b) => (a.free_on ?? "9") < (b.free_on ?? "9") ? -1 : 1);
  return (
    <section className="card">
      <div className="cardhead"><h2>On the road now</h2>{road.length > 6 && <a className="link" href="#trucks?status=trip">See all {road.length}</a>}</div>
      {road.length ? <ul className="road-list">{road.slice(0, 6).map((t) => (
        <li key={t.vehicle_no}><span className="plate">{t.vehicle_no}</span><div><b>{t.product || "Product not written"}</b><small>to {t.place} · {t.free_on ? `free ${whenText(t.free_on)}` : "free date not known"}</small></div></li>
      ))}</ul> : <><p className="mute">When a truck leaves, press “On trip” on it. You will then see its product and city here.</p><button className="soft blue" onClick={() => go("trucks")}><Icon name="truck" />Update trucks</button></>}
    </section>
  );
}

export function StaffHome({ go, name }: { go: Go; name: string }) {
  const { data, error, load } = useData<Truck[]>("/trucks");
  const check = data?.filter((t) => t.status === "check").length ?? 0;
  return (
    <>
      <Title text={`Hello, ${name}`} help="What do you want to do?" />
      <div className="jobs">
        <button className="job blue" onClick={() => go("trucks")}><Icon name="truck" /><span><b>Update trucks</b><small>{check ? `${count(check, "truck")} to check` : "Free, on trip or in repair"}</small></span></button>
        <button className="job green" onClick={() => go("upload")}><Icon name="upload" /><span><b>Upload Excel</b><small>Add many trips in one go</small></span></button>
        <button className="job orange" onClick={() => go("trips")}><Icon name="search" /><span><b>Find a trip</b><small>By LR, truck or customer</small></span></button>
      </div>
      {error && <Problem retry={load}>{error}</Problem>}
      {!data && !error && <Loading />}
      {data && <div className="split"><Fleet trucks={data} go={go} /><OnRoad trucks={data} go={go} /></div>}
    </>
  );
}
