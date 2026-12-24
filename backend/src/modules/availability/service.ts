import type { Request } from "express";
import { fetchAll, httpError, unwrap, uuid } from "../shared/http.js";
import type { Service } from "../services/service.js";

function list(value: unknown, name: string): Record<string, unknown>[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 200 ||
      value.some((item) => typeof item !== "object" || item === null)) {
    throw httpError(400, `${name} must be a list`);
  }
  return value;
}

async function save(req: Request, memberId: string) {
  const answers = list(req.body?.answers, "Answers");
  if (answers.some(({ note }) => typeof note === "string" && note.length > 500)) {
    throw httpError(400, "Notes must be 500 characters or fewer");
  }
  await unwrap(req.db.rpc("save_availability", {
    target_member_id: memberId,
    target_month_id: uuid(req.body?.month_id, "Month"),
    answers,
    practice: list(req.body?.practice, "Practice days"),
    event_practice: list(req.body?.event_practice, "Event practice"),
  }));
}

const servicesOf = (req: Request, monthId: string) => unwrap(
  req.db.from("services").select("*").eq("month_id", monthId).order("date").order("session"),
) as Promise<Service[]>;

export const availabilityService = {
  /** The signed-in member's own answers. */
  async mine(req: Request) {
    const services = await servicesOf(req, uuid(req.query.month_id, "Month"));
    const [answers, practice, eventPractice] = await Promise.all([
      unwrap(req.db.from("member_availability").select("*").in("service_id", services.map(({ id }) => id))),
      unwrap(req.db.from("practice_preferences").select("*").eq("member_id", req.user.id)),
      unwrap(req.db.from("event_practice_availability").select("*").eq("member_id", req.user.id)),
    ]);
    return { services, answers, practice, event_practice: eventPractice };
  },

  saveMine: (req: Request) => save(req, req.user.id),

  /** Everyone's answers for the leaders' grid. */
  async team(req: Request) {
    const monthId = uuid(req.query.month_id, "Month");
    const services = await servicesOf(req, monthId);
    const groups = [...new Set(services.flatMap(({ event_group: group }) => group ?? []))];
    const [members, answers, practice, eventPractice] = await Promise.all([
      unwrap(req.db.from("profiles").select("id, full_name, email, group_label").order("full_name")),
      fetchAll((from, to) => req.db.from("leader_availability").select("*").eq("month_id", monthId)
        .order("member_id").order("service_id").range(from, to)),
      fetchAll((from, to) => req.db.from("practice_preferences").select("*")
        .order("member_id").order("week_start").range(from, to)),
      fetchAll((from, to) => req.db.from("event_practice_availability").select("*").in("event_group", groups)
        .order("member_id").order("event_group").range(from, to)),
    ]);
    return { members, services, answers, practice, event_practice: eventPractice };
  },

  saveForMember: async (req: Request) => save(req, uuid(req.params.memberId, "Member")),
};
