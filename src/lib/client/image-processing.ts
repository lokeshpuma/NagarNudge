export const ACCEPTED_UPLOAD_TYPES = ["image/jpeg", "image/png", "image/webp"];
export const MAX_EDGE_PX = 1600;
export const THUMB_EDGE_PX = 400;
export const HARD_MAX_BYTES = 5 * 1024 * 1024;

export interface ProcessedImage {
  file: File;
  thumbFile: File;
  previewUrl: string;
  width: number;
  height: number;
  byteSize: number;
  checksum: string;
}

async function computeSha256(blob: Blob): Promise<string> {
  const buffer = await blob.arrayBuffer();
  const digest = await crypto.subtle.digest("SHA-256", buffer);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () =>
      reject(new Error("Could not decode image file. Choose a valid JPEG, PNG, or WebP photo."));
    img.src = src;
  });
}

function canvasToJpegBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error("Failed to compress image."));
      },
      "image/jpeg",
      quality
    );
  });
}

/**
 * Decodes in the browser, strips EXIF metadata via canvas re-encode to JPEG,
 * resizes longest edge to <= 1600px, generates a 400px thumbnail, and targets <= 500 KB.
 */
export async function processUploadImage(sourceFile: File): Promise<ProcessedImage> {
  if (!ACCEPTED_UPLOAD_TYPES.includes(sourceFile.type)) {
    throw new Error("Unsupported file type. Please choose a JPEG, PNG, or WebP photo.");
  }
  if (sourceFile.size === 0) {
    throw new Error("Selected image file is empty.");
  }
  if (sourceFile.size > 20 * 1024 * 1024) {
    throw new Error("Original file is too large (max 20 MB before compression).");
  }

  const objectUrl = URL.createObjectURL(sourceFile);
  try {
    const img = await loadImageElement(objectUrl);
    if (img.naturalWidth < 32 || img.naturalHeight < 32) {
      throw new Error("Image dimensions are too small. Please choose a clear photo.");
    }

    const scale = Math.min(1, MAX_EDGE_PX / Math.max(img.naturalWidth, img.naturalHeight));
    const width = Math.max(32, Math.round(img.naturalWidth * scale));
    const height = Math.max(32, Math.round(img.naturalHeight * scale));

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas context unavailable.");
    ctx.drawImage(img, 0, 0, width, height);

    let quality = 0.84;
    let mainBlob = await canvasToJpegBlob(canvas, quality);
    while (mainBlob.size > 500 * 1024 && quality > 0.45) {
      quality -= 0.1;
      mainBlob = await canvasToJpegBlob(canvas, quality);
    }

    if (mainBlob.size > HARD_MAX_BYTES) {
      throw new Error("Image still exceeds 5 MB after compression. Try a smaller photo.");
    }

    const tScale = Math.min(1, THUMB_EDGE_PX / Math.max(width, height));
    const tW = Math.max(32, Math.round(width * tScale));
    const tH = Math.max(32, Math.round(height * tScale));
    const tCanvas = document.createElement("canvas");
    tCanvas.width = tW;
    tCanvas.height = tH;
    const tCtx = tCanvas.getContext("2d");
    if (tCtx) tCtx.drawImage(canvas, 0, 0, tW, tH);
    const thumbBlob = await canvasToJpegBlob(tCanvas, 0.72);

    const file = new File([mainBlob], "photo.jpg", { type: "image/jpeg" });
    const thumbFile = new File([thumbBlob], "thumb.jpg", { type: "image/jpeg" });
    const previewUrl = URL.createObjectURL(mainBlob);
    const checksum = await computeSha256(mainBlob);

    return {
      file,
      thumbFile,
      previewUrl,
      width,
      height,
      byteSize: mainBlob.size,
      checksum,
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export async function blurRegionOnImage(
  sourcePreviewUrl: string,
  rect: { x: number; y: number; w: number; h: number }
): Promise<ProcessedImage> {
  const img = await loadImageElement(sourcePreviewUrl);
  const canvas = document.createElement("canvas");
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas context unavailable.");
  ctx.drawImage(img, 0, 0);

  const rx = Math.max(0, Math.round(rect.x * canvas.width));
  const ry = Math.max(0, Math.round(rect.y * canvas.height));
  const rw = Math.max(8, Math.round(rect.w * canvas.width));
  const rh = Math.max(8, Math.round(rect.h * canvas.height));

  // Pixelate/blur selected region deterministically across all browsers
  const temp = document.createElement("canvas");
  temp.width = Math.max(4, Math.round(rw / 16));
  temp.height = Math.max(4, Math.round(rh / 16));
  const tCtx = temp.getContext("2d");
  if (tCtx) {
    tCtx.drawImage(canvas, rx, ry, rw, rh, 0, 0, temp.width, temp.height);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(temp, 0, 0, temp.width, temp.height, rx, ry, rw, rh);
    ctx.imageSmoothingEnabled = true;
  }

  const blob = await canvasToJpegBlob(canvas, 0.85);
  const file = new File([blob], "photo-blurred.jpg", { type: "image/jpeg" });
  return processUploadImage(file);
}
