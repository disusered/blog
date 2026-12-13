import { getCollection } from "astro:content";

/** Published posts only; a draft stays in the repository without a page or feed entry. */
export const getPosts = () =>
  getCollection("blog", ({ data }) => data.draft !== true);

/**
 * One URL path segment per tag: "AI/ML" is /tags/ai-ml/ and "C#" is
 * /tags/csharp/. A slash would need two segments and "#" or "?" would end the
 * path, so they cannot appear in a tag's URL as written.
 */
export const tagSlug = (tag: string) =>
  tag
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replaceAll("#", "sharp")
    .replaceAll("+", "plus")
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-|-$/g, "");

/** Every tag used by a published post, once per slug, in first-use order. */
export const getTags = async () => {
  const tags = new Map<string, string>();
  for (const post of await getPosts())
    for (const tag of post.data.tags ?? [])
      if (!tags.has(tagSlug(tag))) tags.set(tagSlug(tag), tag);
  return [...tags].map(([slug, name]) => ({ slug, name }));
};
