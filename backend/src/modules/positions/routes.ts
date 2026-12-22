import { createCrudRoutes } from "../shared/crudRoutes.js";
import { positionsController } from "./controller.js";

export const positionsRouter = createCrudRoutes(positionsController);
