import { useEffect, useState, type FormEvent } from "react";
import { api, count, money, showDate } from "./api";
import { Icon } from "./icons";
import { Dialog, Field, Loading, Problem, Title, toast, useData } from "./ui";

const profitOf = (t: any) => (+t.total_hire > 0 ? +t.total_freight - +t.total_hire : null);
const Profit = ({ t }: { t: any }) => {
  const p = profitOf(t);
  return p === null ? <span className="mute">{t.own ? "Own truck" : "No hire amount"}</span> : <span className={p < 0 ? "minus" : "plus"}>{p < 0 ? "Loss " : ""}{money(Math.abs(p))}</span>;
};

export function Trips({ params, owner, go }: { params: string; owner: boolean; go: (to: string) => void }) {
  const start = new URLSearchParams(params);
  const [text, setText] = useState(start.get("q") ?? "");
  const [q, setQ] = useState(text);
  const [loss, setLoss] = useState(start.get("only") === "loss");
  const [dates, setDates] = useState({ from: start.get("from") ?? "", to: start.get("to") ?? "" });
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<any>();
  // Wait until typing stops, so one search is one request.
  useEffect(() => { const id = setTimeout(() => { if (text !== q) { setQ(text); setPage(1); } }, 350); return () => clearTimeout(id); }, [text, q]);
  const filter = new URLSearchParams({ q, ...dates, ...(loss ? { only: "loss" } : {}) }).toString();
  const { data, error, busy, load } = useData<{ rows: any[]; total: number }>(`/trips?page=${page}&${filter}`);
  const pages = Math.max(1, Math.ceil((data?.total ?? 0) / 50));
  const filtered = !!(q || loss || dates.from || dates.to);
  const clear = () => { setText(""); setQ(""); setLoss(false); setDates({ from: "", to: "" }); setPage(1); };
  return (
    <>
      <Title text="Trips" help={data ? `${count(data.total, "trip")}${filtered ? " found" : ""}. Press a trip to see everything about it.` : " "}>
        <a className="button blue" href={`/api/export.csv?${filter}`} download><Icon name="download" />Download list</a>
      </Title>
      <section className="card filters">
        <label className="group grow"><span className="label">Find</span><span className="search"><Icon name="search" />
          <input type="search" placeholder="LR, truck, customer, product or city" value={text} onChange={(e) => setText(e.target.value)} /></span></label>
        <label className="group"><span className="label">From</span><input type="date" value={dates.from} max={dates.to || undefined} onChange={(e) => { setDates({ ...dates, from: e.target.value }); setPage(1); }} /></label>
        <label className="group"><span className="label">To</span><input type="date" value={dates.to} min={dates.from || undefined} onChange={(e) => { setDates({ ...dates, to: e.target.value }); setPage(1); }} /></label>
        {owner && <button className="soft red" aria-pressed={loss} onClick={() => { setLoss(!loss); setPage(1); }}><Icon name="down" />Only loss trips</button>}
        {filtered && <button onClick={clear}>Clear</button>}
      </section>
      {error && <Problem retry={load}>{error}</Problem>}
      {!data && !error && <Loading />}
      {data && !data.total && (
        <section className="card empty"><Icon name="sheet" />
          <p>{filtered ? "No trips match what you chose." : "No trips saved yet."}</p>
          {filtered ? <button className="blue" onClick={clear}>Show all trips</button> : <button className="primary" onClick={() => go("upload")}><Icon name="upload" />Upload Excel</button>}
        </section>
      )}
      {!!data?.rows.length && (
        <div className={`tablebox${busy ? " stale" : ""}`}><table className="cards">
          <thead><tr><th>Trip</th><th>Truck</th><th>Customer and route</th><th>Product</th>
            <th className="n">Bill with GST</th><th className="n">Truck hire</th>{owner && <th className="n">Profit</th>}<th className="n">Balance to pay</th></tr></thead>
          <tbody>{data.rows.map((t) => (
            <tr key={t.lr_no} onClick={() => setOpen(t)}>
              <td className="wide"><button className="link" onClick={(e) => { e.stopPropagation(); setOpen(t); }}>{t.lr_no}</button><small>{showDate(t.loading_date)}</small></td>
              <td className="wide"><span className="plate">{t.vehicle_no}</span></td>
              <td className="wide wrap"><b>{t.party}</b><small>{t.origin} → {t.destination}</small></td>
              <td data-label="Product" className="wrap">{t.product || <span className="mute">Not written</span>}</td>
              <td className="n" data-label="Bill with GST">{money(+t.total_freight + +t.gst)}</td>
              <td className="n" data-label="Truck hire">{money(t.total_hire)}</td>
              {owner && <td className="n strong" data-label="Profit"><Profit t={t} /></td>}
              <td className="n" data-label="Balance to pay">{money(t.balance)}</td>
            </tr>
          ))}</tbody>
        </table></div>
      )}
      {pages > 1 && (
        <div className="pager">
          <button disabled={page === 1} onClick={() => setPage(page - 1)}>Previous</button>
          <span>Page {page} of {pages}</span>
          <button disabled={page >= pages} onClick={() => setPage(page + 1)}>Next</button>
        </div>
      )}
      {open && <TripDetail trip={open} owner={owner} close={() => setOpen(undefined)} saved={load} />}
    </>
  );
}

function TripDetail({ trip: t, owner, close, saved }: { trip: any; owner: boolean; close: () => void; saved: () => void }) {
  const [product, setProduct] = useState<string>(t.product);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const save = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setError("");
    try { await api(`/trips/${encodeURIComponent(t.lr_no)}`, { product }, "PATCH"); toast("Product saved"); saved(); close(); }
    catch (x) { setError((x as Error).message); setBusy(false); }
  };
  const row = (k: string, v: string) => <div><dt>{k}</dt><dd>{v}</dd></div>;
  return (
    <Dialog title={`Trip ${t.lr_no}`} close={close} busy={busy}>
      <p><span className="plate">{t.vehicle_no}</span> <b>{t.origin} → {t.destination}</b><br /><span className="mute">{showDate(t.loading_date)} · {t.party}{t.transporter && ` · Truck owner: ${t.transporter}`}</span></p>
      <dl className="sums">
        {row("Freight before GST", money(t.total_freight))}{row("GST", money(t.gst))}{row("Truck hire", money(t.total_hire))}
        {owner && <div className="total"><dt>Profit before GST</dt><dd><Profit t={t} /></dd></div>}
        {owner && t.own && <p className="mute">Our own truck: all freight is counted as income. Its costs come from Expenses.</p>}
        {row("Advance paid", money(t.advance))}{row("TDS", money(t.tds))}{row("Munsiana", money(t.munsiana))}
        <div className="total"><dt>Balance to pay truck owner</dt><dd>{money(t.balance)}</dd></div>
      </dl>
      <form onSubmit={save}>
        <Field label="Product" value={product} onChange={(e) => setProduct(e.target.value)} maxLength={60} placeholder="Cement, rice, steel…" />
        {error && <Problem>{error}</Problem>}
        <div className="buttons"><button type="button" disabled={busy} onClick={close}>Close</button><button className="primary" disabled={busy || product.trim() === t.product}><Icon name="check" />{busy ? "Saving…" : "Save product"}</button></div>
      </form>
    </Dialog>
  );
}
