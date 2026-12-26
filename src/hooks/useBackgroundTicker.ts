import { useEffect, useRef } from 'react';

/**
 * Fires a reliable periodic callback using a Web Worker timer so live screen
 * monitoring and Picture-in-Picture updates keep running smoothly even when the
 * browser tab is in the background behind a game window.
 * Automatically falls back to window.setInterval if Workers are unavailable.
 */
export function useBackgroundTicker(
  enabled: boolean,
  intervalMs: number,
  callback: () => void
) {
  const cbRef = useRef(callback);
  cbRef.current = callback;

  useEffect(() => {
    if (!enabled || intervalMs <= 0) return;

    let worker: Worker | null = null;
    let blobUrl: string | null = null;
    let fallbackTimer: number | null = null;

    try {
      const source = `
        let timer = null;
        self.onmessage = (e) => {
          const msg = e.data;
          if (msg && msg.cmd === 'start') {
            if (timer !== null) clearInterval(timer);
            timer = setInterval(() => self.postMessage('tick'), msg.ms);
          } else if (msg && msg.cmd === 'stop') {
            if (timer !== null) clearInterval(timer);
            timer = null;
          }
        };
      `;
      blobUrl = URL.createObjectURL(new Blob([source], { type: 'application/javascript' }));
      worker = new Worker(blobUrl);
      worker.onmessage = () => cbRef.current();
      worker.postMessage({ cmd: 'start', ms: intervalMs });
    } catch {
      fallbackTimer = window.setInterval(() => cbRef.current(), intervalMs);
    }

    return () => {
      if (worker) {
        try {
          worker.postMessage({ cmd: 'stop' });
          worker.terminate();
        } catch {
          // ignore
        }
      }
      if (blobUrl) {
        URL.revokeObjectURL(blobUrl);
      }
      if (fallbackTimer !== null) {
        window.clearInterval(fallbackTimer);
      }
    };
  }, [enabled, intervalMs]);
}
