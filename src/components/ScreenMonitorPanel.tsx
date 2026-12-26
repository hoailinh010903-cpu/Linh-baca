import { useCallback, useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Crop,
  Crosshair,
  Eye,
  Layers,
  Monitor,
  Pause,
  Play,
  RefreshCw,
  ScanLine,
  SlidersHorizontal,
  Square,
  Zap,
} from 'lucide-react';
import { getHighestProbabilitySide, predictNextHand, type Outcome } from '../lib/baccarat';
import type { LiveMonitorStatus } from './FloatingOverlayHUD';
import { useBackgroundTicker } from '../hooks/useBackgroundTicker';
import {
  DEFAULT_RAPID_CONFIG,
  detectRapidResultFlash,
  updateColorBaseline,
  type RapidDetectionResult,
} from '../lib/fastLiveScanner';
import {
  analyzeColorProfile,
  captureAndProcessFrame,
  computeFrameDifference,
  DEFAULT_CROP_PRESETS,
  DEFAULT_PREPROCESS_OPTIONS,
  mergeDetectedSequence,
  shouldAutoReplaceRoadmap,
  type ColorProfile,
  type CropRegion,
  type PreprocessOptions,
} from '../lib/imageProcessor';

export interface ScanAnalysisResponse {
  detected: boolean;
  boardType: 'bead_plate' | 'big_road' | 'result_banner' | 'mixed' | 'none';
  latestOutcome: 'B' | 'P' | 'T' | 'UNKNOWN';
  sequence: Outcome[];
  bankerScore: number | null;
  playerScore: number | null;
  confidence: number;
  notes: string;
}

interface ScreenMonitorPanelProps {
  existingOutcomes: Outcome[];
  isSampleShoe?: boolean;
  onApplyDetected: (outcomesToAdd: Outcome[], source: 'screen', replaceAll?: boolean) => void;
  onLiveStreamStarted?: () => void;
  onMonitorStatusChange?: (status: LiveMonitorStatus) => void;
  screenShareTriggerRef?: { current: (() => void) | null };
}

type CaptureMode = 'idle' | 'screen';

const BOARD_TYPE_LABELS: Record<ScanAnalysisResponse['boardType'], string> = {
  bead_plate: 'Bảng hạt (Bead Plate)',
  big_road: 'Cầu chính (Big Road)',
  result_banner: 'Banner kết quả ván',
  mixed: 'Hỗn hợp bảng cầu',
  none: 'Chưa nhận diện được',
};

function formatTopPick(seq: Outcome[]): string {
  const pred = predictNextHand(seq);
  const top = getHighestProbabilitySide(pred);
  const label = top.side === 'B' ? 'Nhà Cái (B)' : 'Nhà Con (P)';
  return `Cửa xác suất cao nhất ván #${seq.length + 1}: ${label} ${top.prob.toFixed(1)}%`;
}

export function ScreenMonitorPanel({
  existingOutcomes,
  isSampleShoe = false,
  onApplyDetected,
  onLiveStreamStarted,
  onMonitorStatusChange,
  screenShareTriggerRef,
}: ScreenMonitorPanelProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const overlayRef = useRef<HTMLDivElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fastCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const liveCropCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const baselineRef = useRef<ColorProfile | null>(null);
  const lastRapidTriggerRef = useRef<number>(0);
  const lastSignatureRef = useRef<number[] | null>(null);
  const scanningRef = useRef(false);
  const dragStateRef = useRef<{
    startX: number;
    startY: number;
    originRegion: CropRegion;
    mode: 'move' | 'draw';
  } | null>(null);

  const [analyzerMode, setAnalyzerMode] = useState<'rapid' | 'ai'>('rapid');
  const [captureMode, setCaptureMode] = useState<CaptureMode>('idle');
  const [cropRegion, setCropRegion] = useState<CropRegion>(
    DEFAULT_CROP_PRESETS.centerBanner.region
  );
  const [activePreset, setActivePreset] = useState<string>('centerBanner');
  const [preprocess, setPreprocess] = useState<PreprocessOptions>(DEFAULT_PREPROCESS_OPTIONS);
  const [showFilters, setShowFilters] = useState(false);
  const [showProcessedPreview, setShowProcessedPreview] = useState(false);
  const [processedPreviewUrl, setProcessedPreviewUrl] = useState<string | null>(null);
  const [colorProfile, setColorProfile] = useState<ColorProfile | null>(null);

  const [autoScan, setAutoScan] = useState(false);
  const [rapidSensitivity, setRapidSensitivity] = useState<number>(
    DEFAULT_RAPID_CONFIG.sensitivityDelta
  );
  const [rapidCooldownSec, setRapidCooldownSec] = useState<number>(3.5);
  const [rapidSignal, setRapidSignal] = useState<RapidDetectionResult | null>(null);
  const [lastRapidLatencyMs, setLastRapidLatencyMs] = useState<number | null>(null);
  const [scanIntervalSec, setScanIntervalSec] = useState<number>(3);
  const [diffThreshold, setDiffThreshold] = useState<number>(0.025);
  const [autoApply, setAutoApply] = useState(true);
  const [autoSyncFull, setAutoSyncFull] = useState(true);
  const [syncMode, setSyncMode] = useState<'both' | 'roadmap' | 'latest'>('both');

  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [lastFrameDelta, setLastFrameDelta] = useState<number | null>(null);
  const [scanResult, setScanResult] = useState<ScanAnalysisResponse | null>(null);
  const [pendingMerge, setPendingMerge] = useState<{
    toAppend: Outcome[];
    overlap: number;
    mode: 'exact_tail' | 'append_new' | 'full_replace' | 'no_change';
  } | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [scanCount, setScanCount] = useState(0);
  const [lastDetectedInfo, setLastDetectedInfo] = useState<{
    outcome: Outcome;
    at: number;
  } | null>(null);

  const stopMediaStream = useCallback(() => {
    setAutoScan(false);
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    lastSignatureRef.current = null;
    baselineRef.current = null;
    setRapidSignal(null);
    setLastRapidLatencyMs(null);
  }, []);

  useEffect(() => {
    return () => {
      stopMediaStream();
    };
  }, [stopMediaStream]);

  const startScreenShare = async () => {
    setErrorMessage(null);
    setStatusMessage(null);
    if (!navigator.mediaDevices || typeof navigator.mediaDevices.getDisplayMedia !== 'function') {
      setErrorMessage(
        'Trình duyệt hiện tại chưa hỗ trợ chia sẻ màn hình trực tiếp. Hãy mở bằng Chrome/Edge trên máy tính hoặc cài gói APK Android có quyền MediaProjection.'
      );
      return;
    }
    try {
      stopMediaStream();
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: { ideal: 15, max: 30 } },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      stream.getVideoTracks()[0]?.addEventListener('ended', () => {
        stopMediaStream();
        setCaptureMode('idle');
        setStatusMessage('Đã ngừng theo dõi màn hình.');
      });
      setCaptureMode('screen');
      setAutoScan(true);
      setStatusMessage(
        analyzerMode === 'rapid'
          ? 'Đang chạy ngầm siêu tốc (0.25s/lần). Căn khung quét vào nơi hiện kết quả thắng để tự động bắt và dự đoán.'
          : 'Đang chạy ngầm tự động đồng bộ bảng cầu trên màn hình. Căn khung vào bảng cầu để tự cập nhật dự đoán.'
      );
      onLiveStreamStarted?.();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Không thể bắt đầu chia sẻ màn hình.';
      setErrorMessage(`Không thể mở chia sẻ màn hình: ${msg}`);
    }
  };

  useEffect(() => {
    if (screenShareTriggerRef) {
      screenShareTriggerRef.current = () => {
        void startScreenShare();
      };
    }
  });

  const handleStopCapture = () => {
    stopMediaStream();
    setCaptureMode('idle');
    setStatusMessage('Đã dừng theo dõi màn hình.');
  };

  const runAnalysis = useCallback(
    async (isAutoTick = false) => {
      if (scanningRef.current) return;
      const sourceEl = captureMode === 'screen' ? videoRef.current : null;
      if (!sourceEl) {
        if (!isAutoTick) {
          setErrorMessage('Vui lòng bấm "Bắt đầu theo dõi màn hình" trước khi quét.');
        }
        return;
      }

      const processed = captureAndProcessFrame(sourceEl, cropRegion, preprocess);
      if (!processed) {
        if (!isAutoTick) {
          setErrorMessage('Khung hình chưa sẵn sàng. Vui lòng thử lại sau 1 giây.');
        }
        return;
      }

      setProcessedPreviewUrl(processed.dataUrl);
      setColorProfile(processed.colorProfile);

      if (isAutoTick && lastSignatureRef.current) {
        const delta = computeFrameDifference(lastSignatureRef.current, processed.signature);
        setLastFrameDelta(delta);
        if (delta < diffThreshold) {
          return;
        }
      }

      scanningRef.current = true;
      setIsAnalyzing(true);
      setErrorMessage(null);

      try {
        const res = await fetch('/api/analyze-frame', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            imageBase64: processed.base64,
            mimeType: processed.mimeType,
            mode: syncMode,
            existingTail: existingOutcomes.slice(-16),
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || `Lỗi máy chủ (${res.status}).`);
        }

        lastSignatureRef.current = processed.signature;
        const result = data as ScanAnalysisResponse;
        setScanResult(result);
        setScanCount((c) => c + 1);

        if (!result.detected) {
          setPendingMerge(null);
          setStatusMessage(
            result.notes || 'Không phát hiện rõ bảng cầu hoặc kết quả Baccarat trong vùng quét.'
          );
          return;
        }

        const candidateSeq: Outcome[] =
          syncMode === 'latest'
            ? result.latestOutcome !== 'UNKNOWN'
              ? [result.latestOutcome]
              : []
            : result.sequence.length > 0
            ? result.sequence
            : result.latestOutcome !== 'UNKNOWN'
            ? [result.latestOutcome]
            : [];

        const merge = mergeDetectedSequence(existingOutcomes, candidateSeq);
        setPendingMerge(merge);

        const canAutoReplace =
          autoApply &&
          autoSyncFull &&
          merge.mode === 'full_replace' &&
          shouldAutoReplaceRoadmap({
            currentLength: existingOutcomes.length,
            isSampleShoe,
            detectedLength: merge.toAppend.length,
            confidence: result.confidence,
            boardType: result.boardType,
          });

        if (merge.toAppend.length === 0) {
          setStatusMessage(`Đã đồng bộ khớp với màn hình · ${formatTopPick(existingOutcomes)}.`);
        } else if (canAutoReplace) {
          onApplyDetected(merge.toAppend, 'screen', true);
          setLastDetectedInfo({
            outcome: merge.toAppend[merge.toAppend.length - 1],
            at: Date.now(),
          });
          setStatusMessage(
            `Đã tự đồng bộ ${merge.toAppend.length} ván từ bảng cầu · ${formatTopPick(
              merge.toAppend
            )}.`
          );
          setPendingMerge(null);
        } else if (autoApply && merge.mode !== 'full_replace') {
          onApplyDetected(merge.toAppend, 'screen', false);
          setLastDetectedInfo({
            outcome: merge.toAppend[merge.toAppend.length - 1],
            at: Date.now(),
          });
          const mergedSeq = [...existingOutcomes, ...merge.toAppend];
          setStatusMessage(
            `Đã thêm ${merge.toAppend.length} ván mới (${merge.toAppend.join(
              ' · '
            )}) · ${formatTopPick(mergedSeq)}.`
          );
          setPendingMerge(null);
        } else {
          setStatusMessage(
            merge.mode === 'full_replace'
              ? `Đọc được chuỗi ${merge.toAppend.length} ván. Xác nhận đồng bộ để cập nhật bảng thống kê.`
              : `Phát hiện ${merge.toAppend.length} ván mới (${merge.toAppend.join(
                  ' · '
                )}). Nhấn "Thêm" để ghi vào bảng.`
          );
        }
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Lỗi kết nối máy chủ nhận diện.';
        setErrorMessage(msg);
      } finally {
        scanningRef.current = false;
        setIsAnalyzing(false);
      }
    },
    [
      captureMode,
      cropRegion,
      preprocess,
      diffThreshold,
      syncMode,
      existingOutcomes,
      isSampleShoe,
      autoApply,
      autoSyncFull,
      onApplyDetected,
    ]
  );

  const calibrateBaseline = useCallback(() => {
    baselineRef.current = null;
    setStatusMessage('Đã đặt lại mẫu nền. Đang lấy mẫu màu nền mới trong khung quét...');
  }, []);

  // Background-resilient ultra-fast local color-surge monitoring loop (runs at 250ms via Web Worker)
  const rapidLoopEnabled = analyzerMode === 'rapid' && autoScan && captureMode === 'screen';

  const runRapidTick = useCallback(() => {
    if (!fastCanvasRef.current) {
      const c = document.createElement('canvas');
      c.width = 96;
      c.height = 96;
      fastCanvasRef.current = c;
    }

    const video = videoRef.current;
    const canvas = fastCanvasRef.current;
    if (!video || !canvas || !video.videoWidth || !video.videoHeight) return;

    const t0 = performance.now();
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return;

    const sx = Math.max(0, Math.floor(cropRegion.x * video.videoWidth));
    const sy = Math.max(0, Math.floor(cropRegion.y * video.videoHeight));
    const sw = Math.max(
      16,
      Math.min(video.videoWidth - sx, Math.floor(cropRegion.width * video.videoWidth))
    );
    const sh = Math.max(
      16,
      Math.min(video.videoHeight - sy, Math.floor(cropRegion.height * video.videoHeight))
    );

    ctx.drawImage(video, sx, sy, sw, sh, 0, 0, 96, 96);
    const data = ctx.getImageData(0, 0, 96, 96).data;
    const current = analyzeColorProfile(data);
    const nowMs = Date.now();

    if (!baselineRef.current) {
      baselineRef.current = current;
      setColorProfile(current);
      setLastRapidLatencyMs(Math.max(1, Math.round(performance.now() - t0)));
      return;
    }

    const result = detectRapidResultFlash(
      baselineRef.current,
      current,
      lastRapidTriggerRef.current,
      nowMs,
      {
        sensitivityDelta: rapidSensitivity,
        minAbsoluteRatio: 0.08,
        cooldownMs: rapidCooldownSec * 1000,
      }
    );

    setColorProfile(current);
    setRapidSignal(result);
    setLastRapidLatencyMs(Math.max(1, Math.round(performance.now() - t0)));

    if (result.outcome) {
      lastRapidTriggerRef.current = nowMs;
      if (autoApply) {
        onApplyDetected([result.outcome], 'screen', false);
      }
      const nextSeq = [...existingOutcomes, result.outcome];
      setLastDetectedInfo({ outcome: result.outcome, at: nowMs });
      setScanCount((c) => c + 1);
      setStatusMessage(
        `Vừa bắt được: ${
          result.outcome === 'B'
            ? 'Nhà Cái (B)'
            : result.outcome === 'P'
            ? 'Nhà Con (P)'
            : 'Hòa (T)'
        } (${result.confidence}% · ${Math.max(
          1,
          Math.round(performance.now() - t0)
        )}ms) · ${formatTopPick(nextSeq)}.`
      );
    } else {
      baselineRef.current = updateColorBaseline(baselineRef.current, current, 0.06);
    }
  }, [cropRegion, rapidSensitivity, rapidCooldownSec, autoApply, existingOutcomes, onApplyDetected]);

  useBackgroundTicker(rapidLoopEnabled, 250, runRapidTick);

  // Background-resilient AI interval scanning loop (when in 'ai' mode)
  const aiLoopEnabled = analyzerMode === 'ai' && autoScan && captureMode === 'screen';
  const runAiTick = useCallback(() => {
    void runAnalysis(true);
  }, [runAnalysis]);
  useBackgroundTicker(aiLoopEnabled, scanIntervalSec * 1000, runAiTick);

  // Live cropped-zone mirror preview so user sees exact monitored pixels in real time
  useEffect(() => {
    if (captureMode !== 'screen') return;
    const timer = window.setInterval(() => {
      const video = videoRef.current;
      const preview = liveCropCanvasRef.current;
      if (!video || !preview || !video.videoWidth || !video.videoHeight) return;
      const ctx = preview.getContext('2d');
      if (!ctx) return;
      const sx = Math.max(0, Math.floor(cropRegion.x * video.videoWidth));
      const sy = Math.max(0, Math.floor(cropRegion.y * video.videoHeight));
      const sw = Math.max(
        16,
        Math.min(video.videoWidth - sx, Math.floor(cropRegion.width * video.videoWidth))
      );
      const sh = Math.max(
        16,
        Math.min(video.videoHeight - sy, Math.floor(cropRegion.height * video.videoHeight))
      );
      ctx.clearRect(0, 0, preview.width, preview.height);
      ctx.drawImage(video, sx, sy, sw, sh, 0, 0, preview.width, preview.height);
    }, 300);
    return () => window.clearInterval(timer);
  }, [captureMode, cropRegion]);

  // Notify parent / FloatingOverlayHUD of live monitoring state + signal ratios
  useEffect(() => {
    if (!onMonitorStatusChange) return;
    const connected = captureMode === 'screen';
    onMonitorStatusChange({
      active: autoScan && connected,
      streamConnected: connected,
      mode: analyzerMode,
      latencyMs: analyzerMode === 'rapid' ? lastRapidLatencyMs : null,
      lastOutcome: lastDetectedInfo?.outcome ?? null,
      lastOutcomeAt: lastDetectedInfo?.at ?? null,
      deltaRed: rapidSignal?.deltaRed ?? 0,
      deltaBlue: rapidSignal?.deltaBlue ?? 0,
      deltaGreen: rapidSignal?.deltaGreen ?? 0,
      sensitivityDelta: rapidSensitivity,
    });
  }, [
    onMonitorStatusChange,
    autoScan,
    captureMode,
    analyzerMode,
    lastRapidLatencyMs,
    lastDetectedInfo,
    rapidSignal,
    rapidSensitivity,
  ]);

  // Pointer drag/draw handler on ROI overlay
  const handleOverlayPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = overlayRef.current;
    if (!el || captureMode === 'idle') return;
    const rect = el.getBoundingClientRect();
    const nx = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const ny = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));

    const insideBox =
      nx >= cropRegion.x &&
      nx <= cropRegion.x + cropRegion.width &&
      ny >= cropRegion.y &&
      ny <= cropRegion.y + cropRegion.height;

    dragStateRef.current = {
      startX: nx,
      startY: ny,
      originRegion: { ...cropRegion },
      mode: insideBox && cropRegion.width < 0.98 ? 'move' : 'draw',
    };
    setActivePreset('custom');
    el.setPointerCapture(e.pointerId);
  };

  const handleOverlayPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragStateRef.current;
    const el = overlayRef.current;
    if (!drag || !el) return;
    const rect = el.getBoundingClientRect();
    const nx = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const ny = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));

    if (drag.mode === 'move') {
      const dx = nx - drag.startX;
      const dy = ny - drag.startY;
      setCropRegion({
        x: Math.max(0, Math.min(1 - drag.originRegion.width, drag.originRegion.x + dx)),
        y: Math.max(0, Math.min(1 - drag.originRegion.height, drag.originRegion.y + dy)),
        width: drag.originRegion.width,
        height: drag.originRegion.height,
      });
    } else {
      const x = Math.min(drag.startX, nx);
      const y = Math.min(drag.startY, ny);
      const width = Math.max(0.08, Math.abs(nx - drag.startX));
      const height = Math.max(0.08, Math.abs(ny - drag.startY));
      setCropRegion({
        x,
        y,
        width: Math.min(1 - x, width),
        height: Math.min(1 - y, height),
      });
    }
  };

  const handleOverlayPointerUp = () => {
    dragStateRef.current = null;
  };

  const activeSourceLabel =
    captureMode === 'screen'
      ? autoScan
        ? 'Đang chạy ngầm theo dõi màn hình'
        : 'Đã kết nối màn hình (tạm dừng)'
      : 'Chưa kết nối màn hình game';

  return (
    <section
      className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 dark:border-slate-800 dark:bg-[#131922]"
      aria-label="Theo dõi màn hình chạy ngầm và soi cầu trực tiếp"
    >
      {/* Panel header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Theo dõi trực tiếp màn hình &amp; Chạy ngầm soi cầu
          </h2>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            {activeSourceLabel}
            {lastRapidLatencyMs !== null && analyzerMode === 'rapid' && (
              <>
                <span aria-hidden="true"> · </span>
                <span className="font-mono text-emerald-600 dark:text-emerald-400 tabular-nums">
                  {lastRapidLatencyMs}ms/khung
                </span>
              </>
            )}
            {scanCount > 0 && (
              <>
                <span aria-hidden="true"> · </span>
                <span className="tabular-nums">Đã ghi {scanCount} lượt</span>
              </>
            )}
            {lastFrameDelta !== null && analyzerMode === 'ai' && (
              <>
                <span aria-hidden="true"> · </span>
                <span className="tabular-nums">
                  Biến thiên {(lastFrameDelta * 100).toFixed(1)}%
                </span>
              </>
            )}
          </p>
        </div>

        {/* Focused direct screen-share actions (no camera / no upload) */}
        <div className="flex w-full items-center gap-2 sm:w-auto">
          <button
            type="button"
            onClick={() => void startScreenShare()}
            className="inline-flex min-h-[40px] flex-1 items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white transition hover:bg-slate-800 whitespace-nowrap sm:flex-none dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white"
          >
            <Monitor className="h-4 w-4 shrink-0" />
            {captureMode === 'screen' ? 'Đổi màn hình' : 'Bắt đầu theo dõi màn hình'}
          </button>

          {captureMode === 'screen' && (
            <button
              type="button"
              onClick={handleStopCapture}
              aria-label="Dừng theo dõi màn hình"
              className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700 transition hover:bg-rose-100 whitespace-nowrap shrink-0 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300"
            >
              <Square className="h-3.5 w-3.5 fill-current" />
              Dừng
            </button>
          )}
        </div>
      </div>

      {/* Live screen viewport + draggable ROI box */}
      <div
        className={`relative mt-4 w-full overflow-hidden rounded-xl border border-slate-200 bg-slate-950 dark:border-slate-800 ${
          captureMode === 'idle'
            ? 'min-h-[230px] sm:aspect-video sm:max-h-[395px]'
            : 'aspect-video max-h-[395px]'
        }`}
      >
        <video
          ref={videoRef}
          muted
          playsInline
          autoPlay
          className={`h-full w-full object-contain ${captureMode === 'screen' ? 'block' : 'hidden'}`}
        />

        {captureMode === 'idle' && (
          <div className="flex h-full min-h-[230px] flex-col items-center justify-center px-6 py-6 text-center sm:min-h-0">
            <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-slate-800 bg-slate-900 text-slate-300">
              <Monitor className="h-6 w-6" />
            </div>
            <p className="mt-3 text-sm font-medium text-slate-200">
              Sẵn sàng chạy ngầm theo dõi trực tiếp màn hình game
            </p>
            <p className="mt-1 max-w-lg text-xs leading-relaxed text-slate-400 [text-wrap:balance]">
              Bấm <strong className="text-slate-200">Bắt đầu theo dõi màn hình</strong> rồi tách cửa
              sổ PiP nổi đè lên game. Ứng dụng tự chạy ngầm soi cầu, đồng bộ kết quả và đưa ra cửa
              có xác suất thắng cao nhất theo thời gian thực.
            </p>
          </div>
        )}

        {/* Interactive ROI selection overlay */}
        {captureMode === 'screen' && (
          <div
            ref={overlayRef}
            onPointerDown={handleOverlayPointerDown}
            onPointerMove={handleOverlayPointerMove}
            onPointerUp={handleOverlayPointerUp}
            onPointerCancel={handleOverlayPointerUp}
            className="absolute inset-0 cursor-crosshair touch-none select-none"
            title="Kéo để vẽ hoặc di chuyển khung quét bảng cầu"
          >
            <div
              className="absolute rounded-md border-2 border-amber-400 bg-amber-400/10 shadow-[0_0_0_9999px_rgba(2,6,23,0.48)]"
              style={{
                left: `${cropRegion.x * 100}%`,
                top: `${cropRegion.y * 100}%`,
                width: `${cropRegion.width * 100}%`,
                height: `${cropRegion.height * 100}%`,
              }}
            >
              <span className="absolute -top-6 left-0 inline-flex items-center gap-1 rounded bg-amber-400 px-2 py-0.5 text-[10px] font-semibold text-slate-950 whitespace-nowrap">
                <Crop className="h-3 w-3" />
                Vùng quét ({Math.round(cropRegion.width * 100)}×{Math.round(cropRegion.height * 100)}%)
              </span>
            </div>
          </div>
        )}

        {/* Live streaming indicator */}
        {captureMode === 'screen' && (
          <div className="pointer-events-none absolute right-3 top-3 flex items-center gap-1.5 rounded bg-slate-950/80 px-2.5 py-1 text-[11px] font-medium text-white backdrop-blur-sm">
            <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
            {autoScan
              ? analyzerMode === 'rapid'
                ? 'Chạy ngầm siêu tốc (0.25s)'
                : `Chạy ngầm AI mỗi ${scanIntervalSec}s`
              : 'Đang tạm dừng quét'}
          </div>
        )}
      </div>

      {/* Live cropped-zone mirror strip while actively streaming */}
      {captureMode === 'screen' && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 dark:border-slate-800 dark:bg-slate-900/60">
          <div className="flex items-center gap-3 min-w-0">
            <canvas
              ref={liveCropCanvasRef}
              width={144}
              height={54}
              aria-label="Xem trực tiếp vùng cắt đang theo dõi"
              className="h-[46px] w-[122px] shrink-0 rounded-md border border-amber-400/70 bg-slate-950 object-cover"
            />
            <div className="min-w-0 text-[11px] leading-snug text-slate-600 dark:text-slate-300">
              <p className="font-semibold text-slate-900 dark:text-slate-100">
                Vùng cắt trực tiếp đang chạy ngầm
              </p>
              <p className="text-slate-500 dark:text-slate-400">
                {analyzerMode === 'rapid'
                  ? 'Canh chớp màu Cái/Con/Hòa mỗi 0.25s · không dừng khi tách PiP.'
                  : 'Tự đồng bộ bảng cầu khi thay đổi · không dừng khi tách PiP.'}
              </p>
            </div>
          </div>
          {onLiveStreamStarted && (
            <button
              type="button"
              onClick={onLiveStreamStarted}
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 transition hover:bg-slate-50 whitespace-nowrap shrink-0 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <Layers className="h-3.5 w-3.5 text-amber-500" />
              Mở HUD nổi / PiP
            </button>
          )}
        </div>
      )}

      {/* Speed Mode Toggle (Ultra-fast local vs AI Roadmap) */}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2.5 border-t border-slate-200/80 pt-3 dark:border-slate-800">
        <div
          className="inline-flex rounded-lg bg-slate-100 p-0.5 dark:bg-slate-900"
          role="tablist"
          aria-label="Chế độ tốc độ nhận diện"
        >
          <button
            type="button"
            role="tab"
            aria-selected={analyzerMode === 'rapid'}
            onClick={() => {
              setAnalyzerMode('rapid');
              setCropRegion(DEFAULT_CROP_PRESETS.centerBanner.region);
              setActivePreset('centerBanner');
              baselineRef.current = null;
            }}
            className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-md px-3 py-1 text-xs font-semibold transition whitespace-nowrap ${
              analyzerMode === 'rapid'
                ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-800 dark:text-white'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
            }`}
          >
            <Zap className="h-3.5 w-3.5 text-amber-500" />
            Siêu tốc cục bộ (0.25s)
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={analyzerMode === 'ai'}
            onClick={() => {
              setAnalyzerMode('ai');
              setCropRegion(DEFAULT_CROP_PRESETS.bottomRoadmap.region);
              setActivePreset('bottomRoadmap');
            }}
            className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-md px-3 py-1 text-xs font-semibold transition whitespace-nowrap ${
              analyzerMode === 'ai'
                ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-800 dark:text-white'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
            }`}
          >
            <ScanLine className="h-3.5 w-3.5 text-rose-500" />
            Đọc bảng cầu (AI)
          </button>
        </div>

        {/* Live 3-color surge readout when rapid mode is active */}
        {analyzerMode === 'rapid' && (
          <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-300">
            <span className="text-rose-600 dark:text-rose-400">
              Đỏ/B:{' '}
              {rapidSignal
                ? `${rapidSignal.deltaRed * 100 >= 0 ? '+' : ''}${(
                    rapidSignal.deltaRed * 100
                  ).toFixed(1)}%`
                : '0.0%'}
            </span>
            <span className="text-blue-600 dark:text-blue-400">
              Xanh/P:{' '}
              {rapidSignal
                ? `${rapidSignal.deltaBlue * 100 >= 0 ? '+' : ''}${(
                    rapidSignal.deltaBlue * 100
                  ).toFixed(1)}%`
                : '0.0%'}
            </span>
            <span className="text-emerald-600 dark:text-emerald-400">
              Lá/T:{' '}
              {rapidSignal
                ? `${rapidSignal.deltaGreen * 100 >= 0 ? '+' : ''}${(
                    rapidSignal.deltaGreen * 100
                  ).toFixed(1)}%`
                : '0.0%'}
            </span>
          </div>
        )}
      </div>

      {/* ROI presets + Action bar */}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {Object.entries(DEFAULT_CROP_PRESETS).map(([key, preset]) => (
            <button
              key={key}
              type="button"
              onClick={() => {
                setCropRegion(preset.region);
                setActivePreset(key);
                baselineRef.current = null;
              }}
              className={`min-h-[34px] rounded-md px-2.5 py-1 text-xs font-medium transition whitespace-nowrap shrink-0 ${
                activePreset === key
                  ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800/80 dark:text-slate-300 dark:hover:bg-slate-800'
              }`}
            >
              {preset.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowFilters((v) => !v)}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 transition hover:bg-slate-50 whitespace-nowrap shrink-0 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            Tinh chỉnh
          </button>

          {analyzerMode === 'rapid' && captureMode === 'screen' && (
            <button
              type="button"
              onClick={calibrateBaseline}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 transition hover:bg-slate-50 whitespace-nowrap shrink-0 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <Crosshair className="h-3.5 w-3.5" />
              Lấy mẫu nền
            </button>
          )}

          {captureMode === 'screen' && (
            <button
              type="button"
              onClick={() => setAutoScan((prev) => !prev)}
              className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium transition whitespace-nowrap shrink-0 ${
                autoScan
                  ? 'border-emerald-500/50 bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
                  : 'border-slate-200 text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800'
              }`}
            >
              {autoScan ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
              {autoScan ? 'Tắt chạy ngầm' : 'Bật chạy ngầm'}
            </button>
          )}

          <button
            type="button"
            disabled={captureMode === 'idle' || isAnalyzing}
            onClick={() => void runAnalysis(false)}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-rose-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-rose-500 disabled:cursor-not-allowed disabled:opacity-45 whitespace-nowrap shrink-0"
          >
            {isAnalyzing ? (
              <RefreshCw className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <ScanLine className="h-3.5 w-3.5" />
            )}
            {isAnalyzing ? 'Đang quét...' : 'Quét bảng cầu ngay'}
          </button>
        </div>
      </div>

      {/* Expandable tuning controls */}
      {showFilters && (
        <div className="mt-4 grid gap-4 border-t border-slate-200 pt-4 sm:grid-cols-2 lg:grid-cols-4 dark:border-slate-800">
          {analyzerMode === 'rapid' ? (
            <>
              <label className="block space-y-1.5 sm:col-span-1 lg:col-span-2">
                <div className="flex justify-between text-xs text-slate-600 dark:text-slate-300">
                  <span>Độ nhạy tín hiệu màu (càng thấp càng nhạy)</span>
                  <span className="font-mono tabular-nums">
                    +{(rapidSensitivity * 100).toFixed(1)}%
                  </span>
                </div>
                <input
                  type="range"
                  min="0.02"
                  max="0.15"
                  step="0.005"
                  value={rapidSensitivity}
                  onChange={(e) => setRapidSensitivity(Number(e.target.value))}
                  className="w-full accent-amber-500"
                />
              </label>

              <label className="block space-y-1.5 sm:col-span-1 lg:col-span-2">
                <div className="flex justify-between text-xs text-slate-600 dark:text-slate-300">
                  <span>Thời gian chờ sau mỗi ván</span>
                  <span className="font-mono tabular-nums">{rapidCooldownSec.toFixed(1)}s</span>
                </div>
                <input
                  type="range"
                  min="1.5"
                  max="8"
                  step="0.5"
                  value={rapidCooldownSec}
                  onChange={(e) => setRapidCooldownSec(Number(e.target.value))}
                  className="w-full accent-amber-500"
                />
              </label>

              <div className="flex flex-wrap items-center gap-4 sm:col-span-2 lg:col-span-4">
                <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
                  <input
                    type="checkbox"
                    checked={autoApply}
                    onChange={(e) => setAutoApply(e.target.checked)}
                    className="h-4 w-4 rounded accent-rose-600"
                  />
                  Tự động thêm ván mới vào bảng thống kê
                </label>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Đặt khung quét vào vị trí banner thắng (Cái/Con/Hòa) trên bàn để đạt độ trễ thấp
                  nhất (&lt;5ms/khung, chạy ngầm không cần mạng).
                </p>
              </div>
            </>
          ) : (
            <>
              <label className="block space-y-1.5">
                <div className="flex justify-between text-xs text-slate-600 dark:text-slate-300">
                  <span>Tương phản ảnh</span>
                  <span className="font-mono tabular-nums">{preprocess.contrast.toFixed(2)}×</span>
                </div>
                <input
                  type="range"
                  min="0.8"
                  max="2.0"
                  step="0.05"
                  value={preprocess.contrast}
                  onChange={(e) =>
                    setPreprocess((p) => ({ ...p, contrast: Number(e.target.value) }))
                  }
                  className="w-full accent-rose-600"
                />
              </label>

              <label className="block space-y-1.5">
                <div className="flex justify-between text-xs text-slate-600 dark:text-slate-300">
                  <span>Độ sáng</span>
                  <span className="font-mono tabular-nums">
                    {preprocess.brightness >= 0
                      ? `+${preprocess.brightness}`
                      : preprocess.brightness}
                  </span>
                </div>
                <input
                  type="range"
                  min="-40"
                  max="40"
                  step="2"
                  value={preprocess.brightness}
                  onChange={(e) =>
                    setPreprocess((p) => ({ ...p, brightness: Number(e.target.value) }))
                  }
                  className="w-full accent-rose-600"
                />
              </label>

              <label className="block space-y-1.5">
                <div className="flex justify-between text-xs text-slate-600 dark:text-slate-300">
                  <span>Chu kỳ tự quét</span>
                  <span className="font-mono tabular-nums">{scanIntervalSec}s</span>
                </div>
                <input
                  type="range"
                  min="2"
                  max="12"
                  step="1"
                  value={scanIntervalSec}
                  onChange={(e) => setScanIntervalSec(Number(e.target.value))}
                  className="w-full accent-rose-600"
                />
              </label>

              <label className="block space-y-1.5">
                <div className="flex justify-between text-xs text-slate-600 dark:text-slate-300">
                  <span>Ngưỡng đổi khung</span>
                  <span className="font-mono tabular-nums">{(diffThreshold * 100).toFixed(1)}%</span>
                </div>
                <input
                  type="range"
                  min="0.005"
                  max="0.12"
                  step="0.005"
                  value={diffThreshold}
                  onChange={(e) => setDiffThreshold(Number(e.target.value))}
                  className="w-full accent-rose-600"
                />
              </label>

              <div className="flex flex-wrap items-center gap-4 sm:col-span-2 lg:col-span-4">
                <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
                  <input
                    type="checkbox"
                    checked={preprocess.sharpen}
                    onChange={(e) => setPreprocess((p) => ({ ...p, sharpen: e.target.checked }))}
                    className="h-4 w-4 rounded accent-rose-600"
                  />
                  Làm nét cạnh (Sharpen)
                </label>

                <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
                  <input
                    type="checkbox"
                    checked={autoApply}
                    onChange={(e) => setAutoApply(e.target.checked)}
                    className="h-4 w-4 rounded accent-rose-600"
                  />
                  Tự động thêm ván mới vào bảng thống kê
                </label>

                <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
                  <input
                    type="checkbox"
                    checked={autoSyncFull}
                    onChange={(e) => setAutoSyncFull(e.target.checked)}
                    className="h-4 w-4 rounded accent-rose-600"
                  />
                  Tự đồng bộ toàn bộ cầu khi đổi bàn
                </label>

                <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
                  <span>Chế độ đọc:</span>
                  <select
                    value={syncMode}
                    onChange={(e) => setSyncMode(e.target.value as 'both' | 'roadmap' | 'latest')}
                    className="rounded-md border border-slate-200 bg-white px-2 py-1 text-xs dark:border-slate-700 dark:bg-slate-900"
                  >
                    <option value="both">Tự động (Bảng cầu + Banner)</option>
                    <option value="roadmap">Chỉ đọc cả chuỗi bảng cầu</option>
                    <option value="latest">Chỉ đọc ván thắng mới nhất</option>
                  </select>
                </label>

                {processedPreviewUrl && (
                  <button
                    type="button"
                    onClick={() => setShowProcessedPreview((v) => !v)}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-600 hover:underline dark:text-blue-400"
                  >
                    <Eye className="h-3.5 w-3.5" />
                    {showProcessedPreview ? 'Ẩn ảnh đã xử lý' : 'Xem khung đã xử lý'}
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      )}

      {/* Processed preview & color histogram stats */}
      {showProcessedPreview && processedPreviewUrl && (
        <div className="mt-4 flex flex-col gap-3 border-t border-slate-200 pt-4 sm:flex-row sm:items-center dark:border-slate-800">
          <img
            src={processedPreviewUrl}
            alt="Khung hình vùng quét sau khi cắt và tăng cường độ tương phản"
            className="h-24 w-auto rounded-lg border border-slate-200 object-contain dark:border-slate-700"
          />
          {colorProfile && (
            <div className="space-y-1 text-xs text-slate-600 dark:text-slate-300 tabular-nums">
              <p className="font-semibold text-slate-900 dark:text-slate-100">
                Phân tích sắc độ vùng quét
              </p>
              <p>
                Đỏ (Cái): {(colorProfile.redRatio * 100).toFixed(1)}% · Xanh dương (Con):{' '}
                {(colorProfile.blueRatio * 100).toFixed(1)}% · Xanh lá (Hòa/Bàn):{' '}
                {(colorProfile.greenRatio * 100).toFixed(1)}%
              </p>
              <p className="text-slate-500 dark:text-slate-400">
                Độ sáng trung bình: {colorProfile.avgLuma}/255
              </p>
            </div>
          )}
        </div>
      )}

      {/* Status & Error feedback */}
      {errorMessage && (
        <div
          role="alert"
          className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs leading-relaxed text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-200"
        >
          {errorMessage}
        </div>
      )}

      {statusMessage && !errorMessage && (
        <div className="mt-3 flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-700 dark:border-slate-800 dark:bg-slate-900/70 dark:text-slate-300">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
          <span>{statusMessage}</span>
        </div>
      )}

      {/* Last AI scan result summary + manual confirm */}
      {scanResult && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-3 text-xs dark:border-slate-800">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2 text-slate-700 dark:text-slate-200">
              <span className="font-semibold">{BOARD_TYPE_LABELS[scanResult.boardType]}</span>
              <span aria-hidden="true" className="text-slate-400">
                ·
              </span>
              <span className="tabular-nums">Độ rõ {scanResult.confidence}%</span>
              {scanResult.bankerScore !== null && scanResult.playerScore !== null && (
                <>
                  <span aria-hidden="true" className="text-slate-400">
                    ·
                  </span>
                  <span className="font-mono tabular-nums">
                    Cái {scanResult.bankerScore} – Con {scanResult.playerScore}
                  </span>
                </>
              )}
              {scanResult.sequence.length > 0 && (
                <>
                  <span aria-hidden="true" className="text-slate-400">
                    ·
                  </span>
                  <span className="font-mono text-slate-500 dark:text-slate-400">
                    {scanResult.sequence.slice(-12).join(' ')}
                  </span>
                </>
              )}
            </div>
            {scanResult.notes && (
              <p className="text-slate-500 dark:text-slate-400">{scanResult.notes}</p>
            )}
          </div>

          {pendingMerge && pendingMerge.toAppend.length > 0 && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  onApplyDetected(
                    pendingMerge.toAppend,
                    'screen',
                    pendingMerge.mode === 'full_replace'
                  );
                  const nextSeq =
                    pendingMerge.mode === 'full_replace'
                      ? pendingMerge.toAppend
                      : [...existingOutcomes, ...pendingMerge.toAppend];
                  setPendingMerge(null);
                  setStatusMessage(
                    pendingMerge.mode === 'full_replace'
                      ? `Đã đồng bộ ${pendingMerge.toAppend.length} ván từ màn hình · ${formatTopPick(
                          nextSeq
                        )}.`
                      : `Đã thêm ${pendingMerge.toAppend.length} ván · ${formatTopPick(nextSeq)}.`
                  );
                }}
                className="inline-flex min-h-[36px] items-center rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 whitespace-nowrap"
              >
                {pendingMerge.mode === 'full_replace'
                  ? `Đồng bộ ${pendingMerge.toAppend.length} ván`
                  : `Thêm ${pendingMerge.toAppend.length} ván mới`}
              </button>
              <button
                type="button"
                onClick={() => setPendingMerge(null)}
                className="min-h-[36px] rounded-lg px-2.5 py-1.5 text-xs text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
              >
                Bỏ qua
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
