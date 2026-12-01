import { useState } from 'react';
import { Link } from 'react-router-dom';
import { MoreVertical, Trash2 } from 'lucide-react';
import Avatar from './Avatar.jsx';
import StatusBadge from './StatusBadge.jsx';

function actionLabelFor(status) {
  if (status === 'Live') return 'Join';
  if (status === 'Scheduled') return 'Open';
  return 'View minutes';
}

export default function MeetingCard({ meeting, isAdmin, onRequestDelete }) {
  const [menuOpen, setMenuOpen] = useState(false);
  const participants = meeting.participants || [];
  const visibleParticipants = participants.slice(0, 4);
  const extraCount = participants.length - visibleParticipants.length;
  const isLive = meeting.status === 'Live';

  const dateText = new Date(meeting.scheduledAt).toLocaleString([], {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
  const organizerName = meeting.organizer?.name || 'Unknown';
  const metaLine = `${dateText} · ${organizerName}`;

  return (
    <article
      className={`relative flex flex-col justify-between rounded-lg border p-4 transition-colors duration-150 ${
        isLive ? 'border-blue-600/40 bg-blue-50/50' : 'border-slate-200 bg-white'
      }`}
    >
      <div className="space-y-2">
        <div className="flex items-start justify-between gap-3">
          <h3
            className="min-w-0 flex-1 truncate text-base font-semibold text-slate-900"
            title={meeting.title}
          >
            {meeting.title}
          </h3>

          <div className="flex shrink-0 items-center gap-1">
            <StatusBadge status={meeting.status} />

            {isAdmin && (
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setMenuOpen((prev) => !prev)}
                  aria-label="Meeting actions"
                  title="Meeting actions"
                  aria-expanded={menuOpen}
                  className="inline-flex h-10 w-10 sm:h-8 sm:w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
                >
                  <MoreVertical className="h-4 w-4" aria-hidden="true" />
                </button>

                {menuOpen && (
                  <div className="absolute right-0 mt-1 w-36 rounded-lg border border-slate-200 bg-white p-1 shadow-md z-20">
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        onRequestDelete(meeting);
                      }}
                      className="flex min-h-[40px] sm:min-h-[36px] w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-sm font-medium text-red-600 hover:bg-red-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-600"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                      Delete
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        <p className="truncate text-xs text-slate-500 tabular-nums" title={metaLine}>
          {metaLine}
        </p>
      </div>

      <div className="mt-4 flex items-center justify-between gap-3 pt-3 border-t border-slate-100">
        <div className="flex items-center -space-x-1.5">
          {visibleParticipants.map((p) => (
            <Avatar key={p._id} name={p.name} size="xs" className="ring-2 ring-white" />
          ))}
          {extraCount > 0 && (
            <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-slate-200 text-[11px] font-medium text-slate-700 ring-2 ring-white tabular-nums">
              +{extraCount}
            </span>
          )}
          {participants.length === 0 && (
            <span className="text-xs text-slate-500">No participants</span>
          )}
        </div>

        <Link
          to={`/meetings/${meeting._id}`}
          className={isLive ? 'btn-primary' : 'btn-secondary'}
        >
          {actionLabelFor(meeting.status)}
        </Link>
      </div>
    </article>
  );
}
