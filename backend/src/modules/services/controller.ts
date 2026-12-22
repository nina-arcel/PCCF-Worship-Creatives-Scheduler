import { createCrudController } from "../shared/crudController.js";
import { servicesService } from "./service.js";

export const servicesController = createCrudController(servicesService);
