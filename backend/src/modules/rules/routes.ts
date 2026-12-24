import { Router } from "express";
import { requireLeader } from "../../middleware/authenticate.js";
import { handle, httpError, unwrap } from "../shared/http.js";

/** The role-combination rules leaders can change. */
export const rulesRouter = Router();
rulesRouter.use(requireLeader);
rulesRouter.get("/", handle((req) => unwrap(req.db.from("assignment_rules").select("*").order("key"))));
rulesRouter.put("/:key", handle(async (req) => {
  const action: unknown = req.body?.action;
  if (action !== "allow" && action !== "warn" && action !== "block") {
    throw httpError(400, "A rule must be allow, warn or block");
  }
  return unwrap(
    req.db.from("assignment_rules").update({ action }).eq("key", req.params.key).select("*").single(),
  );
}));
