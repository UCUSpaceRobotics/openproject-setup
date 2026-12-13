import { createHash } from "node:crypto";

export type GTime = { date: string } | { dateTime: string; timeZone: string };

export type GEventBody = {
  summary: string;
  description?: string;
  location?: string;
  start: GTime;
  end: GTime;
  recurrence?: string[];
};

export type IcsEvent = { uid: string; body: GEventBody; hash: string };

type Prop = { params: Record<string, string>; rawParams: string; value: string };

const unescapeText = (s: string) =>
  s.replace(/\\([nN,;\\])/g, (_, c: string) => (c === "n" || c === "N" ? "\n" : c));

/** "NAME;P=1;Q=2:value" -> parts. Colons inside quoted params are respected. */
function parseLine(line: string): { name: string; prop: Prop } | null {
  let inQuote = false;
  let colon = -1;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') inQuote = !inQuote;
    else if (ch === ":" && !inQuote) {
      colon = i;
      break;
    }
  }
  if (colon < 0) return null;
  const [name = "", ...rest] = line.slice(0, colon).split(";");
  const params: Record<string, string> = {};
  for (const p of rest) {
    const eq = p.indexOf("=");
    if (eq > 0) params[p.slice(0, eq).toUpperCase()] = p.slice(eq + 1).replace(/^"|"$/g, "");
  }
  return {
    name: name.toUpperCase(),
    prop: { params, rawParams: rest.length ? ";" + rest.join(";") : "", value: line.slice(colon + 1) },
  };
}

function parseTime(p: Prop, defaultTz: string): GTime {
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z?))?$/.exec(p.value.trim());
  if (!m) throw new Error(`Unsupported date value "${p.value}"`);
  const [, y, mo, d, h, mi, s, z] = m;
  if (h === undefined) return { date: `${y}-${mo}-${d}` };
  const local = `${y}-${mo}-${d}T${h}:${mi}:${s}`;
  if (z) return { dateTime: local + "Z", timeZone: "UTC" };
  return { dateTime: local, timeZone: p.params.TZID ?? defaultTz };
}

function addOneDay(date: string): string {
  const d = new Date(date + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

export function parseIcs(text: string, defaultTz = "UTC"): IcsEvent[] {
  const lines = text.replace(/\r?\n[ \t]/g, "").split(/\r?\n/);
  const out: IcsEvent[] = [];
  let cur: Map<string, Prop[]> | null = null;
  let alarmDepth = 0;

  for (const line of lines) {
    if (line === "BEGIN:VEVENT") {
      cur = new Map();
      continue;
    }
    if (!cur) continue;
    if (line === "BEGIN:VALARM") {
      alarmDepth++;
      continue;
    }
    if (line === "END:VALARM") {
      alarmDepth--;
      continue;
    }
    if (line === "END:VEVENT") {
      const ev = build(cur, defaultTz);
      if (ev) out.push(ev);
      cur = null;
      continue;
    }
    if (alarmDepth) continue;
    const parsed = parseLine(line);
    if (parsed) (cur.get(parsed.name) ?? cur.set(parsed.name, []).get(parsed.name)!).push(parsed.prop);
  }
  return out;
}

function build(props: Map<string, Prop[]>, defaultTz: string): IcsEvent | null {
  const first = (n: string) => props.get(n)?.[0];
  const uid = first("UID")?.value;
  const dtstart = first("DTSTART");
  if (!uid || !dtstart) return null;
  if (first("STATUS")?.value.toUpperCase() === "CANCELLED") return null;
  // Single-occurrence overrides of recurring events are not supported; skip them.
  if (first("RECURRENCE-ID")) return null;

  const start = parseTime(dtstart, defaultTz);
  const dtend = first("DTEND");
  const end: GTime = dtend ? parseTime(dtend, defaultTz) : "date" in start ? { date: addOneDay(start.date) } : start;

  const body: GEventBody = {
    summary: unescapeText(first("SUMMARY")?.value ?? "") || "(no title)",
    start,
    end,
  };
  const description = first("DESCRIPTION")?.value;
  const location = first("LOCATION")?.value;
  if (description) body.description = unescapeText(description);
  if (location) body.location = unescapeText(location);

  const recurrence: string[] = [];
  for (const r of props.get("RRULE") ?? []) recurrence.push("RRULE:" + r.value);
  for (const r of props.get("EXDATE") ?? []) recurrence.push("EXDATE" + r.rawParams + ":" + r.value);
  if (recurrence.length) body.recurrence = recurrence;

  const hash = createHash("sha1").update(JSON.stringify(body)).digest("hex");
  return { uid, body, hash };
}
