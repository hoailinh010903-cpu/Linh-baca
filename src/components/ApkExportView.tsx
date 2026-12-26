import { useState } from 'react';
import {
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  Info,
  Package,
  Smartphone,
  Terminal,
} from 'lucide-react';
import { downloadAndroidApkKit } from '../lib/apkExporter';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { GoogleDrivePanel } from './GoogleDrivePanel';

export function ApkExportView() {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();

  const defaultOrigin =
    typeof window !== 'undefined' ? window.location.origin : 'https://example.com';

  const [appName, setAppName] = useState('BaccaLens');
  const [packageId, setPackageId] = useState('com.baccalens.analyzer');
  const [versionName, setVersionName] = useState('1.0.0');
  const [versionCode, setVersionCode] = useState(1);
  const [appUrl, setAppUrl] = useState(defaultOrigin);
  const [isExporting, setIsExporting] = useState(false);
  const [exportSuccess, setExportSuccess] = useState<string | null>(null);
  const [copiedCmd, setCopiedCmd] = useState(false);

  const handleDownloadKit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsExporting(true);
    setExportSuccess(null);
    try {
      await downloadAndroidApkKit({
        appName,
        packageId,
        versionName,
        versionCode,
        appUrl,
      });
      setExportSuccess(
        'Đã tải xuống gói cấu hình Android APK (.zip). Hãy làm theo hướng dẫn bên dưới để đóng gói thành file .apk.'
      );
    } finally {
      setIsExporting(false);
    }
  };

  const capacitorCommand = 'npm install && chmod +x build-apk.sh && ./build-apk.sh';

  const copyCommand = async () => {
    try {
      await navigator.clipboard.writeText(capacitorCommand);
      setCopiedCmd(true);
      setTimeout(() => setCopiedCmd(false), 1800);
    } catch {
      // Clipboard API unavailable in restricted iframe
    }
  };

  return (
    <div className="space-y-6">
      {/* Honest note about APK compilation */}
      <div className="flex min-w-0 items-start gap-3 rounded-2xl border border-slate-200 bg-white p-4 text-sm text-slate-600 dark:border-slate-800 dark:bg-[#131922] dark:text-slate-300">
        <Info className="mt-0.5 h-5 w-5 shrink-0 text-blue-600 dark:text-blue-400" />
        <div className="min-w-0 flex-1 space-y-1">
          <p className="font-semibold text-slate-900 dark:text-slate-100">
            Cài đặt trên điện thoại &amp; Xuất file APK Android
          </p>
          <p className="text-xs leading-relaxed text-slate-500 dark:text-slate-400">
            Ứng dụng đã chuẩn hóa đầy đủ PWA (Manifest, Service Worker, Icon 192/512/Maskable) để
            cài trực tiếp như app gốc trên Android &amp; iOS. Vì trình duyệt không thể tự biên dịch
            file nhị phân <code className="font-mono">.apk</code>, bạn có thể tải{' '}
            <strong>Gói APK Kit (.zip)</strong> về máy hoặc đưa thẳng lên{' '}
            <strong>Google Drive</strong> để lấy liên kết chia sẻ.
          </p>
        </div>
      </div>

      {/* Section 0: Direct Google Drive Upload & Shareable Link */}
      <GoogleDrivePanel
        config={{
          appName,
          packageId,
          versionName,
          versionCode,
          appUrl,
        }}
      />

      {/* Section 1: Instant PWA Install */}
      <section className="min-w-0 rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#131922]">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex min-w-0 flex-1 items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200">
              <Smartphone className="h-5 w-5" />
            </div>
            <div className="min-w-0 flex-1">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                01. Cài đặt ngay lên màn hình chính (PWA)
              </h3>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Hoạt động toàn màn hình không thanh địa chỉ, hỗ trợ ngoại tuyến và cập nhật tự động.
              </p>
            </div>
          </div>

          {isInstalled ? (
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
              <CheckCircle2 className="h-4 w-4" />
              Đã cài đặt ứng dụng
            </span>
          ) : isInstallable ? (
            <button
              type="button"
              onClick={() => void install()}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white transition hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900"
            >
              <Download className="h-4 w-4" />
              Cài App ngay
            </button>
          ) : (
            <span className="text-xs text-slate-500 dark:text-slate-400">
              {isIOS
                ? 'Safari: Nhấn Chia sẻ → Thêm vào MH chính'
                : 'Chrome Android: Menu ⋮ → Cài đặt ứng dụng'}
            </span>
          )}
        </div>
      </section>

      {/* Section 2: APK Kit Builder Form */}
      <div className="grid gap-5 lg:grid-cols-2">
        <section className="min-w-0 rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#131922]">
          <div className="flex items-center gap-2.5">
            <Package className="h-5 w-5 shrink-0 text-rose-600 dark:text-rose-400" />
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              02. Tải gói dự án Android APK (.zip)
            </h3>
          </div>
          <p className="mt-1 break-words text-xs text-slate-500 dark:text-slate-400">
            Bao gồm <code className="font-mono">capacitor.config.json</code>,{' '}
            <code className="font-mono">twa-manifest.json</code>, quyền{' '}
            <code className="font-mono">SYSTEM_ALERT_WINDOW</code> (chạy nổi đè lên game),{' '}
            <code className="font-mono">MEDIA_PROJECTION</code> (theo dõi trực tiếp màn hình chạy
            ngầm) và hướng dẫn <code className="font-mono">OverlayGuide_VI.md</code>.
          </p>

          <form onSubmit={handleDownloadKit} className="mt-4 space-y-3.5">
            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                Tên ứng dụng trên điện thoại
              </span>
              <input
                type="text"
                required
                value={appName}
                onChange={(e) => setAppName(e.target.value)}
                className="min-h-[40px] w-full rounded-lg border border-slate-200 bg-slate-50 px-3 text-sm text-slate-900 focus:border-rose-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                Package ID (Android)
              </span>
              <input
                type="text"
                required
                value={packageId}
                onChange={(e) => setPackageId(e.target.value)}
                className="min-h-[40px] w-full rounded-lg border border-slate-200 bg-slate-50 px-3 font-mono text-sm text-slate-900 focus:border-rose-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              />
            </label>

            <div className="grid grid-cols-2 gap-3">
              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Phiên bản
                </span>
                <input
                  type="text"
                  required
                  value={versionName}
                  onChange={(e) => setVersionName(e.target.value)}
                  className="min-h-[40px] w-full rounded-lg border border-slate-200 bg-slate-50 px-3 font-mono text-sm text-slate-900 focus:border-rose-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Mã bản dựng
                </span>
                <input
                  type="number"
                  min={1}
                  required
                  value={versionCode}
                  onChange={(e) => setVersionCode(Math.max(1, Number(e.target.value)))}
                  className="min-h-[40px] w-full rounded-lg border border-slate-200 bg-slate-50 px-3 font-mono text-sm text-slate-900 focus:border-rose-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 tabular-nums"
                />
              </label>
            </div>

            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                Đường dẫn ứng dụng đã xuất bản (HTTPS)
              </span>
              <input
                type="url"
                required
                value={appUrl}
                onChange={(e) => setAppUrl(e.target.value)}
                className="min-h-[40px] w-full rounded-lg border border-slate-200 bg-slate-50 px-3 font-mono text-xs text-slate-900 focus:border-rose-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              />
              {appUrl.includes('localhost') && (
                <span className="block text-[11px] text-amber-600 dark:text-amber-400">
                  Khi dùng PWABuilder, hãy thay bằng đường dẫn HTTPS công khai sau khi xuất bản ứng dụng.
                </span>
              )}
            </label>

            <button
              type="submit"
              disabled={isExporting}
              className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-rose-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-rose-500 disabled:opacity-50"
            >
              <Download className="h-4 w-4" />
              {isExporting ? 'Đang tạo gói APK Kit...' : 'Tải xuống gói Android APK Kit (.zip)'}
            </button>

            {exportSuccess && (
              <p className="flex items-center gap-1.5 text-xs text-emerald-600 dark:text-emerald-400">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                {exportSuccess}
              </p>
            )}
          </form>
        </section>

        {/* Step-by-step instructions */}
        <section className="min-w-0 space-y-5 rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#131922]">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Cách 1: Xuất file .APK tự động trên web (PWABuilder)
            </h3>
            <ol className="mt-2.5 space-y-2 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              <li>1. Nhấn nút bên dưới để mở PWABuilder với đúng địa chỉ ứng dụng của bạn.</li>
              <li>2. Chọn <strong>Package for Stores</strong> → <strong>Android</strong> → tải gói chứa file <code className="font-mono">.apk</code>.</li>
              <li>3. Gửi file <code className="font-mono">.apk</code> vào điện thoại Android và mở để cài đặt.</li>
            </ol>
            <div className="mt-3 flex flex-wrap gap-2">
              <a
                href={`https://www.pwabuilder.com/reportcard?site=${encodeURIComponent(appUrl)}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 text-xs font-semibold text-white transition hover:bg-blue-500"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                Mở PWABuilder tạo file .APK
              </a>
            </div>
          </div>

          <div className="border-t border-slate-200 pt-4 dark:border-slate-800">
            <div className="flex items-center gap-2">
              <Terminal className="h-4 w-4 shrink-0 text-slate-500" />
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Cách 2: Tự build APK qua GitHub Actions hoặc Capacitor
              </h3>
            </div>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Gói <code className="font-mono">.zip</code> đã kèm sẵn{' '}
              <code className="font-mono">.github/workflows/build-apk.yml</code> (tự build{' '}
              <code className="font-mono">.apk</code> trên GitHub không cần cài Android Studio)
              hoặc chạy lệnh sau trên máy tính:
            </p>
            <div className="mt-2.5 flex min-w-0 items-center justify-between gap-2 overflow-hidden rounded-lg border border-slate-200 bg-slate-950 px-3 py-2.5 text-xs text-slate-200 dark:border-slate-700">
              <code className="min-w-0 flex-1 truncate font-mono">{capacitorCommand}</code>
              <button
                type="button"
                onClick={() => void copyCommand()}
                aria-label="Sao chép lệnh build APK"
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                {copiedCmd ? <CheckCircle2 className="h-4 w-4 text-emerald-400" /> : <Copy className="h-4 w-4" />}
              </button>
            </div>
            <p className="mt-2 break-all text-[11px] text-slate-500 dark:text-slate-400">
              File APK đầu ra: <code className="font-mono">android/app/build/outputs/apk/debug/app-debug.apk</code>
            </p>
          </div>
        </section>
      </div>
    </div>
  );
}
