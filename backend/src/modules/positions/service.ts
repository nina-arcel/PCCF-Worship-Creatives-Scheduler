import { createCrudService } from "../shared/crudService.js";

const crudService = createCrudService("positions");

export const positionsService = {
  ...crudService,
  async list(req: Parameters<typeof crudService.list>[0]) {
    const { data, error } = await req.db
      .from("positions")
      .select("id, name, ministry_id, ministries(id, name)")
      .order("name");
    if (error) throw error;
    return data;
  },
};
