import { Router } from "express";
import { handle, httpError, text, unwrap, uuid } from "../shared/http.js";

/** The signed-in person's own account, including the one-time setup after an invitation. */
export const accountRouter = Router();
accountRouter.get("/", (req, res) => res.json(req.user));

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
