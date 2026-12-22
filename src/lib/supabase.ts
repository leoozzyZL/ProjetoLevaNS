import { createTabAuthStorage, type AuthStorage } from "./tabAuthStorage";
import { createClient } from "@supabase/supabase-js";

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseKey =
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || import.meta.env.VITE_SUPABASE_ANON_KEY;

export const isAuthConfigured = Boolean(supabaseUrl && supabaseKey);

function browserStorage(kind: 'sessionStorage' | 'localStorage'): AuthStorage | null {
  try { return typeof window === 'undefined' ? null : window[kind]; }
  catch { return null; }
}
const tabAuth = supabaseUrl
  ? createTabAuthStorage(supabaseUrl, browserStorage('sessionStorage'), browserStorage('localStorage'))
  : null;

export const supabase = isAuthConfigured
  ? createClient(supabaseUrl, supabaseKey, {
      auth: {
        ...(tabAuth ?? {}),
        autoRefreshToken: true,
        detectSessionInUrl: true,
        persistSession: true,
      },
    })
  : null;
