export default function ConnectionBanner({
  connectionState,
  notice,
  sttError,
  micError,
  meetingError,
}) {
  const banners = [];

  if (connectionState === 'reconnecting') {
    banners.push({
      key: 'reconnecting',
      style: 'bg-amber-50 border-amber-300 text-amber-900',
      text: 'WebSocket connection lost. Reconnecting...',
    });
  } else if (connectionState === 'disconnected') {
    banners.push({
      key: 'disconnected',
      style: 'bg-red-50 border-red-300 text-red-900',
      text: 'WebSocket disconnected. Waiting to reconnect...',
    });
  }

  if (micError) {
    banners.push({
      key: 'mic-error',
      style: 'bg-red-50 border-red-300 text-red-900',
      text: micError,
    });
  }

  if (notice) {
    banners.push({
      key: 'notice',
      style: 'bg-amber-50 border-amber-300 text-amber-900',
      text: notice,
    });
  }

  if (sttError) {
    const text =
      sttError.recoverable === false
        ? 'Live transcription stopped. You can still end the meeting; everything captured so far is saved.'
        : sttError.message || 'Speech-to-text connection error.';
    banners.push({
      key: 'stt-error',
      style:
        sttError.recoverable === false
          ? 'bg-red-50 border-red-300 text-red-900'
          : 'bg-amber-50 border-amber-300 text-amber-900',
      text,
    });
  }

  if (meetingError) {
    banners.push({
      key: 'meeting-error',
      style: 'bg-red-50 border-red-300 text-red-900',
      text: meetingError,
    });
  }

  if (banners.length === 0) return null;

  return (
    <div className="space-y-2">
      {banners.map((b) => (
        <div key={b.key} className={`rounded-lg border px-4 py-2.5 text-sm font-medium ${b.style}`}>
          {b.text}
        </div>
      ))}
    </div>
  );
}
