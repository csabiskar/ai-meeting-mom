import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Plus, RefreshCw } from 'lucide-react';
import { api } from '../api/client.js';
import { useAuth } from '../hooks/useAuth.jsx';
import Navbar from '../components/Navbar.jsx';
import MeetingCard from '../components/MeetingCard.jsx';
import ConfirmDialog from '../components/ConfirmDialog.jsx';
import { showToast } from '../components/Toast.jsx';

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
      setError(
        err.status
          ? err.message
          : "Couldn't reach the server. Check your connection and try again."
      );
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
      showToast('Meeting deleted');
    } catch (err) {
      setError(err.message || "Couldn't delete the meeting. Try again.");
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

      <main className="mx-auto max-w-6xl p-4 sm:p-6 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold text-slate-900">Meetings</h1>
            <p className="mt-0.5 text-sm text-slate-600">
              {user.role === 'admin'
                ? 'All meetings across the workspace.'
                : user.role === 'organizer'
                ? 'Meetings you schedule and run.'
                : 'Meetings you are invited to.'}
            </p>
          </div>

          {['admin', 'organizer'].includes(user.role) && (
            <Link to="/schedule" className="btn-primary">
              <Plus className="h-4 w-4" aria-hidden="true" />
              New meeting
            </Link>
          )}
        </div>

        {error && (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
          >
            <span>{error}</span>
            <button type="button" onClick={loadMeetings} className="btn-secondary">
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
                className="h-36 rounded-lg border border-slate-200 bg-white p-4 animate-pulse motion-reduce:animate-none space-y-3"
              >
                <div className="flex justify-between gap-4">
                  <div className="h-4 w-2/3 rounded bg-slate-200" />
                  <div className="h-4 w-16 rounded-full bg-slate-100" />
                </div>
                <div className="h-3 w-1/2 rounded bg-slate-100" />
                <div className="pt-4 flex justify-between items-center">
                  <div className="h-6 w-20 rounded-full bg-slate-100" />
                  <div className="h-8 w-20 rounded-lg bg-slate-200" />
                </div>
              </div>
            ))}
          </div>
        ) : meetings.length === 0 ? (
          <div className="rounded-lg border border-slate-200 bg-white p-6 text-center space-y-3">
            <p className="text-sm text-slate-600">
              {['admin', 'organizer'].includes(user.role)
                ? 'No meetings yet.'
                : 'Nothing scheduled for you yet.'}
            </p>
            {['admin', 'organizer'].includes(user.role) && (
              <Link to="/schedule" className="btn-primary">
                Schedule a meeting
              </Link>
            )}
          </div>
        ) : (
          <div className="space-y-6">
            {liveMeetings.length > 0 && (
              <section className="space-y-3">
                <h2 className="text-base font-semibold text-slate-900">
                  Live now <span className="text-xs font-normal text-slate-500 tabular-nums">({liveMeetings.length})</span>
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
              <h2 className="text-base font-semibold text-slate-900">
                Upcoming <span className="text-xs font-normal text-slate-500 tabular-nums">({upcomingMeetings.length})</span>
              </h2>
              {upcomingMeetings.length === 0 ? (
                <p className="rounded-lg border border-dashed border-slate-300 bg-white p-5 text-sm text-slate-500">
                  No upcoming meetings scheduled.
                </p>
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
              <h2 className="text-base font-semibold text-slate-900">
                Past <span className="text-xs font-normal text-slate-500 tabular-nums">({pastMeetings.length})</span>
              </h2>
              {pastMeetings.length === 0 ? (
                <p className="rounded-lg border border-dashed border-slate-300 bg-white p-5 text-sm text-slate-500">
                  No past meetings yet.
                </p>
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
        message={`This permanently removes "${meetingToDelete?.title || ''}", its transcript, and its minutes.`}
        confirmLabel="Delete meeting"
        onConfirm={confirmDelete}
        onCancel={() => setMeetingToDelete(null)}
      />
    </div>
  );
}
