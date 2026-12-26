import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_RAPID_CONFIG,
  detectRapidResultFlash,
  normalizeSurgeRatio,
  updateColorBaseline,
} from './fastLiveScanner';
import type { ColorProfile } from './imageProcessor';

test('updateColorBaseline initializes from first sample and smooths subsequent samples', () => {
  const first: ColorProfile = { redRatio: 0.04, blueRatio: 0.04, greenRatio: 0.3, avgLuma: 90 };
  const second: ColorProfile = { redRatio: 0.14, blueRatio: 0.04, greenRatio: 0.3, avgLuma: 100 };

  const init = updateColorBaseline(null, first);
  assert.deepEqual(init, first);

  const smooth = updateColorBaseline(init, second, 0.1);
  assert.equal(smooth.redRatio, 0.05);
  assert.equal(smooth.avgLuma, 91);
});

test('detectRapidResultFlash fires Banker/Player/Tie only on clear surges outside cooldown', () => {
  const baseline: ColorProfile = { redRatio: 0.03, blueRatio: 0.03, greenRatio: 0.12, avgLuma: 70 };

  // Banker crimson flash
  const bankerFrame: ColorProfile = { redRatio: 0.16, blueRatio: 0.03, greenRatio: 0.12, avgLuma: 90 };
  const hitB = detectRapidResultFlash(baseline, bankerFrame, 0, 5000, DEFAULT_RAPID_CONFIG);
  assert.equal(hitB.outcome, 'B');
  assert.ok(hitB.confidence >= 60);

  // Blocked inside cooldown window
  const cooldownHit = detectRapidResultFlash(baseline, bankerFrame, 4000, 5000, DEFAULT_RAPID_CONFIG);
  assert.equal(cooldownHit.outcome, null);

  // Player cobalt flash
  const playerFrame: ColorProfile = { redRatio: 0.03, blueRatio: 0.15, greenRatio: 0.12, avgLuma: 88 };
  const hitP = detectRapidResultFlash(baseline, playerFrame, 0, 6000, DEFAULT_RAPID_CONFIG);
  assert.equal(hitP.outcome, 'P');

  // Ambiguous equal red & blue surge -> ignored
  const ambiguous: ColorProfile = { redRatio: 0.14, blueRatio: 0.14, greenRatio: 0.12, avgLuma: 95 };
  const skip = detectRapidResultFlash(baseline, ambiguous, 0, 7000, DEFAULT_RAPID_CONFIG);
  assert.equal(skip.outcome, null);

  // Missing baseline -> no detection
  assert.equal(detectRapidResultFlash(null, bankerFrame, 0, 9000).outcome, null);
});

test('normalizeSurgeRatio clamps signed deltas cleanly to 0..1 relative to sensitivity', () => {
  assert.equal(normalizeSurgeRatio(-0.02, 0.045), 0);
  assert.equal(normalizeSurgeRatio(0, 0.045), 0);
  assert.equal(normalizeSurgeRatio(0.0225, 0.045), 0.5);
  assert.equal(normalizeSurgeRatio(0.09, 0.045), 1);
  assert.equal(normalizeSurgeRatio(0.05, 0), 0);
});

