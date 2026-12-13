import { createSign } from "node:crypto";
import type { GEventBody } from "./ics";

const API = "https://www.googleapis.com/calendar/v3";

type Key = { client_email: string; private_key: string; token_uri?: string };
let key: Key | null = null;
let cached: { value: string; exp: number } | null = null;

const b64url = (s: string | Buffer) => Buffer.from(s).toString("base64url");
const file = process.env.GOOGLE_SERVICE_ACCOUNT_FILE;
if (!file) throw new Error("GOOGLE_SERVICE_ACCOUNT_FILE is not set");
var keys = await Bun.file(file).json() as Partial<Key> & { type?: string; installed?: unknown; web?: unknown }

async function accessToken(): Promise<string> {
  if (cached && cached.exp > Date.now() + 60_000) return cached.value;
  if (!key) {
    const k = keys;
    if (!k.client_email || !k.private_key) {
      const what = k.installed || k.web ? "an OAuth client secret" : `type "${k.type ?? "unknown"}"`;
      throw new Error(
        `${file} is not a service account key (looks like ${what}): it needs "client_email" and "private_key". ` +
          `Create a key in Google Cloud Console -> IAM -> Service Accounts -> Keys -> Add key -> JSON.`,
      );
    }
    key = k as Key;
  }
  const aud = key.token_uri ?? "https://oauth2.googleapis.com/token";
  const now = Math.floor(Date.now() / 1000);
  const unsigned =
    b64url(JSON.stringify({ alg: "RS256", typ: "JWT" })) +
    "." +
    b64url(
      JSON.stringify({
        iss: key.client_email,
        scope: "https://www.googleapis.com/auth/calendar",
        aud,
        iat: now,
        exp: now + 3600,
      }),
    );
  const sig = createSign("RSA-SHA256").update(unsigned).sign(key.private_key);
  const res = await fetch(aud, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: unsigned + "." + b64url(sig),
    }),
  });
  if (!res.ok) throw new Error(`Google token request failed: ${res.status} ${await res.text()}`);
  const { access_token, expires_in } = (await res.json()) as { access_token: string; expires_in: number };
  cached = { value: access_token, exp: Date.now() + expires_in * 1000 };
  return access_token;
}

async function call(method: string, url: string, body?: unknown): Promise<Response> {
  return fetch(url, {
    method,
    headers: {
      authorization: `Bearer ${await accessToken()}`,
      ...(body ? { "content-type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
}

async function fail(what: string, res: Response): Promise<never> {
  if (res.status === 404 && what.includes("upsert")) {
    throw new Error(
      `Google API: ${what} -> 404. The calendar ID is wrong, or the calendar is not shared with ` +
        `${key?.client_email ?? "the service account"} (needs "Make changes to events").`,
    );
  }
  throw new Error(`Google API: ${what} -> ${res.status} ${(await res.text()).slice(0, 300)}`);
}

/** Create the event with a fixed id, or overwrite it if that id already exists. */
export async function upsertEvent(calendarId: string, eventId: string, body: GEventBody) {
  const base = `${API}/calendars/${encodeURIComponent(calendarId)}/events`;
  let res = await call("POST", base, { ...body, id: eventId });
  if (res.status === 409) {
    // exists (or was deleted earlier: PUT with status=confirmed revives it)
    res = await call("PUT", `${base}/${eventId}`, { ...body, id: eventId, status: "confirmed" });
  }
  if (!res.ok) await fail(`upsert event in ${calendarId}`, res);
}

export async function deleteEvent(calendarId: string, eventId: string) {
  const res = await call("DELETE", `${API}/calendars/${encodeURIComponent(calendarId)}/events/${eventId}`);
  if (!res.ok && res.status !== 404 && res.status !== 410) await fail(`delete event in ${calendarId}`, res);
}
