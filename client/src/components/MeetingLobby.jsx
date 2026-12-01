import { Link } from 'react-router-dom';
import { ArrowLeft, Calendar, CheckCircle2, Mic, Play } from 'lucide-react';
import Navbar from './Navbar.jsx';
import Avatar from './Avatar.jsx';
import ConnectionBanner from './ConnectionBanner.jsx';

export default function MeetingLobby({
  meeting,
  user,
  isOrganizer,
  connectionState,
  micChecked,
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
          className="inline-flex min-h-[40px] items-center gap-1.5 text-sm font-medium text-blue-600 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 rounded-lg"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Back to meetings
        </Link>

        <ConnectionBanner
          connectionState={connectionState}
          micError={micError}
          meetingError={meetingError}
        />

        <div className="grid gap-6 lg:grid-cols-2 lg:items-stretch">
          {/* Dark preview card */}
          <section className="flex flex-col items-center justify-center rounded-2xl bg-slate-900 p-8 text-center text-white shadow-sm min-h-[300px]">
            <Avatar name={user.name} size="xl" />
            <p className="mt-4 text-lg font-semibold">{user.name}</p>
            <p className="text-xs capitalize text-slate-400">{isOrganizer ? 'Organizer' : 'Participant'}</p>

            {isOrganizer && (
              <div className="mt-6 space-y-3">
                <button
                  type="button"
                  onClick={onCheckMic}
                  className="min-h-[42px] inline-flex items-center gap-2 rounded-full border border-slate-700 bg-slate-800 px-4 py-2 text-sm font-medium text-white hover:bg-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                >
                  <Mic className="h-4 w-4" aria-hidden="true" />
                  Check microphone
                </button>

                {micChecked && !micError && (
                  <p className="flex items-center justify-center gap-1.5 text-sm font-medium text-emerald-400">
                    <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                    Microphone ready
                  </p>
                )}

                {micError && (
                  <p className="text-sm font-medium text-red-400 max-w-xs">{micError}</p>
                )}
              </div>
            )}
          </section>

          {/* Meeting details & ready state */}
          <section className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-6 sm:p-8 shadow-sm space-y-6">
            <div className="space-y-4">
              <div>
                <span className="inline-block rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700">
                  Scheduled
                </span>
                <h1 className="mt-2 text-2xl font-bold text-slate-900">{meeting.title}</h1>
              </div>

              <div className="inline-flex items-center gap-2 rounded-full bg-slate-100 px-3 py-1 text-xs font-medium text-slate-700">
                <Calendar className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
                <span>{new Date(meeting.scheduledAt).toLocaleString()}</span>
              </div>

              {meeting.agenda && (
                <div>
                  <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Agenda
                  </h2>
                  <p className="mt-1 text-sm text-slate-700">{meeting.agenda}</p>
                </div>
              )}

              <div>
                <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Invited ({1 + (meeting.participants?.length || 0)})
                </h2>
                <div className="mt-2 flex flex-wrap gap-2">
                  {meeting.organizer && (
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-blue-200 bg-blue-50 py-1 pl-1.5 pr-3 text-xs font-medium text-blue-800">
                      <Avatar name={meeting.organizer.name} size="xs" />
                      {meeting.organizer.name} (Organizer)
                    </span>
                  )}
                  {(meeting.participants || []).map((p) => (
                    <span
                      key={p._id}
                      className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 py-1 pl-1.5 pr-3 text-xs font-medium text-slate-700"
                    >
                      <Avatar name={p.name} size="xs" />
                      {p.name}
                    </span>
                  ))}
                </div>
              </div>
            </div>

            <div className="pt-2 border-t border-slate-100">
              {isOrganizer ? (
                <button
                  type="button"
                  onClick={onStartMeeting}
                  className="min-h-[44px] w-full inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2"
                >
                  <Play className="h-4 w-4" aria-hidden="true" />
                  Start meeting
                </button>
              ) : (
                <div className="flex items-center justify-center gap-2 rounded-xl bg-slate-100 px-4 py-3 text-sm font-medium text-slate-700">
                  <span className="h-2 w-2 rounded-full bg-blue-600 animate-pulse motion-reduce:animate-none" />
                  <span>Waiting for the organizer to start...</span>
                </div>
              )}
            </div>
          </section>
        </div>
      </main>
    </div>
  );
}
