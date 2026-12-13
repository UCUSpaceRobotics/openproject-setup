import { useState, type FormEvent } from "react";
import { api } from "../api";
import { useAuth } from "../App";

export default function Account() {
  const { me } = useAuth();
  const [current, setCurrent] = useState("");
  const [password, setPassword] = useState("");
  const [repeat, setRepeat] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (password !== repeat) return setMsg({ ok: false, text: "Passwords do not match" });
    try {
      await api("/password", "POST", { current, password });
      setCurrent("");
      setPassword("");
      setRepeat("");
      setMsg({ ok: true, text: "Password changed. Other devices were logged out." });
    } catch (err) {
      setMsg({ ok: false, text: (err as Error).message });
    }
  };

  return (
    <>
      <h1>Account</h1>
      <p className="hint">Signed in as {me?.login}</p>
      <form className="row stack" onSubmit={submit}>
        <input type="password" placeholder="Current password" value={current} onChange={(e) => setCurrent(e.target.value)} required />
        <input type="password" placeholder="New password (min 8)" value={password} onChange={(e) => setPassword(e.target.value)} minLength={8} required />
        <input type="password" placeholder="Repeat new password" value={repeat} onChange={(e) => setRepeat(e.target.value)} required />
        <button>Change password</button>
        {msg && <p className={msg.ok ? "ok" : "error"}>{msg.text}</p>}
      </form>
    </>
  );
}
