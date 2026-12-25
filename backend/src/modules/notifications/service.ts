import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { waitUntil } from "@vercel/functions";
import type { Month } from "../months/service.js";
import type { Service } from "../services/service.js";
import { fetchAll, httpError, unwrap } from "../shared/http.js";
import { emailConfigured, explainMailError, mailProblems, sendEmail } from "./mailer.js";

type Person = { id: string; full_name: string; email: string | null; access_role: string; has_signed_in: boolean };

/**
 * Members can't read each other's email addresses, so notifications look
 * recipients up with the server-only service role.
 */
function adminClient(): SupabaseClient {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw httpError(503, "SUPABASE_SERVICE_ROLE_KEY is not configured");
  return createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });
}

const timeZone = () => process.env.APP_TIME_ZONE || "Asia/Manila";
const moment = (value: string) => new Intl.DateTimeFormat("en-US", {
  weekday: "short", month: "long", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: timeZone(),
}).format(new Date(value));
const day = (date: string) => new Intl.DateTimeFormat("en-US", {
  weekday: "long", month: "long", day: "numeric", timeZone: "UTC",
}).format(new Date(`${date}T00:00:00Z`));
const monthName = ({ year, month }: Month) => new Intl.DateTimeFormat("en-US", {
  month: "long", year: "numeric", timeZone: "UTC",
}).format(new Date(Date.UTC(year, month - 1, 1)));

const compose = (...lines: (string | null)[]) =>
  [...lines.filter((line) => line !== null), "", `Open the scheduler: ${process.env.APP_URL ?? ""}`,
    "", "PCCF Worship & Creatives Scheduler"].join("\n");

const people = (db: SupabaseClient) => unwrap(
  db.from("profiles").select("id, full_name, email, access_role, has_signed_in").order("full_name"),
) as Promise<Person[]>;
// Deleted members have no email.
const emails = (list: Person[]) => list.flatMap(({ email }) => email ?? []);
// People who have not accepted their invitation can't sign in to act on these.
const active = (list: Person[]) => list.filter((person) => person.has_signed_in);

async function slot(db: SupabaseClient, serviceId: string, positionId?: string) {
  const service = await unwrap(db.from("services").select("*").eq("id", serviceId).single()) as Service;
  const month = await unwrap(db.from("months").select("*").eq("id", service.month_id).single()) as Month;
  const position = positionId
    ? await unwrap(db.from("positions").select("id, name").eq("id", positionId).single())
    : null;
  return {
    month,
    position: position?.name ?? "",
    when: `${service.name}${service.session ? ` (${service.session})` : ""}, ${day(service.date)}`,
    practice: service.practice_at ? `Practice: ${moment(service.practice_at)}` : null,
  };
}

/**
 * Sends a notification for something that has already been saved. It runs after
 * the response, so nobody waits for the mail server, and a mail problem is
 * logged and never undoes or fails the change itself.
 */
function notify(send: (db: SupabaseClient) => Promise<void>) {
  if (!emailConfigured()) return;
  const sending = (async () => {
    try {
      await send(adminClient());
    } catch (error) {
      console.error("Notification email failed", error);
    }
  })();
  // Keeps the serverless function alive until the email is sent.
  waitUntil(sending);
}

/** Everything that would stop notifications, and who they can't reach yet. */
async function checkSetup() {
  const problems = mailProblems();
  let pending: string[] = [];
  try {
    const db = adminClient();
    const everyone = await people(db);
    if (everyone.length === 0) throw new Error("The service role can't read profiles");
    pending = everyone.flatMap((person) => person.has_signed_in || !person.email ? [] : person.full_name || person.email);
    const { error } = await db.from("months").select("deadline_notice_sent_at").limit(1);
    if (error) problems.push("The database is missing an update. Run 20261224050000_deadline_notice.sql in Supabase");
  } catch (error) {
    console.error("Email recipients could not be read", error);
    const denied = typeof error === "object" && error !== null && "code" in error && error.code === "42501";
    problems.push(denied
      ? "The database doesn't let the server read member emails. Run 20261224060000_notification_access.sql in Supabase"
      : "Member emails can't be read. Check SUPABASE_SERVICE_ROLE_KEY");
  }
  if (!process.env.APP_URL) problems.push("APP_URL is missing, so emails have no link to the app");
  if (!process.env.CRON_SECRET) problems.push("CRON_SECRET is missing, so the daily missed-deadline email is off");
  return { problems, pending };
}

async function membersWithoutAnswers(db: SupabaseClient, month: Month) {
  const services = await unwrap(db.from("services").select("id").eq("month_id", month.id));
  if (services.length === 0) return [];
  const answers = await fetchAll<{ member_id: string }>((from, to) =>
    db.from("availability").select("member_id, service_id").in("service_id", services.map(({ id }) => id))
      .order("member_id").order("service_id").range(from, to));
  const answered = new Set(answers.map(({ member_id: id }) => id));
  return active(await people(db)).filter(({ id }) => !answered.has(id));
}

export const notifications = {
  datesPublished: (month: Month) => notify(async (db) => {
    await sendEmail({
      to: emails(active(await people(db))),
      subject: `Send your availability for ${monthName(month)}`,
      text: compose(
        `The dates for ${monthName(month)} are ready. Please send your availability${month.availability_deadline ? ` by ${moment(month.availability_deadline)}` : ""}.`,
        "Leaders can only assign you once you have answered.",
      ),
    });
  }),

  schedulePublished: (month: Month) => notify(async (db) => {
    await sendEmail({
      to: emails(active(await people(db))),
      subject: `The ${monthName(month)} schedule is published`,
      text: compose(`The ${monthName(month)} schedule is ready. Check My Schedule for your dates, roles and practice times, and confirm them.`),
    });
  }),

  /** Tells a member about a role given or taken away after publishing. */
  assignmentChanged: (change: "assigned" | "confirmed" | "removed", serviceId: string, positionId: string, memberId: string) =>
    notify(async (db) => {
      const { month, position, when, practice } = await slot(db, serviceId, positionId);
      if (month.stage !== "published") return;
      const text = {
        assigned: `You are now assigned as ${position} for ${when}. Please confirm it in My Schedule.`,
        confirmed: `A leader confirmed you as ${position} for ${when}. Thank you!`,
        removed: `You are no longer assigned as ${position} for ${when}.`,
      }[change];
      await sendEmail({
        to: emails((await people(db)).filter(({ id }) => id === memberId)),
        subject: `Schedule update: ${position}, ${when}`,
        text: compose(text, change === "removed" ? null : practice),
      });
    }),

  asked: (serviceId: string, positionId: string, memberIds: string[]) => notify(async (db) => {
    const { position, when, practice } = await slot(db, serviceId, positionId);
    await sendEmail({
      to: emails((await people(db)).filter(({ id }) => memberIds.includes(id))),
      subject: `Can you serve as ${position}? ${when}`,
      text: compose(`A leader is asking if you can serve as ${position} for ${when}.`, practice, "Please accept or decline in My Schedule."),
    });
  }),

  /** Tells leaders how a member answered a request, or that they volunteered. */
  answered: (answer: "accepted" | "declined" | "volunteered", serviceId: string, positionId: string, memberId: string, filled = false) =>
    notify(async (db) => {
      const { position, when } = await slot(db, serviceId, positionId);
      const everyone = await people(db);
      const name = everyone.find(({ id }) => id === memberId)?.full_name ?? "A member";
      await sendEmail({
        to: emails(active(everyone).filter((person) => person.access_role === "leader" && person.id !== memberId)),
        subject: `${name} ${answer}: ${position}, ${when}`,
        text: compose(
          `${name} ${answer === "volunteered" ? "volunteered to serve" : `${answer} the request to serve`} as ${position} for ${when}.`,
          answer === "declined" ? null : filled ? "The slot is now filled." : "Please confirm it in Schedule Builder.",
        ),
      });
    }),

  /** Tells leaders a member can no longer serve, or the member if a leader recorded it. */
  droppedOut: (serviceId: string, memberId: string, actorId: string) => notify(async (db) => {
    const { when } = await slot(db, serviceId);
    const [everyone, open] = await Promise.all([
      people(db),
      unwrap(db.from("assignments").select("*").eq("service_id", serviceId).eq("member_id", memberId)
        .eq("status", "needs_replacement")),
    ]);
    if (open.length === 0) return;
    const positions = await unwrap(db.from("positions").select("id, name").in("id", open.map((item) => item.position_id)));
    const roles = positions.map(({ name }) => name).join(", ");
    const name = everyone.find(({ id }) => id === memberId)?.full_name ?? "A member";
    await sendEmail({
      to: emails(active(everyone).filter((person) => person.access_role === "leader" && person.id !== actorId && person.id !== memberId)),
      subject: `Replacement needed: ${roles}, ${when}`,
      text: compose(`${name} can no longer serve as ${roles} for ${when}.`, "Please find a replacement in Schedule Builder."),
    });
    if (actorId !== memberId) {
      await sendEmail({
        to: emails(everyone.filter(({ id }) => id === memberId)),
        subject: `Schedule update: ${roles}, ${when}`,
        text: compose(`A leader marked you as not available for ${when}, so a replacement is being found for ${roles}.`),
      });
    }
  }),

  /** A leader's reminder. Unlike the others, a mail problem is reported to them. */
  async remind(month: Month) {
    if (!emailConfigured()) throw httpError(503, "Email is not set up yet");
    const missing = await membersWithoutAnswers(adminClient(), month);
    const deadline = month.availability_deadline;
    const late = deadline !== null && new Date(deadline) < new Date();
    try {
      await sendEmail({
        to: emails(missing),
        subject: `${late ? "Your availability is late" : "Reminder: send your availability"} for ${monthName(month)}`,
        text: compose(
          `We don't have your availability for ${monthName(month)} yet.${deadline ? ` ${late ? "The deadline was" : "Please answer by"} ${moment(deadline)}.` : ""}`,
          "Leaders can only assign you once you have answered.",
        ),
      });
    } catch (error) {
      console.error("Reminder email failed", error);
      throw httpError(502, explainMailError(error));
    }
    return { sent: missing.length };
  },

  status: checkSetup,

  async test(email: string) {
    if (!emailConfigured()) throw httpError(503, "Email is not set up yet");
    try {
      await sendEmail({ to: [email], subject: "Test email", text: compose("Email notifications are working.") });
    } catch (error) {
      console.error("Test email failed", error);
      throw httpError(502, explainMailError(error));
    }
  },

  /** Run daily: writes once to members who sent nothing before the deadline. */
  async deadlinesPassed() {
    if (!emailConfigured()) return { months: 0 };
    const db = adminClient();
    const due = await unwrap(
      db.from("months").select("*").eq("dates_published", true).in("stage", ["collecting", "scheduling"])
        .is("deadline_notice_sent_at", null).lte("availability_deadline", new Date().toISOString()),
    ) as Month[];
    for (const month of due) {
      await sendEmail({
        to: emails(await membersWithoutAnswers(db, month)),
        subject: `Your availability is late for ${monthName(month)}`,
        text: compose(
          `The deadline to send your availability for ${monthName(month)} has passed, and we don't have your answer.`,
          "Open My Availability to confirm you are available for all dates, or to send your own answers. Leaders can only assign you once you have answered.",
        ),
      });
      await unwrap(db.from("months").update({ deadline_notice_sent_at: new Date().toISOString() }).eq("id", month.id));
    }
    return { months: due.length };
  },
};
