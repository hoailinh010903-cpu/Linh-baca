import { useState } from 'react';
import type { HandRecord, Outcome, ShoeStats } from '../lib/baccarat';

interface StatsViewProps {
  history: HandRecord[];
  stats: ShoeStats;
}

const SOURCE_LABELS: Record<HandRecord['source'], string> = {
  manual: 'Thủ công',
  screen: 'Màn hình',
  camera: 'Camera',
  image: 'Ảnh chụp',
  sample: 'Ván mẫu',
};

export function StatsView({ history, stats }: StatsViewProps) {
  const [filterSource, setFilterSource] = useState<'all' | HandRecord['source']>('all');
  const [filterOutcome, setFilterOutcome] = useState<'all' | Outcome>('all');

  const afterBTotal = stats.transitions.BB + stats.transitions.BP;
  const afterPTotal = stats.transitions.PB + stats.transitions.PP;

  const filtered = [...history]
    .reverse()
    .filter((h) => (filterSource === 'all' ? true : h.source === filterSource))
    .filter((h) => (filterOutcome === 'all' ? true : h.outcome === filterOutcome));

  return (
    <div className="space-y-6">
      {/* 4-column summary strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#131922]">
          <p className="text-xs text-slate-500 dark:text-slate-400">Tổng số ván</p>
          <p className="mt-1 font-mono text-2xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">
            {stats.total}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            B {stats.banker} · P {stats.player} · T {stats.tie}
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#131922]">
          <p className="text-xs text-slate-500 dark:text-slate-400">Tỷ lệ Cái / Con</p>
          <p className="mt-1 font-mono text-2xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">
            {stats.decisive > 0 ? `${stats.bankerPct.toFixed(1)}%` : '—'}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {stats.decisive > 0
              ? `Con ${stats.playerPct.toFixed(1)}% · Hòa ${stats.tiePct.toFixed(1)}%`
              : 'Chưa có ván phân định'}
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#131922]">
          <p className="text-xs text-slate-500 dark:text-slate-400">Dây bệt dài nhất</p>
          <p className="mt-1 font-mono text-2xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">
            {Math.max(stats.maxBankerStreak, stats.maxPlayerStreak)}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            Cái max {stats.maxBankerStreak} · Con max {stats.maxPlayerStreak}
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#131922]">
          <p className="text-xs text-slate-500 dark:text-slate-400">Khớp dự đoán</p>
          <p className="mt-1 font-mono text-2xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">
            {stats.predictedTotal > 0 ? `${stats.predictedHitRate.toFixed(1)}%` : '—'}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {stats.predictedTotal > 0
              ? `${stats.predictedHits}/${stats.predictedTotal} ván có tín hiệu`
              : 'Chưa có ván dự đoán'}
          </p>
        </div>
      </div>

      {/* Markov Transition Matrix + Current Streak */}
      <div className="grid gap-4 lg:grid-cols-2">
        <section className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#131922]">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Ma trận chuyển trạng thái (Markov bậc 1)
          </h3>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Xác suất kết quả ván tiếp theo dựa trên kết quả ván trước (bỏ qua Hòa).
          </p>

          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
                  <th className="py-2 text-left font-medium">Ván trước</th>
                  <th className="py-2 text-right font-medium">Ra Nhà Cái (B)</th>
                  <th className="py-2 text-right font-medium">Ra Nhà Con (P)</th>
                  <th className="py-2 text-right font-medium">Số mẫu</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/70 font-mono text-xs tabular-nums dark:divide-slate-800/80">
                <tr>
                  <td className="py-3 font-sans font-semibold text-rose-600 dark:text-rose-400">
                    Sau Nhà Cái (B)
                  </td>
                  <td className="py-3 text-right text-slate-900 dark:text-slate-100">
                    {afterBTotal > 0
                      ? `${((stats.transitions.BB / afterBTotal) * 100).toFixed(1)}% (${stats.transitions.BB})`
                      : '—'}
                  </td>
                  <td className="py-3 text-right text-slate-900 dark:text-slate-100">
                    {afterBTotal > 0
                      ? `${((stats.transitions.BP / afterBTotal) * 100).toFixed(1)}% (${stats.transitions.BP})`
                      : '—'}
                  </td>
                  <td className="py-3 text-right text-slate-500 dark:text-slate-400">
                    {afterBTotal}
                  </td>
                </tr>
                <tr>
                  <td className="py-3 font-sans font-semibold text-blue-600 dark:text-blue-400">
                    Sau Nhà Con (P)
                  </td>
                  <td className="py-3 text-right text-slate-900 dark:text-slate-100">
                    {afterPTotal > 0
                      ? `${((stats.transitions.PB / afterPTotal) * 100).toFixed(1)}% (${stats.transitions.PB})`
                      : '—'}
                  </td>
                  <td className="py-3 text-right text-slate-900 dark:text-slate-100">
                    {afterPTotal > 0
                      ? `${((stats.transitions.PP / afterPTotal) * 100).toFixed(1)}% (${stats.transitions.PP})`
                      : '—'}
                  </td>
                  <td className="py-3 text-right text-slate-500 dark:text-slate-400">
                    {afterPTotal}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#131922]">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Nhịp bàn hiện tại
          </h3>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Phân tích độ đảo chiều (1-1) và chuỗi gần nhất.
          </p>

          <dl className="mt-4 divide-y divide-slate-200/70 text-sm dark:divide-slate-800/80">
            <div className="flex items-center justify-between py-2.5">
              <dt className="text-slate-500 dark:text-slate-400">Chuỗi đang chạy</dt>
              <dd className="font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                {stats.currentStreakSide
                  ? `${stats.currentStreakSide === 'B' ? 'Nhà Cái' : 'Nhà Con'} × ${stats.currentStreakLen}`
                  : 'Chưa có'}
              </dd>
            </div>
            <div className="flex items-center justify-between py-2.5">
              <dt className="text-slate-500 dark:text-slate-400">Tỷ lệ đảo chiều (bẻ cầu)</dt>
              <dd className="font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                {stats.alternationRate.toFixed(1)}% ({stats.alternations} lần)
              </dd>
            </div>
            <div className="flex items-center justify-between py-2.5">
              <dt className="text-slate-500 dark:text-slate-400">10 ván gần nhất</dt>
              <dd className="flex items-center gap-1">
                {stats.recent10.length === 0 ? (
                  <span className="text-xs text-slate-400">Trống</span>
                ) : (
                  stats.recent10.map((o, idx) => (
                    <span
                      key={idx}
                      className={`inline-flex h-5 w-5 items-center justify-center rounded-full font-mono text-[10px] font-bold text-white ${
                        o === 'B' ? 'bg-rose-600' : o === 'P' ? 'bg-blue-600' : 'bg-emerald-600'
                      }`}
                    >
                      {o}
                    </span>
                  ))
                )}
              </dd>
            </div>
          </dl>
        </section>
      </div>

      {/* Detailed Hand Log Table */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#131922]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Nhật ký từng ván bài
            </h3>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              Hiển thị {filtered.length}/{history.length} bản ghi
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Lọc theo kết quả"
              value={filterOutcome}
              onChange={(e) => setFilterOutcome(e.target.value as 'all' | Outcome)}
              className="min-h-[36px] rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            >
              <option value="all">Tất cả kết quả</option>
              <option value="B">Nhà Cái (B)</option>
              <option value="P">Nhà Con (P)</option>
              <option value="T">Hòa (T)</option>
            </select>
            <select
              aria-label="Lọc theo nguồn dữ liệu"
              value={filterSource}
              onChange={(e) =>
                setFilterSource(e.target.value as 'all' | HandRecord['source'])
              }
              className="min-h-[36px] rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            >
              <option value="all">Tất cả nguồn</option>
              <option value="manual">Thủ công</option>
              <option value="screen">Màn hình</option>
              <option value="sample">Ván mẫu</option>
            </select>
          </div>
        </div>

        {filtered.length === 0 ? (
          <div className="py-10 text-center text-sm text-slate-500 dark:text-slate-400">
            Chưa có ván bài phù hợp bộ lọc. Hãy quét màn hình hoặc nhập kết quả ở mục Theo dõi.
          </div>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
                  <th className="py-2 pr-3 text-left font-medium">Ván</th>
                  <th className="py-2 px-3 text-left font-medium">Kết quả</th>
                  <th className="py-2 px-3 text-left font-medium">Dự đoán trước ván</th>
                  <th className="py-2 px-3 text-left font-medium">Nguồn ghi nhận</th>
                  <th className="py-2 pl-3 text-right font-medium">Thời gian</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/70 text-xs dark:divide-slate-800/80">
                {filtered.slice(0, 60).map((item) => {
                  const indexInShoe = history.findIndex((h) => h.id === item.id) + 1;
                  const hit =
                    item.predicted && item.outcome !== 'T'
                      ? item.predicted === item.outcome
                      : null;
                  return (
                    <tr
                      key={item.id}
                      className="transition-colors hover:bg-slate-50 dark:hover:bg-slate-900/50"
                    >
                      <td className="py-2.5 pr-3 font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                        #{indexInShoe}
                      </td>
                      <td className="py-2.5 px-3 font-semibold">
                        <span
                          className={
                            item.outcome === 'B'
                              ? 'text-rose-600 dark:text-rose-400'
                              : item.outcome === 'P'
                              ? 'text-blue-600 dark:text-blue-400'
                              : 'text-emerald-600 dark:text-emerald-400'
                          }
                        >
                          {item.outcome === 'B'
                            ? 'Nhà Cái (B)'
                            : item.outcome === 'P'
                            ? 'Nhà Con (P)'
                            : 'Hòa (T)'}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-slate-600 dark:text-slate-300">
                        {item.predicted ? (
                          <span className="tabular-nums">
                            {item.predicted === 'B' ? 'Cái (B)' : 'Con (P)'}
                            {hit !== null && (
                              <span
                                className={`ml-2 font-medium ${
                                  hit
                                    ? 'text-emerald-600 dark:text-emerald-400'
                                    : 'text-slate-400'
                                }`}
                              >
                                · {hit ? 'Khớp' : 'Lệch'}
                              </span>
                            )}
                          </span>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-slate-600 dark:text-slate-300">
                        {SOURCE_LABELS[item.source]}
                      </td>
                      <td className="py-2.5 pl-3 text-right font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                        {new Date(item.timestamp).toLocaleTimeString('vi-VN', {
                          hour: '2-digit',
                          minute: '2-digit',
                          second: '2-digit',
                        })}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
