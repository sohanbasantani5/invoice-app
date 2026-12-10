export const SAFE_IMAGE_MAX_BYTES = 2 * 1024 * 1024;
export const SAFE_IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp", "image/svg+xml"] as const;
export type SafeImageType = (typeof SAFE_IMAGE_TYPES)[number];

export function validateSafeImage(file: { name: string; type: string; size: number }, bytes: Uint8Array): { ok: true; type: SafeImageType } | { ok: false; error: string } {
  if (file.size <= 0 || file.size > SAFE_IMAGE_MAX_BYTES) return { ok: false, error: "Image must be between 1 byte and 2 MB." };
  const ext = file.name.toLowerCase().split(".").pop();
  const isPng = (file.type === "image/png" || !file.type) && ext === "png" && bytes.length >= 8 && [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((v, i) => bytes[i] === v);
  const isJpeg = (file.type === "image/jpeg" || !file.type) && (ext === "jpg" || ext === "jpeg") && bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  const isWebp = (file.type === "image/webp" || !file.type) && ext === "webp" && bytes.length >= 12 && bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50;
  const isSvg = (file.type === "image/svg+xml" || !file.type) && ext === "svg" && new TextDecoder().decode(bytes.slice(0, 512)).toLowerCase().includes("<svg");
  if (isPng) return { ok: true, type: "image/png" };
  if (isJpeg) return { ok: true, type: "image/jpeg" };
  if (isWebp) return { ok: true, type: "image/webp" };
  if (isSvg) return { ok: true, type: "image/svg+xml" };
  return { ok: false, error: "Use a valid PNG, JPG, JPEG, WebP, or SVG image." };
}
