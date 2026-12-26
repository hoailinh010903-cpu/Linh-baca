import { useCallback, useEffect, useRef, useState } from 'react';
import { Activity, Layers, Volume2, VolumeX } from 'lucide-react';
import { getHighestProbabilitySide, type PredictionResult } from '../lib/baccarat';

interface QuickPercentBarProps {
  prediction: PredictionResult;
  totalHands: number;
  overlayOpen: boolean;
  onToggleOverlay: () => void;
}

export function QuickPercentBar({
  prediction,
  totalHands,
  overlayOpen,
  onToggleOverlay,
}: QuickPercentBarProps) {
  const [voiceEnabled, setVoiceEnabled] = useState(false);
  const prevTotalRef = useRef(totalHands);

  const topPick = getHighestProbabilitySide(prediction);

  const speakReport = useCallback(
    (force = false) => {
      if (!force && !voiceEnabled) return;
      if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
      try {
        window.speechSynthesis.cancel();
        const sideLabel = topPick.side === 'B' ? 'Nhà Cái' : 'Nhà Con';
        const statusWord = topPick.isDecisive ? 'Xác suất cao nhất' : 'Tạm nghiêng nhẹ';
        const text = `Ván ${totalHands + 1}. ${prediction.patternAnalysis.name}. ${statusWord} ${sideLabel} ${topPick.prob.toFixed(1)} phần trăm. Nhà Cái ${prediction.bankerProb.toFixed(1)} phần trăm, Nhà Con ${prediction.playerProb.toFixed(1)} phần trăm.`;
        const utter = new SpeechSynthesisUtterance(text);
        utter.lang = 'vi-VN';
        utter.rate = 1.08;
        window.speechSynthesis.speak(utter);
      } catch {
        // Speech synthesis unavailable in restricted browsers
      }
    },
    [voiceEnabled, topPick, totalHands, prediction]
  );

  // Auto-announce whenever a new hand is logged and voice reporting is enabled
  useEffect(() => {
    if (totalHands > prevTotalRef.current && voiceEnabled) {
      speakReport(false);
    }
    prevTotalRef.current = totalHands;
  }, [totalHands, voiceEnabled, speakReport]);

  const top = getHighestProbabilitySide(prediction);
  const topIsBanker = top.side === 'B';
  const topLabel = topIsBanker ? 'Nhà Cái (B)' : 'Nhà Con (P)';
  const highlightPct = top.prob;

  const pickShort = top.isDecisive
    ? `Xác suất cao nhất: ${topLabel}`
    : `Tạm nghiêng cao nhất: ${topLabel}`;

  return (
    <section
      aria-label="Báo nhanh xác suất dự đoán bằng phần trăm"
      data-testid="quick-percent-bar"
      className={`rounded-2xl border px-4 py-3.5 transition-colors sm:px-5 ${
        topIsBanker
          ? 'border-rose-500/35 bg-rose-50/60 dark:bg-rose-950/20'
          : 'border-blue-500/35 bg-blue-50/60 dark:bg-blue-950/20'
      }`}
    >
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        {/* Left: Instant % Headline */}
        <div className="flex items-center gap-3">
          <div
            className={`flex h-12 min-w-[78px] shrink-0 flex-col items-center justify-center rounded-xl px-2.5 text-white ${
              topIsBanker ? 'bg-rose-600' : 'bg-blue-600'
            }`}
          >
            <span className="font-mono text-lg font-bold leading-none tabular-nums">
              {highlightPct.toFixed(1)}%
            </span>
            <span className="mt-0.5 text-[10px] font-medium leading-none opacity-95">
              {topIsBanker ? 'CÁI (B)' : 'CON (P)'}
            </span>
          </div>

          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm font-semibold text-slate-900 dark:text-slate-100">
              <span data-testid="quick-pick-label">
                Ván #{totalHands + 1} · {pickShort}
              </span>
              <span aria-hidden="true" className="hidden text-slate-400 sm:inline">·</span>
              <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 dark:text-slate-300">
                <Activity className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                {prediction.patternAnalysis.name}
              </span>
            </div>
            <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400 tabular-nums">
              Cột cầu gần nhất:{' '}
              <span className="font-mono text-slate-800 dark:text-slate-200">
                {prediction.patternAnalysis.columnLengths.length > 0
                  ? prediction.patternAnalysis.columnLengths.join('-')
                  : '—'}
              </span>
              <span aria-hidden="true"> · </span>
              Độ ổn định cầu: {prediction.patternAnalysis.stabilityPct}%
            </p>
          </div>
        </div>

        {/* Right: Exact 3-way % readout + Voice announce toggle */}
        <div className="flex flex-wrap items-center gap-3 sm:gap-5">
          <div className="flex items-center gap-4 text-xs tabular-nums sm:gap-5">
            <div>
              <span className="block text-[11px] text-slate-500 dark:text-slate-400">Nhà Cái (B)</span>
              <span className="font-mono text-base font-bold text-rose-600 dark:text-rose-400">
                {prediction.bankerProb.toFixed(1)}%
              </span>
            </div>
            <div>
              <span className="block text-[11px] text-slate-500 dark:text-slate-400">Nhà Con (P)</span>
              <span className="font-mono text-base font-bold text-blue-600 dark:text-blue-400">
                {prediction.playerProb.toFixed(1)}%
              </span>
            </div>
            <div>
              <span className="block text-[11px] text-slate-500 dark:text-slate-400">Hòa (T)</span>
              <span className="font-mono text-base font-bold text-emerald-600 dark:text-emerald-400">
                {prediction.tieProb.toFixed(1)}%
              </span>
            </div>
          </div>

          <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:items-center lg:border-l lg:border-slate-200 lg:pl-4 lg:dark:border-slate-800">
            <button
              type="button"
              onClick={onToggleOverlay}
              aria-label={overlayOpen ? 'Ẩn khung nổi trong game' : 'Mở khung nổi chạy đè lên game'}
              className={`inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition whitespace-nowrap ${
                overlayOpen
                  ? 'border-amber-500/50 bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800'
              }`}
            >
              <Layers className="h-3.5 w-3.5 shrink-0" />
              {overlayOpen ? 'Đang mở nổi' : 'Chạy nổi'}
            </button>
            <button
              type="button"
              onClick={() => {
                const next = !voiceEnabled;
                setVoiceEnabled(next);
                if (next) speakReport(true);
                else if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
                  window.speechSynthesis.cancel();
                }
              }}
              aria-label={voiceEnabled ? 'Tắt đọc kết quả bằng giọng nói' : 'Bật đọc kết quả nhanh bằng giọng nói'}
              className={`inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition whitespace-nowrap ${
                voiceEnabled
                  ? 'border-emerald-500/50 bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800'
              }`}
            >
              {voiceEnabled ? <Volume2 className="h-3.5 w-3.5 shrink-0" /> : <VolumeX className="h-3.5 w-3.5 shrink-0" />}
              {voiceEnabled ? 'Đang báo âm' : 'Báo giọng nói'}
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
