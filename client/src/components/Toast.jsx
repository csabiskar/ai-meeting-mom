import { useEffect, useState } from 'react';

export function showToast(message) {
  window.dispatchEvent(new CustomEvent('app:toast', { detail: message }));
}

export default function Toast() {
  const [message, setMessage] = useState('');

  useEffect(() => {
    let timer;
    function handleToast(e) {
      setMessage(e.detail || '');
      clearTimeout(timer);
      timer = setTimeout(() => setMessage(''), 3000);
    }
    window.addEventListener('app:toast', handleToast);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('app:toast', handleToast);
    };
  }, []);

  if (!message) return null;

  return (
    <div
      role="status"
      className="no-print fixed bottom-5 left-1/2 -translate-x-1/2 z-50 rounded-lg border border-slate-800 bg-slate-900 px-4 py-2 text-sm font-medium text-white shadow-md"
    >
      {message}
    </div>
  );
}
