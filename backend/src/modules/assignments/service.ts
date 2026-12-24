import type { Request } from "express";
import { readMonth, editableMonth } from "../months/service.js";
import { notifications } from "../notifications/service.js";
import type { Service } from "../services/service.js";
import { addDays, fetchAll, httpError, optionalText, unwrap, uuid } from "../shared/http.js";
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
    fetchAll<{ member_id: string; position_id: string }>((from, to) =>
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
      position_ids: held.filter(({ member_id: id }) => id === profile.id)
        .map(({ position_id: id }) => id),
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
  const month = await editableMonth(req, service.month_id);
  if (month.stage === "collecting") {
    throw httpError(409, "Members are still sending their availability. Start scheduling before assigning anyone");
  }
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

  /** Upcoming slots that lost their member, and members waiting to be confirmed. */
  async attention(req: Request) {
    const months = await unwrap(
      req.db.from("months").select("*").in("stage", ["scheduling", "published"]),
    );
    // A day early, because the server's date can be ahead of a leader's.
    const services = await unwrap(
      req.db.from("services").select("*").in("month_id", months.map(({ id }) => id))
        .gte("date", addDays(new Date().toISOString().slice(0, 10), -1)),
    ) as Service[];
    const serviceIds = services.map(({ id }) => id);
    const [open, accepted] = await Promise.all([
      unwrap(req.db.from("assignments").select("*").in("service_id", serviceIds).eq("status", "needs_replacement")),
      unwrap(req.db.from("slot_requests").select("*").in("service_id", serviceIds).eq("status", "accepted")),
    ]);
    const items = [
      ...open.map((item) => ({ ...item, kind: "needs_replacement" })),
      ...accepted.map((item) => ({ ...item, kind: "to_confirm" })),
    ];
    const [members, positions] = await Promise.all([
      unwrap(req.db.from("profiles").select("id, full_name").in("id", items.map((item) => item.member_id))),
      unwrap(req.db.from("positions").select("id, name").in("id", items.map((item) => item.position_id))),
    ]);
    return items.map((item) => {
      const service = services.find(({ id }) => id === item.service_id);
      return {
        id: item.id,
        kind: item.kind,
        date: service?.date ?? "",
        service_name: service?.name ?? "",
        session: service?.session ?? null,
        position_name: positions.find(({ id }) => id === item.position_id)?.name ?? "",
        member_name: members.find(({ id }) => id === item.member_id)?.full_name ?? "",
      };
    }).sort((a, b) => a.date.localeCompare(b.date));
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
    const created = await unwrap(req.db.rpc("assign_member", {
      target_service_id: serviceId,
      target_position_id: positionId,
      target_member_id: memberId,
      reason,
      replaces_assignment_id: req.body.replaces_assignment_id
        ? uuid(req.body.replaces_assignment_id, "Assignment") : null,
    }));
    await notifications.assignmentChanged("assigned", serviceId, positionId, memberId);
    return created;
  },

  async remove(req: Request) {
    const id = uuid(req.params.id, "Assignment");
    const assignment = await unwrap(req.db.from("assignments").select("*").eq("id", id).single());
    await scheduleMonthEditable(req, assignment.service_id);
    await unwrap(req.db.from("assignments").delete().eq("id", id));
    if (["assigned", "confirmed"].includes(assignment.status)) {
      await notifications.assignmentChanged(
        "removed", assignment.service_id, assignment.position_id, assignment.member_id,
      );
    }
  },

  async confirm(req: Request) {
    await unwrap(req.db.rpc("confirm_assignment", { target_assignment_id: uuid(req.params.id, "Assignment") }));
  },

  async decline(req: Request) {
    const id = uuid(req.params.id, "Assignment");
    const assignment = await unwrap(
      req.db.from("assignments").select("*").eq("id", id).maybeSingle(),
    ) as Assignment | null;
    await unwrap(req.db.rpc("decline_assignment", {
      target_assignment_id: id,
      reason: optionalText(req.body?.reason, "Reason"),
    }));
    if (assignment) await notifications.droppedOut(assignment.service_id, assignment.member_id, req.user.id);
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
      if (!member?.position_ids.includes(positionId)) {
        throw httpError(400, "Only members who hold this position can be asked");
      }
      enforce(schedule, serviceId, positionId, memberId, reason);
    }
    const created = await unwrap(req.db.from("slot_requests").insert(memberIds.map((memberId) => ({
      service_id: serviceId,
      position_id: positionId,
      member_id: memberId,
      assignment_id: assignmentId,
      override_reason: reason,
    }))).select("*"));
    await notifications.asked(serviceId, positionId, memberIds);
    return created;
  },

  /** A leader confirms a member who accepted or volunteered. */
  async confirmRequest(req: Request) {
    const request = await unwrap(
      req.db.from("slot_requests").select("*").eq("id", uuid(req.params.id, "Request")).single(),
    ) as SlotRequest;
    const reason = optionalText(req.body?.override_reason, "Reason") ?? request.override_reason;
    const { service_id: serviceId, position_id: positionId, member_id: memberId } = request;
    enforce(await scheduleForService(req, serviceId), serviceId, positionId, memberId, reason);
    const created = await unwrap(req.db.rpc("assign_member", {
      target_service_id: serviceId,
      target_position_id: positionId,
      target_member_id: memberId,
      reason,
      replaces_assignment_id: request.assignment_id,
      accepted_request_id: request.id,
    }));
    await notifications.assignmentChanged("confirmed", serviceId, positionId, memberId);
    return created;
  },

  async cancelRequest(req: Request) {
    await unwrap(req.db.from("slot_requests").update({ status: "cancelled" })
      .eq("id", uuid(req.params.id, "Request")).in("status", ["pending", "accepted"]));
  },

  async respond(req: Request) {
    if (typeof req.body?.accept !== "boolean") throw httpError(400, "Choose accept or decline");
    const id = uuid(req.params.id, "Request");
    const status = await unwrap(req.db.rpc("respond_to_request", {
      target_request_id: id,
      accept: req.body.accept,
    }));
    const request = await unwrap(
      req.db.from("slot_requests").select("*").eq("id", id).single(),
    ) as SlotRequest;
    await notifications.answered(
      req.body.accept ? "accepted" : "declined",
      request.service_id, request.position_id, req.user.id, status === "completed",
    );
    return { status };
  },

  async volunteer(req: Request) {
    const assignmentId = uuid(req.body?.assignment_id, "Slot");
    await unwrap(req.db.rpc("volunteer_for_slot", { target_assignment_id: assignmentId }));
    const request = await unwrap(
      req.db.from("slot_requests").select("*").eq("assignment_id", assignmentId)
        .eq("member_id", req.user.id).eq("status", "accepted").single(),
    ) as SlotRequest;
    await notifications.answered("volunteered", request.service_id, request.position_id, req.user.id);
  },
};

async function scheduleMonthEditable(req: Request, serviceId: string) {
  const service = await unwrap(
    req.db.from("services").select("*").eq("id", serviceId).single(),
  ) as Service;
  await editableMonth(req, service.month_id);
}
