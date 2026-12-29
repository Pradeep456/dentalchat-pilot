import assert from "node:assert/strict";
import test from "node:test";
import { getOfficeHours } from "@/lib/hours";

test("office hours use local time and close at the end of an interval", () => {
  const hours = { mon: [{ open: "08:00", close: "17:00" }] };
  const open = getOfficeHours(hours, "America/Chicago", new Date("2026-07-06T13:00:00Z"));
  assert.equal(open.isOpen, true);
  assert.match(open.hoursSummary, /Mon: 8:00 AM–5:00 PM/);
  const closed = getOfficeHours(hours, "America/Chicago", new Date("2026-07-06T22:00:00Z"));
  assert.equal(closed.isOpen, false);
  assert.match(closed.statusText, /currently closed.*inquiry/);
});

test("office hours support overnight intervals across the end of a week", () => {
  const hours = { sun: [{ open: "22:00", close: "02:00" }] };
  assert.equal(getOfficeHours(hours, "UTC", new Date("2026-07-06T01:59:00Z")).isOpen, true);
  assert.equal(getOfficeHours(hours, "UTC", new Date("2026-07-06T02:00:00Z")).isOpen, false);
});

test("missing hours say unavailable and invalid schedules fail clearly", () => {
  assert.match(getOfficeHours({}, "UTC").statusText, /not been published/);
  assert.throws(() => getOfficeHours({}, "Invalid/Timezone"), RangeError);
  assert.throws(() => getOfficeHours({ mon: [{ open: "8am", close: "17:00" }] }, "UTC"), /HH:mm/);
});
