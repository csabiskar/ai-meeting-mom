import { AudioLines } from 'lucide-react';
import Avatar from './Avatar.jsx';

export default function ParticipantTile({
  name,
  isOrganizer = false,
  isYou = false,
  isActive = false,
  neutral = false,
}) {
  return (
    <div
      className={`relative flex min-h-[170px] flex-col items-center justify-center rounded-2xl border bg-slate-900 p-5 transition-all motion-reduce:transition-none ${
        isActive
          ? 'border-blue-500 ring-2 ring-blue-500 shadow-lg shadow-blue-500/20'
          : 'border-slate-800'
      }`}
    >
      {isActive && (
        <span
          aria-label="Currently speaking"
          className="absolute top-3 right-3 inline-flex h-7 w-7 items-center justify-center rounded-full bg-blue-600/20 text-blue-400 animate-pulse motion-reduce:animate-none"
        >
          <AudioLines className="h-4 w-4" aria-hidden="true" />
        </span>
      )}

      <Avatar name={name} size="xl" neutral={neutral} />

      <div className="mt-4 flex flex-wrap items-center justify-center gap-1.5 text-center">
        <span className="text-sm font-semibold text-slate-100">{name}</span>
        {isYou && (
          <span className="rounded-full bg-blue-600/20 px-2 py-0.5 text-[11px] font-medium text-blue-300">
            You
          </span>
        )}
        {isOrganizer && (
          <span className="rounded-full bg-slate-800 px-2 py-0.5 text-[11px] font-medium text-slate-300">
            Organizer
          </span>
        )}
      </div>
    </div>
  );
}
