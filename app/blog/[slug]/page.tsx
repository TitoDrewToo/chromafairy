import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { blogDate, getBlogPost } from "../../../lib/blog";
import BlogBlocks from "../../../components/blog-blocks";
import BlogShare from "../../../components/blog-share";
import { absoluteUrl } from "../../../lib/site";
import "../blog.css";

export const dynamic = "force-dynamic";
export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> { const { slug } = await params; const post = await getBlogPost(slug); return post ? { title: post.title, description: post.excerpt || undefined, alternates: { canonical: `/blog/${post.slug}` }, openGraph: { title: `${post.title} · Chroma Fairy`, description: post.excerpt || undefined, url: absoluteUrl(`/blog/${post.slug}`) } } : { title: "Blog entry" }; }

export default async function BlogPostPage({ params }: { params: Promise<{ slug: string }> }) { const { slug } = await params; const post = await getBlogPost(slug); if (!post) notFound(); const postUrl = absoluteUrl(`/blog/${post.slug}`); return <main className="blog-shell"><div className="blog-frame"><header className="blog-header"><Link className="blog-back chroma-text" href="/blog">← Notes</Link><Link aria-label="Chroma Fairy home" className="blog-brand" href="/"><img alt="Chroma Fairy" decoding="async" height={384} src="/fairy-logo-v2-384.webp" width={256} /></Link></header><article className="blog-post"><div className="blog-meta">{blogDate(post.published_at)}</div><h1>{post.title}</h1>{post.excerpt ? <p className="blog-post-intro">{post.excerpt}</p> : null}<BlogBlocks content={post.content} fallbackBody={post.body} /><BlogShare title={post.title} url={postUrl} /><Link className="blog-post-back chroma-text" href="/blog">← Back to notes</Link></article><footer className="blog-footer">Chroma Fairy · Fluid abstract artist · Philippines</footer></div></main>; }
