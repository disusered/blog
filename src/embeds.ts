import { EMBED_HOSTS } from "./consts.ts";

type Node = {
  type: string;
  value?: string;
  url?: string;
  children?: Node[];
  data?: Record<string, unknown>;
};
export type EmbedOptions = { site: string; hosts?: typeof EMBED_HOSTS };

const BLUESKY_DID = /^did:(?:plc:[a-z2-7]{24}|web:[a-zA-Z0-9._:%-]+)$/;
const BLUESKY_RKEY = /^[a-zA-Z0-9._~-]{1,64}$/;

export function embedFor(
  value: string,
  { site, hosts = EMBED_HOSTS }: EmbedOptions,
): { src: string; sandbox: string } | undefined {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return undefined;
  }
  if (url.protocol !== "https:" || url.username || url.password)
    return undefined;
  if (url.origin === new URL(site).origin)
    return {
      src: url.href,
      sandbox: "allow-scripts allow-same-origin allow-modals",
    };
  const entry = hosts.find(({ hosts }) => hosts.includes(url.hostname));
  if (!entry) return undefined;
  const parts = url.pathname.split("/").filter(Boolean);
  if (entry.embed === "youtube") {
    const id =
      url.hostname === "youtu.be"
        ? parts[0]
        : parts[0] === "watch"
          ? url.searchParams.get("v")
          : ["embed", "shorts"].includes(parts[0] ?? "")
            ? parts[1]
            : undefined;
    return id && /^[\w-]{11}$/.test(id)
      ? {
          src: `https://www.youtube-nocookie.com/embed/${id}`,
          sandbox: entry.sandbox,
        }
      : undefined;
  }
  if (entry.embed === "bluesky") {
    if (
      url.hostname === "bsky.app" &&
      parts.length === 4 &&
      parts[0] === "profile" &&
      parts[2] === "post" &&
      BLUESKY_DID.test(parts[1] ?? "") &&
      BLUESKY_RKEY.test(parts[3] ?? "")
    ) {
      return {
        src: `https://embed.bsky.app/embed/${parts[1]}/app.bsky.feed.post/${parts[3]}`,
        sandbox: entry.sandbox,
      };
    }
    if (
      url.hostname === "embed.bsky.app" &&
      parts.length === 4 &&
      parts[0] === "embed" &&
      parts[2] === "app.bsky.feed.post" &&
      BLUESKY_DID.test(parts[1] ?? "") &&
      BLUESKY_RKEY.test(parts[3] ?? "")
    ) {
      return {
        src: `https://embed.bsky.app/embed/${parts[1]}/app.bsky.feed.post/${parts[3]}`,
        sandbox: entry.sandbox,
      };
    }
    return undefined;
  }
  const [user, kind, id] = parts;
  return user &&
    id &&
    ["pen", "embed", "full"].includes(kind ?? "") &&
    /^[\w-]+$/.test(user + id)
    ? {
        src: `https://codepen.io/${user}/embed/${id}?default-tab=result`,
        sandbox: entry.sandbox,
      }
    : undefined;
}

export function remarkEmbeds(options: EmbedOptions) {
  const visit = (node: Node) => {
    for (const child of node.children ?? []) visit(child);
    if (node.type !== "paragraph") return;
    const content = (node.children ?? []).filter(
      (child) => !(child.type === "text" && !child.value?.trim()),
    );
    const link = content[0];
    const text = link?.children?.[0];
    if (
      content.length !== 1 ||
      link.type !== "link" ||
      link.children?.length !== 1 ||
      text?.type !== "text" ||
      text.value !== link.url
    )
      return;
    const embed = embedFor(link.url!, options);
    if (!embed) return;
    node.data = {
      hName: "figure",
      hProperties: { className: ["embed"] },
      hChildren: [
        {
          type: "element",
          tagName: "iframe",
          properties: {
            src: embed.src,
            title: link.url,
            sandbox: embed.sandbox.split(" "),
            loading: "lazy",
            referrerPolicy: "strict-origin-when-cross-origin",
            allowFullScreen: true,
            style: "width:100%;aspect-ratio:16/9;border:0",
          },
          children: [],
        },
        {
          type: "element",
          tagName: "figcaption",
          properties: {},
          children: [
            {
              type: "element",
              tagName: "a",
              properties: { href: link.url },
              children: [{ type: "text", value: link.url }],
            },
          ],
        },
      ],
    };
  };
  return () => (tree: unknown) => visit(tree as Node);
}
