// Server-side only: imported from src/lib/invoice/load.ts (which is server-only). No "server-only"
// import here so the unit tests can exercise it in Node.

// Resolves branding images (logo, signature) to data: URIs on the server, so the PDF renderer
// never has to fetch a relative /api/branding URL or a private Vercel Blob that needs auth.
// Any failure returns null: the image is hidden instead of breaking the whole PDF.

const MAX_BYTES = 2 * 1024 * 1024; // larger images keep their proxy URL instead of bloating the page

function isBlobHost(u: URL) {
  return u.protocol === "https:" && u.hostname.endsWith(".blob.vercel-storage.com");
}

/** `/api/branding?url=<blob>` (relative or absolute) or a direct blob URL → the underlying blob URL. */
export function underlyingBlobUrl(raw: string): URL | null {
  try {
    const u = new URL(raw, "http://local.invalid");
    if (u.pathname === "/api/branding") {
      const inner = u.searchParams.get("url");
      if (!inner) return null;
      const blob = new URL(inner);
      return isBlobHost(blob) ? blob : null;
    }
    return isBlobHost(u) ? u : null;
  } catch {
    return null;
  }
}

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

/** One image → data URI. Already-inline data URIs pass through; anything unresolvable → null. */
export async function imageToDataUri(url: string | null | undefined, fetcher: FetchLike = fetch): Promise<string | null> {
  if (!url) return null;
  if (url.startsWith("data:")) return url;
  const blob = underlyingBlobUrl(url);
  if (!blob) return null;
  try {
    const token = process.env.BLOB_READ_WRITE_TOKEN;
    const res = await fetcher(blob.toString(), { headers: token ? { Authorization: `Bearer ${token}` } : undefined, cache: "no-store" });
    if (!res.ok) return null;
    const type = (res.headers.get("content-type") || "image/png").split(";")[0].trim();
    if (!type.startsWith("image/")) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length === 0 || buf.length > MAX_BYTES) return null;
    return `data:${type};base64,${buf.toString("base64")}`;
  } catch {
    return null;
  }
}

/** Logo + signature as data URIs; an image that can't be inlined keeps its original URL for the HTML preview. */
export async function resolveBrandingAssets<T extends { logoUrl?: string | null; signatureUrl?: string | null }>(
  assets: T,
  fetcher: FetchLike = fetch,
): Promise<T> {
  const [logo, signature] = await Promise.all([imageToDataUri(assets.logoUrl, fetcher), imageToDataUri(assets.signatureUrl, fetcher)]);
  return { ...assets, logoUrl: logo ?? assets.logoUrl ?? null, signatureUrl: signature ?? assets.signatureUrl ?? null };
}
