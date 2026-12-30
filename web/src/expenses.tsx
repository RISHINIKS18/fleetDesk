import { useState, type FormEvent } from "react";
import { addDays, api, count, money, showDate, today, type Truck } from "./api";
import { Icon, type IconName } from "./icons";
import { Confirm, Dialog, Field, Loading, Problem, Title, toast, useData } from "./ui";

type Kind = "diesel" | "toll" | "driver" | "repair" | "other";
type Expense = { id: number; spent_on: string; kind: Kind; vehicle_no: string; amount: number; note: string; added_by: string; can_delete: boolean };
const KINDS: Record<Kind, { label: string; icon: IconName; colour: string }> = {
  diesel: { label: "Diesel", icon: "fuel", colour: "orange" },
  toll: { label: "Toll", icon: "road", colour: "blue" },
  driver: { label: "Driver and salary", icon: "people", colour: "green" },
  repair: { label: "Repair and tyres", icon: "repair", colour: "red" },
  other: { label: "Other", icon: "box", colour: "yellow" },
};

export function Expenses({ params }: { params: string }) {
  const start = new URLSearchParams(params);
  const [filter, setFilter] = useState({ truck: start.get("truck") ?? "", from: start.get("from") ?? "", to: start.get("to") ?? "" });
  const [page, setPage] = useState(1);
  const [adding, setAdding] = useState(false);
  const [remove, setRemove] = useState<Expense>();
  const { data, error, busy, load } = useData<{ rows: Expense[]; total: number; amount: number }>(`/expenses?page=${page}&${new URLSearchParams(filter)}`);
  const trucks = useData<Truck[]>("/trucks").data ?? [];
  const set = (f: Partial<typeof filter>) => { setFilter({ ...filter, ...f }); setPage(1); };
  const filtered = !!(filter.truck || filter.from || filter.to), pages = Math.max(1, Math.ceil((data?.total ?? 0) / 50));
  return (
    <>
      <Title text="Expenses" help="Write diesel, toll, driver and repair costs here. Do not write truck hire. It already comes from Excel.">
        <button className="primary" onClick={() => setAdding(true)}><Icon name="plus" />Add expense</button>
      </Title>
      <section className="card filters">
        <label className="group grow"><span className="label">Truck</span><select value={filter.truck} onChange={(e) => set({ truck: e.target.value })}>
          <option value="">All expenses</option>{trucks.map((t) => <option key={t.vehicle_no}>{t.vehicle_no}</option>)}</select></label>
        <label className="group"><span className="label">From</span><input type="date" value={filter.from} max={filter.to || undefined} onChange={(e) => set({ from: e.target.value })} /></label>
        <label className="group"><span className="label">To</span><input type="date" value={filter.to} min={filter.from || undefined} onChange={(e) => set({ to: e.target.value })} /></label>
        {filtered && <button onClick={() => set({ truck: "", from: "", to: "" })}>Clear</button>}
      </section>
      {error && <Problem retry={load}>{error}</Problem>}
      {!data && !error && <Loading />}
      {data && !data.total && <section className="card empty"><Icon name="fuel" /><p>{filtered ? "No expenses match what you chose." : "No expenses written yet."}</p>
        {!filtered && <button className="primary" onClick={() => setAdding(true)}><Icon name="plus" />Add expense</button>}</section>}
      {!!data?.rows.length && <section className={`card${busy ? " stale" : ""}`}>
        <div className="cardhead"><h2>{count(data.total, "expense")}</h2><h2>Total {money(data.amount)}</h2></div>
        <ul className="rows">{data.rows.map((x) => (
          <li key={x.id}><i className={`chip ${KINDS[x.kind].colour}`}><Icon name={KINDS[x.kind].icon} /></i>
            <div className="grow"><b>{KINDS[x.kind].label}{x.note && ` · ${x.note}`}</b><small>{showDate(x.spent_on)} · {x.added_by}</small></div>
            {x.vehicle_no ? <span className="plate">{x.vehicle_no}</span> : <span className="mute">Whole business</span>}
            <b className="amount">{money(x.amount)}</b>
            {x.can_delete && <button className="soft red" onClick={() => setRemove(x)}>Remove</button>}</li>
        ))}</ul></section>}
      {pages > 1 && <div className="pager"><button disabled={page === 1} onClick={() => setPage(page - 1)}>Previous</button><span>Page {page} of {pages}</span><button disabled={page >= pages} onClick={() => setPage(page + 1)}>Next</button></div>}
      {adding && <AddExpense trucks={trucks} truck={filter.truck} close={() => setAdding(false)} saved={load} />}
      {remove && <Confirm title={`Remove ${money(remove.amount)}?`} yes="Yes, remove" no="No, keep it" close={() => setRemove(undefined)}
        run={async () => { await api(`/expenses/${remove.id}`, undefined, "DELETE"); toast("Expense removed"); load(); }}>
        {KINDS[remove.kind].label}, {showDate(remove.spent_on)}. You can write it again if you need to.</Confirm>}
    </>
  );
}

function AddExpense({ trucks, truck, close, saved }: { trucks: Truck[]; truck: string; close: () => void; saved: () => void }) {
  const now = today();
  const [kind, setKind] = useState<Kind>();
  const [day, setDay] = useState(now);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const own = trucks.filter((t) => t.own), hired = trucks.filter((t) => !t.own);
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!kind) return setError("Choose what the money was for");
    const v = Object.fromEntries(new FormData(e.currentTarget));
    setBusy(true); setError("");
    try {
      const { id } = await api<{ id: number }>("/expenses", { ...v, amount: Number(v.amount), kind, spent_on: day });
      saved(); close();
      toast(`${KINDS[kind].label} ${money(Number(v.amount))} saved`, { undo: () => api(`/expenses/${id}`, undefined, "DELETE").then(() => { saved(); toast("Expense removed"); }, (x) => toast(x.message, { bad: true })) });
    } catch (x) { setError((x as Error).message); setBusy(false); }
  };
  const options = (list: Truck[]) => list.map((t) => <option key={t.vehicle_no}>{t.vehicle_no}</option>);
  return (
    <Dialog title="Add expense" close={close} busy={busy}>
      <form onSubmit={submit}>
        <div className="pick" role="group" aria-label="What was it for?"><span className="label">What was it for?</span>
          <div className="pills">{(Object.keys(KINDS) as Kind[]).map((k) => <button type="button" key={k} aria-pressed={kind === k} onClick={() => setKind(k)}><Icon name={KINDS[k].icon} />{KINDS[k].label}</button>)}</div></div>
        <Field label="How much? (₹)" name="amount" type="number" inputMode="decimal" min="1" max="10000000" step="0.01" required placeholder="5000" onWheel={(e) => e.currentTarget.blur()} />
        <label className="field"><span>Which truck?</span><select name="vehicle_no" defaultValue={truck}><option value="">Whole business, not one truck</option>
          {own.length > 0 && <optgroup label="Our own trucks">{options(own)}</optgroup>}{hired.length > 0 && <optgroup label="Other trucks">{options(hired)}</optgroup>}</select></label>
        <div className="pick"><span className="label">When?</span>
          <div className="pills">{[["Today", 0], ["Yesterday", -1]].map(([l, n]) => <button type="button" key={l} aria-pressed={day === addDays(now, +n)} onClick={() => setDay(addDays(now, +n))}>{l}</button>)}</div>
          <Field label="Or choose a date" type="date" value={day} min={addDays(now, -365)} max={now} required onChange={(e) => setDay(e.target.value)} /></div>
        <Field label="Note (if you want)" name="note" maxLength={80} />
        {error && <Problem>{error}</Problem>}
        <div className="buttons"><button type="button" disabled={busy} onClick={close}>Cancel</button><button className="primary" disabled={busy}><Icon name="check" />{busy ? "Saving…" : "Save expense"}</button></div>
      </form>
    </Dialog>
  );
}
