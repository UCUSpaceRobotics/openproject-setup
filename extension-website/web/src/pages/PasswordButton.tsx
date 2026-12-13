import { useState, type FormEvent } from "react";
import { api } from "../api";

/** Admin: set a new password for another user, inline in the table row. */
export default function PasswordButton({ login }: { login: string }) {
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [msg, setMsg] = useState("");

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await api(`/users/${encodeURIComponent(login)}/password`, "PUT", { password });
      setOpen(false);
      setPassword("");
      setMsg("Changed");
      setTimeout(() => setMsg(""), 3000);
    } catch (err) {
      setMsg((err as Error).message);
    }
  };

  if (!open) {
    return (
      <>
        {msg && <small className="hint">{msg} </small>}
        <button onClick={() => { setMsg(""); setOpen(true); }}>Change password</button>
      </>
    );
  }
  return (
    <form onSubmit={submit} style={{ display: "inline-flex", gap: 6 }}>
      <input type="password" placeholder="New password (min 8)" value={password} onChange={(e) => setPassword(e.target.value)} autoFocus required />
      <button>Save</button>
      <button type="button" onClick={() => setOpen(false)}>Cancel</button>
    </form>
  );
}
