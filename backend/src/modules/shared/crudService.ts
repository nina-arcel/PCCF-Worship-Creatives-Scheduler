import type { Request } from "express";

export interface CrudService {
  list: (req: Request) => Promise<unknown>;
  read: (req: Request) => Promise<unknown>;
  create: (req: Request) => Promise<unknown>;
  update: (req: Request) => Promise<unknown>;
  remove: (req: Request) => Promise<void>;
}

export function createCrudService(
  table: string,
  filter?: { column: string; value: string },
  keyParams: { column: string; param: string }[] = [{ column: "id", param: "id" }],
) {
  function constrain(query: any, req: Request): any {
    let constrained = query;
    if (filter) constrained = constrained.eq(filter.column, filter.value);
    for (const key of keyParams) {
      const value = req.params[key.param];
      if (value !== undefined) constrained = constrained.eq(key.column, value);
    }
    return constrained;
  }

  return {
    async list(req: Request) {
      const { data, error } = await constrain(req.db.from(table).select("*"), req);
      if (error) throw error;
      return data;
    },
    async read(req: Request) {
      const { data, error } = await constrain(req.db.from(table).select("*"), req).single();
      if (error) throw error;
      return data;
    },
    async create(req: Request) {
      const payload = {
        ...(req.body ?? {}),
        ...(filter ? { [filter.column]: filter.value } : {}),
      };
      const query = constrain(req.db.from(table).insert(payload), req);
      const { data, error } = await query.select("*").single();
      if (error) throw error;
      return data;
    },
    async update(req: Request) {
      const query = constrain(req.db.from(table).update(req.body), req);
      const { data, error } = await query.select("*").single();
      if (error) throw error;
      return data;
    },
    async remove(req: Request) {
      const { error } = await constrain(req.db.from(table).delete(), req);
      if (error) throw error;
    },
  } satisfies CrudService;
}
