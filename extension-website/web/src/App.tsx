import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { Navigate, NavLink, Outlet, Route, Routes, useNavigate } from "react-router-dom";
import { api, type Me } from "./api";
import Account from "./pages/Account";
import Connections from "./pages/Connections";
import Crud from "./pages/Crud";
import Login from "./pages/Login";
import PasswordButton from "./pages/PasswordButton";

type Auth = { me: Me | null; setMe: (m: Me | null) => void };
const AuthCtx = createContext<Auth>({ me: null, setMe: () => {} });
export const useAuth = () => useContext(AuthCtx);

function Layout() {
  const { me, setMe } = useAuth();
  const nav = useNavigate();
  if (!me) return <Navigate to="/login" replace />;

  const logout = async () => {
    await api("/logout", "POST");
    setMe(null);
    nav("/login");
  };

  return (
    <div className="layout">
      <aside>
        <b className="brand">Calendar sync</b>
        {me.admin && (
          <>
            <h4>Calendars</h4>
            <NavLink to="/calendars/google">Google</NavLink>
            <NavLink to="/calendars/openproject">OpenProject</NavLink>
            <NavLink to="/calendars/connections">Connections</NavLink>
            <h4>Admin</h4>
            <NavLink to="/users">Users</NavLink>
          </>
        )}
        <h4>Me</h4>
        <NavLink to="/account">Account</NavLink>
        <div className="grow" />
        <small>{me.login}</small>
        <button onClick={logout}>Log out</button>
      </aside>
      <main>
        <Outlet />
      </main>
    </div>
  );
}

function AdminOnly({ children }: { children: ReactNode }) {
  return useAuth().me?.admin ? <>{children}</> : <Navigate to="/" replace />;
}

function Home() {
  const { me } = useAuth();
  if (me?.admin) return <Navigate to="/calendars/google" replace />;
  return <p>To be implemented.</p>; // ordinary users: no pages yet
}

export default function App() {
  const [me, setMe] = useState<Me | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api<Me>("/me")
      .then(setMe)
      .catch(() => setMe(null))
      .finally(() => setLoading(false));
  }, []);

  if (loading) return null;

  return (
    <AuthCtx.Provider value={{ me, setMe }}>
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route element={<Layout />}>
          <Route index element={<Home />} />
          <Route
            path="/calendars/google"
            element={
              <AdminOnly>
                <Crud
                  title="Google calendars"
                  endpoint="/google-calendars"
                  fields={[
                    { key: "name", label: "Name" },
                    { key: "calendarId", label: "Calendar ID" },
                  ]}
                  hint="Share each calendar with the service account (permission: make changes to events)."
                />
              </AdminOnly>
            }
          />
          <Route
            path="/calendars/openproject"
            element={
              <AdminOnly>
                <Crud
                  title="OpenProject calendars"
                  endpoint="/openproject-calendars"
                  fields={[
                    { key: "name", label: "Name" },
                    { key: "icsUrl", label: ".ics link", type: "url" },
                  ]}
                />
              </AdminOnly>
            }
          />
          <Route
            path="/calendars/connections"
            element={
              <AdminOnly>
                <Connections />
              </AdminOnly>
            }
          />
          <Route
            path="/users"
            element={
              <AdminOnly>
                <Crud
                  title="Users"
                  endpoint="/users"
                  idKey="login"
                  canDelete={(r) => !r.protected}
                  extra={(r) => <PasswordButton login={String(r.login)} />}
                  fields={[
                    { key: "login", label: "OpenProject nickname" },
                    { key: "password", label: "Password (min 8)", type: "password", hidden: true },
                  ]}
                  hint="Enter an existing OpenProject nickname and a password. Saving again for the same nickname changes the password."
                />
              </AdminOnly>
            }
          />
          <Route path="/account" element={<Account />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </AuthCtx.Provider>
  );
}
