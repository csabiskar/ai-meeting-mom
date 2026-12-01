import { AudioLines } from 'lucide-react';

export default function LogoMark({ dark = false }) {
  return (
    <span className="inline-flex items-center gap-2.5 select-none">
      <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-blue-600 text-white shadow-sm">
        <AudioLines className="h-5 w-5" aria-hidden="true" />
      </span>
      <span
        className={`text-lg font-bold tracking-tight ${
          dark ? 'text-white' : 'text-slate-900'
        }`}
      >
        MeetMinutes
      </span>
    </span>
  );
}
