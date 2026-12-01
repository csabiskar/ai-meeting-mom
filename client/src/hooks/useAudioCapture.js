import { useCallback, useEffect, useRef, useState } from 'react';

function mapMicError(err) {
  if (err?.name === 'NotAllowedError' || err?.name === 'PermissionDeniedError') {
    return 'Microphone permission was denied. Allow it in the browser address bar and try again.';
  }
  if (err?.name === 'NotFoundError') {
    return 'No microphone found.';
  }
  return 'Unable to access microphone. Please check your device and browser settings.';
}

export function useAudioCapture({ onChunk }) {
  const [isCapturing, setIsCapturing] = useState(false);
  const [micError, setMicError] = useState('');

  const onChunkRef = useRef(onChunk);
  onChunkRef.current = onChunk;

  const streamRef = useRef(null);
  const audioCtxRef = useRef(null);
  const sourceRef = useRef(null);
  const workletRef = useRef(null);

  const stop = useCallback(() => {
    if (workletRef.current) {
      workletRef.current.port.onmessage = null;
      workletRef.current.disconnect();
      workletRef.current = null;
    }
    if (sourceRef.current) {
      sourceRef.current.disconnect();
      sourceRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    setIsCapturing(false);
  }, []);

  const start = useCallback(async () => {
    setMicError('');
    if (streamRef.current) return true;

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
        },
      });
      streamRef.current = stream;

      const audioCtx = new AudioContext();
      audioCtxRef.current = audioCtx;
      if (audioCtx.state === 'suspended') {
        await audioCtx.resume();
      }

      await audioCtx.audioWorklet.addModule('/audio-processor.js');

      const source = audioCtx.createMediaStreamSource(stream);
      const worklet = new AudioWorkletNode(audioCtx, 'pcm-audio-processor');
      sourceRef.current = source;
      workletRef.current = worklet;

      worklet.port.onmessage = (event) => {
        onChunkRef.current?.(event.data);
      };

      // Connect source -> worklet only (never to audioCtx.destination so mic doesn't echo).
      source.connect(worklet);
      setIsCapturing(true);
      return true;
    } catch (err) {
      stop();
      setMicError(mapMicError(err));
      return false;
    }
  }, [stop]);

  useEffect(() => {
    return () => {
      stop();
    };
  }, [stop]);

  return { isCapturing, micError, clearMicError: () => setMicError(''), start, stop };
}
