import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { api } from '../api/client.js';
import Navbar from '../components/Navbar.jsx';
import Avatar from '../components/Avatar.jsx';

export default function ScheduleMeetingPage() {
  const navigate = useNavigate();

  const [participants, setParticipants] = useState([]);
  const [loadingUsers, setLoadingUsers] = useState(true);

  const [title, setTitle] = useState('');
  const [scheduledAt, setScheduledAt] = useState('');
  const [agenda, setAgenda] = useState('');
  const [selectedIds, setSelectedIds] = useState([]);

  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    let cancelled = false;
    api
      .getUsers()
      .then((res) => {
        if (!cancelled) setParticipants(res.users || []);
      })
      .catch((err) => {
        if (!cancelled) setError(err.message);
      })
      .finally(() => {
        if (!cancelled) setLoadingUsers(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  function toggleParticipant(id) {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');

    const trimmedTitle = title.trim();
    if (trimmedTitle.length < 2 || trimmedTitle.length > 150) {
      setError('Title must be between 2 and 150 characters.');
      return;
    }

    const parsedDate = new Date(scheduledAt);
    if (!scheduledAt || Number.isNaN(parsedDate.getTime())) {
      setError('Please select a valid date and time.');
      return;
    }

    if (agenda.trim().length > 2000) {
      setError('Agenda must be 2000 characters or fewer.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await api.createMeeting({
        title: trimmedTitle,
        scheduledAt: parsedDate.toISOString(),
        agenda: agenda.trim(),
        participants: selectedIds,
      });
      navigate(`/meetings/${res.meeting._id}`, { replace: true });
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-slate-50">
      <Navbar />

      <main className="mx-auto max-w-2xl p-4 sm:p-6 space-y-5">
        <div>
          <Link
            to="/"
            className="inline-flex min-h-[40px] items-center gap-1.5 text-sm font-medium text-blue-600 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 rounded-lg"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Back to meetings
          </Link>
          <h1 className="mt-1 text-2xl font-bold text-slate-900">New meeting</h1>
        </div>

        {error && (
          <div
            role="alert"
            className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
          >
            {error}
          </div>
        )}

        <form
          onSubmit={handleSubmit}
          className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm space-y-5"
        >
          <div>
            <label htmlFor="meeting-title" className="block text-sm font-medium text-slate-700">
              Title
            </label>
            <input
              id="meeting-title"
              type="text"
              required
              minLength={2}
              maxLength={150}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Weekly HR Sync"
              className="mt-1 min-h-[42px] w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
            />
          </div>

          <div>
            <label htmlFor="meeting-date" className="block text-sm font-medium text-slate-700">
              Date &amp; Time
            </label>
            <input
              id="meeting-date"
              type="datetime-local"
              required
              value={scheduledAt}
              onChange={(e) => setScheduledAt(e.target.value)}
              className="mt-1 min-h-[42px] w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
            />
          </div>

          <div>
            <label htmlFor="meeting-agenda" className="block text-sm font-medium text-slate-700">
              Agenda (optional)
            </label>
            <textarea
              id="meeting-agenda"
              rows={3}
              maxLength={2000}
              value={agenda}
              onChange={(e) => setAgenda(e.target.value)}
              placeholder="Topics to discuss..."
              className="mt-1 w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
            />
          </div>

          <fieldset>
            <legend className="text-sm font-medium text-slate-700">Invite Participants</legend>
            {loadingUsers ? (
              <p className="mt-2 text-xs text-slate-500">Loading participants...</p>
            ) : participants.length === 0 ? (
              <p className="mt-2 text-xs text-slate-500">
                No participants available. Ask an Admin to create participant accounts.
              </p>
            ) : (
              <div className="mt-2 flex flex-wrap gap-2.5">
                {participants.map((p) => {
                  const checked = selectedIds.includes(p._id);
                  return (
                    <label
                      key={p._id}
                      className={`min-h-[42px] inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-sm cursor-pointer transition-colors ${
                        checked
                          ? 'border-blue-300 bg-blue-50 text-blue-900'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleParticipant(p._id)}
                        className="rounded text-blue-600 focus:ring-blue-500"
                      />
                      <Avatar name={p.name} size="xs" />
                      <span>{p.name}</span>
                    </label>
                  );
                })}
              </div>
            )}
          </fieldset>

          <div className="pt-2 flex flex-wrap items-center gap-3">
            <button
              type="submit"
              disabled={submitting}
              className="min-h-[42px] rounded-xl bg-blue-600 px-5 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2"
            >
              {submitting ? 'Scheduling...' : 'Create meeting'}
            </button>
            <Link
              to="/"
              className="min-h-[42px] inline-flex items-center rounded-xl border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100"
            >
              Cancel
            </Link>
          </div>
        </form>
      </main>
    </div>
  );
}
