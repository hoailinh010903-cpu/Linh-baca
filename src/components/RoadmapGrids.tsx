import { useEffect, useRef } from 'react';
import {
  buildBeadPlate,
  buildBigRoad,
  buildDerivedGrid,
  buildDerivedSequence,
  buildLogicalColumns,
  ROWS,
  type DerivedColor,
  type Outcome,
} from '../lib/baccarat';

interface RoadmapBaseProps {
  outcomes: Outcome[];
  minCols?: number;
  cellSize?: number;
}

export function BigRoadView({ outcomes, minCols = 20, cellSize = 28 }: RoadmapBaseProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const { placements, maxCol } = buildBigRoad(outcomes);
  const colCount = Math.max(minCols, maxCol + 3);

  const placementMap = new Map<string, (typeof placements)[number]>();
  for (const p of placements) {
    placementMap.set(`${p.row}:${p.col}`, p);
  }

  useEffect(() => {
    const el = scrollRef.current;
    if (el && maxCol > minCols - 4) {
      el.scrollLeft = el.scrollWidth;
    }
  }, [outcomes.length, maxCol, minCols]);

  return (
    <div ref={scrollRef} className="roadmap-scroll overflow-x-auto pb-1">
      <div
        className="inline-grid border-t border-l border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E131B]"
        style={{
          gridTemplateColumns: `repeat(${colCount}, ${cellSize}px)`,
          gridTemplateRows: `repeat(${ROWS}, ${cellSize}px)`,
        }}
        data-testid="big-road-grid"
        aria-label="Bảng cầu chính Big Road"
      >
        {Array.from({ length: ROWS * colCount }).map((_, idx) => {
          const row = Math.floor(idx / colCount);
          const col = idx % colCount;
          const cell = placementMap.get(`${row}:${col}`);
          return (
            <div
              key={`${row}-${col}`}
              className="relative flex items-center justify-center border-r border-b border-slate-200/80 dark:border-slate-800/80"
            >
              {cell && (
                <div
                  title={`Ván #${cell.handIndex + 1}: ${cell.outcome === 'B' ? 'Nhà Cái' : 'Nhà Con'}${
                    cell.ties > 0 ? ` (+${cell.ties} Hòa)` : ''
                  }`}
                  className={`relative flex items-center justify-center rounded-full border-[2.5px] ${
                    cell.outcome === 'B'
                      ? 'border-rose-600 dark:border-rose-500'
                      : 'border-blue-600 dark:border-blue-500'
                  }`}
                  style={{ width: cellSize - 6, height: cellSize - 6 }}
                >
                  <span
                    className={`relative z-10 flex h-3.5 w-3.5 items-center justify-center rounded-full bg-white font-mono text-[9px] font-bold leading-none dark:bg-[#0E131B] ${
                      cell.outcome === 'B'
                        ? 'text-rose-600 dark:text-rose-400'
                        : 'text-blue-600 dark:text-blue-400'
                    }`}
                  >
                    {cell.outcome}
                  </span>
                  {cell.ties > 0 && (
                    <>
                      <span
                        aria-hidden="true"
                        className="absolute inset-0 z-0 m-auto h-[2.5px] w-[112%] -rotate-45 rounded-full bg-emerald-500"
                      />
                      {cell.ties > 1 && (
                        <span className="absolute -bottom-0.5 -right-0.5 z-20 flex h-3 min-w-3 items-center justify-center rounded-full bg-emerald-600 px-0.5 font-mono text-[8px] font-bold text-white">
                          {cell.ties}
                        </span>
                      )}
                    </>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function BeadPlateView({ outcomes, minCols = 14, cellSize = 30 }: RoadmapBaseProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const cells = buildBeadPlate(outcomes);
  const maxCol = cells.length > 0 ? cells[cells.length - 1].col : 0;
  const colCount = Math.max(minCols, maxCol + 2);

  const cellMap = new Map<string, (typeof cells)[number]>();
  for (const c of cells) {
    cellMap.set(`${c.row}:${c.col}`, c);
  }

  useEffect(() => {
    const el = scrollRef.current;
    if (el && maxCol > minCols - 3) {
      el.scrollLeft = el.scrollWidth;
    }
  }, [outcomes.length, maxCol, minCols]);

  return (
    <div ref={scrollRef} className="roadmap-scroll overflow-x-auto pb-1">
      <div
        className="inline-grid border-t border-l border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E131B]"
        style={{
          gridTemplateColumns: `repeat(${colCount}, ${cellSize}px)`,
          gridTemplateRows: `repeat(${ROWS}, ${cellSize}px)`,
        }}
        data-testid="bead-plate-grid"
        aria-label="Bảng hạt Bead Plate"
      >
        {Array.from({ length: ROWS * colCount }).map((_, idx) => {
          const row = Math.floor(idx / colCount);
          const col = idx % colCount;
          const cell = cellMap.get(`${row}:${col}`);
          return (
            <div
              key={`${row}-${col}`}
              className="flex items-center justify-center border-r border-b border-slate-200/80 dark:border-slate-800/80"
            >
              {cell && (
                <div
                  title={`Ván #${cell.handIndex + 1}: ${
                    cell.outcome === 'B' ? 'Nhà Cái' : cell.outcome === 'P' ? 'Nhà Con' : 'Hòa'
                  }`}
                  className={`flex items-center justify-center rounded-full font-mono text-[11px] font-bold text-white ${
                    cell.outcome === 'B'
                      ? 'bg-rose-600'
                      : cell.outcome === 'P'
                      ? 'bg-blue-600'
                      : 'bg-emerald-600'
                  }`}
                  style={{ width: cellSize - 6, height: cellSize - 6 }}
                >
                  {cell.outcome}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

interface DerivedRoadProps {
  outcomes: Outcome[];
  offset: 1 | 2 | 3;
  title: string;
  subtitle: string;
}

export function DerivedRoadView({ outcomes, offset, title, subtitle }: DerivedRoadProps) {
  const columns = buildLogicalColumns(outcomes);
  const seq = buildDerivedSequence(columns, offset);
  const { cells, maxCol } = buildDerivedGrid(seq);
  const colCount = Math.max(16, maxCol + 2);
  const cellSize = 18;

  const map = new Map<string, DerivedColor>();
  for (const c of cells) {
    map.set(`${c.row}:${c.col}`, c.color);
  }

  return (
    <div className="space-y-2">
      <div className="flex items-baseline justify-between gap-2">
        <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">{title}</h4>
        <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
          {subtitle} · {seq.length} nút
        </span>
      </div>
      <div className="roadmap-scroll overflow-x-auto pb-1">
        <div
          className="inline-grid border-t border-l border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E131B]"
          style={{
            gridTemplateColumns: `repeat(${colCount}, ${cellSize}px)`,
            gridTemplateRows: `repeat(${ROWS}, ${cellSize}px)`,
          }}
        >
          {Array.from({ length: ROWS * colCount }).map((_, idx) => {
            const row = Math.floor(idx / colCount);
            const col = idx % colCount;
            const color = map.get(`${row}:${col}`);
            return (
              <div
                key={`${row}-${col}`}
                className="flex items-center justify-center border-r border-b border-slate-200/70 dark:border-slate-800/70"
              >
                {color && offset === 1 && (
                  <span
                    className={`h-3 w-3 rounded-full border-2 ${
                      color === 'R' ? 'border-rose-500' : 'border-blue-500'
                    }`}
                  />
                )}
                {color && offset === 2 && (
                  <span
                    className={`h-2.5 w-2.5 rounded-full ${
                      color === 'R' ? 'bg-rose-500' : 'bg-blue-500'
                    }`}
                  />
                )}
                {color && offset === 3 && (
                  <span
                    className={`h-[2.5px] w-3 -rotate-45 rounded-full ${
                      color === 'R' ? 'bg-rose-500' : 'bg-blue-500'
                    }`}
                  />
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
