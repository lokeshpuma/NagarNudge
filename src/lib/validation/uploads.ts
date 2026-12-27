import { AppError } from "@/lib/errors";

export const ALLOWED_IMAGE_MIMES = ["image/jpeg", "image/png", "image/webp"] as const;
export type AllowedImageMime = (typeof ALLOWED_IMAGE_MIMES)[number];

export const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB hard limit
export const MAX_IMAGE_DIMENSION = 4096;
export const MIN_IMAGE_DIMENSION = 32;

export function detectImageMimeFromBytes(bytes: Uint8Array): AllowedImageMime | null {
  if (bytes.length < 12) return null;

  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return "image/png";
  }

  // WebP: RIFF....WEBP
  if (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return "image/webp";
  }

  return null;
}

export function validateImageBuffer(bytes: Uint8Array): {
  mimeType: AllowedImageMime;
  byteSize: number;
} {
  if (bytes.byteLength === 0) {
    throw new AppError({
      code: "VALIDATION_ERROR",
      status: 400,
      message: "Uploaded image file is empty.",
    });
  }

  if (bytes.byteLength > MAX_IMAGE_BYTES) {
    throw new AppError({
      code: "PAYLOAD_TOO_LARGE",
      status: 413,
      message: "Image exceeds the 5 MB hard limit after compression.",
    });
  }

  const detected = detectImageMimeFromBytes(bytes);
  if (!detected) {
    throw new AppError({
      code: "UNSUPPORTED_MEDIA_TYPE",
      status: 415,
      message:
        "Only valid JPEG, PNG, or WebP images are supported. SVG, GIF, PDF, and HEIC are rejected.",
    });
  }

  return { mimeType: detected, byteSize: bytes.byteLength };
}

export function isAllowedDraftPathForUser(path: string, userId: string, draftId: string): boolean {
  if (path.includes("..") || path.includes("\\") || path.startsWith("/")) return false;
  const expectedPrefix = `${userId}/${draftId}/`;
  if (!path.startsWith(expectedPrefix)) return false;
  const filename = path.slice(expectedPrefix.length);
  return /^[a-z0-9._-]+\.(jpg|jpeg|png|webp)$/i.test(filename);
}

export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await crypto.subtle.digest("SHA-256", copy);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}
