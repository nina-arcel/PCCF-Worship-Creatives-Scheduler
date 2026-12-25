import { createClient } from "@supabase/supabase-js";

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

// An emailed link signs the person in through the address. Supabase clears it as
// soon as the client below starts, so what the link was for is read first.
const link = new URLSearchParams(window.location.hash.slice(1));
/** The sign-in this page was opened with, if it came from an emailed link. */
export const linkToken = link.get("access_token");
const linkPage = { recovery: "/reset-password", invite: "/set-password", signup: "/set-password" }[link.get("type") ?? ""];
// Supabase opens the home page instead when an address isn't in its Redirect URLs.
if (linkToken && linkPage && window.location.pathname === "/") {
  window.history.replaceState(null, "", linkPage + window.location.hash);
}

export const isSupabaseConfigured = Boolean(supabaseUrl && supabaseAnonKey);
export const supabase = createClient(
  supabaseUrl || "http://127.0.0.1:54321",
  supabaseAnonKey || "missing-anon-key",
);
