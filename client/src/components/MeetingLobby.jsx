import { Link } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, Mic, Play } from 'lucide-react';
import Navbar from './Navbar.jsx';
import Avatar from './Avatar.jsx';
import ConnectionBanner from './ConnectionBanner.jsx';

export default function MeetingLobby({
  meeting,
  user,
  isOrganizer,
  connectionState,
  micChecked,
  checkingMic,
  starting,
  micError,
  meetingError,
  onCheckMic,
  onStartMeeting,
}) {
  return (
    <div className="min-h-screen bg-slate-50">
      <Navbar />

      <main className="mx-auto max-w-5xl p-4 sm:p-6 space-y-5">
        <Link
          to="/"
          className="inline-flex min-h-[36px] items-center gap-1.5 text-sm font-medium text-blue-600 hover:underline rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Back to meetings
        </Link>

        <ConnectionBanner
          connectionState={connectionState}
          micError={micError}
          meetingError={meetingError}
        />

        <div className="grid gap-5 lg:grid-cols-2 lg:items-stretch">
          {/* Dark preview card */}
          <section className="flex flex-col items-center justify-center rounded-lg border border-neutral-800 bg-neutral-900 p-6 text-center text-white min-h-[280px]">
            <Avatar name={user.name} size="lg" />
            <p className="mt-3 text-base font-semibold">{user.name}</p>
            <p className="text-xs capitalize text-neutral-400">
              {isOrganizer ? 'Organizer' : user.role === 'admin' ? 'Admin' : 'Participant'}
            </p>

            {isOrganizer && (
              <div className="mt-5 space-y-2.5">
                <button
                  type="button"
                  disabled={checkingMic || starting}
                  onClick={onCheckMic}
                  className="inline-flex min-h-[40px] sm:min-h-[36px] items-center justify-center gap-2 rounded-lg border border-neutral-700 bg-neutral-800 px-3.5 py-1.5 text-sm font-medium text-white transition-colors duration-150 hover:bg-neutral-700 disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
                >
                  <Mic className="h-4 w-4" aria-hidden="true" />
                  {checkingMic ? 'Checking...' : 'Check microphone'}
                </button>

                {micChecked && !micError && (
                  <p className="flex items-center justify-center gap-1.5 text-sm font-medium text-emerald-400">
                    <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                    Microphone ready
                  </p>
                )}

                {micError && (
                  <p className="text-xs font-medium text-red-400 max-w-xs">{micError}</p>
                )}
              </div>
            )}
          </section>

          {/* Meeting details */}
          <section className="flex flex-col justify-between rounded-lg border border-slate-200 bg-white p-5 space-y-5">
            <div className="space-y-4">
              <div>
                <span className="inline-block rounded-full border border-slate-200 bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700">
                  Scheduled
                </span>
                <h1 className="mt-2 text-2xl font-semibold text-slate-900">{meeting.title}</h1>
                <p className="mt-1 text-xs text-slate-500 tabular-nums">
                  {new Date(meeting.scheduledAt).toLocaleString([], {
                    dateStyle: 'medium',
                    timeStyle: 'short',
                  })}
                </p>
              </div>

              {meeting.agenda && (
                <div>
                  <h2 className="text-xs font-medium text-slate-500">Agenda</h2>
                  <p className="mt-1 text-sm text-slate-700">{meeting.agenda}</p>
                </div>
              )}

              <div>
                <h2 className="text-xs font-medium text-slate-500 tabular-nums">
                  Invited ({1 + (meeting.participants?.length || 0)})
                </h2>
                <div className="mt-2 flex flex-wrap gap-2">
                  {meeting.organizer && (
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-blue-200 bg-blue-50 py-1 pl-1.5 pr-2.5 text-xs font-medium text-blue-700">
                      <Avatar name={meeting.organizer.name} size="xs" />
                      {meeting.organizer.name} (Organizer)
                    </span>
                  )}
                  {(meeting.participants || []).map((p) => (
                    <span
                      key={p._id}
                      className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 py-1 pl-1.5 pr-2.5 text-xs font-medium text-slate-700"
                    >
                      <Avatar name={p.name} size="xs" />
                      {p.name}
                    </span>
                  ))}
                </div>
              </div>
            </div>

            <div className="pt-3 border-t border-slate-100">
              {isOrganizer ? (
                <button
                  type="button"
                  disabled={starting}
                  onClick={onStartMeeting}
                  className="btn-primary w-full"
                >
                  <Play className="h-4 w-4" aria-hidden="true" />
                  {starting ? 'Starting...' : 'Start meeting'}
                </button>
              ) : (
                <div className="rounded-lg bg-slate-100 px-4 py-2.5 text-center text-sm text-slate-600">
                  Waiting for the organizer to start the meeting.
                </div>
              )}
            </div>
          </section>
        </div>
      </main>
    </div>
  );
}
