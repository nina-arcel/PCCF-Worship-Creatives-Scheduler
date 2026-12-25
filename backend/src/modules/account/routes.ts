import { Router } from "express";
import { handle, httpError, text, unwrap, uuid } from "../shared/http.js";

/** The signed-in person's own account, including the one-time setup after an invitation. */
export const accountRouter = Router();
accountRouter.get("/", handle(async (req) => {
  // Signing in must keep working before 20261224100000_my_profile.sql has been run.
  const { data } = await req.db.from("profiles").select("avatar_icon").eq("id", req.user.id).maybeSingle();
  return { ...req.user, avatar_icon: data?.avatar_icon ?? null };
}));

accountRouter.put("/", handle(async (req) => {
  const icon: unknown = req.body?.avatar_icon ?? null;
  if (icon !== null && (typeof icon !== "string" || !/^[a-z-]{1,30}$/.test(icon))) {
    throw httpError(400, "Profile icon is not valid");
  }
  await unwrap(req.db.rpc("update_my_profile", { new_name: text(req.body?.full_name, "Full name"), new_icon: icon }));
}));

accountRouter.get("/setup", handle(async (req) => {
  const [profile, held] = await Promise.all([
    unwrap(req.db.from("profiles").select("full_name, setup_completed_at").eq("id", req.user.id).single()),
    unwrap(req.db.from("member_positions").select("position_id").eq("member_id", req.user.id)),
  ]);
  return {
    pending: profile.setup_completed_at === null,
    full_name: profile.full_name,
    position_ids: held.map(({ position_id: id }) => id),
  };
}));

accountRouter.put("/setup", handle(async (req) => {
  const positions: unknown = req.body?.position_ids;
  if (!Array.isArray(positions) || positions.length > 200) throw httpError(400, "Positions must be a list");
  await unwrap(req.db.rpc("finish_my_setup", {
    new_name: text(req.body.full_name, "Full name"),
    chosen_positions: positions.map((id) => uuid(id, "Position")),
  }));
}));
