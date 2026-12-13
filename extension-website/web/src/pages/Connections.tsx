import { useCallback, useEffect, useState, type FormEvent } from "react";
import { api } from "../api";

type Item = { id: number; name: string };
type Conn = {
  id: number;
  googleName: string;
  openprojectName: string;
  lastSyncedAt: string | null;
  lastError: string | null;
};

export default function Connections() {
  const [google, setGoogle] = useState<Item[]>([]);
  const [openproject, setOpenproject] = useState<Item[]>([]);
  const [conns, setConns] = useState<Conn[]>([]);
  const [g, setG] = useState("");
  const [o, setO] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      setGoogle(await api<Item[]>("/google-calendars"));
      setOpenproject(await api<Item[]>("/openproject-calendars"));
      setConns(await api<Conn[]>("/connections"));
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);
  useEffect(() => void load(), [load]);

  const add = async (e: FormEvent) => {
    e.preventDefault();
    setError("");
    try {
      await api("/connections", "POST", { googleCalendarId: Number(g), openprojectCalendarId: Number(o) });
      setG("");
      setO("");
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const remove = async (id: number) => {
    if (!confirm("Delete connection?")) return;
    await api(`/connections/${id}`, "DELETE");
    load();
  };

  return (
    <>
      <h1>Connections</h1>
      <p className="hint">Each .ics link feeds exactly one Google calendar. Synced every 30 minutes.</p>
      <form className="row" onSubmit={add}>
        <select value={o} onChange={(e) => setO(e.target.value)} required>
          <option value="">OpenProject (.ics)…</option>
          {openproject.map((x) => (
            <option key={x.id} value={x.id}>
              {x.name}
            </option>
          ))}
        </select>
        <span>→</span>
        <select value={g} onChange={(e) => setG(e.target.value)} required>
          <option value="">Google calendar…</option>
          {google.map((x) => (
            <option key={x.id} value={x.id}>
              {x.name}
            </option>
          ))}
        </select>
        <button>Connect</button>
      </form>
      {error && <p className="error">{error}</p>}
      <table>
        <thead>
          <tr>
            <th>OpenProject</th>
            <th>Google</th>
            <th>Last sync</th>
            <th>Last error</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {conns.map((c) => (
            <tr key={c.id}>
              <td>{c.openprojectName}</td>
              <td>{c.googleName}</td>
              <td>{c.lastSyncedAt ? new Date(c.lastSyncedAt).toLocaleString() : "never"}</td>
              <td className="error">{c.lastError}</td>
              <td>
                <button className="danger" onClick={() => remove(c.id)}>Delete</button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
