import { randomBytes } from "node:crypto";
import { Elysia } from "elysia";
import { db, op } from "./db";

export type User = { login: string; admin: boolean };

const SESSION_DAYS = 7;

/** The OpenProject account for a nickname (login), if it exists and is active. */
export async function findOpUser(login: string): Promise<User | null> {
  const [r] = await op`select login, admin from users
    where type = 'User' and status = 1 and lower(login) = lower(${login}) limit 1`;
  return r ? { login: r.login, admin: r.admin === true } : null;
}

export async function createSession(login: string): Promise<string> {
  const token = randomBytes(32).toString("hex");
  await db`insert into sessions (token, login, expires_at)
           values (${token}, ${login}, now() + ${SESSION_DAYS + " days"}::interval)`;
  return token;
}

export const destroySession = (token: string) => db`delete from sessions where token = ${token}`;

async function userFromToken(token: unknown): Promise<User | null> {
  if (typeof token !== "string" || !token) return null;
  const [s] = await db`select login from sessions where token = ${token} and expires_at > now()`;
  // Looked up in OpenProject on every request, so admin rights / blocking apply immediately.
  return s ? findOpUser(s.login) : null;
}

export const sessionCookie = { httpOnly: true, sameSite: "lax", path: "/", maxAge: SESSION_DAYS * 86400 } as const;

/** Adds `user` to the context and rejects anonymous requests. */
export const authed = new Elysia({ name: "authed" })
  .derive({ as: "scoped" }, async ({ cookie: { session } }) => ({ user: await userFromToken(session?.value) }))
  .onBeforeHandle({ as: "scoped" }, ({ user, status }) => {
    if (!user) return status(401, "Not logged in");
  });

/** Same, but admins only. */
export const adminOnly = new Elysia({ name: "adminOnly" })
  .use(authed)
  .onBeforeHandle({ as: "scoped" }, ({ user, status }) => {
    if (!user?.admin) return status(403, "Admins only");
  });
