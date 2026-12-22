import { createCrudController } from "../shared/crudController.js";
import { memberPositionsService } from "./service.js";

export const memberPositionsController = createCrudController(memberPositionsService);
