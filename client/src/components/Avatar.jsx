const AVATAR_COLORS = [
  'bg-blue-600 text-white',
  'bg-sky-600 text-white',
  'bg-indigo-600 text-white',
  'bg-cyan-700 text-white',
  'bg-slate-700 text-white',
  'bg-teal-600 text-white',
  'bg-violet-600 text-white',
  'bg-rose-600 text-white',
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
  xs: 'h-7 w-7 text-xs',
  sm: 'h-8 w-8 text-xs',
  md: 'h-10 w-10 text-sm',
  lg: 'h-14 w-14 text-lg',
  xl: 'h-20 w-20 text-2xl',
};

export default function Avatar({ name, size = 'md', neutral = false, className = '' }) {
  const colorClass = neutral
    ? 'bg-slate-600 text-slate-100'
    : AVATAR_COLORS[hashName(name || '?') % AVATAR_COLORS.length];

  return (
    <span
      aria-hidden="true"
      className={`inline-flex shrink-0 items-center justify-center rounded-full font-semibold select-none ${
        SIZE_CLASSES[size] || SIZE_CLASSES.md
      } ${colorClass} ${className}`}
    >
      {getInitials(name)}
    </span>
  );
}
