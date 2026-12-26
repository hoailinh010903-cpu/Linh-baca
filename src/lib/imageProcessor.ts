import type { Outcome } from './baccarat';

export interface CropRegion {
  x: number; // 0..1 normalized
  y: number; // 0..1 normalized
  width: number; // 0..1 normalized
  height: number; // 0..1 normalized
}

export interface PreprocessOptions {
  contrast: number; // 0.8..2.0 (1.0 = neutral)
  brightness: number; // -40..40 (0 = neutral)
  sharpen: boolean;
  maxWidth: number;
}

export interface ColorProfile {
  redRatio: number; // 0..1 Banker-like crimson pixels
  blueRatio: number; // 0..1 Player-like cobalt pixels
  greenRatio: number; // 0..1 Tie/felt green pixels
  avgLuma: number; // 0..255
}

export interface ProcessedFrame {
  dataUrl: string;
  base64: string;
  mimeType: 'image/jpeg';
  width: number;
  height: number;
  signature: number[]; // compact 16x16 luma grid for motion/change detection
  colorProfile: ColorProfile;
}

export const DEFAULT_CROP_PRESETS: Record<string, { label: string; region: CropRegion }> = {
  full: {
    label: 'Toàn màn hình',
    region: { x: 0, y: 0, width: 1, height: 1 },
  },
  bottomRoadmap: {
    label: 'Bảng cầu phía dưới',
    region: { x: 0.02, y: 0.62, width: 0.96, height: 0.36 },
  },
  centerBanner: {
    label: 'Khu vực kết quả giữa',
    region: { x: 0.18, y: 0.25, width: 0.64, height: 0.45 },
  },
  rightCorner: {
    label: 'Góc phải (Mobile app)',
    region: { x: 0.5, y: 0.55, width: 0.48, height: 0.42 },
  },
};

export const DEFAULT_PREPROCESS_OPTIONS: PreprocessOptions = {
  contrast: 1.2,
  brightness: 4,
  sharpen: true,
  maxWidth: 1024,
};

/**
 * Computes normalized Mean Absolute Difference (0..1) between two frame signatures.
 */
export function computeFrameDifference(prev: number[] | null, next: number[]): number {
  if (!prev || prev.length === 0 || prev.length !== next.length) return 1;
  let totalDiff = 0;
  for (let i = 0; i < prev.length; i += 1) {
    totalDiff += Math.abs(prev[i] - next[i]);
  }
  return totalDiff / (prev.length * 255);
}

/**
 * Computes the minimal suffix-to-prefix merge to append only newly detected
 * Baccarat outcomes from a roadmap scan without duplicating existing hands.
 */
export function mergeDetectedSequence(
  existing: Outcome[],
  detected: Outcome[]
): {
  toAppend: Outcome[];
  overlap: number;
  mode: 'exact_tail' | 'append_new' | 'full_replace' | 'no_change';
} {
  if (detected.length === 0) {
    return { toAppend: [], overlap: 0, mode: 'no_change' };
  }
  if (existing.length === 0) {
    return { toAppend: detected, overlap: 0, mode: 'full_replace' };
  }

  if (detected.length === 1) {
    return { toAppend: detected, overlap: 0, mode: 'append_new' };
  }

  // Exact match of recent tail -> nothing new
  const tailSlice = existing.slice(-detected.length);
  if (
    tailSlice.length === detected.length &&
    tailSlice.every((val, idx) => val === detected[idx])
  ) {
    return { toAppend: [], overlap: detected.length, mode: 'exact_tail' };
  }

  // Check if detected is strictly contained near the end of existing (overlap covers entire detected)
  const searchWindow = existing.slice(-Math.min(existing.length, detected.length + 6));
  for (let start = searchWindow.length - detected.length; start >= 0; start -= 1) {
    let allMatch = true;
    for (let j = 0; j < detected.length; j += 1) {
      if (searchWindow[start + j] !== detected[j]) {
        allMatch = false;
        break;
      }
    }
    if (allMatch) {
      return { toAppend: [], overlap: detected.length, mode: 'exact_tail' };
    }
  }

  // Find longest suffix of existing that equals prefix of detected
  const maxOverlap = Math.min(existing.length, detected.length);
  for (let len = maxOverlap; len >= 2; len -= 1) {
    let matched = true;
    const existOffset = existing.length - len;
    for (let i = 0; i < len; i += 1) {
      if (existing[existOffset + i] !== detected[i]) {
        matched = false;
        break;
      }
    }
    if (matched) {
      const toAppend = detected.slice(len);
      return {
        toAppend,
        overlap: len,
        mode: toAppend.length === 0 ? 'no_change' : 'append_new',
      };
    }
  }

  // No multi-hand overlap found: if only 1 hand was detected, treat as the latest hand
  if (detected.length === 1) {
    return { toAppend: detected, overlap: 0, mode: 'append_new' };
  }

  // Fallback for a brand-new shoe or cropped unrelated board
  return { toAppend: detected, overlap: 0, mode: 'full_replace' };
}

/**
 * Decides whether a full_replace scan from an on-screen roadmap should
 * automatically replace the current shoe without requiring manual confirmation.
 */
export function shouldAutoReplaceRoadmap(params: {
  currentLength: number;
  isSampleShoe: boolean;
  detectedLength: number;
  confidence: number;
  boardType: 'bead_plate' | 'big_road' | 'result_banner' | 'mixed' | 'none';
}): boolean {
  const { currentLength, isSampleShoe, detectedLength, confidence, boardType } = params;
  if (detectedLength === 0 || boardType === 'none') return false;
  if (currentLength === 0 || isSampleShoe) {
    return confidence >= 45;
  }
  if (boardType === 'result_banner') return false;
  return detectedLength >= 3 && confidence >= 60;
}

/**
 * Pure pixel-level brightness/contrast adjustment helper (in-place on RGBA Uint8ClampedArray).
 */
export function applyContrastBrightness(
  data: Uint8ClampedArray,
  contrast: number,
  brightness: number
): void {
  const c = Math.max(0.5, Math.min(2.5, contrast));
  const b = Math.max(-80, Math.min(80, brightness));
  for (let i = 0; i < data.length; i += 4) {
    data[i] = clampByte((data[i] - 128) * c + 128 + b);
    data[i + 1] = clampByte((data[i + 1] - 128) * c + 128 + b);
    data[i + 2] = clampByte((data[i + 2] - 128) * c + 128 + b);
  }
}

function clampByte(n: number): number {
  if (n < 0) return 0;
  if (n > 255) return 255;
  return Math.round(n);
}

/**
 * Lightweight 3x3 unsharp-mask convolution to crisp circular roadmap dots & card digits.
 */
function applySharpen(src: Uint8ClampedArray, width: number, height: number): Uint8ClampedArray {
  const dst = new Uint8ClampedArray(src.length);
  const w = width;
  const h = height;
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const idx = (y * w + x) * 4;
      if (x === 0 || y === 0 || x === w - 1 || y === h - 1) {
        dst[idx] = src[idx];
        dst[idx + 1] = src[idx + 1];
        dst[idx + 2] = src[idx + 2];
        dst[idx + 3] = src[idx + 3];
        continue;
      }
      const up = ((y - 1) * w + x) * 4;
      const down = ((y + 1) * w + x) * 4;
      const left = (y * w + (x - 1)) * 4;
      const right = (y * w + (x + 1)) * 4;
      // Gentle sharpening kernel: center 5, neighbors -1 blended 45%
      for (let c = 0; c < 3; c += 1) {
        const sharp = 5 * src[idx + c] - src[up + c] - src[down + c] - src[left + c] - src[right + c];
        dst[idx + c] = clampByte(src[idx + c] * 0.55 + sharp * 0.45);
      }
      dst[idx + 3] = src[idx + 3];
    }
  }
  return dst;
}

/**
 * Extracts color distribution stats (Banker red / Player blue / Tie green) from RGBA buffer.
 */
export function analyzeColorProfile(data: Uint8ClampedArray): ColorProfile {
  const step = 16; // sample every 4th pixel for speed
  let total = 0;
  let red = 0;
  let blue = 0;
  let green = 0;
  let lumaSum = 0;

  for (let i = 0; i < data.length; i += step) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    lumaSum += 0.299 * r + 0.587 * g + 0.114 * b;
    total += 1;

    if (r > 135 && r > g * 1.45 && r > b * 1.35) red += 1;
    else if (b > 125 && b > r * 1.35 && b > g * 1.15) blue += 1;
    else if (g > 110 && g > r * 1.25 && g > b * 1.15) green += 1;
  }

  if (total === 0) {
    return { redRatio: 0, blueRatio: 0, greenRatio: 0, avgLuma: 0 };
  }
  return {
    redRatio: Number((red / total).toFixed(3)),
    blueRatio: Number((blue / total).toFixed(3)),
    greenRatio: Number((green / total).toFixed(3)),
    avgLuma: Math.round(lumaSum / total),
  };
}

/**
 * Captures and preprocesses a cropped frame from a HTMLVideoElement or HTMLImageElement.
 */
export function captureAndProcessFrame(
  source: HTMLVideoElement | HTMLImageElement,
  region: CropRegion,
  options: PreprocessOptions = DEFAULT_PREPROCESS_OPTIONS
): ProcessedFrame | null {
  const srcWidth =
    source instanceof HTMLVideoElement ? source.videoWidth : source.naturalWidth;
  const srcHeight =
    source instanceof HTMLVideoElement ? source.videoHeight : source.naturalHeight;

  if (!srcWidth || !srcHeight) return null;

  const sx = Math.max(0, Math.floor(region.x * srcWidth));
  const sy = Math.max(0, Math.floor(region.y * srcHeight));
  const sw = Math.max(16, Math.min(srcWidth - sx, Math.floor(region.width * srcWidth)));
  const sh = Math.max(16, Math.min(srcHeight - sy, Math.floor(region.height * srcHeight)));

  const scale = Math.min(1, options.maxWidth / sw);
  const outW = Math.max(32, Math.round(sw * scale));
  const outH = Math.max(32, Math.round(sh * scale));

  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;

  ctx.drawImage(source, sx, sy, sw, sh, 0, 0, outW, outH);

  // Pixel enhancement pass
  const imgData = ctx.getImageData(0, 0, outW, outH);
  applyContrastBrightness(imgData.data, options.contrast, options.brightness);
  if (options.sharpen && outW * outH <= 1024 * 768) {
    const sharpened = applySharpen(imgData.data, outW, outH);
    imgData.data.set(sharpened);
  }
  ctx.putImageData(imgData, 0, 0);

  const colorProfile = analyzeColorProfile(imgData.data);

  // Compact 16x16 luma signature for fast change detection
  const sigCanvas = document.createElement('canvas');
  sigCanvas.width = 16;
  sigCanvas.height = 16;
  const sigCtx = sigCanvas.getContext('2d', { willReadFrequently: true });
  const signature: number[] = [];
  if (sigCtx) {
    sigCtx.drawImage(canvas, 0, 0, 16, 16);
    const sigData = sigCtx.getImageData(0, 0, 16, 16).data;
    for (let i = 0; i < sigData.length; i += 4) {
      signature.push(Math.round(0.299 * sigData[i] + 0.587 * sigData[i + 1] + 0.114 * sigData[i + 2]));
    }
  }

  const dataUrl = canvas.toDataURL('image/jpeg', 0.86);
  const base64 = dataUrl.split(',')[1] ?? '';

  return {
    dataUrl,
    base64,
    mimeType: 'image/jpeg',
    width: outW,
    height: outH,
    signature,
    colorProfile,
  };
}
