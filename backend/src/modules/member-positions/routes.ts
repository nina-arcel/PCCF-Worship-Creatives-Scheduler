import { createCrudRoutes } from "../shared/crudRoutes.js";
import { memberPositionsController } from "./controller.js";

export const memberPositionsRouter = createCrudRoutes(memberPositionsController, {
  itemPath: "/:memberId/:positionId",
});
