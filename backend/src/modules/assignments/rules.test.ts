import assert from "node:assert/strict";
import test from "node:test";
import {
  checkAssignment, listCandidates, serviceIssues, type Assignment, type Position, type Schedule,
} from "./rules.js";

const position = (id: string, section: Position["section"], role_tag: Position["role_tag"] = null): Position =>
  ({ id, name: id, section, role_tag, ministry_id: section, ministry_name: section });

const assigned = (member_id: string, position_id: string, status: Assignment["status"] = "assigned"): Assignment =>
  ({ id: `${member_id}-${position_id}`, service_id: "s1", member_id, position_id, status, override_reason: null });

function schedule(assignments: Assignment[], overrides: Partial<Schedule> = {}): Schedule {
  return {
    services: [],
    positions: [
      position("Drums", "band"), position("Bass", "band"), position("Lead", "singers"), position("Back-up", "singers"),
      position("Mixer", "tech", "mixer"), position("Message", "tech", "message"),
      position("PC", "tech", "program_coordinator"), position("Lights", "tech"),
    ],
    members: ["ana", "ben", "cai", "dee"].map((id) => ({
      id, full_name: id, group_label: null, positions: [{ position_id: "Drums", level: "regular" as const }],
    })),
    availability: [],
    assignments,
    rules: {
      instrument_mixer: "allow", singer_message_coordinator: "allow", other_two_roles: "warn",
      two_instruments: "block", two_singing_parts: "block", trainee_alone: "warn",
    },
    ...overrides,
  };
}

test("role combinations follow the assignment rules", () => {
  const cases: [string, string, string][] = [
    ["Drums", "Mixer", "allow"], ["Mixer", "Drums", "allow"],
    ["Lead", "Message", "allow"], ["Lead", "PC", "allow"],
    ["Drums", "Message", "warn"], ["Lead", "Mixer", "warn"], ["Drums", "Lead", "warn"], ["Lights", "Mixer", "warn"],
    ["Drums", "Bass", "block"], ["Lead", "Back-up", "block"], ["Lights", "Lights", "block"],
  ];
  for (const [held, wanted, action] of cases) {
    const check = checkAssignment(schedule([assigned("ana", held)]), "s1", wanted, "ana");
    assert.equal(check.action, action, `${held} + ${wanted}`);
    assert.equal(check.needs_reason, action === "warn", `${held} + ${wanted}`);
  }
});

test("roles in other services, or already given up, do not conflict", () => {
  assert.equal(checkAssignment(schedule([assigned("ana", "Drums")]), "s2", "Bass", "ana").action, "allow");
  for (const status of ["replaced", "needs_replacement"] as const) {
    assert.equal(checkAssignment(schedule([assigned("ana", "Drums", status)]), "s1", "Bass", "ana").action, "allow");
  }
});

test("leaders can change a rule", () => {
  const base = schedule([assigned("ana", "Drums")]);
  base.rules.two_instruments = "allow";
  assert.equal(checkAssignment(base, "s1", "Bass", "ana").action, "allow");
});

test("a trainee warns until someone experienced is in the section", () => {
  const members: Schedule["members"] = [
    { id: "ana", full_name: "ana", group_label: null, positions: [{ position_id: "Drums", level: "trainee" }] },
    { id: "ben", full_name: "ben", group_label: null, positions: [{ position_id: "Bass", level: "regular" }] },
  ];
  const alone = schedule([assigned("ana", "Drums")], { members });
  assert.deepEqual(serviceIssues(alone, "s1"), ["band has a trainee with no experienced member"]);
  const check = checkAssignment(schedule([], { members }), "s1", "Drums", "ana");
  assert.equal(check.action, "warn");
  assert.equal(check.needs_reason, false);
  assert.deepEqual(serviceIssues(schedule([assigned("ana", "Drums"), assigned("ben", "Bass")], { members }), "s1"), []);
});

test("candidates are ordered free, already serving, no response, not available", () => {
  const list = listCandidates(schedule([assigned("ana", "Mixer")], {
    availability: [
      { member_id: "ana", service_id: "s1", status: "available", note: null },
      { member_id: "ben", service_id: "s1", status: "not_available", note: null },
      { member_id: "dee", service_id: "s1", status: "available", note: null },
    ],
  }), "s1", "Drums");
  assert.deepEqual(list.map(({ member_id: id, group }) => [id, group]), [
    ["dee", "available"], ["ana", "available_serving"], ["cai", "no_response"], ["ben", "not_available"],
  ]);
});
