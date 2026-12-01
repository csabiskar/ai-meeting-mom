const AVATAR_COLORS = [
  'bg-blue-700 text-white',
  'bg-slate-700 text-white',
  'bg-blue-600 text-white',
  'bg-slate-600 text-white',
  'bg-emerald-700 text-white',
  'bg-amber-700 text-white',
  'bg-slate-800 text-white',
  'bg-blue-800 text-white',
];

function hashName(name) {
  let hash = 0;
  for (let i = 0; i < name.length; i += 1) {
    hash = (hash * 31 + name.charCodeAt(i)) >>> 0;
  }
  return hash;
}

function getInitials(name) {
  const parts = String(name || '?')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

const SIZE_CLASSES = {
  xs: 'h-6 w-6 text-[11px]',
  sm: 'h-8 w-8 text-xs',
  md: 'h-10 w-10 text-sm',
  lg: 'h-12 w-12 text-base',
  xl: 'h-16 w-16 text-xl',
};

export default function Avatar({ name, size = 'md', neutral = false, className = '' }) {
  const colorClass = neutral
    ? 'bg-neutral-700 text-neutral-100'
    : AVATAR_COLORS[hashName(name || '?') % AVATAR_COLORS.length];

  return (
    <span
      aria-hidden="true"
      className={`inline-flex shrink-0 items-center justify-center rounded-full font-medium select-none ${
        SIZE_CLASSES[size] || SIZE_CLASSES.md
      } ${colorClass} ${className}`}
    >
      {getInitials(name)}
    </span>
  );
}
