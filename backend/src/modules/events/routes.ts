import { createCrudRoutes } from "../shared/crudRoutes.js";
import { eventsController } from "./controller.js";

export const eventsRouter = createCrudRoutes(eventsController);
