import { createClient } from "@supabase/supabase-js";
import type { Request } from "express";
import { createCrudService } from "../shared/crudService.js";

const profilesService = createCrudService("profiles");

function memberError(message: string, status: number) {
  return Object.assign(new Error(message), { status });
}

export const membersService = {
  ...profilesService,
  async create(req: Request) {
    const { email, full_name, access_role = "member", is_coordinator = false, group_label = null } = req.body ?? {};
    if (typeof email !== "string" || typeof full_name !== "string") {
      throw memberError("A valid email and full name are required", 400);
    }
    if (!["member", "leader"].includes(access_role)) {
      throw memberError("Invalid access role", 400);
    }
    if (typeof is_coordinator !== "boolean" || (is_coordinator && access_role !== "leader")) {
      throw memberError("Only a leader can be a coordinator", 400);
    }
    if (group_label !== null && !["youth_band", "jam"].includes(group_label)) {
      throw memberError("Invalid group label", 400);
    }

    const url = process.env.SUPABASE_URL;
    const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !serviceRoleKey) {
      throw memberError("Member invitations are not configured", 503);
    }
    const admin = createClient(url, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    if (is_coordinator) {
      const { data, error } = await admin.from("profiles").select("id").eq("is_coordinator", true).maybeSingle();
      if (error) throw error;
      if (data) {
        throw memberError("A month coordinator is already assigned", 409);
      }
    }

    const { data: invited, error: inviteError } = await admin.auth.admin.inviteUserByEmail(email, {
      data: { full_name },
    });
    if (inviteError) throw inviteError;
    if (!invited.user) throw new Error("The invitation did not create a user");

    const { data, error } = await admin
      .from("profiles")
      .update({ full_name, access_role, is_coordinator, group_label })
      .eq("id", invited.user.id)
      .select("*")
      .single();
    if (error) throw error;
    return data;
  },
};
