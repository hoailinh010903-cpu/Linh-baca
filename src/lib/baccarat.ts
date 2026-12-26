export type Outcome = 'B' | 'P' | 'T';
export type CoreOutcome = 'B' | 'P';
export type DerivedColor = 'R' | 'B'; // R = Red (regular/repeating), B = Blue (chaos/breaking)

export interface HandRecord {
  id: string;
  outcome: Outcome;
  timestamp: number;
  source: 'manual' | 'screen' | 'camera' | 'image' | 'sample';
  predicted?: CoreOutcome | null;
  confidence?: number;
}

export interface BigRoadCell {
  outcome: CoreOutcome;
  ties: number;
  handIndex: number;
}

export interface BigRoadPlacement {
  row: number; // 0..5
  col: number;
  outcome: CoreOutcome;
  ties: number;
  handIndex: number;
}

export interface BigRoadColumn {
  outcome: CoreOutcome;
  count: number; // actual consecutive logical count (ties excluded)
}

export interface BeadCell {
  row: number; // 0..5
  col: number;
  outcome: Outcome;
  handIndex: number;
}

export interface DerivedCell {
  row: number; // 0..5
  col: number;
  color: DerivedColor;
}

export interface SignalVote {
  id: string;
  name: string;
  pick: CoreOutcome | 'WAIT';
  weight: number;
  strength: number; // 0..100
  reason: string;
}

export interface RoadPatternAnalysis {
  code: 'bet_b' | 'bet_p' | 'chop_1_1' | 'pair_2_2' | 'rhythm_1_2' | 'mixed' | 'waiting';
  name: string;
  stabilityPct: number; // 0..100
  columnLengths: number[];
  description: string;
  recommendedSide: CoreOutcome | 'WAIT';
}

export interface PredictionResult {
  pick: CoreOutcome | 'WAIT';
  confidence: number; // 0..100
  bankerProb: number; // 0..100 (excluding tie)
  playerProb: number; // 0..100 (excluding tie)
  tieProb: number; // 0..100 baseline adjusted
  signals: SignalVote[];
  summary: string;
  patternAnalysis: RoadPatternAnalysis;
  askBanker: {
    bigEye: DerivedColor | null;
    smallRoad: DerivedColor | null;
    cockroach: DerivedColor | null;
  };
  askPlayer: {
    bigEye: DerivedColor | null;
    smallRoad: DerivedColor | null;
    cockroach: DerivedColor | null;
  };
}

export interface TransitionMatrix {
  BB: number;
  BP: number;
  PB: number;
  PP: number;
}

export interface ShoeStats {
  total: number;
  banker: number;
  player: number;
  tie: number;
  decisive: number;
  bankerPct: number;
  playerPct: number;
  tiePct: number;
  currentStreakSide: CoreOutcome | null;
  currentStreakLen: number;
  maxBankerStreak: number;
  maxPlayerStreak: number;
  alternations: number;
  alternationRate: number;
  transitions: TransitionMatrix;
  recent10: Outcome[];
  predictedTotal: number;
  predictedHits: number;
  predictedHitRate: number;
}

export const OUTCOME_LABELS: Record<Outcome, string> = {
  B: 'Nhà Cái',
  P: 'Nhà Con',
  T: 'Hòa',
};

export const CORE_LABELS: Record<CoreOutcome, string> = {
  B: 'Nhà Cái (B)',
  P: 'Nhà Con (P)',
};

export const DEFAULT_SAMPLE_SHOE: Outcome[] = [
  'B', 'B', 'P', 'B', 'B', 'B', 'T', 'P',
  'P', 'B', 'P', 'P', 'P', 'P', 'B', 'B',
  'P', 'T', 'B', 'P', 'B', 'B', 'B', 'P',
  'P', 'B', 'T', 'P', 'P', 'B', 'B', 'B',
];

export const ROWS = 6;

/**
 * Normalizes arbitrary string tokens into valid Baccarat outcomes ('B' | 'P' | 'T').
 */
export function parseOutcomeSequence(raw: string): Outcome[] {
  const tokens = raw
    .toUpperCase()
    .replaceAll('BANKER', 'B')
    .replaceAll('PLAYER', 'P')
    .replaceAll('TIE', 'T')
    .replaceAll('CÁI', 'B')
    .replaceAll('CAI', 'B')
    .replaceAll('CON', 'P')
    .replaceAll('HÒA', 'T')
    .replaceAll('HOA', 'T')
    .match(/[BPT]/g);
  return (tokens ?? []) as Outcome[];
}

/**
 * Builds the 6-row column-major Bead Plate (Bảng Hạt).
 */
export function buildBeadPlate(outcomes: Outcome[]): BeadCell[] {
  return outcomes.map((outcome, idx) => ({
    col: Math.floor(idx / ROWS),
    row: idx % ROWS,
    outcome,
    handIndex: idx,
  }));
}

/**
 * Builds logical columns of the Big Road (excluding ties for structure,
 * tracking ties on the latest non-tie entry).
 */
export function buildLogicalColumns(outcomes: Outcome[]): BigRoadColumn[] {
  const cols: BigRoadColumn[] = [];
  for (const outcome of outcomes) {
    if (outcome === 'T') continue;
    const last = cols[cols.length - 1];
    if (last && last.outcome === outcome) {
      last.count += 1;
    } else {
      cols.push({ outcome, count: 1 });
    }
  }
  return cols;
}

/**
 * Builds exact visual grid placements for the Big Road (Cầu Chính),
 * including Dragon Tail turning right when reaching row 6 or a collision.
 */
export function buildBigRoad(outcomes: Outcome[]): {
  placements: BigRoadPlacement[];
  maxCol: number;
  leadingTies: number;
} {
  const occupied = new Map<string, BigRoadPlacement>();
  const placements: BigRoadPlacement[] = [];
  let maxCol = 0;
  let leadingTies = 0;
  let currentStartCol = -1;
  let currentRow = 0;
  let currentCol = 0;
  let lastOutcome: CoreOutcome | null = null;
  let lastPlacement: BigRoadPlacement | null = null;

  const key = (r: number, c: number) => `${r}:${c}`;

  for (let i = 0; i < outcomes.length; i += 1) {
    const o = outcomes[i];
    if (o === 'T') {
      if (lastPlacement) {
        lastPlacement.ties += 1;
      } else {
        leadingTies += 1;
      }
      continue;
    }

    if (lastOutcome === null) {
      currentStartCol = 0;
      currentCol = 0;
      currentRow = 0;
    } else if (o !== lastOutcome) {
      // Advance to the next free start column at row 0
      currentStartCol += 1;
      while (occupied.has(key(0, currentStartCol))) {
        currentStartCol += 1;
      }
      currentCol = currentStartCol;
      currentRow = 0;
    } else {
      // Same outcome: move down if possible, otherwise turn right (Dragon Tail)
      const belowRow = currentRow + 1;
      if (belowRow < ROWS && !occupied.has(key(belowRow, currentCol))) {
        currentRow = belowRow;
      } else {
        currentCol += 1;
      }
    }

    const placement: BigRoadPlacement = {
      row: currentRow,
      col: currentCol,
      outcome: o,
      ties: 0,
      handIndex: i,
    };
    occupied.set(key(currentRow, currentCol), placement);
    placements.push(placement);
    if (currentCol > maxCol) maxCol = currentCol;
    lastOutcome = o;
    lastPlacement = placement;
  }

  return { placements, maxCol, leadingTies };
}

/**
 * Generates derived road sequence ('R' | 'B') given logical Big Road columns and offset:
 * - offset = 1: Big Eye Boy (Cầu mắt to)
 * - offset = 2: Small Road (Cầu nhỏ)
 * - offset = 3: Cockroach Pig (Cầu gián)
 */
export function buildDerivedSequence(
  columns: BigRoadColumn[],
  offset: 1 | 2 | 3
): DerivedColor[] {
  const result: DerivedColor[] = [];
  for (let c = offset; c < columns.length; c += 1) {
    const colLen = columns[c].count;
    for (let r = 0; r < colLen; r += 1) {
      // Standard starting rule: skip row 0 of column `offset`
      if (c === offset && r === 0) continue;

      if (r === 0) {
        // Starting a new column: compare lengths of (c - 1) and (c - 1 - offset)
        const leftA = columns[c - 1]?.count ?? 0;
        const leftB = columns[c - 1 - offset]?.count ?? 0;
        result.push(leftA === leftB ? 'R' : 'B');
      } else {
        // Continuing down a column: compare cell existence at row r vs row r - 1 in column (c - offset)
        const refLen = columns[c - offset]?.count ?? 0;
        const hasCurr = refLen > r;
        const hasPrev = refLen > r - 1;
        // Same state (both exist or both empty) -> Red; otherwise Blue
        result.push(hasCurr === hasPrev ? 'R' : 'B');
      }
    }
  }
  return result;
}

/**
 * Places a derived color sequence into a 6-row grid (same column/dragon-tail logic).
 */
export function buildDerivedGrid(colors: DerivedColor[]): {
  cells: DerivedCell[];
  maxCol: number;
} {
  const occupied = new Set<string>();
  const cells: DerivedCell[] = [];
  let maxCol = 0;
  let startCol = -1;
  let row = 0;
  let col = 0;
  let last: DerivedColor | null = null;
  const key = (r: number, c: number) => `${r}:${c}`;

  for (const color of colors) {
    if (last === null) {
      startCol = 0;
      col = 0;
      row = 0;
    } else if (color !== last) {
      startCol += 1;
      while (occupied.has(key(0, startCol))) {
        startCol += 1;
      }
      col = startCol;
      row = 0;
    } else {
      const below = row + 1;
      if (below < ROWS && !occupied.has(key(below, col))) {
        row = below;
      } else {
        col += 1;
      }
    }
    occupied.add(key(row, col));
    cells.push({ row, col, color });
    if (col > maxCol) maxCol = col;
    last = color;
  }

  return { cells, maxCol };
}

/**
 * Computes comprehensive shoe statistics and transition probabilities.
 */
export function computeShoeStats(history: HandRecord[]): ShoeStats {
  let banker = 0;
  let player = 0;
  let tie = 0;
  let maxBankerStreak = 0;
  let maxPlayerStreak = 0;
  let curSide: CoreOutcome | null = null;
  let curLen = 0;
  let alternations = 0;
  let prevCore: CoreOutcome | null = null;
  let predictedTotal = 0;
  let predictedHits = 0;

  const transitions: TransitionMatrix = { BB: 0, BP: 0, PB: 0, PP: 0 };

  for (const h of history) {
    if (h.outcome === 'B') banker += 1;
    else if (h.outcome === 'P') player += 1;
    else tie += 1;

    if (h.predicted && h.outcome !== 'T') {
      predictedTotal += 1;
      if (h.predicted === h.outcome) predictedHits += 1;
    }

    if (h.outcome !== 'T') {
      if (prevCore !== null) {
        const k = `${prevCore}${h.outcome}` as keyof TransitionMatrix;
        transitions[k] += 1;
        if (prevCore !== h.outcome) alternations += 1;
      }
      prevCore = h.outcome;

      if (curSide === h.outcome) {
        curLen += 1;
      } else {
        curSide = h.outcome;
        curLen = 1;
      }
      if (h.outcome === 'B' && curLen > maxBankerStreak) maxBankerStreak = curLen;
      if (h.outcome === 'P' && curLen > maxPlayerStreak) maxPlayerStreak = curLen;
    }
  }

  const total = history.length;
  const decisive = banker + player;
  const pairs = transitions.BB + transitions.BP + transitions.PB + transitions.PP;

  return {
    total,
    banker,
    player,
    tie,
    decisive,
    bankerPct: decisive > 0 ? (banker / decisive) * 100 : 0,
    playerPct: decisive > 0 ? (player / decisive) * 100 : 0,
    tiePct: total > 0 ? (tie / total) * 100 : 0,
    currentStreakSide: curSide,
    currentStreakLen: curLen,
    maxBankerStreak,
    maxPlayerStreak,
    alternations,
    alternationRate: pairs > 0 ? (alternations / pairs) * 100 : 0,
    transitions,
    recent10: history.slice(-10).map((h) => h.outcome),
    predictedTotal,
    predictedHits,
    predictedHitRate: predictedTotal > 0 ? (predictedHits / predictedTotal) * 100 : 0,
  };
}

function getNextDerivedColor(outcomes: Outcome[], nextSide: CoreOutcome, offset: 1 | 2 | 3): DerivedColor | null {
  const before = buildDerivedSequence(buildLogicalColumns(outcomes), offset);
  const after = buildDerivedSequence(buildLogicalColumns([...outcomes, nextSide]), offset);
  if (after.length <= before.length) return null;
  return after[after.length - 1];
}

/**
 * Multi-signal statistical Baccarat next-hand analyzer.
 * IMPORTANT: Always grounds baseline probability in standard 8-deck Baccarat odds
 * (B ~50.68%, P ~49.32% excluding ties) and modulates gently with roadmap heuristics.
 */
export function predictNextHand(outcomes: Outcome[]): PredictionResult {
  const columns = buildLogicalColumns(outcomes);
  const coreOutcomes = outcomes.filter((o): o is CoreOutcome => o !== 'T');

  const askBanker = {
    bigEye: getNextDerivedColor(outcomes, 'B', 1),
    smallRoad: getNextDerivedColor(outcomes, 'B', 2),
    cockroach: getNextDerivedColor(outcomes, 'B', 3),
  };
  const askPlayer = {
    bigEye: getNextDerivedColor(outcomes, 'P', 1),
    smallRoad: getNextDerivedColor(outcomes, 'P', 2),
    cockroach: getNextDerivedColor(outcomes, 'P', 3),
  };

  if (coreOutcomes.length < 3) {
    return {
      pick: 'WAIT',
      confidence: 50,
      bankerProb: 50.7,
      playerProb: 49.3,
      tieProb: 9.5,
      signals: [
        {
          id: 'baseline',
          name: 'Xác suất gốc 8 bộ bài',
          pick: 'WAIT',
          weight: 100,
          strength: 50,
          reason: `Cần ít nhất 3 ván B/P để kích hoạt phân tích cầu (hiện có ${coreOutcomes.length}).`,
        },
      ],
      summary: 'Chưa đủ dữ liệu bảng cầu. Hãy nhập hoặc quét thêm vài ván để bắt đầu phân tích.',
      patternAnalysis: analyzeRoadPattern(columns),
      askBanker,
      askPlayer,
    };
  }

  // Signal 1: Markov 1st-order transition probability from the latest core outcome
  const last = coreOutcomes[coreOutcomes.length - 1];
  let sameCount = 0;
  let flipCount = 0;
  for (let i = 1; i < coreOutcomes.length; i += 1) {
    if (coreOutcomes[i - 1] === last) {
      if (coreOutcomes[i] === last) sameCount += 1;
      else flipCount += 1;
    }
  }
  const transTotal = sameCount + flipCount;
  const smoothedSame = (sameCount + 1) / (transTotal + 2);
  const opposite: CoreOutcome = last === 'B' ? 'P' : 'B';
  const markovPick: CoreOutcome | 'WAIT' =
    Math.abs(smoothedSame - 0.5) < 0.04 ? 'WAIT' : smoothedSame > 0.5 ? last : opposite;
  const markovStrength = Math.round(Math.min(82, 50 + Math.abs(smoothedSame - 0.5) * 80));

  // Signal 2: Streak momentum vs. alternating chop (Cầu bệt vs. Cầu 1-1)
  const lastCol = columns[columns.length - 1];
  const recentCols = columns.slice(-6);
  const singleColCount = recentCols.filter((c) => c.count === 1).length;
  let patternPick: CoreOutcome | 'WAIT' = 'WAIT';
  let patternStrength = 52;
  let patternReason = 'Nhịp cầu chưa tạo xu hướng rõ ràng.';

  if (lastCol && lastCol.count >= 4) {
    patternPick = lastCol.outcome;
    patternStrength = Math.min(78, 56 + (lastCol.count - 3) * 6);
    patternReason = `Đang có dây bệt ${lastCol.outcome === 'B' ? 'Nhà Cái' : 'Nhà Con'} (${lastCol.count} tay liên tiếp).`;
  } else if (recentCols.length >= 4 && singleColCount >= recentCols.length - 1) {
    patternPick = opposite;
    patternStrength = 66;
    patternReason = `Nhịp đảo chiều 1-1 xuất hiện ${singleColCount}/${recentCols.length} cột gần nhất.`;
  } else if (lastCol && lastCol.count === 2 && columns.length >= 3) {
    const prevLen = columns[columns.length - 2].count;
    if (prevLen === 2) {
      patternPick = opposite;
      patternStrength = 62;
      patternReason = 'Mô hình cầu đôi (2-2) đang lặp lại ở các cột gần nhất.';
    }
  }

  // Signal 3: Recent window balance (last 12 hands mean-reversion vs dominance)
  const window12 = coreOutcomes.slice(-12);
  const bIn12 = window12.filter((x) => x === 'B').length;
  const pIn12 = window12.length - bIn12;
  const diff12 = bIn12 - pIn12;
  let balancePick: CoreOutcome | 'WAIT' = 'WAIT';
  let balanceStrength = 50;
  let balanceReason = `12 ván gần nhất cân bằng (${bIn12}B / ${pIn12}P).`;
  if (Math.abs(diff12) >= 4) {
    balancePick = diff12 > 0 ? 'B' : 'P';
    balanceStrength = Math.min(72, 52 + Math.abs(diff12) * 3);
    balanceReason = `Lệch nhịp 12 ván gần nhất (${bIn12}B / ${pIn12}P), ưu tiên theo bên đang giữ ưu thế.`;
  }

  // Signal 4: Derived roads consensus ("Hỏi đường" B vs P favoring Red/repeating consistency)
  const bankerRedVotes = [askBanker.bigEye, askBanker.smallRoad, askBanker.cockroach].filter(
    (c) => c === 'R'
  ).length;
  const playerRedVotes = [askPlayer.bigEye, askPlayer.smallRoad, askPlayer.cockroach].filter(
    (c) => c === 'R'
  ).length;
  const derivedAvailable =
    [askBanker.bigEye, askBanker.smallRoad, askBanker.cockroach].filter(Boolean).length;

  let derivedPick: CoreOutcome | 'WAIT' = 'WAIT';
  let derivedStrength = 50;
  let derivedReason = 'Chưa đủ cột để kích hoạt 3 bảng cầu phụ.';
  if (derivedAvailable > 0) {
    if (bankerRedVotes > playerRedVotes) {
      derivedPick = 'B';
      derivedStrength = 54 + (bankerRedVotes - playerRedVotes) * 7;
      derivedReason = `Hỏi đường phụ: cửa Cái cho ${bankerRedVotes}/${derivedAvailable} tín hiệu Đỏ (ổn định).`;
    } else if (playerRedVotes > bankerRedVotes) {
      derivedPick = 'P';
      derivedStrength = 54 + (playerRedVotes - bankerRedVotes) * 7;
      derivedReason = `Hỏi đường phụ: cửa Con cho ${playerRedVotes}/${derivedAvailable} tín hiệu Đỏ (ổn định).`;
    } else {
      derivedReason = `3 bảng cầu phụ đang chia đều tín hiệu (Cái ${bankerRedVotes} · Con ${playerRedVotes}).`;
    }
  }

  const signals: SignalVote[] = [
    {
      id: 'markov',
      name: 'Chuyển trạng thái Markov',
      pick: markovPick,
      weight: 30,
      strength: markovStrength,
      reason:
        transTotal > 0
          ? `Sau ${last}, giữ nguyên ${sameCount} lần · đổi chiều ${flipCount} lần.`
          : 'Đang thu thập thêm dữ liệu chuyển tiếp.',
    },
    {
      id: 'pattern',
      name: 'Nhịp cầu chính',
      pick: patternPick,
      weight: 30,
      strength: patternStrength,
      reason: patternReason,
    },
    {
      id: 'derived',
      name: 'Đồng thuận 3 cầu phụ',
      pick: derivedPick,
      weight: 25,
      strength: derivedStrength,
      reason: derivedReason,
    },
    {
      id: 'balance',
      name: 'Động lượng 12 ván gần',
      pick: balancePick,
      weight: 15,
      strength: balanceStrength,
      reason: balanceReason,
    },
  ];

  // Combine weighted votes around true Baccarat base odds (Banker slight natural edge)
  let score = 0.014; // +1.4% baseline Banker edge in decisive hands
  for (const s of signals) {
    if (s.pick === 'WAIT') continue;
    const edge = (s.strength - 50) / 100; // 0..0.32
    const contribution = edge * (s.weight / 100) * 1.45;
    score += s.pick === 'B' ? contribution : -contribution;
  }

  // Clamp responsibly so UI never exaggerates certainty
  score = Math.max(-0.22, Math.min(0.22, score));
  const bankerProb = Number(((0.5 + score) * 100).toFixed(1));
  const playerProb = Number((100 - bankerProb).toFixed(1));
  const tieCount = outcomes.filter((o) => o === 'T').length;
  const empiricalTie = outcomes.length >= 10 ? tieCount / outcomes.length : 0.095;
  const tieProb = Number(((0.095 * 0.65 + empiricalTie * 0.35) * 100).toFixed(1));

  const absDiff = Math.abs(bankerProb - playerProb);
  const pick: CoreOutcome | 'WAIT' =
    absDiff < 3.5 ? 'WAIT' : bankerProb > playerProb ? 'B' : 'P';
  const confidence = Math.round(Math.min(76, 50 + absDiff * 0.72));

  const activeVotes = signals.filter((s) => s.pick === pick).length;
  const opposingVotes = signals.filter((s) => s.pick !== 'WAIT' && s.pick !== pick).length;
  const neutralVotes = signals.filter((s) => s.pick === 'WAIT').length;

  const summary =
    pick === 'WAIT'
      ? 'Các chỉ báo thống kê chưa hội tụ đủ mạnh. Khuyến nghị theo dõi thêm 1–2 ván trước khi ra quyết định.'
      : activeVotes === 1 && opposingVotes === 0
      ? `Nghiêng nhẹ về ${pick === 'B' ? 'Nhà Cái (B)' : 'Nhà Con (P)'} theo 1 chỉ báo chủ đạo (${neutralVotes} chỉ báo trung lập).`
      : `Ưu tiên tham khảo ${pick === 'B' ? 'Nhà Cái (B)' : 'Nhà Con (P)'} dựa trên đồng thuận ${activeVotes}/4 mô hình phân tích cầu.`;

  const patternAnalysis = analyzeRoadPattern(columns);

  return {
    pick,
    confidence,
    bankerProb,
    playerProb,
    tieProb,
    signals,
    summary,
    patternAnalysis,
    askBanker,
    askPlayer,
  };
}

/**
 * Returns the side with the highest estimated win probability (B or P),
 * along with its probability, edge margin, and whether signals are decisive.
 */
export function getHighestProbabilitySide(prediction: PredictionResult): {
  side: CoreOutcome;
  prob: number;
  margin: number;
  isDecisive: boolean;
} {
  const side: CoreOutcome = prediction.bankerProb >= prediction.playerProb ? 'B' : 'P';
  const prob = side === 'B' ? prediction.bankerProb : prediction.playerProb;
  const margin = Number(Math.abs(prediction.bankerProb - prediction.playerProb).toFixed(1));
  const isDecisive = prediction.pick === 'B' || prediction.pick === 'P';
  return { side, prob, margin, isDecisive };
}

/**
 * Classifies the active Big Road column pattern into common Baccarat roadmap types.
 */
export function analyzeRoadPattern(columns: BigRoadColumn[]): RoadPatternAnalysis {
  const recentCols = columns.slice(-6);
  const lengths = recentCols.map((c) => c.count);
  const totalHands = columns.reduce((acc, c) => acc + c.count, 0);

  if (totalHands < 3 || columns.length === 0) {
    return {
      code: 'waiting',
      name: 'Đang chờ dữ liệu cầu',
      stabilityPct: 0,
      columnLengths: lengths,
      description: 'Cần tối thiểu 3 ván B/P để nhận diện mẫu cầu chính.',
      recommendedSide: 'WAIT',
    };
  }

  const last = columns[columns.length - 1];
  const opposite: CoreOutcome = last.outcome === 'B' ? 'P' : 'B';

  // 1. Long streak (Cầu bệt >= 4)
  if (last.count >= 4) {
    const stabilityPct = Math.min(92, 66 + (last.count - 4) * 7);
    return {
      code: last.outcome === 'B' ? 'bet_b' : 'bet_p',
      name: `Cầu bệt ${last.outcome === 'B' ? 'Nhà Cái' : 'Nhà Con'} ×${last.count}`,
      stabilityPct,
      columnLengths: lengths,
      description: `Cột cuối kéo dài ${last.count} tay liên tiếp cùng cửa ${
        last.outcome === 'B' ? 'Cái (B)' : 'Con (P)'
      }.`,
      recommendedSide: last.outcome,
    };
  }

  // 2. Chop 1-1 (Đảo chiều liên tục)
  const singleCount = recentCols.filter((c) => c.count === 1).length;
  if (recentCols.length >= 4 && singleCount >= recentCols.length - 1) {
    const ratio = singleCount / recentCols.length;
    return {
      code: 'chop_1_1',
      name: 'Cầu đảo chiều 1-1',
      stabilityPct: Math.round(58 + ratio * 26),
      columnLengths: lengths,
      description: `${singleCount}/${recentCols.length} cột gần nhất đổi cửa ngay sau 1 ván.`,
      recommendedSide: opposite,
    };
  }

  // 3. Pair 2-2 (Cầu đôi)
  if (recentCols.length >= 3) {
    const last3 = recentCols.slice(-3);
    const twosInLast3 = last3.filter((c) => c.count === 2).length;
    if (twosInLast3 >= 2 && last.count <= 2 && columns[columns.length - 2]?.count === 2) {
      return {
        code: 'pair_2_2',
        name: 'Cầu đôi 2-2',
        stabilityPct: twosInLast3 === 3 ? 76 : 64,
        columnLengths: lengths,
        description: `Nhịp cột gần đây tạo cặp 2 (${lengths.join('-')}).`,
        recommendedSide: last.count === 2 ? opposite : last.outcome,
      };
    }
  }

  // 4. Alternating 1-2 / 2-1 rhythm
  if (recentCols.length >= 4) {
    const tail4 = recentCols.slice(-4).map((c) => c.count);
    const isOneTwo =
      (tail4[0] === 1 && tail4[1] === 2 && tail4[2] === 1 && tail4[3] <= 2) ||
      (tail4[0] === 2 && tail4[1] === 1 && tail4[2] === 2 && tail4[3] === 1);
    if (isOneTwo) {
      const expect = last.count === 1 && columns[columns.length - 2]?.count === 2 ? opposite : last.outcome;
      return {
        code: 'rhythm_1_2',
        name: 'Cầu nhịp 1-2 / 2-1',
        stabilityPct: 68,
        columnLengths: lengths,
        description: `Chuỗi độ dài cột luân phiên 1 và 2 (${tail4.join('-')}).`,
        recommendedSide: expect,
      };
    }
  }

  // Default mixed state
  const avgLen = lengths.reduce((a, b) => a + b, 0) / lengths.length;
  return {
    code: 'mixed',
    name: 'Cầu biến thiên (chưa thành khuôn)',
    stabilityPct: Math.round(Math.max(38, Math.min(56, 48 + (avgLen - 1.5) * 4))),
    columnLengths: lengths,
    description: `Chuỗi cột gần nhất: ${lengths.join('-')} — nhịp chưa lặp lại đều.`,
    recommendedSide: 'WAIT',
  };
}
