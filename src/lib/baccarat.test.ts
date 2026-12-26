import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeRoadPattern,
  buildBeadPlate,
  buildBigRoad,
  buildDerivedGrid,
  buildDerivedSequence,
  buildLogicalColumns,
  computeShoeStats,
  DEFAULT_SAMPLE_SHOE,
  getHighestProbabilitySide,
  parseOutcomeSequence,
  predictNextHand,
  type HandRecord,
} from './baccarat';

test('parseOutcomeSequence parses mixed Vietnamese and English tokens', () => {
  assert.deepEqual(
    parseOutcomeSequence('B, P, T Banker player tie Cái Con Hòa'),
    ['B', 'P', 'T', 'B', 'P', 'T', 'B', 'P', 'T']
  );
  assert.deepEqual(parseOutcomeSequence(''), []);
});

test('buildBeadPlate places outcomes column-major with 6 rows', () => {
  const plate = buildBeadPlate(['B', 'P', 'T', 'B', 'B', 'P', 'B']);
  assert.equal(plate.length, 7);
  assert.deepEqual(
    { row: plate[0].row, col: plate[0].col, outcome: plate[0].outcome },
    { row: 0, col: 0, outcome: 'B' }
  );
  assert.deepEqual(
    { row: plate[5].row, col: plate[5].col, outcome: plate[5].outcome },
    { row: 5, col: 0, outcome: 'P' }
  );
  assert.deepEqual(
    { row: plate[6].row, col: plate[6].col, outcome: plate[6].outcome },
    { row: 0, col: 1, outcome: 'B' }
  );
});

test('buildBigRoad handles dragon tail turning right and tie attachments', () => {
  const outcomes = ['T', 'B', 'B', 'T', 'B', 'B', 'B', 'B', 'B', 'B', 'P'] as const;
  const road = buildBigRoad([...outcomes]);
  assert.equal(road.leadingTies, 1);
  assert.equal(road.placements.length, 9);
  // First 6 Bankers fill rows 0..5 of col 0
  assert.equal(road.placements[0].col, 0);
  assert.equal(road.placements[0].row, 0);
  assert.equal(road.placements[1].ties, 1);
  assert.equal(road.placements[5].col, 0);
  assert.equal(road.placements[5].row, 5);
  // 7th and 8th Banker turn right along row 5
  assert.equal(road.placements[6].row, 5);
  assert.equal(road.placements[6].col, 1);
  assert.equal(road.placements[7].row, 5);
  assert.equal(road.placements[7].col, 2);
  // Player starts at row 0 of col 1
  assert.equal(road.placements[8].outcome, 'P');
  assert.equal(road.placements[8].row, 0);
  assert.equal(road.placements[8].col, 1);
});

test('buildLogicalColumns ignores ties when grouping runs', () => {
  const cols = buildLogicalColumns(['B', 'T', 'B', 'P', 'T', 'P', 'P', 'B']);
  assert.deepEqual(cols, [
    { outcome: 'B', count: 2 },
    { outcome: 'P', count: 3 },
    { outcome: 'B', count: 1 },
  ]);
});

test('derived roads generate deterministic colors and valid grid placements', () => {
  const cols = buildLogicalColumns(DEFAULT_SAMPLE_SHOE);
  const bigEye = buildDerivedSequence(cols, 1);
  const small = buildDerivedSequence(cols, 2);
  const cockroach = buildDerivedSequence(cols, 3);
  assert.ok(bigEye.length > 0);
  assert.ok(small.length > 0);
  assert.ok(cockroach.length > 0);
  assert.ok(bigEye.every((c) => c === 'R' || c === 'B'));

  const grid = buildDerivedGrid(bigEye);
  assert.equal(grid.cells.length, bigEye.length);
  assert.ok(grid.cells.every((cell) => cell.row >= 0 && cell.row < 6));
});

test('computeShoeStats calculates counts, streaks, transitions, and prediction hit rate', () => {
  const history: HandRecord[] = [
    { id: '1', outcome: 'B', timestamp: 1, source: 'manual', predicted: 'B' },
    { id: '2', outcome: 'B', timestamp: 2, source: 'manual', predicted: 'P' },
    { id: '3', outcome: 'T', timestamp: 3, source: 'manual', predicted: 'B' },
    { id: '4', outcome: 'P', timestamp: 4, source: 'manual', predicted: 'P' },
    { id: '5', outcome: 'B', timestamp: 5, source: 'manual', predicted: null },
  ];
  const stats = computeShoeStats(history);
  assert.equal(stats.total, 5);
  assert.equal(stats.banker, 3);
  assert.equal(stats.player, 1);
  assert.equal(stats.tie, 1);
  assert.equal(stats.decisive, 4);
  assert.equal(stats.maxBankerStreak, 2);
  assert.equal(stats.maxPlayerStreak, 1);
  assert.equal(stats.currentStreakSide, 'B');
  assert.equal(stats.currentStreakLen, 1);
  assert.equal(stats.transitions.BB, 1);
  assert.equal(stats.transitions.BP, 1);
  assert.equal(stats.transitions.PB, 1);
  assert.equal(stats.predictedTotal, 3); // tie ignored in hit rate
  assert.equal(stats.predictedHits, 2);
});

test('predictNextHand waits under 3 hands and returns bounded probabilities otherwise', () => {
  const early = predictNextHand(['B', 'P']);
  assert.equal(early.pick, 'WAIT');

  const full = predictNextHand(DEFAULT_SAMPLE_SHOE);
  assert.ok(full.bankerProb + full.playerProb >= 99.9);
  assert.ok(full.bankerProb + full.playerProb <= 100.1);
  assert.ok(full.confidence >= 50 && full.confidence <= 76);
  assert.equal(full.signals.length, 4);
  assert.ok(['B', 'P', 'WAIT'].includes(full.pick));

  // Long banker streak should lean Banker
  const streak = predictNextHand(['P', 'B', 'P', 'B', 'B', 'B', 'B', 'B', 'B']);
  assert.equal(streak.pick, 'B');
  assert.equal(streak.patternAnalysis.code, 'bet_b');
});

test('analyzeRoadPattern recognizes waiting, long streak, 1-1 chop, and 2-2 pair patterns', () => {
  assert.equal(analyzeRoadPattern(buildLogicalColumns(['B', 'P'])).code, 'waiting');
  assert.equal(
    analyzeRoadPattern(buildLogicalColumns(['P', 'B', 'B', 'B', 'B', 'B'])).code,
    'bet_b'
  );
  assert.equal(
    analyzeRoadPattern(buildLogicalColumns(['B', 'P', 'B', 'P', 'B', 'P'])).code,
    'chop_1_1'
  );
  assert.equal(
    analyzeRoadPattern(buildLogicalColumns(['B', 'B', 'P', 'P', 'B', 'B'])).code,
    'pair_2_2'
  );
});

test('getHighestProbabilitySide returns leading side, prob, margin, and decisiveness', () => {
  const early = predictNextHand(['B', 'P']);
  const earlyTop = getHighestProbabilitySide(early);
  assert.equal(earlyTop.side, 'B');
  assert.equal(earlyTop.isDecisive, false);
  assert.ok(earlyTop.prob >= 50);

  const streak = predictNextHand(['P', 'B', 'P', 'B', 'B', 'B', 'B', 'B', 'B']);
  const streakTop = getHighestProbabilitySide(streak);
  assert.equal(streakTop.side, 'B');
  assert.equal(streakTop.isDecisive, true);
  assert.ok(streakTop.margin >= 3.5);
});
