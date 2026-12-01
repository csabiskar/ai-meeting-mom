import { useEffect, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import { API_BASE } from '../api/client.js';

/**
 * Manages the Socket.IO connection for a meeting room.
 * Re-emits `meeting:join` on every `connect` so reconnects automatically rejoin and re-sync state.
 */
export function useSocket({ token, meetingId, handlers }) {
  const [connectionState, setConnectionState] = useState('connecting');
  const socketRef = useRef(null);
  const handlersRef = useRef(handlers);
  handlersRef.current = handlers;

  useEffect(() => {
    if (!token || !meetingId) return;

    setConnectionState('connecting');
    const socket = io(API_BASE, {
      auth: { token },
      reconnection: true,
    });
    socketRef.current = socket;

    socket.on('connect', () => {
      setConnectionState('connected');
      socket.emit('meeting:join', { meetingId });
    });

    socket.on('disconnect', () => {
      setConnectionState('disconnected');
    });

    socket.io.on('reconnect_attempt', () => {
      setConnectionState('reconnecting');
    });

    socket.on('connect_error', (err) => {
      if (/unauthorized/i.test(err?.message || '')) {
        window.dispatchEvent(new Event('auth:unauthorized'));
        return;
      }
      setConnectionState('disconnected');
    });

    const events = [
      'meeting:state',
      'meeting:status',
      'transcript:partial',
      'transcript:final',
      'meeting:speakers-updated',
      'meeting:notice',
      'stt:error',
      'meeting:error',
      'mom:finalized',
    ];

    events.forEach((event) => {
      socket.on(event, (payload) => {
        handlersRef.current?.[event]?.(payload);
      });
    });

    return () => {
      socket.emit('meeting:leave', { meetingId });
      socket.disconnect();
      socketRef.current = null;
    };
  }, [token, meetingId]);

  function emit(event, payload) {
    socketRef.current?.emit(event, payload);
  }

  function emitVolatile(event, payload) {
    socketRef.current?.volatile.emit(event, payload);
  }

  return { connectionState, emit, emitVolatile };
}
