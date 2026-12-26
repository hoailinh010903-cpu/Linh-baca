import { BarChart3, Download, Grid3X3, ScanLine, Smartphone } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export type AppTab = 'monitor' | 'roads' | 'stats' | 'apk';

interface HeaderProps {
  activeTab: AppTab;
  onSelectTab: (tab: AppTab) => void;
}

const NAV_ITEMS: Array<{ id: AppTab; label: string; icon: typeof ScanLine }> = [
  { id: 'monitor', label: 'Theo dõi', icon: ScanLine },
  { id: 'roads', label: 'Bảng cầu', icon: Grid3X3 },
  { id: 'stats', label: 'Thống kê', icon: BarChart3 },
  { id: 'apk', label: 'Xuất APK', icon: Smartphone },
];

export function Header({ activeTab, onSelectTab }: HeaderProps) {
  const { isInstallable, isInstalled, install } = usePWAInstall();

  const handlePrimaryAction = () => {
    if (isInstallable && !isInstalled) {
      void install();
    } else {
      onSelectTab('apk');
    }
  };

  return (
    <>
      {/* Desktop & Mobile Top Header — strict 3-zone contract */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/90 backdrop-blur-md dark:border-slate-800 dark:bg-[#0B0F14]/90">
        <div className="mx-auto flex h-14 max-w-[1380px] items-center justify-between gap-8 px-4 sm:px-6">
          {/* Zone 1: Single-line brand wordmark */}
          <button
            type="button"
            onClick={() => onSelectTab('monitor')}
            className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 dark:text-slate-100"
          >
            BaccaLens
          </button>

          {/* Zone 2: 4 clean single-line navigation links (desktop) */}
          <nav
            aria-label="Điều hướng chính"
            className="hidden items-center gap-6 md:flex"
          >
            {NAV_ITEMS.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectTab(item.id)}
                  className={`relative py-1 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'text-slate-900 dark:text-white'
                      : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                  }`}
                >
                  {item.label}
                  {active && (
                    <span className="absolute inset-x-0 -bottom-[17px] h-0.5 bg-rose-600 dark:bg-rose-500" />
                  )}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Single primary action button */}
          <button
            type="button"
            onClick={handlePrimaryAction}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-slate-800 whitespace-nowrap shrink-0 dark:bg-rose-600 dark:hover:bg-rose-500"
          >
            <Download className="h-3.5 w-3.5" />
            {isInstallable && !isInstalled ? 'Cài App' : 'Tải APK'}
          </button>
        </div>
      </header>

      {/* Mobile Bottom Tab Bar (combined sticky height 56px + 60px = 116px <= 14% of 844px) */}
      <nav
        aria-label="Điều hướng di động"
        className="fixed bottom-0 left-0 right-0 z-40 border-t border-slate-200 bg-white/95 pb-safe backdrop-blur-md md:hidden dark:border-slate-800 dark:bg-[#0B0F14]/95"
      >
        <div className="grid h-[60px] grid-cols-4 items-center">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                className={`flex h-full min-h-[44px] flex-col items-center justify-center gap-1 transition-colors ${
                  active
                    ? 'text-rose-600 dark:text-rose-400'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                <Icon className="h-5 w-5" />
                <span className="text-[10px] font-medium leading-none whitespace-nowrap">
                  {item.label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>
    </>
  );
}
