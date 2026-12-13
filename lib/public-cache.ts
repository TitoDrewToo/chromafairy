import "server-only";

import { revalidatePath, updateTag } from "next/cache";
import { PUBLIC_CONTENT_TAG } from "./supabase/public";

/**
 * Call from a studio Server Action after it changes anything the public pages show (works, series, images,
 * landing content, a sale that changes a work's status). Expires the cached public reads at once (updateTag:
 * the next visit waits for fresh data instead of serving stale) and the cached / and /shop pages.
 */
export function refreshPublicPages() {
  updateTag(PUBLIC_CONTENT_TAG);
  revalidatePath("/");
  revalidatePath("/shop");
}
