import { ArrowRight, ShieldAlert } from 'lucide-react';
import { getHighestProbabilitySide, type DerivedColor, type PredictionResult } from '../lib/baccarat';

interface PredictionCardProps {
  prediction: PredictionResult;
  totalHands: number;
}

function DerivedAskDot({
  color,
  variant,
}: {
  color: DerivedColor | null;
  variant: 'ring' | 'solid' | 'slash';
}) {
  if (!color) {
    return (
      <span className="inline-block h-2.5 w-2.5 rounded-full bg-slate-300 dark:bg-slate-700" />
    );
  }
  if (variant === 'ring') {
    return (
      <span
        className={`inline-block h-3 w-3 rounded-full border-2 ${
          color === 'R' ? 'border-rose-500' : 'border-blue-500'
        }`}
      />
    );
  }
  if (variant === 'solid') {
    return (
      <span
        className={`inline-block h-2.5 w-2.5 rounded-full ${
          color === 'R' ? 'bg-rose-500' : 'bg-blue-500'
        }`}
      />
    );
  }
  return (
    <span
      className={`inline-block h-[2.5px] w-3 -rotate-45 rounded-full ${
        color === 'R' ? 'bg-rose-500' : 'bg-blue-500'
      }`}
    />
  );
}

export function PredictionCard({ prediction, totalHands }: PredictionCardProps) {
  const top = getHighestProbabilitySide(prediction);
  const topIsBanker = top.side === 'B';

  const pickLabel = topIsBanker ? 'Nhà Cái (B)' : 'Nhà Con (P)';

  const accentText = topIsBanker
    ? 'text-rose-600 dark:text-rose-400'
    : 'text-blue-600 dark:text-blue-400';

  const cardRing = topIsBanker
    ? 'border-rose-500/40 bg-rose-50/40 dark:bg-rose-950/20'
    : 'border-blue-500/40 bg-blue-50/40 dark:bg-blue-950/20';

  return (
    <section
      className={`rounded-2xl border p-5 transition-colors ${cardRing}`}
      aria-label="Dự đoán ván tiếp theo"
      data-testid="prediction-card"
    >
      <div className="flex items-start justify-between gap-4">
        <div className="space-y-1">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            {top.isDecisive
              ? `Ván #${totalHands + 1} · Cửa xác suất thắng cao nhất`
              : `Ván #${totalHands + 1} · Nghiêng nhẹ (tín hiệu chưa rõ)`}
          </p>
          <div className="flex items-center gap-3">
            <span
              className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl font-mono text-lg font-bold text-white ${
                topIsBanker ? 'bg-rose-600' : 'bg-blue-600'
              }`}
            >
              {top.side}
            </span>
            <div>
              <h2
                className={`text-2xl font-bold leading-tight tracking-tight ${accentText}`}
                data-testid="prediction-pick"
              >
                {pickLabel}
              </h2>
              <p className="font-mono text-xs font-semibold text-slate-600 dark:text-slate-300 tabular-nums">
                Xác suất cao nhất: {top.prob.toFixed(1)}%
              </p>
            </div>
          </div>
        </div>

        <div className="text-right shrink-0">
          <p className="text-xs text-slate-500 dark:text-slate-400">Độ đồng thuận</p>
          <p className="font-mono text-2xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">
            {prediction.confidence}%
          </p>
        </div>
      </div>

      <p className="mt-3 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
        {prediction.summary}
      </p>

      {/* Probability distribution bar */}
      <div className="mt-4 space-y-2">
        <div className="flex items-center justify-between text-xs font-medium tabular-nums">
          <span className="text-rose-600 dark:text-rose-400">
            Nhà Cái (B): {prediction.bankerProb.toFixed(1)}%
          </span>
          <span className="text-emerald-600 dark:text-emerald-400">
            Hòa (T): {prediction.tieProb.toFixed(1)}%
          </span>
          <span className="text-blue-600 dark:text-blue-400">
            Nhà Con (P): {prediction.playerProb.toFixed(1)}%
          </span>
        </div>
        <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
          <div
            className="h-full bg-rose-600 transition-all duration-300"
            style={{ width: `${prediction.bankerProb}%` }}
          />
          <div
            className="h-full bg-blue-600 transition-all duration-300"
            style={{ width: `${prediction.playerProb}%` }}
          />
        </div>
      </div>

      {/* Detected road pattern summary */}
      <div className="mt-4 flex items-center justify-between gap-3 border-t border-slate-200/70 pt-3 text-xs dark:border-slate-800">
        <div className="min-w-0">
          <p className="font-semibold text-slate-900 dark:text-slate-100">
            {prediction.patternAnalysis.name}
          </p>
          <p className="mt-0.5 text-slate-500 dark:text-slate-400">
            {prediction.patternAnalysis.description}
          </p>
        </div>
        <div className="shrink-0 text-right tabular-nums">
          <span className="block text-[10px] text-slate-500 dark:text-slate-400">Ổn định cầu</span>
          <span className="font-mono text-sm font-bold text-slate-900 dark:text-slate-100">
            {prediction.patternAnalysis.stabilityPct}%
          </span>
        </div>
      </div>

      {/* Ask Banker / Ask Player preview for derived roads */}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-slate-200/70 pt-3 text-xs dark:border-slate-800">
        <div className="flex items-center gap-2">
          <span className="font-medium text-rose-600 dark:text-rose-400">Hỏi Cái (B)</span>
          <ArrowRight className="h-3.5 w-3.5 text-slate-400" />
          <div className="flex items-center gap-1.5" title="Cầu mắt to / Cầu nhỏ / Cầu gián nếu ra Cái">
            <DerivedAskDot color={prediction.askBanker.bigEye} variant="ring" />
            <DerivedAskDot color={prediction.askBanker.smallRoad} variant="solid" />
            <DerivedAskDot color={prediction.askBanker.cockroach} variant="slash" />
          </div>
        </div>
        <div className="flex items-center gap-2">
          <span className="font-medium text-blue-600 dark:text-blue-400">Hỏi Con (P)</span>
          <ArrowRight className="h-3.5 w-3.5 text-slate-400" />
          <div className="flex items-center gap-1.5" title="Cầu mắt to / Cầu nhỏ / Cầu gián nếu ra Con">
            <DerivedAskDot color={prediction.askPlayer.bigEye} variant="ring" />
            <DerivedAskDot color={prediction.askPlayer.smallRoad} variant="solid" />
            <DerivedAskDot color={prediction.askPlayer.cockroach} variant="slash" />
          </div>
        </div>
      </div>

      {/* Individual signal breakdown */}
      <div className="mt-4 divide-y divide-slate-200/70 border-t border-slate-200/70 dark:divide-slate-800/80 dark:border-slate-800">
        {prediction.signals.map((s) => (
          <div key={s.id} className="flex items-start justify-between gap-3 py-2.5">
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-200">
                <span>{s.name}</span>
                <span aria-hidden="true" className="text-slate-400">·</span>
                <span className="font-mono font-normal text-slate-500 dark:text-slate-400 tabular-nums">
                  {s.weight}%
                </span>
              </div>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{s.reason}</p>
            </div>
            <span
              className={`shrink-0 font-mono text-xs font-semibold whitespace-nowrap ${
                s.pick === 'B'
                  ? 'text-rose-600 dark:text-rose-400'
                  : s.pick === 'P'
                  ? 'text-blue-600 dark:text-blue-400'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              {s.pick === 'B' ? 'Cái (B)' : s.pick === 'P' ? 'Con (P)' : 'Trung lập'}
            </span>
          </div>
        ))}
      </div>

      <div className="mt-3 flex items-start gap-2 pt-2 text-[11px] leading-snug text-slate-500 dark:text-slate-400">
        <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
        <span>
          Phân tích xác suất chỉ mang tính tham khảo thống kê. Mỗi ván bài Baccarat đều độc lập,
          hãy quản lý rủi ro hợp lý.
        </span>
      </div>
    </section>
  );
}
