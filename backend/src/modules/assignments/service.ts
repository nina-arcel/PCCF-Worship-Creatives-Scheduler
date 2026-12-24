import type { Request } from "express";
import { readMonth, editableMonth } from "../months/service.js";
import type { Service } from "../services/service.js";
import { fetchAll, httpError, optionalText, unwrap, uuid } from "../shared/http.js";
import {
  checkAssignment, listCandidates, serviceIssues,
  type Assignment, type Position, type RuleAction, type RuleKey, type Rules, type Schedule,
} from "./rules.js";

export type SlotRequest = {
  id: string;
  service_id: string;
  position_id: string;
  member_id: string;
  assignment_id: string | null;
  status: string;
  volunteered: boolean;
  override_reason: string | null;
};

/** Loads everything needed to check rules and build a month's schedule. */
export async function loadSchedule(req: Request, monthId: string) {
  const [services, ministries, positions, profiles, held, availability, ruleRows] = await Promise.all([
    unwrap(req.db.from("services").select("*").eq("month_id", monthId).order("date").order("session")) as
      Promise<Service[]>,
    unwrap(req.db.from("ministries").select("*").order("sort_order").order("name")),
    unwrap(req.db.from("positions").select("*").order("sort_order").order("name")),
    unwrap(req.db.from("profiles").select("id, full_name, group_label").order("full_name")),
    fetchAll<{ member_id: string; position_id: string; level: "regular" | "trainee" | "mentor" }>((from, to) =>
      req.db.from("member_positions").select("*").order("member_id").order("position_id").range(from, to)),
    fetchAll<Schedule["availability"][number]>((from, to) =>
      req.db.from("leader_availability").select("*").eq("month_id", monthId)
        .order("member_id").order("service_id").range(from, to)),
    unwrap(req.db.from("assignment_rules").select("*")),
  ]);
  const serviceIds = services.map(({ id }) => id);
  const [assignments, requests] = await Promise.all([
    fetchAll<Assignment>((from, to) =>
      req.db.from("assignments").select("*").in("service_id", serviceIds).order("id").range(from, to)),
    fetchAll<SlotRequest>((from, to) =>
      req.db.from("slot_requests").select("*").in("service_id", serviceIds)
        .in("status", ["pending", "accepted", "declined"]).order("created_at").order("id").range(from, to)),
  ]);
  return {
    services,
    positions: ministries.flatMap((ministry) => positions
      .filter((position) => position.ministry_id === ministry.id)
      .map((position) => ({
        ...position, ministry_name: ministry.name, section: ministry.section,
      }))) as Position[],
    members: profiles.map((profile) => ({
      ...profile,
      positions: held.filter(({ member_id: id }) => id === profile.id)
        .map(({ position_id, level }) => ({ position_id, level })),
    })) as Schedule["members"],
    availability,
    assignments,
    rules: Object.fromEntries(
      ruleRows.map(({ key, action }: { key: RuleKey; action: RuleAction }) => [key, action]),
    ) as Rules,
    requests,
  };
}

async function scheduleForService(req: Request, serviceId: string) {
  const service = await unwrap(
    req.db.from("services").select("*").eq("id", serviceId).single(),
  ) as Service;
  await editableMonth(req, service.month_id);
  return loadSchedule(req, service.month_id);
}

/** Refuses a blocked combination, or one that needs a reason and has none. */
function enforce(
  schedule: Schedule, serviceId: string, positionId: string, memberId: string, reason: string | null,
) {
  const name = schedule.members.find(({ id }) => id === memberId)?.full_name ?? "This member";
  const check = checkAssignment(schedule, serviceId, positionId, memberId);
  if (check.action === "block") throw httpError(409, `${name}: ${check.messages.join(". ")}`);
  if (check.needs_reason && !reason) {
    throw httpError(409, `${name}: ${check.messages.join(". ")}. Add a reason to continue`);
  }
}

export const assignmentsService = {
  async builder(req: Request) {
    const month = await readMonth(req, uuid(req.query.month_id, "Month") as string);
    const schedule = await loadSchedule(req, month.id);
    return {
      month,
      services: schedule.services.map((service) => ({
        ...service, issues: serviceIssues(schedule, service.id),
      })),
      positions: schedule.positions,
      members: schedule.members.map(({ id, full_name }) => ({ id, full_name })),
      assignments: schedule.assignments,
      requests: schedule.requests.map((request) => ({
        ...request,
        check: checkAssignment(schedule, request.service_id, request.position_id, request.member_id),
      })),
    };
  },

  async candidates(req: Request) {
    const serviceId = uuid(req.query.service_id, "Service");
    const positionId = uuid(req.query.position_id, "Position");
    return listCandidates(await scheduleForService(req, serviceId), serviceId, positionId);
  },

  async create(req: Request) {
    const serviceId = uuid(req.body?.service_id, "Service");
    const positionId = uuid(req.body.position_id, "Position");
    const memberId = uuid(req.body.member_id, "Member");
    const reason = optionalText(req.body.override_reason, "Reason");
    enforce(await scheduleForService(req, serviceId), serviceId, positionId, memberId, reason);
    return unwrap(req.db.rpc("assign_member", {
      target_service_id: serviceId,
      target_position_id: positionId,
      target_member_id: memberId,
      reason,
      replaces_assignment_id: req.body.replaces_assignment_id
        ? uuid(req.body.replaces_assignment_id, "Assignment") : null,
    }));
  },

  async remove(req: Request) {
    const id = uuid(req.params.id, "Assignment");
    const assignment = await unwrap(req.db.from("assignments").select("*").eq("id", id).single());
    await scheduleMonthEditable(req, assignment.service_id);
    await unwrap(req.db.from("assignments").delete().eq("id", id));
  },

  async confirm(req: Request) {
    await unwrap(req.db.rpc("confirm_assignment", { target_assignment_id: uuid(req.params.id, "Assignment") }));
  },

  async decline(req: Request) {
    await unwrap(req.db.rpc("decline_assignment", {
      target_assignment_id: uuid(req.params.id, "Assignment"),
      reason: optionalText(req.body?.reason, "Reason"),
    }));
  },

  /** Asks one or more members to take a slot. */
  async ask(req: Request) {
    const serviceId = uuid(req.body?.service_id, "Service");
    const positionId = uuid(req.body.position_id, "Position");
    const assignmentId = req.body.assignment_id ? uuid(req.body.assignment_id, "Assignment") : null;
    const reason = optionalText(req.body.override_reason, "Reason");
    if (!Array.isArray(req.body.member_ids) || req.body.member_ids.length === 0) {
      throw httpError(400, "Choose at least one member to ask");
    }
    const memberIds = [...new Set<string>(req.body.member_ids.map((id: unknown) => uuid(id, "Member")))];
    const schedule = await scheduleForService(req, serviceId);
    if (assignmentId && !schedule.assignments.some((item) => item.id === assignmentId &&
        item.service_id === serviceId && item.position_id === positionId && item.status !== "replaced")) {
      throw httpError(409, "That slot has already been filled");
    }
    for (const memberId of memberIds) {
      const member = schedule.members.find(({ id }) => id === memberId);
      if (!member?.positions.some(({ position_id: id }) => id === positionId)) {
        throw httpError(400, "Only members who hold this position can be asked");
      }
      enforce(schedule, serviceId, positionId, memberId, reason);
    }
    return unwrap(req.db.from("slot_requests").insert(memberIds.map((memberId) => ({
      service_id: serviceId,
      position_id: positionId,
      member_id: memberId,
      assignment_id: assignmentId,
      override_reason: reason,
    }))).select("*"));
  },

  /** A leader confirms a member who accepted or volunteered. */
  async confirmRequest(req: Request) {
    const request = await unwrap(
      req.db.from("slot_requests").select("*").eq("id", uuid(req.params.id, "Request")).single(),
    ) as SlotRequest;
    const reason = optionalText(req.body?.override_reason, "Reason") ?? request.override_reason;
    const { service_id: serviceId, position_id: positionId, member_id: memberId } = request;
    enforce(await scheduleForService(req, serviceId), serviceId, positionId, memberId, reason);
    return unwrap(req.db.rpc("assign_member", {
      target_service_id: serviceId,
      target_position_id: positionId,
      target_member_id: memberId,
      reason,
      replaces_assignment_id: request.assignment_id,
      accepted_request_id: request.id,
    }));
  },

  async cancelRequest(req: Request) {
    await unwrap(req.db.from("slot_requests").update({ status: "cancelled" })
      .eq("id", uuid(req.params.id, "Request")).in("status", ["pending", "accepted"]));
  },

  async respond(req: Request) {
    if (typeof req.body?.accept !== "boolean") throw httpError(400, "Choose accept or decline");
    return { status: await unwrap(req.db.rpc("respond_to_request", {
      target_request_id: uuid(req.params.id, "Request"),
      accept: req.body.accept,
    })) };
  },

  async volunteer(req: Request) {
    await unwrap(req.db.rpc("volunteer_for_slot", {
      target_assignment_id: uuid(req.body?.assignment_id, "Slot"),
    }));
  },
};

async function scheduleMonthEditable(req: Request, serviceId: string) {
  const service = await unwrap(
    req.db.from("services").select("*").eq("id", serviceId).single(),
  ) as Service;
  await editableMonth(req, service.month_id);
}
