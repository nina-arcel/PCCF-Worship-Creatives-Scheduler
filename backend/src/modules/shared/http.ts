import type { NextFunction, Request, Response } from "express";

/** An error whose message is safe to show to the person using the app. */
export function httpError(status: number, message: string) {
  return Object.assign(new Error(message), { status, publicMessage: message });
}

export function handle(action: (req: Request) => Promise<unknown>, status = 200) {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const result = await action(req);
      if (result === undefined) res.status(204).end();
      else res.status(status).json(result);
    } catch (error) {
      next(error);
    }
  };
}

type Result<T> = { data: T; error: unknown };

/** Returns the data of a Supabase call, or throws its error. */
export async function unwrap<T>(query: PromiseLike<Result<T>>): Promise<NonNullable<T>> {
  const { data, error } = await query;
  if (error) throw error;
  return data as NonNullable<T>;
}

const PAGE = 1000;

/** Reads every row of an ordered query; Supabase returns at most 1000 at a time. */
export async function fetchAll<T>(
  page: (from: number, to: number) => PromiseLike<Result<unknown>>,
): Promise<T[]> {
  const rows: T[] = [];
  for (;;) {
    const batch = await unwrap(page(rows.length, rows.length + PAGE - 1)) as T[];
    rows.push(...batch);
    if (batch.length < PAGE) return rows;
  }
}

export function uuid(value: unknown, name: string): string {
  if (typeof value !== "string" || !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value)) {
    throw httpError(400, `${name} is not valid`);
  }
  return value;
}

export function text(value: unknown, name: string, max = 120): string {
  if (typeof value !== "string" || !value.trim() || value.trim().length > max) {
    throw httpError(400, `${name} is required and must be ${max} characters or fewer`);
  }
  return value.trim();
}

export function optionalText(value: unknown, name: string, max = 500): string | null {
  if (value === undefined || value === null || value === "") return null;
  if (typeof value !== "string" || value.length > max) {
    throw httpError(400, `${name} must be ${max} characters or fewer`);
  }
  return value.trim() || null;
}

/** A calendar date (YYYY-MM-DD) with no time zone. */
export function isoDate(value: unknown, name: string): string {
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const parsed = new Date(`${value}T00:00:00Z`);
    if (!Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(value)) return value;
  }
  throw httpError(400, `${name} must be a valid date`);
}

/** A moment in time with an explicit offset, or null. */
export function timestamp(value: unknown, name: string): string | null {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value !== "string" || !/(Z|[+-]\d{2}:\d{2})$/.test(value) || Number.isNaN(Date.parse(value))) {
    throw httpError(400, `${name} must be a valid date and time`);
  }
  return new Date(value).toISOString();
}

export function addDays(date: string, days: number): string {
  const result = new Date(`${date}T00:00:00Z`);
  result.setUTCDate(result.getUTCDate() + days);
  return result.toISOString().slice(0, 10);
}
