import { useCallback, useEffect, useState } from "react";
import { api } from "./api";
import { Icon, type IconName } from "./icons";
import { Auth, Team, Upload } from "./pages";
import { OwnerHome, StaffHome } from "./home";
import { Expenses } from "./expenses";
import { Trips } from "./trips";
import { Trucks } from "./trucks";
import { Safe, Toaster, toast } from "./ui";

export type User = { name: string; company: string; role: "owner" | "staff"; demo?: boolean };
const PAGES: { id: string; label: string; icon: IconName; owner?: boolean }[] = [
  { id: "home", label: "Home", icon: "home" },
  { id: "trucks", label: "Trucks", icon: "truck" },
  { id: "trips", label: "Trips", icon: "sheet" },
  { id: "expenses", label: "Expenses", icon: "fuel" },
  { id: "upload", label: "Upload", icon: "upload" },
  { id: "staff", label: "Staff", icon: "people", owner: true },
];

// The address after # holds the page and its filters, so Back, Reload and shared links work.
const readHash = () => location.hash.slice(1) || "home";
const go = (to: string) => { location.hash = to; };

export function App() {
  const [user, setUser] = useState<User | null>();
  const [hash, setHash] = useState(readHash);
  const load = useCallback(() => api<User>("/me").then(setUser, () => setUser(null)), []);
  useEffect(() => {
    load();
    const moved = () => { setHash(readHash()); window.scrollTo(0, 0); };
    const out = () => setUser(null);
    window.addEventListener("hashchange", moved); window.addEventListener("signed-out", out);
    return () => { window.removeEventListener("hashchange", moved); window.removeEventListener("signed-out", out); };
  }, [load]);
  if (user === undefined) return null;
  if (!user) return <Auth done={load} />;

  const owner = user.role === "owner";
  const pages = PAGES.filter((p) => !p.owner || owner);
  const [id, params = ""] = hash.split("?");
  const page = pages.find((p) => p.id === id)?.id ?? "home";
  const logout = () => api("/logout", {}).then(() => { history.replaceState(null, "", "#home"); setHash("home"); setUser(null); }, (e) => toast(e.message, { bad: true }));
  return (
    <div className="shell">
      <header className="side">
        <div className="brand"><Icon name="truck" />FleetDesk{user.demo && <span className="demo" title="Sample data. Changes are cleared when the app restarts.">Demo</span>}</div>
        <nav aria-label="Main menu">
          {pages.map((p) => (
            <a key={p.id} href={`#${p.id}`} className={p.id === page ? "on" : ""} aria-current={p.id === page ? "page" : undefined}><Icon name={p.icon} /><span>{p.label}</span></a>
          ))}
        </nav>
        <div className="who">
          <div><b>{user.company}</b><small>{user.name} · {owner ? "Owner" : "Staff"}</small></div>
          <button onClick={logout}><Icon name="exit" />Log out</button>
        </div>
      </header>
      <main>
        <Safe key={hash}>
          {page === "home" && (owner ? <OwnerHome go={go} /> : <StaffHome go={go} name={user.name} />)}
          {page === "trucks" && <Trucks params={params} owner={owner} />}
          {page === "trips" && <Trips params={params} owner={owner} go={go} />}
          {page === "expenses" && <Expenses params={params} />}
          {page === "upload" && <Upload go={go} owner={owner} />}
          {page === "staff" && <Team />}
        </Safe>
      </main>
      <Toaster />
    </div>
  );
}
