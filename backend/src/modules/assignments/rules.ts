import type { Service } from "../services/service.js";

export type RuleAction = "allow" | "warn" | "block";
export type RuleKey =
  | "instrument_mixer"
  | "singer_message_coordinator"
  | "other_two_roles"
  | "two_instruments"
  | "two_singing_parts"
  | "trainee_alone";
export type Rules = Record<RuleKey, RuleAction>;

export type Position = {
  id: string;
  name: string;
  ministry_id: string;
  ministry_name: string;
  section: "band" | "singers" | "tech";
  role_tag: "mixer" | "message" | "program_coordinator" | null;
};
export type Member = {
  id: string;
  full_name: string;
  group_label: string | null;
  positions: { position_id: string; level: "regular" | "trainee" | "mentor" }[];
};
export type Assignment = {
  id: string;
  service_id: string;
  position_id: string;
  member_id: string;
  status: "assigned" | "confirmed" | "needs_replacement" | "replaced";
  override_reason: string | null;
};
export type Schedule = {
  services: Service[];
  positions: Position[];
  members: Member[];
  availability: { member_id: string; service_id: string; status: string; note: string | null }[];
  assignments: Assignment[];
  rules: Rules;
};

export type Check = { action: RuleAction; messages: string[] };
export type CandidateGroup = "available" | "available_serving" | "no_response" | "not_available";
export type Candidate = Check & {
  member_id: string;
  full_name: string;
  group_label: string | null;
  level: string;
  group: CandidateGroup;
  other_roles: string[];
  times_serving: number;
};

const isServing = ({ status }: Assignment) => status === "assigned" || status === "confirmed";

/** Which rule covers one person holding both positions in the same service. */
export function combinationRule(a: Position, b: Position): RuleKey {
  if (a.section === "band" && b.section === "band") return "two_instruments";
  if (a.section === "singers" && b.section === "singers") return "two_singing_parts";
  const pair = (section: string, tags: string[]) =>
    [[a, b], [b, a]].some(([x, y]) => x.section === section && y.role_tag !== null && tags.includes(y.role_tag));
  if (pair("band", ["mixer"])) return "instrument_mixer";
  if (pair("singers", ["message", "program_coordinator"])) return "singer_message_coordinator";
  return "other_two_roles";
}

/** Checks a member's other roles in a service against the combination rules. */
export function checkCombination(
  schedule: Schedule, serviceId: string, positionId: string, memberId: string,
): Check {
  const byId = new Map(schedule.positions.map((position) => [position.id, position]));
  const wanted = byId.get(positionId);
  const result: Check = { action: "allow", messages: [] };
  if (!wanted) return { action: "block", messages: ["This position no longer exists"] };
  for (const assignment of schedule.assignments) {
    if (assignment.service_id !== serviceId || assignment.member_id !== memberId || !isServing(assignment)) continue;
    const held = byId.get(assignment.position_id);
    if (!held) continue;
    const action = held.id === wanted.id ? "block" : schedule.rules[combinationRule(held, wanted)];
    if (action === "allow") continue;
    result.messages.push(`Already ${held.name} in this service`);
    if (action === "block" || result.action === "allow") result.action = action;
  }
  return result;
}

const levelOf = (member: Member | undefined, positionId: string) =>
  member?.positions.find(({ position_id: id }) => id === positionId)?.level;

/** True when a section of the service has trainees and nobody experienced. */
function traineeAlone(schedule: Schedule, serviceId: string, ministryId: string, extra?: Assignment) {
  const members = new Map(schedule.members.map((member) => [member.id, member]));
  const inMinistry = new Set(
    schedule.positions.filter((position) => position.ministry_id === ministryId).map(({ id }) => id),
  );
  const levels = [...schedule.assignments, ...(extra ? [extra] : [])]
    .filter((item) => item.service_id === serviceId && isServing(item) && inMinistry.has(item.position_id))
    .map((item) => levelOf(members.get(item.member_id), item.position_id));
  return levels.length > 0 && levels.every((level) => level === "trainee");
}

/** Everything that applies to adding this member; a trainee warning needs no reason. */
export function checkAssignment(
  schedule: Schedule, serviceId: string, positionId: string, memberId: string,
): Check & { needs_reason: boolean } {
  const check = checkCombination(schedule, serviceId, positionId, memberId);
  const needsReason = check.action === "warn";
  const position = schedule.positions.find(({ id }) => id === positionId);
  const action = schedule.rules.trainee_alone;
  if (position && action !== "allow" && traineeAlone(schedule, serviceId, position.ministry_id, {
    id: "", service_id: serviceId, position_id: positionId, member_id: memberId,
    status: "assigned", override_reason: null,
  })) {
    check.messages.push(`Trainee with no experienced member in ${position.ministry_name}`);
    if (check.action !== "block") check.action = action;
  }
  return { ...check, needs_reason: needsReason && check.action !== "block" };
}

const groupOrder: CandidateGroup[] = ["available", "available_serving", "no_response", "not_available"];
const actionOrder: RuleAction[] = ["allow", "warn", "block"];

/** Qualified members for a position, best choice first. */
export function listCandidates(
  schedule: Schedule, serviceId: string, positionId: string,
): (Candidate & { needs_reason: boolean })[] {
  const positionNames = new Map(schedule.positions.map(({ id, name }) => [id, name]));
  return schedule.members
    .filter((member) => levelOf(member, positionId))
    .map((member) => {
      const serving = schedule.assignments.filter((item) => item.member_id === member.id && isServing(item));
      const here = serving.filter((item) => item.service_id === serviceId);
      const status = schedule.availability.find(
        (item) => item.member_id === member.id && item.service_id === serviceId,
      )?.status;
      const group: CandidateGroup = status === "not_available" ? "not_available"
        : status !== "available" ? "no_response"
        : here.length > 0 ? "available_serving" : "available";
      return {
        member_id: member.id,
        full_name: member.full_name,
        group_label: member.group_label,
        level: levelOf(member, positionId) as string,
        group,
        other_roles: here.map((item) => positionNames.get(item.position_id) ?? ""),
        times_serving: new Set(serving.map((item) => item.service_id)).size,
        ...checkAssignment(schedule, serviceId, positionId, member.id),
      };
    })
    .sort((a, b) =>
      groupOrder.indexOf(a.group) - groupOrder.indexOf(b.group) ||
      actionOrder.indexOf(a.action) - actionOrder.indexOf(b.action) ||
      a.times_serving - b.times_serving ||
      a.full_name.localeCompare(b.full_name));
}

/** Conflicts a leader should review before publishing. */
export function serviceIssues(schedule: Schedule, serviceId: string): string[] {
  const issues: string[] = [];
  const names = new Map(schedule.members.map(({ id, full_name: name }) => [id, name]));
  const positions = new Map(schedule.positions.map((position) => [position.id, position]));
  const here = schedule.assignments.filter((item) => item.service_id === serviceId);
  const serving = here.filter(isServing);

  for (const item of here) {
    if (item.status === "needs_replacement") {
      issues.push(`${positions.get(item.position_id)?.name} needs a replacement for ${names.get(item.member_id)}`);
    }
  }
  for (const memberId of new Set(serving.map((item) => item.member_id))) {
    const answer = schedule.availability.find(
      (item) => item.member_id === memberId && item.service_id === serviceId,
    );
    if (answer?.status === "not_available") issues.push(`${names.get(memberId)} is marked Not available`);
    const own = serving.filter((item) => item.member_id === memberId);
    own.forEach((first, index) => own.slice(index + 1).forEach((second) => {
      const a = positions.get(first.position_id);
      const b = positions.get(second.position_id);
      if (!a || !b || schedule.rules[combinationRule(a, b)] === "allow") return;
      const reason = second.override_reason ?? first.override_reason;
      issues.push(`${names.get(memberId)} has two roles: ${a.name} and ${b.name}${reason ? ` (reason: ${reason})` : ""}`);
    }));
  }
  if (schedule.rules.trainee_alone !== "allow") {
    for (const [ministryId, name] of new Map(schedule.positions.map((p) => [p.ministry_id, p.ministry_name]))) {
      if (traineeAlone(schedule, serviceId, ministryId)) {
        issues.push(`${name} has a trainee with no experienced member`);
      }
    }
  }
  return issues;
}
