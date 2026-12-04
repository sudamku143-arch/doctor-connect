import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { getEnv } from "./env.js";

let admin: SupabaseClient | null = null;

/**
 * Service-role client: bypasses RLS. Every query made with it must filter by
 * the authenticated patient explicitly. Never expose this key to an app.
 */
export function getSupabaseAdmin(): SupabaseClient {
  if (!admin) {
    const env = getEnv();
    admin = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }
  return admin;
}

/** IST calendar date/time - Render servers run in UTC. */
export function nowInIst(): { date: string; time: string; startOfDayUtc: string } {
  const now = new Date();
  const ist = new Date(now.getTime() + 330 * 60_000);
  const date = ist.toISOString().slice(0, 10);
  const time = ist.toISOString().slice(11, 19);
  const startOfDayUtc = new Date(Date.parse(`${date}T00:00:00Z`) - 330 * 60_000).toISOString();
  return { date, time, startOfDayUtc };
}
