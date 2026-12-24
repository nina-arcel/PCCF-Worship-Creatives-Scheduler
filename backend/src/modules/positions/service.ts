import type { Request } from "express";
import { httpError, text, unwrap, uuid } from "../shared/http.js";

const selection = "id, name, ministry_id, role_tag, sort_order, ministries(id, name)";

export const positionsService = {
  list: (req: Request) => unwrap(req.db.from("positions").select(selection).order("sort_order").order("name")),

  ministries: (req: Request) =>
    unwrap(req.db.from("ministries").select("*").order("sort_order").order("name")),

  create: async (req: Request) => unwrap(req.db.from("positions").insert({
    name: text(req.body?.name, "Name"),
    ministry_id: uuid(req.body.ministry_id, "Ministry"),
  }).select("*").single()),

  update: async (req: Request) => unwrap(
    req.db.from("positions").update({ name: text(req.body?.name, "Name") })
      .eq("id", uuid(req.params.id, "Position")).select("*").single(),
  ),

  async remove(req: Request) {
    const id = uuid(req.params.id, "Position");
    const position = await unwrap(req.db.from("positions").select("*").eq("id", id).single());
    if (position.role_tag) {
      throw httpError(409, "The assignment rules use this position, so it can be renamed but not deleted");
    }
    await unwrap(req.db.from("positions").delete().eq("id", id));
  },
};
