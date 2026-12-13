import { resolve, sep } from "node:path";
import { openapi } from "@elysiajs/openapi";
import { Elysia, t } from "elysia";
import { adminOnly, authed, createSession, destroySession, findOpUser, sessionCookie } from "./auth";
import { db } from "./db";
import {env} from "bun"

const show_openapi = Boolean(env.SHOW_OPENAPI==="true")
console.log("Show OPENAPI", show_openapi)


// Logins that can't be deleted, from PROTECTED_USERS (comma-separated). Unset -> "admin"; empty -> none.
const protectedUsers = new Set(
  (process.env.PROTECTED_USERS ?? "admin")
    .split(",")
    .map((x) => x.trim().toLowerCase())
    .filter(Boolean),
);
const isProtected = (login: string) => protectedUsers.has(login.toLowerCase());

// ---- shared schemas / OpenAPI helpers ----
const nonEmpty = t.String({ minLength: 1 });
const Msg = t.String({ description: "Error message" });
const Ok = t.Object({ ok: t.Boolean() });
const Id = t.Object({ id: t.Integer() });
const UserInfo = t.Object({ login: t.String(), admin: t.Boolean() });
const Password = t.String({ minLength: 8, description: "At least 8 characters" });
const IdParam = t.Object({ id: t.String({ pattern: "^[0-9]+$", description: "Row id (integer)" }) });

/** Documents a route as requiring the session cookie. */
const secured = (tag: string, summary: string, description?: string) => ({
  tags: [tag],
  summary,
  description,
  security: [{ cookieAuth: [] }],
});

const api = new Elysia({ prefix: "/api" })
  .onError(({ error, status }) => {
    const e = error as { errno?: string; code?: string };
    if (e.errno === "23505" || e.code === "23505") return status(409, "Already exists");
    if (e.errno === "23503" || e.code === "23503") return status(400, "Referenced item does not exist");
  })

  // ---- public ----
  .post(
    "/login",
    async ({ body, cookie: { session }, status }) => {
      const user = await findOpUser(body.login);
      const [row] = user ? await db`select password_hash from app_users where login = ${user.login}` : [];
      // same error for "no such user", "no password set" and "wrong password"
      if (!user || !row || !(await Bun.password.verify(body.password, row.password_hash))) {
        return status(401, "Wrong login or password");
      }
      session!.set({ value: await createSession(user.login), ...sessionCookie });
      return user;
    },
    {
      body: t.Object({
        login: t.String({ minLength: 1, description: "OpenProject nickname" }),
        password: nonEmpty,
      }),
      response: { 200: UserInfo, 401: Msg },
      detail: {
        tags: ["Auth"],
        summary: "Log in",
        description:
          "The nickname must belong to an active OpenProject user that has a password set in this app. " +
          "On success a `session` cookie (httpOnly, 7 days) is set.",
      },
    },
  )

  // ---- any logged-in user ----
  .use(authed)
  .get("/me", ({ user }) => user!, {
    response: { 200: UserInfo, 401: Msg },
    detail: secured("Auth", "Current user", "`admin` comes from OpenProject and is checked on every request."),
  })
  .post(
    "/logout",
    async ({ cookie: { session } }) => {
      if (session?.value) await destroySession(String(session.value));
      session?.remove();
      return { ok: true };
    },
    { response: { 200: Ok, 401: Msg }, detail: secured("Auth", "Log out") },
  )
  .post(
    "/password",
    async ({ user, body, cookie: { session }, status }) => {
      const [row] = await db`select password_hash from app_users where login = ${user!.login}`;
      if (!row || !(await Bun.password.verify(body.current, row.password_hash))) {
        return status(403, "Current password is wrong");
      }
      const hash = await Bun.password.hash(body.password);
      await db`update app_users set password_hash = ${hash} where login = ${user!.login}`;
      await db`delete from sessions where login = ${user!.login} and token <> ${String(session?.value)}`;
      return { ok: true };
    },
    {
      body: t.Object({ current: nonEmpty, password: Password }),
      response: { 200: Ok, 401: Msg, 403: Msg },
      detail: secured(
        "Auth",
        "Change own password",
        "Requires the current password. All other sessions of this user are logged out.",
      ),
    },
  )

  // ---- admins only ----
  .use(adminOnly)

  // Users: an admin gives an OpenProject user (by nickname) a password for this app.
  .get(
    "/users",
    async () => {
      const rows = await db`select login, created_at as "createdAt" from app_users order by login`;
      return rows.map((r: { login: string; createdAt: Date }) => ({ ...r, protected: isProtected(r.login) }));
    },
    {
      response: {
        200: t.Array(
          t.Object({
            login: t.String(),
            createdAt: t.Date(),
            protected: t.Boolean({ description: "Listed in PROTECTED_USERS, cannot be deleted" }),
          }),
        ),
        401: Msg,
        403: Msg,
      },
      detail: secured("Users", "List users that have a password", "Admins only."),
    },
  )
  .post(
    "/users",
    async ({ body, status }) => {
      const u = await findOpUser(body.login);
      if (!u) return status(400, "No active OpenProject user with this nickname");
      const hash = await Bun.password.hash(body.password);
      await db`insert into app_users (login, password_hash) values (${u.login}, ${hash})
               on conflict (login) do update set password_hash = excluded.password_hash`;
      await db`delete from sessions where login = ${u.login}`; // password changed -> log out everywhere
      return { login: u.login };
    },
    {
      body: t.Object({ login: t.String({ minLength: 1, description: "OpenProject nickname" }), password: Password }),
      response: { 200: t.Object({ login: t.String() }), 400: Msg, 401: Msg, 403: Msg },
      detail: secured(
        "Users",
        "Create user / set password",
        "Admins only. The nickname must be an active OpenProject user. If the user already has a password, it is replaced and their sessions are ended.",
      ),
    },
  )
  .put(
    "/users/:login/password",
    async ({ params, body, status }) => {
      const hash = await Bun.password.hash(body.password);
      const res = await db`update app_users set password_hash = ${hash} where login = ${params.login} returning login`;
      if (res.length === 0) return status(404, "No such user");
      await db`delete from sessions where login = ${params.login}`;
      return { ok: true };
    },
    {
      params: t.Object({ login: t.String() }),
      body: t.Object({ password: Password }),
      response: { 200: Ok, 401: Msg, 403: Msg, 404: Msg },
      detail: secured("Users", "Change another user's password", "Admins only. Ends all sessions of that user."),
    },
  )
  .delete(
    "/users/:login",
    async ({ params, status }) => {
      if (isProtected(params.login)) return status(403, `User "${params.login}" is protected and cannot be deleted`);
      await db`delete from app_users where login = ${params.login}`;
      await db`delete from sessions where login = ${params.login}`;
      return { ok: true };
    },
    {
      params: t.Object({ login: t.String() }),
      response: { 200: Ok, 401: Msg, 403: Msg },
      detail: secured(
        "Users",
        "Delete user",
        "Admins only. Removes the password and sessions (the OpenProject account is untouched). Users listed in PROTECTED_USERS are refused with 403.",
      ),
    },
  )

  // Google calendars
  .get(
    "/google-calendars",
    async () => [...(await db`select id, name, calendar_id as "calendarId" from google_calendars order by name`)],
    {
      response: {
        200: t.Array(t.Object({ id: t.Integer(), name: t.String(), calendarId: t.String() })),
        401: Msg,
        403: Msg,
      },
      detail: secured("Google calendars", "List Google calendars", "Admins only."),
    },
  )
  .post(
    "/google-calendars",
    async ({ body }) => {
      const [r] = await db`insert into google_calendars (name, calendar_id) values (${body.name}, ${body.calendarId}) returning id`;
      return r;
    },
    {
      body: t.Object({
        name: t.String({ minLength: 1, description: "Display name" }),
        calendarId: t.String({
          minLength: 1,
          description: "Google Calendar ID, e.g. abc123@group.calendar.google.com. Must be shared with the service account.",
        }),
      }),
      response: { 200: Id, 401: Msg, 403: Msg, 409: Msg },
      detail: secured("Google calendars", "Add Google calendar", "Admins only."),
    },
  )
  .delete(
    "/google-calendars/:id",
    async ({ params }) => {
      await db`delete from google_calendars where id = ${Number(params.id)}`;
      return { ok: true };
    },
    {
      params: IdParam,
      response: { 200: Ok, 401: Msg, 403: Msg },
      detail: secured("Google calendars", "Delete Google calendar", "Admins only. Also removes its connection."),
    },
  )

  // OpenProject calendars (.ics links)
  .get(
    "/openproject-calendars",
    async () => [...(await db`select id, name, ics_url as "icsUrl" from openproject_calendars order by name`)],
    {
      response: {
        200: t.Array(t.Object({ id: t.Integer(), name: t.String(), icsUrl: t.String() })),
        401: Msg,
        403: Msg,
      },
      detail: secured("OpenProject calendars", "List .ics links", "Admins only."),
    },
  )
  .post(
    "/openproject-calendars",
    async ({ body }) => {
      const [r] = await db`insert into openproject_calendars (name, ics_url) values (${body.name}, ${body.icsUrl}) returning id`;
      return r;
    },
    {
      body: t.Object({
        name: t.String({ minLength: 1, description: "Display name" }),
        icsUrl: t.String({ pattern: "^https?://.+", description: "Public .ics feed URL from OpenProject" }),
      }),
      response: { 200: Id, 401: Msg, 403: Msg, 409: Msg },
      detail: secured("OpenProject calendars", "Add .ics link", "Admins only."),
    },
  )
  .delete(
    "/openproject-calendars/:id",
    async ({ params }) => {
      await db`delete from openproject_calendars where id = ${Number(params.id)}`;
      return { ok: true };
    },
    {
      params: IdParam,
      response: { 200: Ok, 401: Msg, 403: Msg },
      detail: secured("OpenProject calendars", "Delete .ics link", "Admins only. Also removes its connection."),
    },
  )

  // Connections: exactly one .ics <-> one Google calendar (UNIQUE on both columns)
  .get(
    "/connections",
    async () => [...(await db`
      select c.id, g.name as "googleName", o.name as "openprojectName",
             c.last_synced_at as "lastSyncedAt",
             (select message from sync_errors e where e.connection_id = c.id order by e.id desc limit 1) as "lastError"
      from connections c
      join google_calendars g on g.id = c.google_calendar_id
      join openproject_calendars o on o.id = c.openproject_calendar_id
      order by c.id`)],
    {
      response: {
        200: t.Array(
          t.Object({
            id: t.Integer(),
            googleName: t.String(),
            openprojectName: t.String(),
            lastSyncedAt: t.Nullable(t.Date({ description: "Last successful sync, null if never" })),
            lastError: t.Nullable(t.String({ description: "Most recent sync error, if any" })),
          }),
        ),
        401: Msg,
        403: Msg,
      },
      detail: secured("Connections", "List connections", "Admins only. Synchronisation runs every 30 minutes."),
    },
  )
  .post(
    "/connections",
    async ({ body, status }) => {
      try {
        const [r] = await db`insert into connections (google_calendar_id, openproject_calendar_id)
                             values (${body.googleCalendarId}, ${body.openprojectCalendarId}) returning id`;
        return r;
      } catch (e) {
        if ((e as { errno?: string }).errno === "23505") {
          return status(409, "That Google calendar or that .ics link is already connected");
        }
        throw e;
      }
    },
    {
      body: t.Object({ googleCalendarId: t.Integer(), openprojectCalendarId: t.Integer() }),
      response: { 200: Id, 400: Msg, 401: Msg, 403: Msg, 409: Msg },
      detail: secured(
        "Connections",
        "Connect an .ics link to a Google calendar",
        "Admins only. One-to-one: each .ics link and each Google calendar can be in at most one connection (409 otherwise).",
      ),
    },
  )
  .delete(
    "/connections/:id",
    async ({ params }) => {
      await db`delete from connections where id = ${Number(params.id)}`;
      return { ok: true };
    },
    {
      params: IdParam,
      response: { 200: Ok, 401: Msg, 403: Msg },
      detail: secured(
        "Connections",
        "Delete connection",
        "Admins only. Events already created in Google are left in place.",
      ),
    },
  );

// Serve the built frontend (web/dist) with SPA fallback.
const dist = resolve(import.meta.dir, "../../web/dist");

export const app = new Elysia()
if (show_openapi) 
  app.use(
    openapi({
      path: "/openapi", // UI at /openapi, JSON at /openapi/json
      documentation: {
        info: {
          title: "calsync API",
          version: "1.0.0",
          description:
            "Syncs OpenProject .ics calendars to Google Calendars. Authentication is a `session` cookie obtained from `POST /api/login`.",
        },
        tags: [
          { name: "Auth", description: "Login, logout, own account" },
          { name: "Users", description: "Admin: users and passwords" },
          { name: "Google calendars", description: "Admin: target calendars" },
          { name: "OpenProject calendars", description: "Admin: source .ics links" },
          { name: "Connections", description: "Admin: one .ics link <-> one Google calendar" },
        ],
        components: {
          securitySchemes: { cookieAuth: { type: "apiKey", in: "cookie", name: "session" } },
        },
      },
    }),
  )

app
  .use(api)
  .get(
    "/*",
    async ({ path }) => {
      const file = resolve(dist, "." + path);
      if (file.startsWith(dist + sep)) {
        const f = Bun.file(file);
        if (await f.exists()) return f;
      }
      const index = Bun.file(resolve(dist, "index.html"));
      return (await index.exists()) ? index : new Response("Frontend not built", { status: 404 });
    },
    { detail: { hide: true } },
  );
