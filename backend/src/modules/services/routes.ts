import { createCrudRoutes } from "../shared/crudRoutes.js";
import { servicesController } from "./controller.js";

export const servicesRouter = createCrudRoutes(servicesController);
