import { useEffect, useState } from 'react';

export function formatDuration(ms) {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  const mm = String(minutes).padStart(2, '0');
  const ss = String(seconds).padStart(2, '0');
  return hours > 0 ? `${hours}:${mm}:${ss}` : `${mm}:${ss}`;
}

export function useElapsedTime(startedAt, isLive) {
  const [elapsed, setElapsed] = useState('00:00');

  useEffect(() => {
    if (!isLive || !startedAt) {
      setElapsed('00:00');
      return;
    }

    const startMs = new Date(startedAt).getTime();
    if (Number.isNaN(startMs)) return;

    function tick() {
      setElapsed(formatDuration(Date.now() - startMs));
    }

    tick();
    const interval = setInterval(tick, 1000);
    return () => clearInterval(interval);
  }, [startedAt, isLive]);

  return elapsed;
}
