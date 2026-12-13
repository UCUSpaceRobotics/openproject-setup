import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from "react";
import { api } from "../api";

type Field = { key: string; label: string; type?: string; hidden?: boolean };
type Row = Record<string, string | number | boolean>;

/** A list + "add" form + delete button for one simple resource. */
export default function Crud({
  title,
  endpoint,
  fields,
  idKey = "id",
  hint,
  canDelete = () => true,
  extra,
}: {
  title: string;
  endpoint: string;
  fields: Field[];
  idKey?: string;
  hint?: string;
  canDelete?: (row: Row) => boolean;
  extra?: (row: Row) => ReactNode;
}) {
  const [rows, setRows] = useState<Row[]>([]);
  const [form, setForm] = useState<Record<string, string>>({});
  const [error, setError] = useState("");

  const load = useCallback(() => api<Row[]>(endpoint).then(setRows).catch((e) => setError(e.message)), [endpoint]);
  useEffect(() => {
    setRows([]);
    setForm({});
    setError("");
    load();
  }, [load]);

  const add = async (e: FormEvent) => {
    e.preventDefault();
    setError("");
    try {
      await api(endpoint, "POST", form);
      setForm({});
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const remove = async (id: string | number) => {
    if (!confirm("Delete?")) return;
    try {
      await api(`${endpoint}/${encodeURIComponent(id)}`, "DELETE");
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const shown = fields.filter((f) => !f.hidden);

  return (
    <>
      <h1>{title}</h1>
      {hint && <p className="hint">{hint}</p>}
      <form className="row" onSubmit={add}>
        {fields.map((f) => (
          <input
            key={f.key}
            type={f.type ?? "text"}
            placeholder={f.label}
            value={form[f.key] ?? ""}
            onChange={(e) => setForm({ ...form, [f.key]: e.target.value })}
            required
          />
        ))}
        <button>Add</button>
      </form>
      {error && <p className="error">{error}</p>}
      <table>
        <thead>
          <tr>
            {shown.map((f) => (
              <th key={f.key}>{f.label}</th>
            ))}
            <th />
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={String(r[idKey])}>
              {shown.map((f) => (
                <td key={f.key}>{r[f.key]}</td>
              ))}
              <td>
                {extra?.(r)} {canDelete(r) && <button className="danger" onClick={() => remove(r[idKey] as string | number)}>Delete</button>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
