export type ScheduleRow = {
  id: string;
  service_id: string;
  month_id: string;
  date: string;
  service_name: string;
  session: string | null;
  practice_at: string | null;
  position_name: string;
  position_order: number;
  role_tag: string | null;
  ministry_name: string;
  ministry_order: number;
  member_id: string;
  member_name: string;
  status: string;
};

function label(row: ScheduleRow, count: number) {
  if (row.role_tag === "message") return "Message";
  return row.position_name === "Back-up" && count > 1 ? "Back-ups" : row.position_name;
}

/** Splits rows into groups, keeping the order in which each key first appears. */
function groupBy(rows: ScheduleRow[], key: keyof ScheduleRow): ScheduleRow[][] {
  const groups = new Map<unknown, ScheduleRow[]>();
  for (const row of rows) groups.set(row[key], [...(groups.get(row[key]) ?? []), row]);
  return [...groups.values()];
}

/** The text pasted into the group chat: one block per service, filled positions only. */
export function formatSummary(rows: ScheduleRow[], timeZone: string): string {
  const filled = rows
    .filter(({ status }) => status === "assigned" || status === "confirmed")
    .sort((a, b) =>
      a.date.localeCompare(b.date) ||
      (a.session ?? "").localeCompare(b.session ?? "") ||
      a.service_id.localeCompare(b.service_id) ||
      a.ministry_order - b.ministry_order || a.ministry_name.localeCompare(b.ministry_name) ||
      a.position_order - b.position_order || a.position_name.localeCompare(b.position_name) ||
      a.member_name.localeCompare(b.member_name));
  const day = new Intl.DateTimeFormat("en-US", {
    weekday: "short", month: "long", day: "numeric", year: "numeric", timeZone: "UTC",
  });
  const moment = new Intl.DateTimeFormat("en-US", {
    weekday: "short", month: "long", day: "numeric", hour: "numeric", minute: "2-digit", timeZone,
  });

  return groupBy(filled, "service_id").map((service) => {
    const [first] = service;
    const heading = [
      `${first.service_name}${first.session ? ` (${first.session})` : ""} ${day.format(new Date(`${first.date}T00:00:00Z`))}`,
      ...(first.practice_at ? [`Practice: ${moment.format(new Date(first.practice_at))}`] : []),
    ].join("\n");
    const ministries = groupBy(service, "ministry_name").map((ministry) =>
      groupBy(ministry, "position_name")
        .map((people) => `${label(people[0], people.length)}: ${people.map((row) => row.member_name).join(", ")}`)
        .join("\n"));
    return [heading, ...ministries].join("\n\n");
  }).join("\n\n\n");
}
