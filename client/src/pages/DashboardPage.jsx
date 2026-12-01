import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CalendarDays, Plus, Radio, RefreshCw } from 'lucide-react';
import { api } from '../api/client.js';
import { useAuth } from '../hooks/useAuth.jsx';
import Navbar from '../components/Navbar.jsx';
import MeetingCard from '../components/MeetingCard.jsx';
import ConfirmDialog from '../components/ConfirmDialog.jsx';

export default function DashboardPage() {
  const { user } = useAuth();
  const [meetings, setMeetings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [meetingToDelete, setMeetingToDelete] = useState(null);

  const loadMeetings = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await api.getMeetings();
      setMeetings(res.meetings || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadMeetings();
  }, [loadMeetings]);

  async function confirmDelete() {
    if (!meetingToDelete) return;
    const target = meetingToDelete;
    setMeetingToDelete(null);
    setError('');
    try {
      await api.deleteMeeting(target._id);
      setMeetings((prev) => prev.filter((m) => m._id !== target._id));
    } catch (err) {
      setError(err.message);
    }
  }

  const liveMeetings = meetings.filter((m) => m.status === 'Live');
  const upcomingMeetings = meetings.filter((m) => m.status === 'Scheduled');
  const pastMeetings = meetings.filter((m) =>
    ['Generating MoM', 'Completed', 'Failed'].includes(m.status)
  );

  return (
    <div className="min-h-screen bg-slate-50">
      <Navbar />

      <main className="mx-auto max-w-6xl p-4 sm:p-6 space-y-8">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-slate-900">Welcome back, {user.name}</h1>
            <p className="mt-1 text-sm text-slate-600">
              {user.role === 'admin'
                ? 'Manage workspace meetings and user accounts.'
                : user.role === 'organizer'
                ? 'Schedule meetings, host live transcripts, and finalize minutes.'
                : 'Join your scheduled meetings and review finalized minutes.'}
            </p>
          </div>

          {user.role === 'organizer' && (
            <Link
              to="/schedule"
              className="min-h-[42px] inline-flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-medium text-white shadow-sm hover:bg-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              New meeting
            </Link>
          )}
        </div>

        {error && (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
          >
            <span>{error}</span>
            <button
              type="button"
              onClick={loadMeetings}
              className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl bg-white border border-red-200 px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-100"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              Retry
            </button>
          </div>
        )}

        {loading ? (
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {[1, 2, 3].map((n) => (
              <div
                key={n}
                className="h-44 rounded-2xl border border-slate-200 bg-white p-5 animate-pulse motion-reduce:animate-none"
              >
                <div className="h-4 w-20 rounded bg-slate-200" />
                <div className="mt-4 h-5 w-3/4 rounded bg-slate-200" />
                <div className="mt-2 h-3 w-1/2 rounded bg-slate-100" />
              </div>
            ))}
          </div>
        ) : meetings.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center space-y-3 shadow-sm">
            <CalendarDays className="mx-auto h-10 w-10 text-slate-400" aria-hidden="true" />
            <p className="text-base font-semibold text-slate-900">No meetings yet</p>
            <p className="text-sm text-slate-600">
              {user.role === 'organizer'
                ? 'Schedule a meeting to start capturing live speaker-diarized transcripts.'
                : 'Meetings you are invited to will appear here.'}
            </p>
          </div>
        ) : (
          <div className="space-y-8">
            {liveMeetings.length > 0 && (
              <section className="space-y-3">
                <h2 className="flex items-center gap-2 text-sm font-semibold uppercase tracking-wide text-slate-600">
                  <Radio className="h-4 w-4 text-red-500" aria-hidden="true" />
                  Live now
                </h2>
                <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
                  {liveMeetings.map((m) => (
                    <MeetingCard
                      key={m._id}
                      meeting={m}
                      isAdmin={user.role === 'admin'}
                      onRequestDelete={setMeetingToDelete}
                    />
                  ))}
                </div>
              </section>
            )}

            <section className="space-y-3">
              <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-600">
                Upcoming
              </h2>
              {upcomingMeetings.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-slate-300 bg-white/70 p-6 text-center text-sm text-slate-500">
                  No upcoming meetings scheduled.
                </div>
              ) : (
                <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
                  {upcomingMeetings.map((m) => (
                    <MeetingCard
                      key={m._id}
                      meeting={m}
                      isAdmin={user.role === 'admin'}
                      onRequestDelete={setMeetingToDelete}
                    />
                  ))}
                </div>
              )}
            </section>

            <section className="space-y-3">
              <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-600">Past</h2>
              {pastMeetings.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-slate-300 bg-white/70 p-6 text-center text-sm text-slate-500">
                  Completed meetings and minutes will appear here.
                </div>
              ) : (
                <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
                  {pastMeetings.map((m) => (
                    <MeetingCard
                      key={m._id}
                      meeting={m}
                      isAdmin={user.role === 'admin'}
                      onRequestDelete={setMeetingToDelete}
                    />
                  ))}
                </div>
              )}
            </section>
          </div>
        )}
      </main>

      <ConfirmDialog
        open={Boolean(meetingToDelete)}
        title="Delete meeting?"
        message={`This permanently deletes "${meetingToDelete?.title || ''}", its transcript, and its minutes.`}
        confirmLabel="Delete meeting"
        onConfirm={confirmDelete}
        onCancel={() => setMeetingToDelete(null)}
      />
    </div>
  );
}
