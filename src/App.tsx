import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Moon, RotateCcw, Sparkles, Sun, Trash2, Undo2 } from 'lucide-react';
import {
  computeShoeStats,
  DEFAULT_SAMPLE_SHOE,
  predictNextHand,
  type HandRecord,
  type Outcome,
} from './lib/baccarat';
import { ApkExportView } from './components/ApkExportView';
import { FloatingOverlayHUD, type LiveMonitorStatus } from './components/FloatingOverlayHUD';
import { Header, type AppTab } from './components/Header';
import { PredictionCard } from './components/PredictionCard';
import { QuickPercentBar } from './components/QuickPercentBar';
import { BeadPlateView, BigRoadView, DerivedRoadView } from './components/RoadmapGrids';
import { ScreenMonitorPanel } from './components/ScreenMonitorPanel';
import { StatsView } from './components/StatsView';
import { useOnlineStatus } from './hooks/usePWAInstall';

const STORAGE_KEY = 'baccalens_history_v1';
const THEME_KEY = 'baccalens_theme_v1';

function createSampleHistory(): HandRecord[] {
  const now = Date.now();
  return DEFAULT_SAMPLE_SHOE.map((outcome, i) => ({
    id: `sample-${i}-${now}`,
    outcome,
    timestamp: now - (DEFAULT_SAMPLE_SHOE.length - i) * 35_000,
    source: 'sample',
    predicted: i >= 3 ? predictNextHand(DEFAULT_SAMPLE_SHOE.slice(0, i)).pick === 'WAIT' ? null : (predictNextHand(DEFAULT_SAMPLE_SHOE.slice(0, i)).pick as 'B' | 'P') : null,
  }));
}

function loadInitialHistory(): HandRecord[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed as HandRecord[];
    }
  } catch {
    // ignore storage errors
  }
  return createSampleHistory();
}

export default function App() {
  const isOnline = useOnlineStatus();
  const [activeTab, setActiveTab] = useState<AppTab>('monitor');
  const [overlayOpen, setOverlayOpen] = useState(false);
  const [monitorStatus, setMonitorStatus] = useState<LiveMonitorStatus>({
    active: false,
    mode: 'rapid',
    latencyMs: null,
    lastOutcome: null,
    lastOutcomeAt: null,
  });
  const [history, setHistory] = useState<HandRecord[]>(() => loadInitialHistory());
  const screenShareTriggerRef = useRef<(() => void) | null>(null);
  const [isDark, setIsDark] = useState<boolean>(() => {
    try {
      const saved = window.localStorage.getItem(THEME_KEY);
      if (saved === 'light') return false;
    } catch {
      // default dark
    }
    return true;
  });

  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDark);
    try {
      window.localStorage.setItem(THEME_KEY, isDark ? 'dark' : 'light');
    } catch {
      // ignore
    }
  }, [isDark]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(history));
    } catch {
      // ignore
    }
  }, [history]);

  const outcomes = useMemo(() => history.map((h) => h.outcome), [history]);
  const isSampleShoe = useMemo(
    () => history.length > 0 && history.every((h) => h.source === 'sample'),
    [history]
  );
  const stats = useMemo(() => computeShoeStats(history), [history]);
  const prediction = useMemo(() => predictNextHand(outcomes), [outcomes]);

  const appendOutcome = useCallback(
    (outcome: Outcome, source: HandRecord['source'] = 'manual') => {
      setHistory((prev) => {
        const prevOutcomes = prev.map((h) => h.outcome);
        const pred = predictNextHand(prevOutcomes);
        const nextRecord: HandRecord = {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          outcome,
          timestamp: Date.now(),
          source,
          predicted: pred.pick === 'WAIT' ? null : pred.pick,
          confidence: pred.confidence,
        };
        return [...prev, nextRecord];
      });
    },
    []
  );

  const handleApplyDetected = useCallback(
    (
      newOutcomes: Outcome[],
      source: 'screen',
      replaceAll = false
    ) => {
      if (newOutcomes.length === 0) return;
      setHistory((prev) => {
        const base = replaceAll ? [] : [...prev];
        const now = Date.now();
        for (let i = 0; i < newOutcomes.length; i += 1) {
          const prevOutcomes = base.map((h) => h.outcome);
          const pred = predictNextHand(prevOutcomes);
          base.push({
            id: `${now}-${i}-${Math.random().toString(36).slice(2, 7)}`,
            outcome: newOutcomes[i],
            timestamp: now + i,
            source,
            predicted: pred.pick === 'WAIT' ? null : pred.pick,
            confidence: pred.confidence,
          });
        }
        return base;
      });
    },
    []
  );

  const undoLast = useCallback(() => {
    setHistory((prev) => (prev.length > 0 ? prev.slice(0, -1) : prev));
  }, []);

  const resetShoe = useCallback(() => {
    setHistory([]);
  }, []);

  const loadSampleShoe = useCallback(() => {
    setHistory(createSampleHistory());
  }, []);

  // Keyboard shortcuts for rapid manual entry (B / P / T / Z)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const key = e.key.toLowerCase();
      if (key === 'b') appendOutcome('B', 'manual');
      else if (key === 'p') appendOutcome('P', 'manual');
      else if (key === 't') appendOutcome('T', 'manual');
      else if (key === 'z') undoLast();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [appendOutcome, undoLast]);

  return (
    <div className="min-h-screen bg-[#F4F6F8] text-[#0F172A] dark:bg-[#0B0F14] dark:text-[#F1F5F9]">
      <Header activeTab={activeTab} onSelectTab={setActiveTab} />

      <main className="mx-auto max-w-[1380px] px-4 pb-24 pt-5 sm:px-6 md:pb-12">
        {/* Compact workspace toolbar (counts + utility actions) */}
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-0.5">
            <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl dark:text-slate-100">
              {activeTab === 'monitor' && 'Theo dõi & Dự đoán Baccarat'}
              {activeTab === 'roads' && 'Hệ thống bảng cầu chi tiết'}
              {activeTab === 'stats' && 'Thống kê & Lịch sử bàn chơi'}
              {activeTab === 'apk' && 'Xuất APK & Cài đặt di động'}
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              Tổng {stats.total} ván · Nhà Cái (B): {stats.banker} · Nhà Con (P): {stats.player} ·
              Hòa (T): {stats.tie}
            </p>
          </div>

          <div className="flex w-full items-center gap-2 sm:w-auto">
            <button
              type="button"
              onClick={loadSampleShoe}
              className="inline-flex min-h-[38px] flex-1 items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50 whitespace-nowrap sm:flex-none sm:px-3 dark:border-slate-700 dark:bg-[#131922] dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <Sparkles className="h-3.5 w-3.5 shrink-0 text-amber-500" />
              Ván mẫu
            </button>
            <button
              type="button"
              onClick={undoLast}
              disabled={history.length === 0}
              className="inline-flex min-h-[38px] flex-1 items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50 disabled:opacity-40 whitespace-nowrap sm:flex-none sm:px-3 dark:border-slate-700 dark:bg-[#131922] dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <Undo2 className="h-3.5 w-3.5 shrink-0" />
              Hoàn tác
            </button>
            <button
              type="button"
              onClick={resetShoe}
              disabled={history.length === 0}
              aria-label="Xóa toàn bộ phiên hiện tại"
              className="inline-flex min-h-[38px] flex-1 items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50 disabled:opacity-40 whitespace-nowrap sm:flex-none sm:px-3 dark:border-slate-700 dark:bg-[#131922] dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <Trash2 className="h-3.5 w-3.5 shrink-0" />
              Bàn mới
            </button>
            <button
              type="button"
              onClick={() => setIsDark((d) => !d)}
              aria-label={isDark ? 'Chuyển sang giao diện sáng' : 'Chuyển sang giao diện tối'}
              className="inline-flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-[#131922] dark:text-slate-200 dark:hover:bg-slate-800"
            >
              {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
          </div>
        </div>

        {/* Instant % Quick-Report Bar (always visible on Monitor & Roadmaps views) */}
        {(activeTab === 'monitor' || activeTab === 'roads') && (
          <div className="mb-5">
            <QuickPercentBar
              prediction={prediction}
              totalHands={stats.total}
              overlayOpen={overlayOpen}
              onToggleOverlay={() => setOverlayOpen((v) => !v)}
            />
          </div>
        )}

        {/* View 1: Live Monitor + Instant Prediction + Quick Input + Mini Big Road */}
        {activeTab === 'monitor' && (
          <div className="space-y-5">
            <div className="grid gap-5 lg:grid-cols-12 lg:items-start">
              <div className="space-y-5 lg:col-span-8">
                <ScreenMonitorPanel
                  existingOutcomes={outcomes}
                  isSampleShoe={isSampleShoe}
                  onApplyDetected={handleApplyDetected}
                  onLiveStreamStarted={() => setOverlayOpen(true)}
                  onMonitorStatusChange={setMonitorStatus}
                  screenShareTriggerRef={screenShareTriggerRef}
                />

                {/* Quick manual entry strip */}
                <section
                  className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 dark:border-slate-800 dark:bg-[#131922]"
                  aria-label="Nhập nhanh kết quả ván bài"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Nhập nhanh kết quả ván bài
                    </h2>
                    <span className="text-xs text-slate-500 dark:text-slate-400">
                      Phím tắt: B · P · T · Z (hoàn tác)
                    </span>
                  </div>

                  <div className="mt-3 grid grid-cols-3 gap-2.5 sm:gap-3">
                    <button
                      type="button"
                      onClick={() => appendOutcome('B', 'manual')}
                      className="flex min-h-[56px] flex-col items-center justify-center rounded-xl bg-rose-600 px-3 py-2 text-white transition hover:bg-rose-500 active:scale-[0.98]"
                    >
                      <span className="font-mono text-base font-bold leading-none">B</span>
                      <span className="mt-1 text-xs font-medium opacity-95">Nhà Cái</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => appendOutcome('P', 'manual')}
                      className="flex min-h-[56px] flex-col items-center justify-center rounded-xl bg-blue-600 px-3 py-2 text-white transition hover:bg-blue-500 active:scale-[0.98]"
                    >
                      <span className="font-mono text-base font-bold leading-none">P</span>
                      <span className="mt-1 text-xs font-medium opacity-95">Nhà Con</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => appendOutcome('T', 'manual')}
                      className="flex min-h-[56px] flex-col items-center justify-center rounded-xl bg-emerald-600 px-3 py-2 text-white transition hover:bg-emerald-500 active:scale-[0.98]"
                    >
                      <span className="font-mono text-base font-bold leading-none">T</span>
                      <span className="mt-1 text-xs font-medium opacity-95">Hòa</span>
                    </button>
                  </div>
                </section>
              </div>

              <div className="lg:col-span-4">
                <PredictionCard prediction={prediction} totalHands={stats.total} />
              </div>
            </div>

            {/* Live Big Road Preview */}
            <section className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 dark:border-slate-800 dark:bg-[#131922]">
              <div className="mb-3 flex items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Cầu chính (Big Road)
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Tự động cập nhật khi quét màn hình hoặc nhập tay
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab('roads')}
                  className="text-xs font-medium text-blue-600 hover:underline dark:text-blue-400 whitespace-nowrap"
                >
                  Xem đủ 5 bảng cầu →
                </button>
              </div>
              {outcomes.length === 0 ? (
                <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-slate-200 py-8 text-center dark:border-slate-800">
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Bảng cầu đang trống. Hãy nhập kết quả hoặc tải ván mẫu để xem phân tích.
                  </p>
                  <button
                    type="button"
                    onClick={loadSampleShoe}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white dark:bg-slate-100 dark:text-slate-900"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Tải ván mẫu (32 ván)
                  </button>
                </div>
              ) : (
                <BigRoadView outcomes={outcomes} minCols={26} cellSize={28} />
              )}
            </section>
          </div>
        )}

        {/* View 2: Full Roadmaps */}
        {activeTab === 'roads' && (
          <div className="space-y-5">
            <section className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#131922]">
              <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  Cầu chính (Big Road)
                </h2>
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  Vòng đỏ: Cái (B) · Vòng xanh: Con (P) · Gạch xanh lá: Hòa (T)
                </span>
              </div>
              <BigRoadView outcomes={outcomes} minCols={26} cellSize={30} />
            </section>

            <section className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#131922]">
              <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  Bảng hạt (Bead Plate)
                </h2>
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  Thứ tự từ trên xuống dưới theo từng cột 6 hàng
                </span>
              </div>
              <BeadPlateView outcomes={outcomes} minCols={18} cellSize={32} />
            </section>

            <div className="grid gap-5 lg:grid-cols-3">
              <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#131922]">
                <DerivedRoadView
                  outcomes={outcomes}
                  offset={1}
                  title="Cầu mắt to (Big Eye Boy)"
                  subtitle="So lệch 1 cột"
                />
              </div>
              <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#131922]">
                <DerivedRoadView
                  outcomes={outcomes}
                  offset={2}
                  title="Cầu nhỏ (Small Road)"
                  subtitle="So lệch 2 cột"
                />
              </div>
              <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#131922]">
                <DerivedRoadView
                  outcomes={outcomes}
                  offset={3}
                  title="Cầu gián (Cockroach Pig)"
                  subtitle="So lệch 3 cột"
                />
              </div>
            </div>
          </div>
        )}

        {/* View 3: Statistics */}
        {activeTab === 'stats' && <StatsView history={history} stats={stats} />}

        {/* View 4: APK Export & Mobile Install */}
        {activeTab === 'apk' && <ApkExportView />}
      </main>

      <FloatingOverlayHUD
        prediction={prediction}
        outcomes={outcomes}
        totalHands={stats.total}
        isOpen={overlayOpen}
        monitorStatus={monitorStatus}
        onClose={() => setOverlayOpen(false)}
        onQuickAdd={(o) => appendOutcome(o, 'manual')}
        onUndo={undoLast}
        onRequestScreenShare={() => {
          setActiveTab('monitor');
          screenShareTriggerRef.current?.();
        }}
      />

      {!isOnline && (
        <div
          role="status"
          className="fixed bottom-20 left-4 z-50 rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-medium text-white shadow-lg md:bottom-4"
        >
          Chế độ ngoại tuyến — Đang dùng dữ liệu lưu trên thiết bị
        </div>
      )}
    </div>
  );
}
