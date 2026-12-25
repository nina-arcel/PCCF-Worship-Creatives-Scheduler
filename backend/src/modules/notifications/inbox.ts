import type { Request } from "express";
import { hasRole } from "../../authz.js";
import { assignmentsService } from "../assignments/service.js";
import type { Month } from "../months/service.js";
import { scheduleService } from "../schedule/service.js";
import { unwrap } from "../shared/http.js";

/** Open months this member can see but has sent no availability for. */
async function unansweredMonths(req: Request) {
  const months = await unwrap(
    req.db.from("months").select("*").eq("dates_published", true).in("stage", ["collecting", "scheduling"])
      .order("year").order("month"),
  ) as Month[];
  if (months.length === 0) return [];
  const services = await unwrap(
    req.db.from("services").select("id, month_id").in("month_id", months.map(({ id }) => id)),
  );
  const answers = await unwrap(
    req.db.from("member_availability").select("service_id").in("service_id", services.map(({ id }) => id)),
  );
  const answered = new Set(answers.map((answer) => answer.service_id));
  return months.filter(({ id }) => {
    const inMonth = services.filter((service) => service.month_id === id);
    return inMonth.length > 0 && !inMonth.some((service) => answered.has(service.id));
  });
}

/**
 * What is waiting for this person. It is worked out from the schedule itself, so
 * an item disappears for everyone as soon as it has been dealt with.
 */
export async function inbox(req: Request) {
  const [mine, months, attention] = await Promise.all([
    scheduleService.mine(req),
    unansweredMonths(req),
    hasRole(req.user, "leader") ? assignmentsService.attention(req) : [],
  ]);
  return {
    months: months.map(({ id, year, month, availability_deadline }) => ({ id, year, month, availability_deadline })),
    slots: [
      ...mine.requests.filter(({ status }) => status === "pending").map((item) => ({ ...item, kind: "request" })),
      ...mine.assignments.filter(({ status }) => status === "assigned").map((item) => ({ ...item, kind: "confirm" })),
      ...attention,
    ].map((item) => ({
      id: item.id,
      kind: item.kind,
      date: item.date,
      service_name: item.service_name,
      session: item.session,
      position_name: item.position_name,
      member_name: "member_name" in item ? item.member_name : "",
    })).sort((a, b) => a.date.localeCompare(b.date)),
  };
}
