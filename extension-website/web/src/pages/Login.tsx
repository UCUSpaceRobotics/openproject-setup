import { useState, type FormEvent } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { api, type Me } from "../api";
import { useAuth } from "../App";

export default function Login() {
  const { me, setMe } = useAuth();
  const nav = useNavigate();
  const [login, setLogin] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");

  if (me) return <Navigate to="/" replace />;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    try {
      setMe(await api<Me>("/login", "POST", { login, password }));
      nav("/");
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <form className="login" onSubmit={submit}>
      <h1>Log in</h1>
      <input placeholder="OpenProject nickname" value={login} onChange={(e) => setLogin(e.target.value)} autoFocus />
      <input type="password" placeholder="Password" value={password} onChange={(e) => setPassword(e.target.value)} />
      {error && <p className="error">{error}</p>}
      <button>Log in</button>
    </form>
  );
}
