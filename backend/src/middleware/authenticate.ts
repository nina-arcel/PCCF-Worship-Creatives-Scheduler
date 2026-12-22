import type { NextFunction, Request, Response } from "express";
import { createClient } from "@supabase/supabase-js";
import { hasRole, isCoordinator } from "../authz.js";

export async function authenticate(req: Request, res: Response, next: NextFunction) {
  const token = req.header("authorization")?.replace(/^Bearer\s+/i, "");
  const url = process.env.SUPABASE_URL;
  const anonKey = process.env.SUPABASE_ANON_KEY;

  if (!token || !url || !anonKey) {
    res.status(401).json({ error: "Authentication required" });
    return;
  }

  try {
    const authClient = createClient(url, anonKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const { data: { user }, error: authError } = await authClient.auth.getUser(token);
    if (authError || !user) {
      res.status(401).json({ error: "Invalid or expired session" });
      return;
    }

    const db = createClient(url, anonKey, {
      global: { headers: { Authorization: "Bearer " + token } },
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const { data: profile, error: profileError } = await db
      .from("profiles")
      .select("full_name, access_role, is_coordinator")
      .eq("id", user.id)
      .single();

    if (profileError || !profile || !["member", "leader"].includes(profile.access_role)) {
      res.status(403).json({ error: "An active member profile is required" });
      return;
    }

    req.db = db;
    req.user = {
      id: user.id,
      email: user.email,
      full_name: profile.full_name,
      access_role: profile.access_role,
      is_coordinator: Boolean(profile.is_coordinator),
    };
    next();
  } catch (error) {
    next(error);
  }
}

export function requireLeader(req: Request, res: Response, next: NextFunction) {
  if (!hasRole(req.user, "leader")) {
    res.status(403).json({ error: "Leader access required" });
    return;
  }
  next();
}

export function requireCoordinator(req: Request, res: Response, next: NextFunction) {
  if (!isCoordinator(req.user)) {
    res.status(403).json({ error: "Coordinator access required" });
    return;
  }
  next();
}
