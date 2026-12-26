import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  GripHorizontal,
  Layers,
  Monitor,
  PictureInPicture2,
  Undo2,
  X,
} from 'lucide-react';
import {
  buildBigRoad,
  getHighestProbabilitySide,
  type Outcome,
  type PredictionResult,
} from '../lib/baccarat';
import { normalizeSurgeRatio } from '../lib/fastLiveScanner';
import { useBackgroundTicker } from '../hooks/useBackgroundTicker';

export interface LiveMonitorStatus {
  active: boolean;
  streamConnected?: boolean;
  mode: 'rapid' | 'ai';
  latencyMs: number | null;
  lastOutcome: Outcome | null;
  lastOutcomeAt: number | null;
  deltaRed?: number;
  deltaBlue?: number;
  deltaGreen?: number;
  sensitivityDelta?: number;
}

interface FloatingOverlayHUDProps {
  prediction: PredictionResult;
  outcomes: Outcome[];
  totalHands: number;
  isOpen: boolean;
  monitorStatus?: LiveMonitorStatus;
  onClose: () => void;
  onQuickAdd: (outcome: Outcome) => void;
  onUndo?: () => void;
  onRequestScreenShare?: () => void;
}

const MINI_ROAD_ROWS = 6;
const MINI_ROAD_COLS = 12;

/**
 * Draws the live Baccarat % HUD + recent roadmap beads onto an offscreen canvas
 * so Video Picture-in-Picture works universally across browsers as an always-on-top
 * floating window directly over any game app.
 */
function renderHudCanvas(
  canvas: HTMLCanvasElement,
  prediction: PredictionResult,
  outcomes: Outcome[],
  totalHands: number,
  monitorStatus?: LiveMonitorStatus,
  pulsePhase = 0
) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  const isLive = Boolean(monitorStatus?.active);
  const justDetected = Boolean(
    monitorStatus?.lastOutcome &&
      monitorStatus.lastOutcomeAt &&
      Date.now() - monitorStatus.lastOutcomeAt < 3500
  );

  // Dark studio background
  ctx.fillStyle = '#0B0F14';
  ctx.fillRect(0, 0, w, h);

  // Outer accent border (flashes emerald/rose/blue on live auto-detection)
  const flashColor =
    monitorStatus?.lastOutcome === 'B'
      ? '#F43F5E'
      : monitorStatus?.lastOutcome === 'P'
      ? '#3B82F6'
      : '#10B981';
  ctx.strokeStyle = justDetected
    ? flashColor
    : prediction.pick === 'B'
    ? '#E11D48'
    : prediction.pick === 'P'
    ? '#2563EB'
    : '#334155';
  ctx.lineWidth = justDetected ? 6 : 4;
  ctx.strokeRect(2, 2, w - 4, h - 4);

  // Live indicator pulsing dot + top meta line
  const dotRadius = isLive ? (pulsePhase % 2 === 0 ? 5.2 : 3.8) : 4.5;
  ctx.beginPath();
  ctx.arc(22, 24, dotRadius, 0, Math.PI * 2);
  ctx.fillStyle = isLive ? '#10B981' : monitorStatus?.streamConnected ? '#F59E0B' : '#64748B';
  ctx.fill();

  ctx.fillStyle = '#CBD5E1';
  ctx.font = '600 13px "Plus Jakarta Sans", sans-serif';
  const liveText = isLive
    ? monitorStatus?.mode === 'rapid'
      ? `LIVE 0.25s${monitorStatus.latencyMs ? ` · ${monitorStatus.latencyMs}ms` : ''}`
      : 'LIVE AI'
    : monitorStatus?.streamConnected
    ? 'ĐÃ KẾT NỐI · TẠM DỪNG'
    : `Ván #${totalHands + 1}`;
  ctx.fillText(`BaccaLens · ${liveText}`, 33, 28);

  // Pattern label right-aligned
  ctx.textAlign = 'right';
  ctx.fillStyle = '#94A3B8';
  ctx.font = '500 12px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(prediction.patternAnalysis.name.slice(0, 24), w - 18, 28);
  ctx.textAlign = 'left';

  // Auto-detection flash banner strip (replaces top margin cleanly when active)
  const contentOffsetY = justDetected ? 12 : 0;
  if (justDetected && monitorStatus?.lastOutcome) {
    ctx.fillStyle =
      monitorStatus.lastOutcome === 'B'
        ? '#4C0519'
        : monitorStatus.lastOutcome === 'P'
        ? '#172554'
        : '#022C22';
    ctx.beginPath();
    ctx.roundRect(18, 38, w - 36, 20, 5);
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.textAlign = 'center';
    ctx.font = '700 11px "Plus Jakarta Sans", sans-serif';
    const label =
      monitorStatus.lastOutcome === 'B'
        ? 'NHÀ CÁI (B)'
        : monitorStatus.lastOutcome === 'P'
        ? 'NHÀ CON (P)'
        : 'HÒA (T)';
    ctx.fillText(`VỪA BẮT: ${label} · ĐÃ TỰ ĐỘNG CẬP NHẬT DỰ ĐOÁN`, w / 2, 52);
    ctx.textAlign = 'left';
  }

  // Dominant highest-probability pick badge
  const top = getHighestProbabilitySide(prediction);
  const topIsB = top.side === 'B';
  ctx.fillStyle = topIsB ? '#E11D48' : '#2563EB';
  ctx.beginPath();
  ctx.roundRect(18, 48 + contentOffsetY, 58, 58, 12);
  ctx.fill();

  ctx.fillStyle = '#FFFFFF';
  ctx.textAlign = 'center';
  ctx.font = '700 28px "JetBrains Mono", monospace';
  ctx.fillText(top.side, 47, 87 + contentOffsetY);
  ctx.textAlign = 'left';

  // Main headline + dominant %
  ctx.fillStyle = topIsB ? '#FB7185' : '#60A5FA';
  ctx.font = '700 22px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(
    topIsB ? 'Nhà Cái (B)' : 'Nhà Con (P)',
    90,
    72 + contentOffsetY
  );

  ctx.fillStyle = '#FFFFFF';
  ctx.font = '700 22px "JetBrains Mono", monospace';
  ctx.fillText(`${top.prob.toFixed(1)}%`, 90, 100 + contentOffsetY);

  ctx.fillStyle = '#94A3B8';
  ctx.font = '500 11px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(
    `${top.isDecisive ? 'Cao nhất' : 'Tạm nghiêng'} · Ổn định ${
      prediction.patternAnalysis.stabilityPct
    }%`,
    180,
    98 + contentOffsetY
  );

  // Probability bar
  const barX = 18;
  const barY = 118 + contentOffsetY;
  const barW = w - 36;
  const barH = 10;
  const bWidth = (barW * prediction.bankerProb) / 100;

  ctx.fillStyle = '#1E293B';
  ctx.beginPath();
  ctx.roundRect(barX, barY, barW, barH, 5);
  ctx.fill();

  ctx.fillStyle = '#E11D48';
  ctx.beginPath();
  ctx.roundRect(barX, barY, Math.max(4, bWidth), barH, 5);
  ctx.fill();

  ctx.fillStyle = '#2563EB';
  ctx.beginPath();
  ctx.roundRect(barX + bWidth, barY, Math.max(4, barW - bWidth), barH, 5);
  ctx.fill();

  // Bottom 3-way % readout
  const readoutY = 148 + contentOffsetY;
  ctx.font = '600 13px "JetBrains Mono", monospace';
  ctx.fillStyle = '#FB7185';
  ctx.fillText(`B: ${prediction.bankerProb.toFixed(1)}%`, 18, readoutY);

  ctx.textAlign = 'center';
  ctx.fillStyle = '#34D399';
  ctx.fillText(`T: ${prediction.tieProb.toFixed(1)}%`, w / 2, readoutY);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#60A5FA';
  ctx.fillText(`P: ${prediction.playerProb.toFixed(1)}%`, w - 18, readoutY);
  ctx.textAlign = 'left';

  // Divider above live recent bead strip
  ctx.strokeStyle = '#1E293B';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(18, 162 + contentOffsetY);
  ctx.lineTo(w - 18, 162 + contentOffsetY);
  ctx.stroke();

  // Mini live roadmap strip (last 12 hands)
  ctx.fillStyle = '#64748B';
  ctx.font = '500 11px "Plus Jakarta Sans", sans-serif';
  ctx.fillText('Cầu gần:', 18, 188 + contentOffsetY);

  const recent = outcomes.slice(-12);
  const startX = 82;
  const stepX = 27;
  for (let i = 0; i < recent.length; i += 1) {
    const o = recent[i];
    const cx = startX + i * stepX;
    const cy = 184 + contentOffsetY;
    ctx.beginPath();
    ctx.arc(cx, cy, 9.5, 0, Math.PI * 2);
    ctx.fillStyle = o === 'B' ? '#E11D48' : o === 'P' ? '#2563EB' : '#059669';
    ctx.fill();

    if (i === recent.length - 1) {
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }

    ctx.fillStyle = '#FFFFFF';
    ctx.textAlign = 'center';
    ctx.font = '700 10px "JetBrains Mono", monospace';
    ctx.fillText(o, cx, cy + 3.5);
  }
  ctx.textAlign = 'left';

  // Footer: live 3-color surge meters in rapid mode, or connection hint
  const meterY = h - 22;
  if (isLive && monitorStatus?.mode === 'rapid') {
    const thresh = monitorStatus.sensitivityDelta ?? 0.045;
    const items = [
      { label: 'Đỏ/B', val: normalizeSurgeRatio(monitorStatus.deltaRed ?? 0, thresh), color: '#F43F5E', x: 18 },
      { label: 'Xanh/P', val: normalizeSurgeRatio(monitorStatus.deltaBlue ?? 0, thresh), color: '#3B82F6', x: 148 },
      { label: 'Lá/T', val: normalizeSurgeRatio(monitorStatus.deltaGreen ?? 0, thresh), color: '#10B981', x: 282 },
    ];
    for (const item of items) {
      ctx.fillStyle = '#94A3B8';
      ctx.font = '500 10px "Plus Jakarta Sans", sans-serif';
      ctx.fillText(item.label, item.x, meterY);

      const mx = item.x + 40;
      const mw = 74;
      ctx.fillStyle = '#1E293B';
      ctx.beginPath();
      ctx.roundRect(mx, meterY - 7, mw, 7, 3.5);
      ctx.fill();

      if (item.val > 0) {
        ctx.fillStyle = item.color;
        ctx.beginPath();
        ctx.roundRect(mx, meterY - 7, Math.max(4, mw * item.val), 7, 3.5);
        ctx.fill();
      }
    }
  } else {
    ctx.fillStyle = isLive ? '#34D399' : '#94A3B8';
    ctx.font = '500 11px "Plus Jakarta Sans", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(
      isLive
        ? 'Đang tự động quét bảng cầu nền và cập nhật dự đoán...'
        : monitorStatus?.streamConnected
        ? 'Nguồn đã kết nối · Bật "Bắt đầu tự bắt" để tự dự đoán'
        : 'Chưa chia sẻ màn hình · Quay lại tab bấm "Màn hình"',
      w / 2,
      meterY
    );
    ctx.textAlign = 'left';
  }
}

export function FloatingOverlayHUD({
  prediction,
  outcomes,
  totalHands,
  isOpen,
  monitorStatus,
  onClose,
  onQuickAdd,
  onUndo,
  onRequestScreenShare,
}: FloatingOverlayHUDProps) {
  const [expanded, setExpanded] = useState(() =>
    typeof window === 'undefined' ? true : window.innerWidth >= 640
  );
  const [position, setPosition] = useState<{ x: number; y: number }>(() => {
    if (typeof window === 'undefined') return { x: 20, y: 80 };
    const bottomReserve = window.innerWidth < 768 ? 72 : 16;
    const estHeight = window.innerWidth >= 640 ? 460 : 245;
    const x = Math.max(8, window.innerWidth - 320);
    const y = Math.max(68, window.innerHeight - estHeight - bottomReserve);
    return { x, y };
  });
  const [opacity, setOpacity] = useState(1);
  const [pipActive, setPipActive] = useState(false);
  const [pipError, setPipError] = useState<string | null>(null);
  const pulsePhaseRef = useRef(0);
  const wakeLockRef = useRef<{ release: () => Promise<void> } | null>(null);
  const dragRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(
    null
  );
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  // Keep canvas PiP frame alive smoothly even when tab is behind the game window
  const drawPiPFrame = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    pulsePhaseRef.current = (pulsePhaseRef.current + 1) % 60;
    renderHudCanvas(
      canvas,
      prediction,
      outcomes,
      totalHands,
      monitorStatus,
      pulsePhaseRef.current
    );
  }, [prediction, outcomes, totalHands, monitorStatus]);

  // Background-resilient Web Worker ticker keeps PiP heartbeat & flash alert live
  useBackgroundTicker(pipActive, 450, drawPiPFrame);

  // Keep device screen awake while PiP is actively floating over the game
  useEffect(() => {
    let active = true;
    const nav = navigator as Navigator & {
      wakeLock?: { request: (type: 'screen') => Promise<{ release: () => Promise<void> }> };
    };
    if (pipActive && nav.wakeLock) {
      nav.wakeLock
        .request('screen')
        .then((sentinel) => {
          if (active) {
            wakeLockRef.current = sentinel;
          } else {
            void sentinel.release().catch(() => {});
          }
        })
        .catch(() => {
          // Wake Lock optional
        });
    }
    return () => {
      active = false;
      if (wakeLockRef.current) {
        void wakeLockRef.current.release().catch(() => {});
        wakeLockRef.current = null;
      }
    };
  }, [pipActive]);

  // Build compact mini Big Road window for the overlay
  const miniRoad = useMemo(() => {
    const grid = buildBigRoad(outcomes);
    const totalCols = grid.placements.length > 0 ? grid.maxCol + 1 : 0;
    const startCol = Math.max(0, totalCols - MINI_ROAD_COLS);
    const visibleCols = Math.max(MINI_ROAD_COLS, totalCols - startCol);
    const map = new Map<string, (typeof grid.placements)[number]>();
    for (const c of grid.placements) {
      if (c.col >= startCol) {
        map.set(`${c.row}:${c.col - startCol}`, c);
      }
    }
    return { cols: visibleCols, map };
  }, [outcomes]);

  // Keep canvas PiP frame live whenever prediction, outcomes, or monitor status changes
  useEffect(() => {
    drawPiPFrame();
  }, [drawPiPFrame, isOpen]);

  const clampPosition = useCallback((x: number, y: number, isExpanded: boolean) => {
    if (typeof window === 'undefined') return { x, y };
    const hudW = Math.min(304, window.innerWidth - 16);
    const bottomReserve = window.innerWidth < 768 ? 68 : 12;
    const estHeight = isExpanded ? 460 : 245;
    return {
      x: Math.max(8, Math.min(window.innerWidth - hudW - 8, x)),
      y: Math.max(64, Math.min(window.innerHeight - estHeight - bottomReserve, y)),
    };
  }, []);

  // Re-clamp HUD position inside viewport on resize or expand/collapse
  useEffect(() => {
    const applyClamp = () => {
      setPosition((pos) => clampPosition(pos.x, pos.y, expanded));
    };
    applyClamp();
    window.addEventListener('resize', applyClamp);
    return () => window.removeEventListener('resize', applyClamp);
  }, [expanded, clampPosition]);

  const stopPip = useCallback(async () => {
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
      }
    } catch {
      // ignore
    }
    setPipActive(false);
  }, []);

  const togglePictureInPicture = useCallback(async () => {
    setPipError(null);
    if (pipActive) {
      await stopPip();
      return;
    }

    const canvas = canvasRef.current;
    const video = videoRef.current;
    if (!canvas || !video) return;

    if (!document.pictureInPictureEnabled || typeof video.requestPictureInPicture !== 'function') {
      setPipError(
        'Trình duyệt hiện tại không hỗ trợ Picture-in-Picture. Hãy dùng khung nổi ngay trên trang hoặc xuất APK có quyền SYSTEM_ALERT_WINDOW.'
      );
      return;
    }

    try {
      renderHudCanvas(canvas, prediction, outcomes, totalHands, monitorStatus, pulsePhaseRef.current);
      if (!video.srcObject) {
        const stream = canvas.captureStream(12);
        video.srcObject = stream;
      }
      await video.play();
      await video.requestPictureInPicture();
      setPipActive(true);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Không thể bật cửa sổ nổi.';
      setPipError(`Không thể mở Picture-in-Picture: ${msg}`);
    }
  }, [pipActive, prediction, outcomes, totalHands, monitorStatus, stopPip]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    const onLeave = () => setPipActive(false);
    video.addEventListener('leavepictureinpicture', onLeave);
    return () => video.removeEventListener('leavepictureinpicture', onLeave);
  }, []);

  const onDragStart = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button, input')) return;
    dragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      origX: position.x,
      origY: position.y,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const onDragMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = dragRef.current;
    if (!d) return;
    setPosition(
      clampPosition(d.origX + (e.clientX - d.startX), d.origY + (e.clientY - d.startY), expanded)
    );
  };

  const onDragEnd = () => {
    dragRef.current = null;
  };

  const top = getHighestProbabilitySide(prediction);
  const topIsBanker = top.side === 'B';
  const isLive = Boolean(monitorStatus?.active);
  const recentBeads = outcomes.slice(-10);
  const justDetected =
    monitorStatus?.lastOutcome &&
    monitorStatus.lastOutcomeAt &&
    Date.now() - monitorStatus.lastOutcomeAt < 3500;

  return (
    <>
      {/* Hidden offscreen canvas + video powering real OS-level Picture-in-Picture overlay */}
      <canvas ref={canvasRef} width={420} height={248} className="hidden" aria-hidden="true" />
      <video ref={videoRef} muted playsInline className="hidden" aria-hidden="true" />

      {isOpen && (
        <aside
          aria-label="Khung nổi phân tích trực tiếp trong game"
          data-testid="floating-overlay-hud"
          style={{ left: position.x, top: position.y, opacity }}
          className="fixed z-50 w-[min(304px,calc(100vw-16px))] overflow-hidden rounded-2xl border border-slate-700 bg-[#0B0F14] text-slate-100 shadow-2xl transition-opacity"
        >
          {/* Draggable header */}
          <div
            onPointerDown={onDragStart}
            onPointerMove={onDragMove}
            onPointerUp={onDragEnd}
            onPointerCancel={onDragEnd}
            className="flex cursor-grab items-center justify-between gap-2 border-b border-slate-800 px-3 py-2 active:cursor-grabbing touch-none select-none"
          >
            <div className="flex min-w-0 items-center gap-1.5 text-xs font-semibold text-slate-200">
              <GripHorizontal className="h-4 w-4 shrink-0 text-slate-400" />
              <span
                className={`h-2 w-2 shrink-0 rounded-full ${
                  isLive ? 'bg-emerald-400 animate-pulse' : 'bg-slate-500'
                }`}
              />
              <span className="truncate">
                {isLive
                  ? monitorStatus?.mode === 'rapid'
                    ? `LIVE 0.25s · #${totalHands + 1}`
                    : `LIVE AI · #${totalHands + 1}`
                  : `HUD nổi · Ván #${totalHands + 1}`}
              </span>
            </div>
            <div className="flex shrink-0 items-center gap-0.5">
              <button
                type="button"
                onClick={() => setExpanded((v) => !v)}
                title={expanded ? 'Thu gọn bảng cầu' : 'Mở rộng bảng cầu trong HUD'}
                aria-label={expanded ? 'Thu gọn bảng cầu' : 'Mở rộng bảng cầu'}
                className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                {expanded ? (
                  <ChevronUp className="h-3.5 w-3.5" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5" />
                )}
              </button>
              <button
                type="button"
                onClick={() => void togglePictureInPicture()}
                title="Bật cửa sổ nổi luôn trên cùng (Picture-in-Picture) đè lên game"
                aria-label="Bật cửa sổ nổi Picture-in-Picture"
                className={`inline-flex h-7 w-7 items-center justify-center rounded-md transition ${
                  pipActive
                    ? 'bg-emerald-600 text-white'
                    : 'text-slate-400 hover:bg-slate-800 hover:text-white'
                }`}
              >
                <PictureInPicture2 className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={onClose}
                aria-label="Đóng khung nổi"
                className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* Body: instant % readout + live in-game roadmap */}
          <div className="space-y-2.5 p-3">
            {/* Live detection flash banner */}
            {justDetected && monitorStatus?.lastOutcome && (
              <div className="flex items-center justify-between rounded-lg border border-emerald-500/40 bg-emerald-950/60 px-2.5 py-1 text-[11px] font-medium text-emerald-300">
                <span>
                  Vừa bắt được:{' '}
                  {monitorStatus.lastOutcome === 'B'
                    ? 'Nhà Cái (B)'
                    : monitorStatus.lastOutcome === 'P'
                    ? 'Nhà Con (P)'
                    : 'Hòa (T)'}
                </span>
                {monitorStatus.latencyMs !== null && (
                  <span className="font-mono tabular-nums">{monitorStatus.latencyMs}ms</span>
                )}
              </div>
            )}

            {/* Quick screen share prompt inside HUD when not connected yet */}
            {!monitorStatus?.streamConnected && onRequestScreenShare && (
              <button
                type="button"
                onClick={onRequestScreenShare}
                className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-[11px] font-medium text-amber-300 transition hover:bg-amber-500/20"
              >
                <Monitor className="h-3.5 w-3.5 shrink-0" />
                Chia sẻ màn hình để tự bắt khi nổi PiP
              </button>
            )}

            {/* Dominant highest-probability pick row */}
            <div className="flex items-center justify-between gap-2.5">
              <div className="flex items-center gap-2.5 min-w-0">
                <span
                  className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl font-mono text-lg font-bold text-white ${
                    topIsBanker ? 'bg-rose-600' : 'bg-blue-600'
                  }`}
                >
                  {top.side}
                </span>
                <div className="min-w-0">
                  <p className="truncate text-xs font-semibold text-white">
                    {topIsBanker ? 'Nhà Cái (B)' : 'Nhà Con (P)'}
                    <span className="ml-1.5 text-[10px] font-normal text-slate-400">
                      {top.isDecisive ? '· Cao nhất' : '· Tạm nghiêng'}
                    </span>
                  </p>
                  <p className="truncate text-[11px] text-slate-400">
                    {prediction.patternAnalysis.name}
                  </p>
                </div>
              </div>
              <span className="font-mono text-xl font-bold text-white tabular-nums shrink-0">
                {top.prob.toFixed(1)}%
              </span>
            </div>

            {/* Expanded live mini Big Road + recent beads */}
            {expanded && (
              <div className="space-y-1.5 rounded-xl border border-slate-800 bg-slate-950/75 p-2">
                <div className="flex items-center justify-between text-[10px] text-slate-400">
                  <span>Cầu chính (12 cột gần)</span>
                  <span className="font-mono tabular-nums text-slate-300">
                    Cột:{' '}
                    {prediction.patternAnalysis.columnLengths.length > 0
                      ? prediction.patternAnalysis.columnLengths.slice(-5).join('-')
                      : '—'}
                  </span>
                </div>

                {/* Compact Big Road grid */}
                <div
                  className="grid gap-px rounded border border-slate-800/80 bg-slate-800/60 p-px"
                  style={{
                    gridTemplateColumns: `repeat(${MINI_ROAD_COLS}, minmax(0, 1fr))`,
                    gridTemplateRows: `repeat(${MINI_ROAD_ROWS}, 18px)`,
                  }}
                >
                  {Array.from({ length: MINI_ROAD_ROWS }).map((_, r) =>
                    Array.from({ length: MINI_ROAD_COLS }).map((__, c) => {
                      const cell = miniRoad.map.get(`${r}:${c}`);
                      return (
                        <div
                          key={`${r}-${c}`}
                          className="flex items-center justify-center bg-[#0F172A]"
                        >
                          {cell && (
                            <span
                              className={`relative flex h-3.5 w-3.5 items-center justify-center rounded-full border-[1.5px] font-mono text-[8px] font-bold leading-none ${
                                cell.outcome === 'B'
                                  ? 'border-rose-500 text-rose-400'
                                  : 'border-blue-500 text-blue-400'
                              }`}
                            >
                              {cell.ties > 0 && (
                                <span className="pointer-events-none absolute z-0 h-[1.5px] w-4 -rotate-45 bg-emerald-400/90" />
                              )}
                              <span className="relative z-10 rounded-full bg-[#0F172A]/80 px-[1px] leading-none">
                                {cell.outcome}
                              </span>
                            </span>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>

                {/* Last 10 hands bead ribbon */}
                {recentBeads.length > 0 && (
                  <div className="flex items-center justify-between gap-1 pt-0.5">
                    <span className="text-[10px] text-slate-500 shrink-0">Mới nhất</span>
                    <div className="flex items-center gap-1">
                      {recentBeads.map((o, idx) => (
                        <span
                          key={`${idx}-${o}`}
                          className={`flex h-4 w-4 items-center justify-center rounded-full font-mono text-[9px] font-bold text-white ${
                            o === 'B'
                              ? 'bg-rose-600'
                              : o === 'P'
                              ? 'bg-blue-600'
                              : 'bg-emerald-600'
                          } ${idx === recentBeads.length - 1 ? 'ring-1 ring-white' : ''}`}
                        >
                          {o}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Quick-add buttons + Undo */}
            <div className="flex items-center gap-1.5 font-mono text-[11px] tabular-nums">
              <button
                type="button"
                onClick={() => onQuickAdd('B')}
                className="flex-1 rounded-lg bg-rose-600/90 py-1.5 font-semibold text-white transition hover:bg-rose-500"
              >
                B {prediction.bankerProb.toFixed(1)}%
              </button>
              <button
                type="button"
                onClick={() => onQuickAdd('T')}
                className="flex-1 rounded-lg bg-emerald-600/90 py-1.5 font-semibold text-white transition hover:bg-emerald-500"
              >
                T {prediction.tieProb.toFixed(1)}%
              </button>
              <button
                type="button"
                onClick={() => onQuickAdd('P')}
                className="flex-1 rounded-lg bg-blue-600/90 py-1.5 font-semibold text-white transition hover:bg-blue-500"
              >
                P {prediction.playerProb.toFixed(1)}%
              </button>
              {onUndo && (
                <button
                  type="button"
                  onClick={onUndo}
                  disabled={totalHands === 0}
                  title="Hoàn tác ván cuối"
                  aria-label="Hoàn tác ván cuối"
                  className="inline-flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-lg border border-slate-700 bg-slate-900 text-slate-300 transition hover:bg-slate-800 hover:text-white disabled:opacity-40"
                >
                  <Undo2 className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            {/* Opacity control + OS PiP trigger */}
            <div className="flex items-center justify-between gap-2 pt-0.5 text-[10px] text-slate-400">
              <label className="flex items-center gap-1.5">
                <span className="whitespace-nowrap">Độ rõ</span>
                <input
                  type="range"
                  min="0.55"
                  max="1"
                  step="0.05"
                  value={opacity}
                  onChange={(e) => setOpacity(Number(e.target.value))}
                  className="w-16 accent-amber-400"
                  aria-label="Độ trong suốt khung nổi"
                />
                <span className="font-mono tabular-nums w-7 text-right">
                  {Math.round(opacity * 100)}%
                </span>
              </label>

              <button
                type="button"
                onClick={() => void togglePictureInPicture()}
                className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] font-medium text-slate-200 transition hover:bg-slate-800 whitespace-nowrap"
              >
                <Layers className="h-3 w-3 text-amber-400" />
                {pipActive ? 'Đang nổi PiP' : 'Tách cửa sổ PiP'}
              </button>
            </div>

            {pipError && (
              <p className="text-[10px] leading-snug text-amber-300">{pipError}</p>
            )}
          </div>
        </aside>
      )}
    </>
  );
}
