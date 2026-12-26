import { useCallback, useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  AlertCircle,
  CheckCircle2,
  CloudUpload,
  Copy,
  ExternalLink,
  FileArchive,
  Globe,
  Link2,
  Loader2,
  LogOut,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import { buildAndroidApkKitBlob, type ApkExportConfig } from '../lib/apkExporter';
import {
  DriveApiError,
  deleteDriveFile,
  formatDriveBytes,
  listDriveFiles,
  shareDriveFileAnyone,
  uploadApkKitToDrive,
  type DriveFileItem,
} from '../lib/googleDriveApi';
import {
  clearDriveAccessToken,
  googleDriveSignIn,
  googleDriveSignOut,
  initDriveAuth,
} from '../lib/googleDriveAuth';

interface GoogleDrivePanelProps {
  config: ApkExportConfig;
}

type ConfirmAction =
  | { kind: 'delete'; file: DriveFileItem }
  | { kind: 'share'; file: DriveFileItem };

function GoogleLogoSvg() {
  return (
    <svg
      version="1.1"
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 48 48"
      className="h-5 w-5 shrink-0"
      aria-hidden="true"
    >
      <path
        fill="#EA4335"
        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
      />
      <path
        fill="#4285F4"
        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
      />
      <path
        fill="#FBBC05"
        d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
      />
      <path
        fill="#34A853"
        d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
      />
    </svg>
  );
}

export function GoogleDrivePanel({ config }: GoogleDrivePanelProps) {
  const [isCheckingAuth, setIsCheckingAuth] = useState(true);
  const [needsAuth, setNeedsAuth] = useState(true);
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [authNotice, setAuthNotice] = useState<string | null>(null);

  const [files, setFiles] = useState<DriveFileItem[]>([]);
  const [isLoadingFiles, setIsLoadingFiles] = useState(false);
  const [filesError, setFilesError] = useState<string | null>(null);

  const [makePublicLink, setMakePublicLink] = useState(true);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [latestUploaded, setLatestUploaded] = useState<DriveFileItem | null>(null);

  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [confirmAction, setConfirmAction] = useState<ConfirmAction | null>(null);
  const [isMutatingFile, setIsMutatingFile] = useState(false);

  const fetchFiles = useCallback(async (accessToken: string) => {
    setIsLoadingFiles(true);
    setFilesError(null);
    try {
      const items = await listDriveFiles(accessToken);
      setFiles(items);
    } catch (err) {
      if (err instanceof DriveApiError && err.status === 401) {
        clearDriveAccessToken();
        setToken(null);
        setNeedsAuth(true);
        setAuthNotice('Phiên kết nối Google Drive đã hết hạn. Vui lòng đăng nhập lại.');
        return;
      }
      setFilesError(err instanceof Error ? err.message : 'Không thể đọc danh sách tệp từ Google Drive.');
    } finally {
      setIsLoadingFiles(false);
    }
  }, []);

  useEffect(() => {
    const unsubscribe = initDriveAuth(
      (signedInUser, accessToken) => {
        setUser(signedInUser);
        setToken(accessToken);
        setNeedsAuth(false);
        setIsCheckingAuth(false);
        void fetchFiles(accessToken);
      },
      () => {
        setUser(null);
        setToken(null);
        setFiles([]);
        setLatestUploaded(null);
        setNeedsAuth(true);
        setIsCheckingAuth(false);
      }
    );
    return unsubscribe;
  }, [fetchFiles]);

  const handleLogin = async () => {
    setIsLoggingIn(true);
    setAuthNotice(null);
    try {
      const result = await googleDriveSignIn();
      setUser(result.user);
      setToken(result.accessToken);
      setNeedsAuth(false);
      await fetchFiles(result.accessToken);
    } catch {
      setAuthNotice('Đăng nhập Google đã bị hủy hoặc bị chặn cửa sổ bật lên. Vui lòng thử lại.');
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleLogout = async () => {
    await googleDriveSignOut();
    setUser(null);
    setToken(null);
    setFiles([]);
    setLatestUploaded(null);
    setUploadError(null);
    setFilesError(null);
    setNeedsAuth(true);
  };

  const handleUpload = async () => {
    if (!token) {
      setNeedsAuth(true);
      setAuthNotice('Vui lòng đăng nhập Google Drive trước khi tải lên.');
      return;
    }

    setIsUploading(true);
    setUploadError(null);
    try {
      const { blob, fileName } = await buildAndroidApkKitBlob(config);
      const uploaded = await uploadApkKitToDrive({
        accessToken: token,
        blob,
        fileName,
        description: `Gói ứng dụng ${config.appName} v${config.versionName} (${config.packageId}) - URL: ${config.appUrl}`,
        makePublicLink,
      });
      setLatestUploaded(uploaded);
      await fetchFiles(token);
    } catch (err) {
      if (err instanceof DriveApiError && err.status === 401) {
        clearDriveAccessToken();
        setToken(null);
        setNeedsAuth(true);
        setAuthNotice('Phiên đăng nhập Google Drive đã hết hạn. Vui lòng đăng nhập lại.');
        return;
      }
      setUploadError(
        err instanceof Error ? err.message : 'Không thể tải gói ứng dụng lên Google Drive.'
      );
    } finally {
      setIsUploading(false);
    }
  };

  const handleConfirmExecute = async () => {
    if (!confirmAction || !token) return;
    setIsMutatingFile(true);
    setFilesError(null);
    try {
      if (confirmAction.kind === 'delete') {
        await deleteDriveFile(token, confirmAction.file.id);
        if (latestUploaded?.id === confirmAction.file.id) {
          setLatestUploaded(null);
        }
      } else {
        const updated = await shareDriveFileAnyone(token, confirmAction.file.id);
        if (latestUploaded?.id === updated.id) {
          setLatestUploaded(updated);
        }
      }
      setConfirmAction(null);
      await fetchFiles(token);
    } catch (err) {
      if (err instanceof DriveApiError && err.status === 401) {
        clearDriveAccessToken();
        setToken(null);
        setNeedsAuth(true);
        setConfirmAction(null);
        setAuthNotice('Phiên đăng nhập Google Drive đã hết hạn. Vui lòng đăng nhập lại.');
        return;
      }
      setFilesError(
        err instanceof Error ? err.message : 'Không thể cập nhật tệp trên Google Drive.'
      );
      setConfirmAction(null);
    } finally {
      setIsMutatingFile(false);
    }
  };

  const copyLink = async (id: string, url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedId(id);
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1800);
    } catch {
      // Clipboard may be blocked in restricted iframe
    }
  };

  return (
    <section
      aria-label="Đưa ứng dụng lên Google Drive và tạo liên kết"
      className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#131922]"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-1 items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-600 dark:bg-blue-950/50 dark:text-blue-400">
            <CloudUpload className="h-5 w-5" />
          </div>
          <div className="min-w-0 flex-1">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Lưu &amp; Chia sẻ ứng dụng qua Google Drive
            </h3>
            <p className="mt-0.5 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
              Tải gói <strong className="text-slate-700 dark:text-slate-200">{config.appName} APK Kit (.zip)</strong>{' '}
              lên Google Drive của bạn và nhận ngay liên kết mở hoặc tải về.
            </p>
          </div>
        </div>

        {!needsAuth && user && (
          <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
            <span className="max-w-[180px] truncate font-medium" title={user.email || user.displayName || ''}>
              {user.email || user.displayName}
            </span>
            <button
              type="button"
              onClick={() => void handleLogout()}
              className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-[11px] font-medium text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <LogOut className="h-3.5 w-3.5" />
              Đăng xuất
            </button>
          </div>
        )}
      </div>

      {/* Loading auth state */}
      {isCheckingAuth && (
        <div className="mt-4 flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
          <Loader2 className="h-4 w-4 animate-spin" />
          Đang kiểm tra trạng thái kết nối Google Drive...
        </div>
      )}

      {/* Signed-out connect screen (no mock files) */}
      {!isCheckingAuth && needsAuth && (
        <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-5 text-center dark:border-slate-800 dark:bg-slate-900/60">
          <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
            Kết nối Google Drive để đưa ứng dụng lên liên kết riêng
          </p>
          <p className="mx-auto mt-1 max-w-md text-xs leading-relaxed text-slate-500 dark:text-slate-400">
            Sau khi đăng nhập, bạn có thể tải trực tiếp gói ứng dụng lên Google Drive, bật chia sẻ
            bằng liên kết và quản lý những tệp do ứng dụng tạo ra. Ứng dụng không đọc các tệp khác
            trong Drive của bạn.
          </p>

          <div className="mt-4 flex justify-center">
            <button
              type="button"
              onClick={() => void handleLogin()}
              disabled={isLoggingIn}
              className="gsi-material-button inline-flex min-h-[42px] items-center justify-center gap-3 rounded-full border border-[#747775] bg-white px-5 py-2 text-sm font-medium text-[#1f1f1f] shadow-sm transition hover:bg-slate-50 active:bg-slate-100 disabled:opacity-60"
            >
              {isLoggingIn ? <Loader2 className="h-4 w-4 animate-spin text-[#4285F4]" /> : <GoogleLogoSvg />}
              <span>{isLoggingIn ? 'Đang mở đăng nhập...' : 'Sign in with Google'}</span>
            </button>
          </div>

          {authNotice && (
            <p className="mt-3 inline-flex items-center gap-1.5 text-xs text-rose-600 dark:text-rose-400">
              <AlertCircle className="h-3.5 w-3.5 shrink-0" />
              {authNotice}
            </p>
          )}
        </div>
      )}

      {/* Signed-in workspace */}
      {!isCheckingAuth && !needsAuth && (
        <div className="mt-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 dark:border-slate-800 dark:bg-slate-900/60">
            <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={makePublicLink}
                onChange={(e) => setMakePublicLink(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
              />
              <span>Mở quyền xem &amp; tải cho bất kỳ ai có liên kết</span>
            </label>

            <button
              type="button"
              onClick={() => void handleUpload()}
              disabled={isUploading}
              className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-blue-500 disabled:opacity-60"
            >
              {isUploading ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <CloudUpload className="h-4 w-4" />
              )}
              {isUploading ? 'Đang tải lên Google Drive...' : 'Đưa ứng dụng lên Google Drive & lấy link'}
            </button>
          </div>

          {uploadError && (
            <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{uploadError}</span>
            </div>
          )}

          {/* Highlighted newly generated Google Drive link */}
          {latestUploaded && latestUploaded.webViewLink && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 dark:border-emerald-900/60 dark:bg-emerald-950/25">
              <div className="flex items-center gap-2 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                <span>Đã đưa ứng dụng lên Google Drive thành công</span>
              </div>
              <p className="mt-1 truncate text-xs text-slate-600 dark:text-slate-300">
                {latestUploaded.name}
              </p>

              <div className="mt-2.5 flex flex-wrap items-center gap-2">
                <div className="flex min-w-0 flex-1 items-center gap-2 rounded-lg border border-emerald-200 bg-white px-3 py-2 text-xs text-slate-800 dark:border-emerald-900/70 dark:bg-slate-950 dark:text-slate-200">
                  <Link2 className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                  <span className="truncate font-mono">{latestUploaded.webViewLink}</span>
                </div>
                <button
                  type="button"
                  onClick={() => void copyLink(`new-${latestUploaded.id}`, latestUploaded.webViewLink!)}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-slate-900 px-3 text-xs font-semibold text-white transition hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900"
                >
                  {copiedId === `new-${latestUploaded.id}` ? (
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 dark:text-emerald-600" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  {copiedId === `new-${latestUploaded.id}` ? 'Đã chép' : 'Sao chép link'}
                </button>
                <a
                  href={latestUploaded.webViewLink}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-800 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  Mở Drive
                </a>
                {latestUploaded.webContentLink && (
                  <a
                    href={latestUploaded.webContentLink}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-800 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    Tải trực tiếp
                  </a>
                )}
              </div>
            </div>
          )}

          {/* Real list of files stored on Google Drive by this app */}
          <div>
            <div className="mb-2 flex items-center justify-between gap-2">
              <h4 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Các bản đã lưu trên Google Drive ({files.length})
              </h4>
              <button
                type="button"
                onClick={() => token && void fetchFiles(token)}
                disabled={isLoadingFiles}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 transition hover:text-slate-800 disabled:opacity-50 dark:text-slate-400 dark:hover:text-slate-200"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${isLoadingFiles ? 'animate-spin' : ''}`} />
                Làm mới
              </button>
            </div>

            {filesError && (
              <div className="mb-2 flex items-center justify-between gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
                <span>{filesError}</span>
                <button
                  type="button"
                  onClick={() => token && void fetchFiles(token)}
                  className="shrink-0 font-semibold underline"
                >
                  Thử lại
                </button>
              </div>
            )}

            {isLoadingFiles && files.length === 0 ? (
              <div className="space-y-2">
                <div className="h-12 animate-pulse rounded-lg bg-slate-100 dark:bg-slate-800/70" />
                <div className="h-12 animate-pulse rounded-lg bg-slate-100 dark:bg-slate-800/70" />
              </div>
            ) : files.length === 0 ? (
              <p className="rounded-lg border border-dashed border-slate-200 px-4 py-5 text-center text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
                Chưa có bản ứng dụng nào trên Google Drive. Nhấn nút{' '}
                <strong className="text-slate-700 dark:text-slate-200">
                  Đưa ứng dụng lên Google Drive &amp; lấy link
                </strong>{' '}
                ở trên để tạo liên kết đầu tiên.
              </p>
            ) : (
              <ul className="divide-y divide-slate-200 overflow-hidden rounded-xl border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
                {files.map((file) => (
                  <li
                    key={file.id}
                    className="flex flex-wrap items-center justify-between gap-3 bg-white px-3.5 py-2.5 text-xs dark:bg-slate-900/40"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <FileArchive className="h-4 w-4 shrink-0 text-blue-600 dark:text-blue-400" />
                      <div className="min-w-0">
                        <p className="truncate font-medium text-slate-900 dark:text-slate-100">
                          {file.name}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                          {formatDriveBytes(file.size)}
                          {file.modifiedTime &&
                            ` · ${new Date(file.modifiedTime).toLocaleString('vi-VN')}`}
                          {file.shared ? ' · Đã bật chia sẻ' : ' · Riêng tư'}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5">
                      {file.webViewLink && (
                        <>
                          <button
                            type="button"
                            onClick={() => void copyLink(file.id, file.webViewLink!)}
                            aria-label={`Sao chép liên kết ${file.name}`}
                            className="inline-flex h-8 items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                          >
                            {copiedId === file.id ? (
                              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
                            ) : (
                              <Copy className="h-3.5 w-3.5" />
                            )}
                            {copiedId === file.id ? 'Đã chép' : 'Link'}
                          </button>
                          <a
                            href={file.webViewLink}
                            target="_blank"
                            rel="noreferrer"
                            aria-label={`Mở ${file.name} trên Google Drive`}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                          >
                            <ExternalLink className="h-3.5 w-3.5" />
                          </a>
                        </>
                      )}

                      {!file.shared && (
                        <button
                          type="button"
                          onClick={() => setConfirmAction({ kind: 'share', file })}
                          aria-label={`Bật chia sẻ công khai cho ${file.name}`}
                          title="Bật chia sẻ bằng liên kết"
                          className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-blue-200 bg-blue-50 text-blue-600 hover:bg-blue-100 dark:border-blue-900/60 dark:bg-blue-950/40 dark:text-blue-400"
                        >
                          <Globe className="h-3.5 w-3.5" />
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => setConfirmAction({ kind: 'delete', file })}
                        aria-label={`Xóa ${file.name} khỏi Google Drive`}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-rose-200 bg-rose-50 text-rose-600 hover:bg-rose-100 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      {/* Explicit custom confirmation modal for mutating Drive operations */}
      {confirmAction && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="drive-confirm-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-xl dark:border-slate-800 dark:bg-[#131922]">
            <h4
              id="drive-confirm-title"
              className="text-sm font-semibold text-slate-900 dark:text-slate-100"
            >
              {confirmAction.kind === 'delete'
                ? 'Xóa tệp khỏi Google Drive?'
                : 'Bật chia sẻ công khai qua liên kết?'}
            </h4>
            <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              {confirmAction.kind === 'delete' ? (
                <>
                  Bạn có chắc muốn xóa tệp{' '}
                  <strong className="break-all text-slate-900 dark:text-slate-100">
                    {confirmAction.file.name}
                  </strong>{' '}
                  khỏi Google Drive? Thao tác này không thể hoàn tác trong ứng dụng.
                </>
              ) : (
                <>
                  Bất kỳ ai có liên kết sẽ có thể xem và tải xuống tệp{' '}
                  <strong className="break-all text-slate-900 dark:text-slate-100">
                    {confirmAction.file.name}
                  </strong>
                  . Bạn có muốn tiếp tục không?
                </>
              )}
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                disabled={isMutatingFile}
                onClick={() => setConfirmAction(null)}
                className="inline-flex min-h-[38px] items-center rounded-lg border border-slate-200 bg-slate-50 px-3.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={isMutatingFile}
                onClick={() => void handleConfirmExecute()}
                className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-lg px-3.5 text-xs font-semibold text-white disabled:opacity-50 ${
                  confirmAction.kind === 'delete'
                    ? 'bg-rose-600 hover:bg-rose-500'
                    : 'bg-blue-600 hover:bg-blue-500'
                }`}
              >
                {isMutatingFile && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                {confirmAction.kind === 'delete' ? 'Xác nhận xóa' : 'Bật chia sẻ'}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
