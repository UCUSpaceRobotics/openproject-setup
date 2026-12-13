import { expect, test } from "bun:test";
import { parseIcs } from "./ics";

const ics = (ev: string) => `BEGIN:VCALENDAR\r\nVERSION:2.0\r\n${ev}\r\nEND:VCALENDAR\r\n`;

test("timed event with TZID, escapes and line folding", () => {
  const [e] = parseIcs(
    ics(
      "BEGIN:VEVENT\r\nUID:a1\r\nSUMMARY:Plan\\, review\r\nDESCRIPTION:line1\\nline\r\n 2 folded\r\nDTSTART;TZID=Europe/Kyiv:20261214T100000\r\nDTEND;TZID=Europe/Kyiv:20261214T110000\r\nBEGIN:VALARM\r\nTRIGGER:-PT15M\r\nEND:VALARM\r\nEND:VEVENT",
    ),
  );
  expect(e!.uid).toBe("a1");
  expect(e!.body.summary).toBe("Plan, review");
  expect(e!.body.description).toBe("line1\nline2 folded");
  expect(e!.body.start).toEqual({ dateTime: "2026-12-14T10:00:00", timeZone: "Europe/Kyiv" });
});

test("all-day, UTC, recurring + EXDATE; skips cancelled and overrides", () => {
  const evs = parseIcs(
    ics(
      [
        "BEGIN:VEVENT\r\nUID:d\r\nSUMMARY:Holiday\r\nDTSTART;VALUE=DATE:20261224\r\nEND:VEVENT",
        "BEGIN:VEVENT\r\nUID:u\r\nDTSTART:20261214T080000Z\r\nDTEND:20261214T090000Z\r\nRRULE:FREQ=WEEKLY;COUNT=4\r\nEXDATE:20261221T080000Z\r\nEND:VEVENT",
        "BEGIN:VEVENT\r\nUID:c\r\nSTATUS:CANCELLED\r\nDTSTART:20261214T080000Z\r\nEND:VEVENT",
        "BEGIN:VEVENT\r\nUID:u\r\nRECURRENCE-ID:20261228T080000Z\r\nDTSTART:20261228T090000Z\r\nEND:VEVENT",
      ].join("\r\n"),
    ),
  );
  expect(evs.map((e) => e.uid)).toEqual(["d", "u"]);
  expect(evs[0]!.body.end).toEqual({ date: "2026-12-25" });
  expect(evs[1]!.body.start).toEqual({ dateTime: "2026-12-14T08:00:00Z", timeZone: "UTC" });
  expect(evs[1]!.body.recurrence).toEqual(["RRULE:FREQ=WEEKLY;COUNT=4", "EXDATE:20261221T080000Z"]);
});

test("hash changes only when content changes", () => {
  const mk = (s: string) =>
    parseIcs(ics(`BEGIN:VEVENT\r\nUID:x\r\nSUMMARY:${s}\r\nDTSTART:20261214T080000Z\r\nDTEND:20261214T090000Z\r\nEND:VEVENT`))[0]!.hash;
  expect(mk("A")).toBe(mk("A"));
  expect(mk("A")).not.toBe(mk("B"));
});
