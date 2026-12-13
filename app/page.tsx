import fs from "node:fs";
import path from "node:path";
import type { Metadata } from "next";
import HomeClient from "../components/home-client";
import type { HomeShopPreviewItem } from "../components/home-shop-preview";
import { absoluteUrl } from "../lib/site";
import { getArtworkUrl } from "../lib/catalogue";
import { preload } from "react-dom";
import { createPublicClient } from "../lib/supabase/public";
import { getLandingPageContent } from "../lib/landing-page";
import { injectLandingMarkup } from "../lib/landing-page-html";

export const metadata: Metadata = {
  title: "Chroma Fairy",
  description: "Discover Samantha Ty’s fluid abstract paintings, commissions, exhibitions, and original works from the Philippines.",
  alternates: { canonical: "/" },
  openGraph: { title: "Chroma Fairy", description: "Fluid abstract paintings shaped by water, movement, and nature.", url: absoluteUrl("/"), images: [{ url: absoluteUrl("/fairy-logo-option-v2.png"), alt: "Chroma Fairy" }] },
  twitter: { card: "summary_large_image", title: "Chroma Fairy", description: "Fluid abstract paintings shaped by water, movement, and nature.", images: [absoluteUrl("/fairy-logo-option-v2.png")] },
};

// Cached for everyone (no cookies or other request data are read) and refreshed every 60 s in the background,
// or at once when the studio publishes (lib/public-cache.ts). The value must be a literal (statically analysed).
export const revalidate = 60;

function getHomeSource() {
  const source = fs.readFileSync(path.join(process.cwd(), "index.html"), "utf8");
  const styles = source.match(/<style>([\s\S]*?)<\/style>/)?.[1] ?? "";
  const body = source.match(/<body>([\s\S]*?)<script>/)?.[1] ?? "";
  const markup = body
    .replace(/\s*<canvas id="art"><\/canvas>\s*<div id="artFallback"><\/div>/, "")
    .replaceAll('src="assets/', 'src="/assets/')
    .replace('      <a href="#contact">Contact</a>', '      <a href="#contact">Contact</a>\n      <a href="/shop">Shop</a>')
    .replace('<div class="brand2">Samantha Ty</div>', '<div class="brand2">Samantha Ty</div>');

  return { styles, markup };
}

export default async function HomePage() {
  // Home-only preloads (they used to sit in the root layout and load on every page): the default ambient wave
  // and the first painting of the background.
  preload("/audio/mixkit-small-waves-harbor-rocks-1208-loop.mp3", { as: "audio", type: "audio/mpeg" });
  preload("/assets/paintings/01_IMG_8693.jpg", { as: "image", type: "image/jpeg", fetchPriority: "high" });
  const source = getHomeSource();
  const supabase = createPublicClient();
  const [content, shopPreview] = await Promise.all([getLandingPageContent({ publishedOnly: true, client: supabase }), getHomeShopPreview()]);
  return <HomeClient {...source} markup={injectLandingMarkup(source.markup, content)} shopPreview={shopPreview} />;
}

async function getHomeShopPreview(): Promise<HomeShopPreviewItem[]> {
  const supabase = createPublicClient();
  if (!supabase) return [];
  const { data: works, error: worksError } = await supabase
    .from("works")
    .select("id, title, created_at")
    .neq("status", "draft")
    .order("created_at", { ascending: false })
    .limit(5);
  if (worksError || !works?.length) return [];

  const { data: images, error: imagesError } = await supabase
    .from("work_images")
    .select("work_id, storage_path, alt, is_primary, display_order")
    .in("work_id", works.map((work) => work.id))
    .order("is_primary", { ascending: false })
    .order("display_order", { ascending: true });
  if (imagesError) return [];

  const imageByWork = new Map<string, (typeof images)[number]>();
  for (const image of images ?? []) if (!imageByWork.has(image.work_id)) imageByWork.set(image.work_id, image);
  return works.flatMap((work) => {
    const image = imageByWork.get(work.id);
    return image ? [{ title: work.title, imageUrl: getArtworkUrl(supabase, image.storage_path), alt: image.alt ?? work.title }] : [];
  });
}
