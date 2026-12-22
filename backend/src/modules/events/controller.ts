import { createCrudController } from "../shared/crudController.js";
import { eventsService } from "./service.js";

export const eventsController = createCrudController(eventsService);
