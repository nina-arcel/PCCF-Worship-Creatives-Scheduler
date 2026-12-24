import assert from "node:assert/strict";
import test from "node:test";
import { formatSummary, type ScheduleRow } from "./summary.js";

const row = (overrides: Partial<ScheduleRow>): ScheduleRow => ({
  id: "", service_id: "s1", month_id: "m", date: "2027-01-03", service_name: "Worship Service",
  session: null, practice_at: "2027-01-02T10:00:00Z", position_name: "Drums", position_order: 4,
  role_tag: null, ministry_name: "Band", ministry_order: 1, member_id: "", member_name: "Ana",
  status: "assigned", ...overrides,
});
const singer = { ministry_name: "Singers", ministry_order: 2, position_name: "Back-up", position_order: 3 };

test("the summary groups filled positions by service and ministry", () => {
  const summary = formatSummary([
    row({ service_id: "s2", date: "2027-01-06", practice_at: null, member_name: "Dee" }),
    row({ ...singer, member_name: "Cai" }),
    row({ ...singer, member_name: "Ben", status: "confirmed" }),
    row({}),
    row({ position_name: "Bass", position_order: 3, status: "needs_replacement", member_name: "Gone" }),
    row({ ministry_name: "Tech", ministry_order: 3, position_name: "Message (Canva)", role_tag: "message", member_name: "Eli" }),
  ], "Asia/Manila");
  assert.equal(summary.replace(/\u202f/g, " "), [
    "Worship Service Sun, January 3, 2027", "Practice: Sat, January 2 at 6:00 PM", "",
    "Drums: Ana", "", "Back-ups: Ben, Cai", "", "Message: Eli", "", "",
    "Worship Service Wed, January 6, 2027", "", "Drums: Dee",
  ].join("\n"));
});
