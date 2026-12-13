import "server-only";

import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "./types";

/** Cache tag on every public read; studio writes expire it (lib/public-cache.ts). */
export const PUBLIC_CONTENT_TAG = "public-content";
/** Seconds a cached public read may be served before it is refreshed in the background. */
export const PUBLIC_REVALIDATE_SECONDS = 60;

/**
 * Cookie-less anon client for PUBLIC data on cached pages (/ and /shop). It never reads the request's cookies,
 * so a signed-in studio user's session can neither change nor leak into a page that is cached for everyone:
 * it sees exactly what an anonymous visitor sees (RLS as anon). Its reads are cached for
 * PUBLIC_REVALIDATE_SECONDS under PUBLIC_CONTENT_TAG. Do not use it for anything user-specific or for writes.
 */
export function createPublicClient(): SupabaseClient<Database> | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) {
    console.warn("Supabase public client is unavailable: set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY.");
    return null;
  }
  return createSupabaseClient<Database>(url, anonKey, {
    auth: { autoRefreshToken: false, detectSessionInUrl: false, persistSession: false },
    global: {
      fetch: (input, init) => fetch(input, { ...init, next: { revalidate: PUBLIC_REVALIDATE_SECONDS, tags: [PUBLIC_CONTENT_TAG] } }),
    },
  });
}
