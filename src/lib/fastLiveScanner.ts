import type { Outcome } from './baccarat';
import type { ColorProfile } from './imageProcessor';

export interface RapidDetectorConfig {
  sensitivityDelta: number; // minimum ratio surge above baseline (e.g. 0.045 = +4.5% dominant pixels)
  minAbsoluteRatio: number; // minimum absolute ratio of matching pixels inside ROI
  cooldownMs: number; // minimum time between consecutive auto-logged hands
}

export interface RapidDetectionResult {
  outcome: Outcome | null;
  confidence: number; // 0..100
  deltaRed: number;
  deltaBlue: number;
  deltaGreen: number;
  dominantSide: Outcome | null;
  dominantDelta: number;
}

export const DEFAULT_RAPID_CONFIG: RapidDetectorConfig = {
  sensitivityDelta: 0.045,
  minAbsoluteRatio: 0.08,
  cooldownMs: 3500,
};

/**
 * Exponentially updates the ambient background color baseline so slow lighting shifts
 * or felt table background hues do not trigger false detections.
 */
export function updateColorBaseline(
  baseline: ColorProfile | null,
  current: ColorProfile,
  alpha = 0.08
): ColorProfile {
  if (!baseline) return { ...current };
  const inv = 1 - alpha;
  return {
    redRatio: Number((baseline.redRatio * inv + current.redRatio * alpha).toFixed(4)),
    blueRatio: Number((baseline.blueRatio * inv + current.blueRatio * alpha).toFixed(4)),
    greenRatio: Number((baseline.greenRatio * inv + current.greenRatio * alpha).toFixed(4)),
    avgLuma: Math.round(baseline.avgLuma * inv + current.avgLuma * alpha),
  };
}

/**
 * Pure ultra-fast color-surge detector for live Baccarat result banners/chips.
 * Detects Banker (crimson red), Player (cobalt blue), or Tie (emerald green)
 * bursts relative to the calibrated background baseline inside the scan ROI.
 */
export function detectRapidResultFlash(
  baseline: ColorProfile | null,
  current: ColorProfile,
  lastTriggerMs: number,
  nowMs: number,
  config: RapidDetectorConfig = DEFAULT_RAPID_CONFIG
): RapidDetectionResult {
  if (!baseline) {
    return {
      outcome: null,
      confidence: 0,
      deltaRed: 0,
      deltaBlue: 0,
      deltaGreen: 0,
      dominantSide: null,
      dominantDelta: 0,
    };
  }

  const deltaRed = current.redRatio - baseline.redRatio;
  const deltaBlue = current.blueRatio - baseline.blueRatio;
  const deltaGreen = current.greenRatio - baseline.greenRatio;

  const candidates: Array<{ side: Outcome; delta: number; abs: number }> = [
    { side: 'B', delta: deltaRed, abs: current.redRatio },
    { side: 'P', delta: deltaBlue, abs: current.blueRatio },
    { side: 'T', delta: deltaGreen, abs: current.greenRatio },
  ];

  candidates.sort((a, b) => b.delta - a.delta);
  const top = candidates[0];
  const runnerUp = candidates[1];

  const inCooldown = nowMs - lastTriggerMs < config.cooldownMs;
  const clearMargin = top.delta - runnerUp.delta >= config.sensitivityDelta * 0.45;
  const strongEnough =
    top.delta >= config.sensitivityDelta && top.abs >= config.minAbsoluteRatio;

  const rawConfidence = Math.round(
    Math.max(0, Math.min(96, (top.delta / (config.sensitivityDelta * 2.4)) * 100))
  );

  if (!inCooldown && strongEnough && clearMargin) {
    return {
      outcome: top.side,
      confidence: rawConfidence,
      deltaRed,
      deltaBlue,
      deltaGreen,
      dominantSide: top.side,
      dominantDelta: top.delta,
    };
  }

  return {
    outcome: null,
    confidence: strongEnough ? rawConfidence : 0,
    deltaRed,
    deltaBlue,
    deltaGreen,
    dominantSide: top.delta > 0.015 ? top.side : null,
    dominantDelta: top.delta,
  };
}

/**
 * Scales a signed color ratio delta relative to the trigger threshold into a
 * bounded 0..1 meter fill value for real-time PiP signal feedback.
 */
export function normalizeSurgeRatio(delta: number, sensitivityDelta: number): number {
  if (delta <= 0 || sensitivityDelta <= 0) return 0;
  return Math.max(0, Math.min(1, Number((delta / sensitivityDelta).toFixed(3))));
}

