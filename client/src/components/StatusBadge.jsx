const STATUS_STYLES = {
  Scheduled: 'bg-slate-100 text-slate-700 border-slate-200',
  Live: 'bg-red-50 text-red-700 border-red-200',
  'Generating MoM': 'bg-blue-50 text-blue-700 border-blue-200',
  Completed: 'bg-slate-100 text-slate-700 border-slate-300',
  Failed: 'bg-red-50 text-red-700 border-red-200',
  Deleted: 'bg-slate-200 text-slate-600 border-slate-300',
};

export default function StatusBadge({ status, dark = false }) {
  const style =
    dark && status === 'Live'
      ? 'bg-red-500/20 text-red-200 border-red-500/40'
      : STATUS_STYLES[status] || 'bg-slate-100 text-slate-700 border-slate-200';

  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium ${style}`}
    >
      {status === 'Live' && (
        <span
          className="h-2 w-2 rounded-full bg-red-500 animate-pulse motion-reduce:animate-none"
          aria-hidden="true"
        />
      )}
      {status}
    </span>
  );
}
