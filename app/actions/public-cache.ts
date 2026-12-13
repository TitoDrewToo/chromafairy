"use server";

import { createClient } from "../../lib/supabase/server";
import { refreshPublicPages } from "../../lib/public-cache";

/**
 * The studio catalogue edits works, series and images from the browser (components/admin-catalogue.tsx,
 * admin-work-form.tsx); after a successful save it calls this so the cached / and /shop pages show the change
 * at once instead of after the 60 s refresh. Admins only.
 */
export async function refreshPublicCatalogue(): Promise<{ ok: boolean; error?: string }> {
  const supabase = await createClient();
  if (!supabase) return { ok: false, error: "Supabase is not configured." };
  const { data: isAdmin } = await supabase.rpc("is_admin");
  if (!isAdmin) return { ok: false, error: "Not authorized." };
  refreshPublicPages();
  return { ok: true };
}
