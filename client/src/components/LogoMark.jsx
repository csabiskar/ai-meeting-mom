export default function LogoMark({ dark = false }) {
  return (
    <span className="inline-flex items-center gap-2 select-none">
      <span className="h-2.5 w-2.5 rounded-full bg-blue-600" aria-hidden="true" />
      <span
        className={`text-lg font-semibold tracking-tight ${
          dark ? 'text-white' : 'text-slate-900'
        }`}
      >
        MeetMinutes
      </span>
    </span>
  );
}
