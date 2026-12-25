import { Router } from "express";
import { requireLeader } from "../../middleware/authenticate.js";
import { membersController } from "./controller.js";

export const membersRouter = Router();
membersRouter.get("/", requireLeader, membersController.list);
membersRouter.get("/:id", requireLeader, membersController.read);
membersRouter.post("/", requireLeader, membersController.create);
membersRouter.put("/:id", requireLeader, membersController.update);
membersRouter.delete("/:id", requireLeader, membersController.remove);
membersRouter.post("/:id/resend-invite", requireLeader, membersController.resendInvite);
