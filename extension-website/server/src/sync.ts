import { createHash } from "node:crypto";
import { db } from "./db";
import { deleteEvent, upsertEvent } from "./google";
import { parseIcs } from "./ics";
import { mailAdminsAboutErrors, type SyncError } from "./mail";

type Conn = { id: number; gname: string; calendar_id: string; oname: string; ics_url: string };

// Google event ids: lowercase a-v and 0-9 only. sha1 hex fits, and is stable per (connection, uid).
const eventId = (connId: number, uid: string) => createHash("sha1").update(`${connId}:${uid}`).digest("hex");

async function syncConnection(c: Conn) {
  const res = await fetch(c.ics_url);
  if (!res.ok) throw new Error(`Fetching .ics failed: ${res.status}`);
  const text = await res.text();
  // Guard: an HTML login page must not look like "calendar is empty" and wipe Google.
  if (!text.includes("BEGIN:VCALENDAR")) throw new Error("Response is not an iCalendar file");

  const events = parseIcs(text, process.env.DEFAULT_TZ || "UTC");
  const known = new Map<string, { hash: string; google_event_id: string }>();
  for (const r of await db`select uid, hash, google_event_id from synced_events where connection_id = ${c.id}`) {
    known.set(r.uid, r);
  }

  const seen = new Set<string>();
  for (const ev of events) {
    seen.add(ev.uid);
    const prev = known.get(ev.uid);
    if (prev?.hash === ev.hash) continue; // unchanged
    const gid = prev?.google_event_id ?? eventId(c.id, ev.uid);
    await upsertEvent(c.calendar_id, gid, ev.body);
    await db`insert into synced_events (connection_id, uid, hash, google_event_id)
             values (${c.id}, ${ev.uid}, ${ev.hash}, ${gid})
             on conflict (connection_id, uid) do update set hash = excluded.hash`;
  }

  for (const [uid, prev] of known) {
    if (seen.has(uid)) continue; // gone from the .ics -> remove from Google
    await deleteEvent(c.calendar_id, prev.google_event_id);
    await db`delete from synced_events where connection_id = ${c.id} and uid = ${uid}`;
  }
}

let running = false;

export async function syncAll() {
  if (running) return;
  running = true;
  const errors: SyncError[] = [];
  const record = async (connId: number | null, label: string, e: unknown) => {
    const message = e instanceof Error ? e.message : String(e);
    errors.push({ connection: label, message });
    console.error(`[sync] ${label}: ${message}`);
    try {
      await db`insert into sync_errors (connection_id, message) values (${connId}, ${message})`;
    } catch (dbErr) {
      console.error("[sync] could not save error:", dbErr);
    }
  };

  try {
    const conns: Conn[] = await db`
      select c.id, g.name as gname, g.calendar_id, o.name as oname, o.ics_url
      from connections c
      join google_calendars g on g.id = c.google_calendar_id
      join openproject_calendars o on o.id = c.openproject_calendar_id
      order by c.id`;
    for (const c of conns) {
      try {
        await syncConnection(c); // no retries: on error, move on to the next calendar
        await db`update connections set last_synced_at = now() where id = ${c.id}`;
      } catch (e) {
        await record(c.id, `${c.oname} -> ${c.gname}`, e);
      }
    }
  } catch (e) {
    await record(null, "sync run", e);
  } finally {
    running = false;
  }

  if (errors.length) {
    try {
      await mailAdminsAboutErrors(errors);
    } catch (e) {
      console.error("[sync] could not email admins:", e);
    }
  }
}
