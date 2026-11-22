import { unified } from "@astrojs/markdown-remark";
import { toString } from "hast-util-to-string";
import { canonical, sha256 } from "./publication-hash.ts";
import { remarkEmbeds } from "./embeds.ts";
export { sha256 } from "./publication-hash.ts";

const VIDEO_BYTES_MAX = 512 * 1024 * 1024;
const VIDEO_RESOLUTION_MAX = 7680;
const VIDEO_DURATION_MS_MAX = 125 * 60 * 1000;

export type Destination = "website" | "atproto" | "bluesky" | "x";
export interface PublicationProfile {
  id: string;
  name: string;
  url: string;
  did?: string;
  xUserId?: string;
  xHandle?: string;
}
export interface PublicReplyRef {
  uri: string;
  cid: string;
}
export interface PublicXReplyRef {
  parentTweetId: string;
  parentUri: string;
}
export interface PublicVideo {
  path: string;
  sha256: string;
  bytes: number;
  mime: "video/mp4";
  width: number;
  height: number;
  durationMs: number;
  alt?: string;
  blueskyPostUrl?: string;
}
export interface PublicPost {
  schemaVersion: "polychrome.public-post.v2";
  publication: PublicationProfile;
  media: "note" | "link-post" | "long-form";
  slug: string;
  title: string;
  description: string;
  pubDate: string;
  tags: string[];
  body: string;
  assets: { path: string; sha256: string; hex: string }[];
  video?: PublicVideo;
  externalUrl?: string;
  blueskyText?: string;
  xText?: string;
  xLinkPlacement?: "reply";
  xReplyUrl?: string;
  feedPresentation?: "native" | "announcement";
  reply?: {
    root: PublicReplyRef;
    parent: PublicReplyRef;
  };
  xReply?: PublicXReplyRef;
  cover?: { name: string; alt: string };
  destinations: Destination[];
}
export interface PublicationEnvelope {
  schemaVersion: "polychrome.publication-envelope.v2";
  channel: "publication";
  edition: { id: string; revision: string };
  preparedAt: string;
  payload: PublicPost;
  payloadSha256: string;
  envelopeSha256: string;
}
export interface PublicationSnapshot {
  schemaVersion: "polychrome.publication-snapshot.v1";
  publication: string;
  envelopes: PublicationEnvelope[];
}
export function publicUrl(value: string, allowHttp = false): URL {
  const url = new URL(value);
  if (
    !(url.protocol === "https:" || (allowHttp && url.protocol === "http:")) ||
    url.username ||
    url.password ||
    /^(localhost|127\.|0\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|\[)/i.test(
      url.hostname,
    )
  )
    throw new Error("A public HTTPS URL is required.");
  return url;
}

function validVideo(value: unknown, slug: string): value is PublicVideo {
  if (!value || typeof value !== "object") return false;
  const v = value as Record<string, unknown>;
  const prefix = `assets/${slug}/`;
  return (
    typeof v.path === "string" &&
    v.path.startsWith(prefix) &&
    /^[a-zA-Z0-9_-]+\.mp4$/.test(v.path.slice(prefix.length)) &&
    typeof v.sha256 === "string" &&
    /^[a-f0-9]{64}$/.test(v.sha256) &&
    Number.isSafeInteger(v.bytes) &&
    (v.bytes as number) > 0 &&
    (v.bytes as number) <= VIDEO_BYTES_MAX &&
    v.mime === "video/mp4" &&
    Number.isSafeInteger(v.width) &&
    (v.width as number) > 0 &&
    (v.width as number) <= VIDEO_RESOLUTION_MAX &&
    Number.isSafeInteger(v.height) &&
    (v.height as number) > 0 &&
    (v.height as number) <= VIDEO_RESOLUTION_MAX &&
    Number.isSafeInteger(v.durationMs) &&
    (v.durationMs as number) > 0 &&
    (v.durationMs as number) <= VIDEO_DURATION_MS_MAX &&
    (v.alt === undefined ||
      (typeof v.alt === "string" && !privateReference(v.alt))) &&
    (v.blueskyPostUrl === undefined ||
      (typeof v.blueskyPostUrl === "string" &&
        /^https:\/\/bsky\.app\/profile\/did:[a-z0-9:._%-]+\/post\/[A-Za-z0-9._~-]+$/.test(
          v.blueskyPostUrl,
        )))
  );
}

export function validateEnvelope(envelope: PublicationEnvelope): void {
  const { envelopeSha256, ...core } = envelope;
  const post = envelope.payload;
  if (
    envelope.schemaVersion !== "polychrome.publication-envelope.v2" ||
    envelope.channel !== "publication" ||
    post?.schemaVersion !== "polychrome.public-post.v2" ||
    sha256(canonical(core)) !== envelopeSha256 ||
    sha256(canonical(post)) !== envelope.payloadSha256 ||
    !/^red:[\w-]+$/.test(envelope.edition.id) ||
    !/^sha256:[a-f0-9]{64}$/.test(envelope.edition.revision) ||
    !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(post.slug) ||
    !/^[a-zA-Z0-9_-]+$/.test(post.publication.id) ||
    (post.publication.did !== undefined &&
      !/^did:(plc|web):[a-zA-Z0-9._:%-]+$/.test(post.publication.did)) ||
    (post.destinations.some(
      (target) => target === "atproto" || target === "bluesky",
    ) &&
      !post.publication.did) ||
    (post.publication.xUserId !== undefined &&
      !/^[0-9]+$/.test(post.publication.xUserId)) ||
    (post.publication.xHandle !== undefined &&
      !/^[A-Za-z0-9_]{1,15}$/.test(post.publication.xHandle)) ||
    (post.destinations.includes("x") && !post.publication.xUserId) ||
    Number.isNaN(Date.parse(envelope.preparedAt)) ||
    (post.feedPresentation !== undefined &&
      !["native", "announcement"].includes(post.feedPresentation)) ||
    (post.xLinkPlacement !== undefined && post.xLinkPlacement !== "reply") ||
    (post.cover !== undefined &&
      (typeof post.cover.alt !== "string" ||
        !/^[a-zA-Z0-9_-]+\.(png|jpg|jpeg|gif|webp)$/.test(post.cover.name))) ||
    (post.video !== undefined && !validVideo(post.video, post.slug)) ||
    (post.video !== undefined &&
      post.destinations.includes("website") &&
      !post.video.blueskyPostUrl &&
      (!post.destinations.includes("bluesky") || !post.publication.did)) ||
    (post.reply !== undefined &&
      (!validReplyRef(post.reply?.root) ||
        !validReplyRef(post.reply?.parent))) ||
    (post.xReply !== undefined && !validXReplyRef(post.xReply)) ||
    !post.destinations.length ||
    (post.destinations.includes("atproto") &&
      !post.destinations.includes("website")) ||
    post.destinations.some(
      (target) => !["website", "atproto", "bluesky", "x"].includes(target),
    )
  )
    throw new Error("Invalid approved publication envelope.");
  const url = publicUrl(post.publication.url);
  if (url.origin !== post.publication.url)
    throw new Error(
      "The publication URL must be an HTTPS origin without a trailing slash.",
    );
  if (post.externalUrl) publicUrl(post.externalUrl, true);
  if (post.xReplyUrl) publicUrl(post.xReplyUrl, true);
  if (typeof post.body !== "string" || privateReference(post.body, true))
    throw new Error("Private references are not public content.");
  for (const value of [
    post.title,
    post.description,
    post.publication.name,
    post.publication.xHandle ?? "",
    post.blueskyText ?? "",
    post.xText ?? "",
    post.xReplyUrl ?? "",
    post.cover?.alt ?? "",
    post.video?.alt ?? "",
    ...post.tags,
  ]) {
    if (typeof value !== "string" || privateReference(value))
      throw new Error("Private references are not public content.");
  }
}

function validXReplyRef(value: unknown): value is PublicXReplyRef {
  if (!value || typeof value !== "object") return false;
  const { parentTweetId, parentUri } = value as Record<string, unknown>;
  return (
    typeof parentTweetId === "string" &&
    /^[0-9]+$/.test(parentTweetId) &&
    typeof parentUri === "string" &&
    /^https:\/\/x\.com\/(?:[A-Za-z0-9_]{1,15}|i)\/status\/[0-9]+$/.test(
      parentUri,
    ) &&
    !privateReference(parentUri)
  );
}

function validReplyRef(value: unknown): value is PublicReplyRef {
  if (!value || typeof value !== "object") return false;
  const { uri, cid } = value as Record<string, unknown>;
  return (
    typeof uri === "string" &&
    /^at:\/\/did:(?:plc:[a-z2-7]{24}|web:[a-zA-Z0-9._:%-]+)\/app\.bsky\.feed\.post\/[234567abcdefghij][234567abcdefghijklmnopqrstuvwxyz]{12}$/.test(
      uri,
    ) &&
    typeof cid === "string" &&
    /^[a-zA-Z0-9+=]{8,256}$/.test(cid) &&
    !privateReference(uri) &&
    !privateReference(cid)
  );
}

export function privateReference(text: string, markdown = false): boolean {
  const prose = markdown
    ? text
        .replace(
          /^ {0,3}((`|~)\2{2,})[^\n]*\n[\s\S]*?(?:^ {0,3}\1\2*[ \t]*$|(?![\s\S]))/gm,
          " ",
        )
        .replace(/(?<!`)(`+)(?!`)(?:(?!\n[ \t]*\n)[\s\S])*?(?<!`)\1(?!`)/g, " ")
    : text;
  return (
    /polychrome:\/\/|file:\/\/|\/home\//i.test(text) ||
    /localhost|127\.0\.0\.1/i.test(prose)
  );
}

function encodeTid(value: bigint): string {
  let key = "";
  const alphabet = "234567abcdefghijklmnopqrstuvwxyz";
  for (let index = 0; index < 13; index++) {
    key = alphabet[Number(value & 31n)] + key;
    value >>= 5n;
  }
  return key;
}
const stableTid = (value: string) =>
  encodeTid(BigInt(`0x${sha256(value).slice(0, 16)}`) & ((1n << 63n) - 1n));
export const publicationKey = (profile: PublicationProfile) =>
  stableTid(`publication:${profile.id}`);
export const documentKey = (envelope: PublicationEnvelope) =>
  stableTid(
    `document:${envelope.payload.publication.id}:${envelope.edition.id}`,
  );
export const documentUri = (envelope: PublicationEnvelope) =>
  `at://${envelope.payload.publication.did}/site.standard.document/${documentKey(envelope)}`;
export const canonicalUrl = (envelope: PublicationEnvelope) =>
  `${envelope.payload.publication.url}/blog/${envelope.payload.slug}/`;
export function blueskyKey(envelope: PublicationEnvelope): string {
  const digest = sha256(
    `bluesky:${envelope.payload.publication.id}:${envelope.edition.id}:${envelope.edition.revision}`,
  );
  const micros =
    BigInt(Date.parse(envelope.preparedAt)) * 1000n +
    BigInt(parseInt(digest.slice(0, 5), 16) % 1000);
  return encodeTid(
    (micros << 10n) | BigInt(parseInt(digest.slice(5, 8), 16) % 1024),
  );
}

export async function renderWriting(body: string, site: string) {
  let text = "";
  const renderer = await unified({
    smartypants: false,
    remarkPlugins: [remarkEmbeds({ site })],
    rehypePlugins: [
      () => (tree) => {
        text = tree.children
          .map((node) => toString(node))
          .join("\n")
          .trim();
      },
    ],
  }).createRenderer({ syntaxHighlight: false });
  const { code } = await renderer.render(body);
  return { html: code, text };
}
