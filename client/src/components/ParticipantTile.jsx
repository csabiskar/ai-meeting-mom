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
      className={`flex min-h-[148px] flex-col items-center justify-center rounded-lg border bg-neutral-900 p-4 transition-[box-shadow,border-color] duration-200 motion-reduce:transition-none ${
        isActive ? 'border-blue-600 ring-2 ring-blue-600' : 'border-neutral-800'
      }`}
    >
      <Avatar name={name} size="lg" neutral={neutral} />

      <div className="mt-3 flex max-w-full flex-wrap items-center justify-center gap-1.5 text-center">
        <span
          className={`max-w-[180px] truncate text-sm font-medium ${
            neutral ? 'italic text-neutral-300' : 'text-neutral-100'
          }`}
          title={name}
        >
          {name}
        </span>
        {isYou && (
          <span className="rounded-full bg-blue-600/20 px-2 py-0.5 text-[11px] font-medium text-blue-300">
            You
          </span>
        )}
        {isOrganizer && (
          <span className="rounded-full bg-neutral-800 px-2 py-0.5 text-[11px] font-medium text-neutral-300">
            Organizer
          </span>
        )}
      </div>
    </div>
  );
}
