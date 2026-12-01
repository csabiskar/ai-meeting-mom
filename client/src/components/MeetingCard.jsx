import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Calendar, MoreVertical, Trash2 } from 'lucide-react';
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

  return (
    <article
      className={`relative flex flex-col justify-between rounded-2xl border p-5 shadow-sm transition-shadow hover:shadow-md ${
        isLive ? 'border-blue-300 bg-blue-50/40' : 'border-slate-200 bg-white'
      }`}
    >
      <div className="space-y-3">
        <div className="flex items-start justify-between gap-2">
          <StatusBadge status={meeting.status} />

          {isAdmin && (
            <div className="relative">
              <button
                type="button"
                onClick={() => setMenuOpen((prev) => !prev)}
                aria-label="Meeting actions"
                title="Meeting actions"
                aria-expanded={menuOpen}
                className="inline-flex h-10 w-10 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
              >
                <MoreVertical className="h-4 w-4" aria-hidden="true" />
              </button>

              {menuOpen && (
                <div className="absolute right-0 mt-1 w-36 rounded-xl border border-slate-200 bg-white p-1.5 shadow-lg z-20">
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      onRequestDelete(meeting);
                    }}
                    className="flex min-h-[40px] w-full items-center gap-2 rounded-lg px-3 py-1.5 text-sm font-medium text-red-600 hover:bg-red-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500"
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                    Delete
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        <div>
          <h3 className="text-base font-semibold text-slate-900 line-clamp-2">{meeting.title}</h3>
          <p className="mt-1 text-xs text-slate-600">
            Organizer: {meeting.organizer?.name || 'Unknown'}
          </p>
        </div>

        <div className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700">
          <Calendar className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
          <span>{new Date(meeting.scheduledAt).toLocaleString()}</span>
        </div>
      </div>

      <div className="mt-5 flex items-center justify-between gap-3 pt-3 border-t border-slate-100">
        <div className="flex items-center -space-x-2">
          {visibleParticipants.map((p) => (
            <Avatar key={p._id} name={p.name} size="xs" className="ring-2 ring-white" />
          ))}
          {extraCount > 0 && (
            <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-slate-200 text-xs font-semibold text-slate-700 ring-2 ring-white">
              +{extraCount}
            </span>
          )}
          {participants.length === 0 && (
            <span className="text-xs text-slate-500">No participants</span>
          )}
        </div>

        <Link
          to={`/meetings/${meeting._id}`}
          className={`min-h-[40px] inline-flex items-center rounded-xl px-4 py-2 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
            isLive
              ? 'bg-blue-600 text-white hover:bg-blue-700'
              : 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
          }`}
        >
          {actionLabelFor(meeting.status)}
        </Link>
      </div>
    </article>
  );
}
