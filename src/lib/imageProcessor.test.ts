import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeColorProfile,
  applyContrastBrightness,
  computeFrameDifference,
  mergeDetectedSequence,
  shouldAutoReplaceRoadmap,
} from './imageProcessor';

test('computeFrameDifference returns 0 for identical signatures and high delta for different frames', () => {
  const frameA = [10, 20, 30, 40];
  const frameB = [10, 20, 30, 40];
  const frameC = [255, 255, 255, 255];

  assert.equal(computeFrameDifference(null, frameA), 1);
  assert.equal(computeFrameDifference(frameA, frameB), 0);
  assert.ok(computeFrameDifference(frameA, frameC) > 0.8);
});

test('mergeDetectedSequence appends only new hands using suffix-prefix overlap', () => {
  const existing = ['B', 'B', 'P', 'B', 'P', 'P'] as const;

  // Exact tail -> no duplicates added
  const same = mergeDetectedSequence([...existing], ['P', 'B', 'P', 'P']);
  assert.deepEqual(same.toAppend, []);
  assert.equal(same.mode, 'exact_tail');

  // Roadmap shifted right by 2 new hands
  const shifted = mergeDetectedSequence([...existing], ['P', 'B', 'P', 'P', 'B', 'T']);
  assert.deepEqual(shifted.toAppend, ['B', 'T']);
  assert.equal(shifted.overlap, 4);
  assert.equal(shifted.mode, 'append_new');

  // Single latest hand banner
  const single = mergeDetectedSequence([...existing], ['B']);
  assert.deepEqual(single.toAppend, ['B']);
  assert.equal(single.mode, 'append_new');

  // Empty existing shoe
  const fresh = mergeDetectedSequence([], ['B', 'P', 'B']);
  assert.deepEqual(fresh.toAppend, ['B', 'P', 'B']);
  assert.equal(fresh.mode, 'full_replace');
});

test('applyContrastBrightness adjusts pixels and clamps to 0..255', () => {
  const buf = new Uint8ClampedArray([200, 128, 20, 255]);
  applyContrastBrightness(buf, 1.5, 20);
  assert.equal(buf[0], 255); // clamped high
  assert.equal(buf[1], 148); // mid + 20
  assert.equal(buf[2], 0);   // clamped low
  assert.equal(buf[3], 255); // alpha untouched
});

test('analyzeColorProfile detects Banker crimson, Player cobalt, and Tie green dominance', () => {
  const pixels = new Uint8ClampedArray([
    220, 40, 50, 255,  // red (step 0)
    0, 0, 0, 255,
    0, 0, 0, 255,
    0, 0, 0, 255,
    30, 80, 230, 255,  // blue (step 16)
    0, 0, 0, 255,
    0, 0, 0, 255,
    0, 0, 0, 255,
    25, 190, 90, 255,  // green (step 32)
    0, 0, 0, 255,
    0, 0, 0, 255,
    0, 0, 0, 255,
    220, 40, 50, 255,  // red (step 48)
  ]);
  const profile = analyzeColorProfile(pixels);
  assert.equal(profile.redRatio, 0.5);
  assert.equal(profile.blueRatio, 0.25);
  assert.equal(profile.greenRatio, 0.25);
  assert.ok(profile.avgLuma > 50);
});

test('shouldAutoReplaceRoadmap auto-syncs sample/empty shoes and confident full boards only', () => {
  // Replaces sample shoe with low-moderate confidence
  assert.equal(
    shouldAutoReplaceRoadmap({
      currentLength: 32,
      isSampleShoe: true,
      detectedLength: 8,
      confidence: 55,
      boardType: 'big_road',
    }),
    true
  );

  // Replaces live session on confident table switch (>=3 hands, >=60% conf)
  assert.equal(
    shouldAutoReplaceRoadmap({
      currentLength: 14,
      isSampleShoe: false,
      detectedLength: 6,
      confidence: 78,
      boardType: 'bead_plate',
    }),
    true
  );

  // Does not overwrite live session from a single result banner or low-confidence read
  assert.equal(
    shouldAutoReplaceRoadmap({
      currentLength: 14,
      isSampleShoe: false,
      detectedLength: 1,
      confidence: 90,
      boardType: 'result_banner',
    }),
    false
  );
  assert.equal(
    shouldAutoReplaceRoadmap({
      currentLength: 14,
      isSampleShoe: false,
      detectedLength: 5,
      confidence: 45,
      boardType: 'big_road',
    }),
    false
  );
});
