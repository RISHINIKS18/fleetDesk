import { Component, useCallback, useEffect, useRef, useState, type InputHTMLAttributes, type ReactNode } from "react";
import { api } from "./api";
import { Icon } from "./icons";

/** Loads data, keeps the old data on screen while reloading, and refreshes when the person comes back to the tab. */
export function useData<T>(path: string) {
  const [state, setState] = useState<{ path?: string; data?: T; error: string }>({ error: "" });
  const latest = useRef(0);
  const load = useCallback(() => {
    const mine = ++latest.current;
    return api<T>(path).then(
      (data) => { if (mine === latest.current) setState({ path, data, error: "" }); },
      (e) => { if (mine === latest.current) setState((s) => ({ ...s, path, error: e.message })); });
  }, [path]);
  useEffect(() => {
    load();
    const back = () => { if (!document.hidden) load(); };
    document.addEventListener("visibilitychange", back);
    return () => { latest.current++; document.removeEventListener("visibilitychange", back); };
  }, [load]);
  return { data: state.data, error: state.error, busy: state.path !== path, load };
}

export function Title({ text, help, children }: { text: string; help?: ReactNode; children?: ReactNode }) {
  return <div className="title"><div><h1>{text}</h1>{help && <p>{help}</p>}</div>{children && <div className="actions">{children}</div>}</div>;
}
export function Field({ label, hint, ...input }: { label: string; hint?: string } & InputHTMLAttributes<HTMLInputElement>) {
  return <label className="field"><span>{label}</span><input {...input} />{hint && <small>{hint}</small>}</label>;
}
export const Problem = ({ children, retry }: { children: ReactNode; retry?: () => void }) => (
  <div className="notice bad" role="alert"><Icon name="question" /><p>{children}</p>{retry && <button onClick={retry}>Try again</button>}</div>
);
export const Loading = () => <div className="loading" role="status" aria-label="Loading"><i /><i /><i /></div>;

/** Native dialog: traps focus, closes on Escape, and stays open while saving. */
export function Dialog({ title, close, busy, children }: { title: ReactNode; close: () => void; busy?: boolean; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  return (
    <dialog ref={ref} onCancel={(e) => { e.preventDefault(); if (!busy) close(); }}>
      <div className="dialoghead"><h2>{title}</h2><button className="iconly" aria-label="Close" disabled={busy} onClick={close}><Icon name="close" /></button></div>
      {children}
    </dialog>
  );
}

export function Confirm({ title, children, yes, no, run, close }: { title: string; children: ReactNode; yes: string; no: string; run: () => Promise<void>; close: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const go = async () => {
    setBusy(true); setError("");
    try { await run(); close(); } catch (e) { setError((e as Error).message); setBusy(false); }
  };
  return (
    <Dialog title={title} close={close} busy={busy}>
      <p>{children}</p>
      {error && <Problem>{error}</Problem>}
      <div className="buttons"><button autoFocus disabled={busy} onClick={close}>{no}</button><button className="danger" disabled={busy} onClick={go}>{busy ? "Please wait…" : yes}</button></div>
    </Dialog>
  );
}

type Toast = { text: string; bad?: boolean; undo?: () => void };
let show: (t: Toast) => void = () => {};
export const toast = (text: string, more: Omit<Toast, "text"> = {}) => show({ text, ...more });
export function Toaster() {
  const [t, setT] = useState<Toast>();
  useEffect(() => { show = setT; return () => { show = () => {}; }; }, []);
  useEffect(() => { if (t) { const id = setTimeout(() => setT(undefined), t.undo || t.bad ? 10_000 : 4000); return () => clearTimeout(id); } }, [t]);
  return (
    <div className="toaster" role="status">{t && (
      <div className={`toast${t.bad ? " bad" : ""}`}><Icon name={t.bad ? "question" : "check"} /><span>{t.text}</span>
        {t.undo && <button onClick={() => { t.undo!(); setT(undefined); }}>Undo</button>}
        <button className="iconly" aria-label="Close message" onClick={() => setT(undefined)}><Icon name="close" /></button></div>
    )}</div>
  );
}

/** One broken screen must not leave a blank page. */
export class Safe extends Component<{ children: ReactNode }, { broken: boolean }> {
  state = { broken: false };
  static getDerivedStateFromError() { return { broken: true }; }
  render() {
    return this.state.broken
      ? <section className="card empty"><Icon name="question" /><h2>This screen had a problem</h2><p>Your saved data is safe.</p><button className="primary" onClick={() => location.reload()}>Open again</button></section>
      : this.props.children;
  }
}
