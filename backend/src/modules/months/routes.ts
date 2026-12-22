import { Router } from "express";
import { requireCoordinator, requireLeader } from "../../middleware/authenticate.js";
import { createCrudRoutes } from "../shared/crudRoutes.js";
import { changeStage, monthsController } from "./controller.js";

export const monthsRouter = Router();
monthsRouter.use(createCrudRoutes(monthsController));
monthsRouter.patch("/:id/stage", requireLeader, (req, res, next) => {
  if (req.body.stage === "published") {
    requireCoordinator(req, res, () => changeStage(req, res, next));
    return;
  }
  void changeStage(req, res, next);
});
