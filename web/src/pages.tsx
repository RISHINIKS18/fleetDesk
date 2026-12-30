import { useState, type FormEvent } from "react";
import { api, count } from "./api";
import { Icon } from "./icons";
import { Confirm, Field, Loading, Problem, Title, toast, useData } from "./ui";

export function Auth({ done }: { done: () => void }) {
  const [isNew, setNew] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [show, setShow] = useState(false);
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault(); setBusy(true); setError("");
    try { await api(isNew ? "/register" : "/login", Object.fromEntries(new FormData(e.currentTarget))); done(); }
    catch (x) { setError((x as Error).message); }
    setBusy(false);
  };
  return (
    <div className="auth">
      <section className="hero">
        <div className="brand"><Icon name="truck" />FleetDesk</div>
        <div>
          <h2>Every truck, every trip, every rupee.</h2>
          <p>See which trucks are free, what they are carrying and how much each trip earned.</p>
        </div>
        <div className="road" aria-hidden="true"><Icon name="truck" /></div>
      </section>
      <form onSubmit={submit}>
        <h1>{isNew ? "Create company account" : "Log in"}</h1>
        {isNew && <>
          <Field label="Company name" name="company" autoComplete="organization" required />
          <Field label="Your name" name="name" autoComplete="name" required />
        </>}
        <Field label="Email" name="email" type="email" autoComplete="email" required />
        <Field label="Password" name="password" type={show ? "text" : "password"} hint={isNew ? "At least 8 letters or numbers" : undefined}
          minLength={isNew ? 8 : undefined} autoComplete={isNew ? "new-password" : "current-password"} required />
        <label className="tick"><input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} />Show password</label>
        {error && <Problem>{error}</Problem>}
        <button className="primary big" disabled={busy}>{busy ? "Please wait…" : isNew ? "Create account" : "Log in"}</button>
        <p className="switch">{isNew ? "Already have an account?" : "First time here?"}
          <button type="button" className="link" onClick={() => { setNew(!isNew); setError(""); }}>{isNew ? "Log in" : "Create company account"}</button></p>
      </form>
    </div>
  );
}

type Result = { sheet: string; total: number; valid: number; invalid: number; imported: number; unmapped: string[];
  problems: { row: number; lr_no: string; errors: string[]; warnings: string[] }[] };

export function Upload({ go, owner }: { go: (to: string) => void; owner: boolean }) {
  const [file, setFile] = useState<File>();
  const [result, setResult] = useState<Result>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const send = async (f: File, mode: "preview" | "import") => {
    setBusy(true); setError("");
    const form = new FormData(); form.append("file", f);
    try { setResult(await api<Result>(`/upload?mode=${mode}`, form)); }
    catch (x) { setError((x as Error).message); setResult(undefined); }
    setBusy(false);
  };
  const pick = (f?: File) => { if (f && !busy) { setFile(f); send(f, "preview"); } };
  const step = result?.imported ? 3 : result ? 2 : 1;
  return (
    <>
      <Title text="Upload Excel" help="Choose your file. We check it first. Nothing is saved until you press Save." />
      <ol className="steps">
        {["Choose file", "Check", "Saved"].map((s, i) => (
          <li key={s} className={i + 1 === step ? "now" : i + 1 < step ? "past" : ""} aria-current={i + 1 === step ? "step" : undefined}>
            <i>{i + 1 < step || step === 3 ? <Icon name="check" /> : i + 1}</i>{s}</li>
        ))}
      </ol>
      {busy && <p className="notice" role="status">Reading your file. Please wait…</p>}
      {error && <Problem>{error}</Problem>}

      {result && !busy && (result.imported ? (
        <section className="card done" role="status">
          <i><Icon name="check" /></i>
          <h2>{count(result.imported, "trip")} saved</h2>
          {result.invalid > 0 && <p>{count(result.invalid, "row")} not saved. Correct them in Excel and upload the same file again.</p>}
          <button className="blue big" onClick={() => go("trips")}><Icon name="truck" />See all trips</button>
        </section>
      ) : (
        <section className="card">
          <p className="filename"><Icon name="sheet" />{file?.name}</p>
          <div className="tally">
            <div className="good"><b>{result.valid}</b>ready to save</div>
            <div className={result.invalid ? "bad" : ""}><b>{result.invalid}</b>with mistakes</div>
          </div>
          {result.invalid > 0 && <p>Rows with mistakes will be skipped. You can correct them in Excel and upload the same file again.</p>}
          <button className="primary big" disabled={!result.valid} onClick={() => send(file!, "import")}>
            {result.valid ? `Save ${count(result.valid, "trip")}` : "No trips ready to save"}</button>
        </section>
      ))}

      {result && !busy && result.problems.length > 0 && (
        <section className="card">
          <h2>Rows to check</h2>
          <ul className="problems">{result.problems.map((p) => (
            <li key={p.row}>
              <div><b>Excel row {p.row}</b><small>{p.lr_no ? `LR ${p.lr_no}` : "No LR number"}</small></div>
              <div>{p.errors.map((m) => <p className="bad" key={m}>{m}</p>)}{p.warnings.map((m) => <p className="warn" key={m}>{m}</p>)}</div>
            </li>
          ))}</ul>
        </section>
      )}
      {result && !busy && result.unmapped.length > 0 && (
        <details><summary>Columns not in your file</summary>
          <p>Counted as blank, or calculated for you: {result.unmapped.join(", ")}.</p></details>
      )}

      {!busy && (
        <label className={`drop${over ? " over" : ""}${result ? " small" : ""}`} onDragOver={(e) => { e.preventDefault(); setOver(true); }}
          onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); pick(e.dataTransfer.files[0]); }}>
          <input type="file" accept=".xlsx" onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ""; }} />
          {!result && <Icon name="sheet" />}
          <span className="fake">{result ? "Choose another file" : "Choose Excel file"}</span>
          {!result && <small>or drag the file here (.xlsx)</small>}
        </label>
      )}
      {!result && !busy && (
        <section className="template">
          <div><b>Don't have the Excel format?</b><p>Download the blank sheet and fill one trip in each row.</p></div>
          <a className="button blue" href="/api/template" download><Icon name="download" />Download blank sheet</a>
        </section>
      )}
      {!result && !busy && <Uploads owner={owner} />}
    </>
  );
}

function Uploads({ owner }: { owner: boolean }) {
  const { data, error, load } = useData<any[]>("/batches");
  const [undo, setUndo] = useState<any>();
  if (error) return <Problem retry={load}>{error}</Problem>;
  if (!data?.length) return null;
  return (
    <section className="card">
      <div><h2>Past uploads</h2>{owner && <p className="mute">Uploaded the wrong file? Press “Undo upload”.</p>}</div>
      <ul className="rows">{data.map((b) => (
        <li key={b.id}>
          <i className="chip green"><Icon name="sheet" /></i>
          <div className="grow"><b>{b.filename}</b><small>{count(b.row_count, "trip")} · {b.uploaded_by} · {new Date(b.created_at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}</small></div>
          {owner && <button className="soft red" onClick={() => setUndo(b)}>Undo upload</button>}
        </li>
      ))}</ul>
      {undo && <Confirm title={`Remove ${count(undo.row_count, "trip")}?`} yes="Yes, remove them" no="No, keep them" close={() => setUndo(undefined)}
        run={async () => { await api(`/batches/${undo.id}`, undefined, "DELETE"); load(); toast(`${undo.filename} removed`); }}>
        All trips from <b>{undo.filename}</b> will be deleted for everyone. To get them back you must upload the file again.</Confirm>}
    </section>
  );
}

export function Team() {
  const { data, error, load } = useData<any[]>("/users");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [block, setBlock] = useState<any>();
  const add = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault(); const form = e.currentTarget;
    setBusy(true); setMessage("");
    try { await api("/users", Object.fromEntries(new FormData(form))); form.reset(); toast("Staff member added"); load(); }
    catch (x) { setMessage((x as Error).message); }
    setBusy(false);
  };
  const allow = (u: any) => api(`/users/${u.id}`, { active: true }, "PATCH").then(() => { toast(`${u.name} can log in again`); load(); }, (x) => toast(x.message, { bad: true }));
  return (
    <>
      <Title text="Staff" help="Staff can upload Excel, see trips and update trucks. They cannot see profit, undo uploads or manage staff." />
      {error && <Problem retry={load}>{error}</Problem>}
      {!data && !error && <Loading />}
      <div className="split">
        {data && <section className="card"><ul className="rows">{data.map((u) => (
          <li key={u.id}>
            <i className={`chip ${u.active ? "blue" : "red"}`}><Icon name="people" /></i>
            <div className="grow"><b>{u.name}</b><small>{u.email}</small></div>
            <span className={`badge ${u.active ? "free" : "stopped"}`}>{u.role === "owner" ? "Owner" : u.active ? "Can log in" : "Blocked"}</span>
            {u.role === "staff" && (u.active
              ? <button className="soft red" onClick={() => setBlock(u)}>Block</button>
              : <button className="soft green" onClick={() => allow(u)}>Allow again</button>)}
          </li>
        ))}</ul></section>}
        <form className="card" onSubmit={add}>
          <h2>Add a staff member</h2>
          <Field label="Name" name="name" minLength={2} maxLength={80} required />
          <Field label="Email" name="email" type="email" required />
          <Field label="Password" name="password" type="password" hint="At least 8 letters or numbers" minLength={8} required autoComplete="new-password" />
          {message && <Problem>{message}</Problem>}
          <button className="primary" disabled={busy}><Icon name="plus" />{busy ? "Adding…" : "Add staff member"}</button>
        </form>
      </div>
      {block && <Confirm title={`Block ${block.name}?`} yes="Yes, block" no="No, go back" close={() => setBlock(undefined)}
        run={async () => { await api(`/users/${block.id}`, { active: false }, "PATCH"); toast(`${block.name} is blocked`); load(); }}>
        {block.name} will not be able to use FleetDesk. You can allow them again at any time.</Confirm>}
    </>
  );
}
