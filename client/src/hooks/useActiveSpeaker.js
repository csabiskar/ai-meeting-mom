import { useCallback, useEffect, useRef, useState } from 'react';

const ACTIVE_SPEAKER_WINDOW_MS = 2500;

/**
 * Tracks the speaker label that spoke within the last 2.5 seconds so the stage
 * tile highlights without flickering on brief pauses between words.
 */
export function useActiveSpeaker() {
  const [activeSpeaker, setActiveSpeaker] = useState(null);
  const timerRef = useRef(null);

  const notifySpeech = useCallback((speakerLabel) => {
    if (!speakerLabel || speakerLabel === 'PENDING') return;
    setActiveSpeaker(speakerLabel);

    if (timerRef.current) {
      clearTimeout(timerRef.current);
    }
    timerRef.current = setTimeout(() => {
      setActiveSpeaker(null);
      timerRef.current = null;
    }, ACTIVE_SPEAKER_WINDOW_MS);
  }, []);

  useEffect(() => {
    return () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
      }
    };
  }, []);

  return { activeSpeaker, notifySpeech };
}
