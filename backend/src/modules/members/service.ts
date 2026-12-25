import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Request } from "express";
import { notifications } from "../notifications/service.js";
import { unwrap, uuid } from "../shared/http.js";

type AccessRole = "member" | "leader";
type GroupLabel = "youth_band" | "jam";
type MemberPositionInput = { position_id: string };

type MembersDependencies = {
  createAdminClient: (url: string, key: string) => SupabaseClient;
  createPublicClient: (url: string, key: string) => SupabaseClient;
  appUrl: () => string | undefined;
};

const memberSelection =
  "id, full_name, email, access_role, group_label, has_signed_in, member_positions(position_id, positions(id, name, ministries(id, name)))";

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function memberError(message: string, status: number, cause?: unknown) {
  return Object.assign(new Error(message, { cause }), { status, publicMessage: message });
}

function validateRole(value: unknown): AccessRole {
  if (value !== "member" && value !== "leader") {
    throw memberError("Access role must be member or leader", 400);
  }
  return value;
}

function validateGroupLabel(value: unknown): GroupLabel | null {
  if (value === undefined || value === null || value === "") return null;
  if (value !== "youth_band" && value !== "jam") {
    throw memberError("Group label must be Youth Band, JAM, or none", 400);
  }
  return value;
}

function validateProfileFields(body: Record<string, unknown>) {
  if (typeof body.full_name !== "string" || !body.full_name.trim() || body.full_name.trim().length > 120) {
    throw memberError("Full name is required and must be 120 characters or fewer", 400);
  }
  return {
    full_name: body.full_name.trim(),
    access_role: validateRole(body.access_role),
    group_label: validateGroupLabel(body.group_label),
  };
}

function validatePositionInputs(value: unknown): MemberPositionInput[] {
  if (!Array.isArray(value)) {
    throw memberError("Positions must be a list", 400);
  }
  const seen = new Set<string>();
  return value.map((item) => {
    if (!isRecord(item) || typeof item.position_id !== "string" ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(item.position_id)) {
      throw memberError("Each position must have a valid position ID", 400);
    }
    if (seen.has(item.position_id)) {
      throw memberError("A position can only be selected once", 400);
    }
    seen.add(item.position_id);
    return { position_id: item.position_id };
  });
}

async function validatePositionIds(req: Request, positions: MemberPositionInput[]) {
  if (positions.length === 0) return;
  const { data, error } = await req.db
    .from("positions")
    .select("id")
    .in("id", positions.map(({ position_id }) => position_id));
  if (error) throw error;
  if (!data || data.length !== positions.length) {
    throw memberError("One or more selected positions do not exist", 400);
  }
}

function getRequiredSetting(name: string) {
  const value = process.env[name];
  if (!value) throw memberError(`${name} is not configured`, 503);
  return value;
}

function getRedirectUrl(appUrl: () => string | undefined, page: string) {
  const configuredUrl = appUrl();
  if (!configuredUrl) throw memberError("APP_URL is not configured", 503);
  let url: URL;
  try {
    url = new URL(configuredUrl);
  } catch {
    throw memberError("APP_URL must be a valid application URL", 503);
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw memberError("APP_URL must use HTTP or HTTPS", 503);
  }
  return new URL(page, url).toString();
}

function isDuplicateAuthError(error: { message?: string; code?: string }) {
  const detail = `${error.message ?? ""} ${error.code ?? ""}`.toLowerCase();
  return detail.includes("already registered") ||
    detail.includes("already exists") ||
    detail.includes("email_exists");
}

/** Says why Supabase refused to send an invitation, where a leader can act on it. */
function invitationError(error: { status?: number; code?: string }) {
  if (error.code === "over_email_send_rate_limit") {
    return memberError("The limit for invitation emails has been reached, so this one was not sent. Try again in an hour", 429, error);
  }
  if (error.status === 429) {
    return memberError("Too many requests at once, so the invitation was not sent. Wait a few minutes and try again", 429, error);
  }
  if (error.code === "email_address_not_authorized") {
    return memberError("Supabase can't email this address until custom SMTP is set up in its Authentication settings", 409, error);
  }
  if (error.code === "email_address_invalid") {
    return memberError("This email address can't receive invitations. Check the spelling", 400, error);
  }
  // Not the person's own sign-in, so it must not look like a permission problem.
  return memberError(`The invitation could not be sent${error.code ? ` (${error.code})` : ""}. Try again later`, 502, error);
}

/**
 * Removes a sign-in account that has no profile, which is left behind when a row
 * is deleted from the profiles table directly. It can't use the app, but Supabase
 * refuses to invite its email again. Returns whether one was removed.
 */
async function removeLeftoverAccount(req: Request, admin: SupabaseClient, email: string) {
  const perPage = 1000;
  for (let page = 1; ; page += 1) {
    const { data: { users }, error } = await admin.auth.admin.listUsers({ page, perPage });
    if (error) throw error;
    const account = users.find((user) => user.email?.toLowerCase() === email);
    if (account) {
      const { data: profile, error: profileError } = await req.db
        .from("profiles").select("id").eq("id", account.id).maybeSingle();
      if (profileError) throw profileError;
      if (profile) return false;
      const { error: deleteError } = await admin.auth.admin.deleteUser(account.id);
      if (deleteError) throw deleteError;
      return true;
    }
    if (users.length < perPage) return false;
  }
}

async function updateMemberDetails(
  req: Request,
  memberId: string,
  fields: ReturnType<typeof validateProfileFields>,
  positions: MemberPositionInput[],
) {
  const { data, error } = await req.db.rpc("update_member_details", {
    target_member_id: memberId,
    member_full_name: fields.full_name,
    member_access_role: fields.access_role,
    member_group_label: fields.group_label,
    // The database function requires a level; the app no longer uses levels.
    member_positions: positions.map(({ position_id }) => ({ position_id, level: "regular" })),
  });
  if (error) throw error;
  return data;
}

export function createMembersService(dependencies: MembersDependencies) {
  return {
    async list(req: Request) {
      const { data, error } = await req.db
        .from("profiles")
        .select(memberSelection)
        // A deleted member stays only as a name in past schedules, without an email.
        .not("email", "is", null)
        .order("full_name", { ascending: true });
      if (error) throw error;
      return data;
    },

    async read(req: Request) {
      const { data, error } = await req.db
        .from("profiles")
        .select(memberSelection)
        .eq("id", req.params.id)
        .single();
      if (error) throw error;
      return data;
    },

    async create(req: Request) {
      const body: unknown = req.body;
      if (!isRecord(body)) throw memberError("A member invitation is required", 400);
      const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
      if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        throw memberError("Enter a valid email address", 400);
      }
      const fields = validateProfileFields(body);
      const positions = validatePositionInputs(body.positions ?? []);
      await validatePositionIds(req, positions);

      const { data: existingProfile, error: lookupError } = await req.db
        .from("profiles")
        .select("id, has_signed_in")
        .eq("email", email)
        .maybeSingle();
      if (lookupError) throw lookupError;
      if (existingProfile) {
        if (!existingProfile.has_signed_in) {
          let profile: unknown;
          try {
            profile = await updateMemberDetails(req, existingProfile.id, fields, positions);
          } catch (error) {
            throw memberError(
              "The invitation was already sent, but saving member details failed. Try again to finish setup.",
              502,
              error,
            );
          }
          return { profile, invitation_sent: false };
        }
        throw memberError("An account with this email already exists", 409);
      }

      const admin = dependencies.createAdminClient(
        getRequiredSetting("SUPABASE_URL"),
        getRequiredSetting("SUPABASE_SERVICE_ROLE_KEY"),
      );
      const redirectTo = getRedirectUrl(dependencies.appUrl, "/set-password");
      const sendInvite = () => admin.auth.admin.inviteUserByEmail(email, {
        data: { full_name: fields.full_name },
        redirectTo,
      });
      let { data: invited, error: inviteError } = await sendInvite();
      if (inviteError && isDuplicateAuthError(inviteError) && await removeLeftoverAccount(req, admin, email)) {
        ({ data: invited, error: inviteError } = await sendInvite());
      }
      if (inviteError) {
        if (isDuplicateAuthError(inviteError)) {
          throw memberError("An account with this email already exists", 409);
        }
        throw invitationError(inviteError);
      }
      if (!invited.user) throw new Error("The invitation did not create a user");

      try {
        const profile = await updateMemberDetails(req, invited.user.id, fields, positions);
        return { profile, invitation_sent: true };
      } catch (error) {
        throw memberError(
          "The invitation email was sent, but saving member details failed. Submit this email again to finish setup without sending another invite.",
          502,
          error,
        );
      }
    },

    async update(req: Request) {
      const body: unknown = req.body;
      if (!isRecord(body)) throw memberError("Member details are required", 400);
      const fields = validateProfileFields(body);
      const positions = validatePositionInputs(body.positions);
      await validatePositionIds(req, positions);

      return updateMemberDetails(req, req.params.id, fields, positions);
    },

    async remove(req: Request) {
      const id = uuid(req.params.id, "Member");
      const services = await unwrap(req.db.rpc("delete_member", { target_member_id: id })) as string[];
      services.forEach((serviceId) => notifications.droppedOut(serviceId, id, req.user.id));
      return { replacements_needed: services.length };
    },

    async resendInvite(req: Request) {
      const { data: member, error: lookupError } = await req.db
        .from("profiles")
        .select("email, has_signed_in")
        .eq("id", req.params.id)
        .single();
      if (lookupError) throw lookupError;
      if (member.has_signed_in) {
        throw memberError("This member has already signed in; an invite cannot be resent", 409);
      }

      const client = dependencies.createPublicClient(
        getRequiredSetting("SUPABASE_URL"),
        getRequiredSetting("SUPABASE_ANON_KEY"),
      );
      const { error } = await client.auth.resend({
        type: "signup",
        email: member.email,
        options: { emailRedirectTo: getRedirectUrl(dependencies.appUrl, "/set-password") },
      });
      if (error) throw invitationError(error);
      return { message: "Invitation email resent" };
    },
  };
}

export const membersService = createMembersService({
  createAdminClient: createClient,
  createPublicClient: createClient,
  appUrl: () => process.env.APP_URL,
});
