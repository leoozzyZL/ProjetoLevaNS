import { createTabAuthStorage, type AuthStorage } from "./tabAuthStorage";
import { createClient } from "@supabase/supabase-js";

const demo = import.meta.env.MODE === "demo";
const supabaseUrl = demo ? import.meta.env.VITE_SUPABASE_URL
  : import.meta.env.VITE_LAUNCH_SUPABASE_URL?.trim();
const supabaseKey = demo
  ? import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || import.meta.env.VITE_SUPABASE_ANON_KEY
  : import.meta.env.VITE_LAUNCH_SUPABASE_PUBLISHABLE_KEY?.trim();

export const isAuthConfigured = Boolean(supabaseUrl && supabaseKey);

function browserStorage(kind: 'sessionStorage' | 'localStorage'): AuthStorage | null {
  try { return typeof window === 'undefined' ? null : window[kind]; }
  catch { return null; }
}
const tabAuth = isAuthConfigured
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
