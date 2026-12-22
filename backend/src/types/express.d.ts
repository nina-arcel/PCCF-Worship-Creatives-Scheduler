import type { SupabaseClient } from "@supabase/supabase-js";

declare global {
  namespace Express {
    interface Request {
      db: SupabaseClient;
      user: {
        id: string;
        email: string | undefined;
        full_name: string;
        access_role: "member" | "leader";
        is_coordinator: boolean;
      };
    }
  }
}

export {};
