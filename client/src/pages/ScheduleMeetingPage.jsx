import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { api } from '../api/client.js';
import { useAuth } from '../hooks/useAuth.jsx';
import Navbar from '../components/Navbar.jsx';
import Avatar from '../components/Avatar.jsx';
import { showToast } from '../components/Toast.jsx';

export default function ScheduleMeetingPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const isAdmin = user?.role === 'admin';

  const [organizers, setOrganizers] = useState([]);
  const [participants, setParticipants] = useState([]);
  const [loadingUsers, setLoadingUsers] = useState(true);

  const [title, setTitle] = useState('');
  const [scheduledAt, setScheduledAt] = useState('');
  const [organizerId, setOrganizerId] = useState('');
  const [agenda, setAgenda] = useState('');
  const [selectedIds, setSelectedIds] = useState([]);

  const [fieldErrors, setFieldErrors] = useState({});
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    let cancelled = false;
    api
      .getUsers()
      .then((res) => {
        if (cancelled) return;
        const users = res.users || [];
        if (isAdmin) {
          setOrganizers(users.filter((u) => u.role === 'organizer'));
          setParticipants(users.filter((u) => u.role === 'participant'));
        } else {
          setOrganizers([]);
          setParticipants(users);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(
            err.status
              ? err.message
              : "Couldn't load users. Check your connection and refresh."
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingUsers(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isAdmin]);

  function toggleParticipant(id) {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');

    const nextErrors = {};
    const trimmedTitle = title.trim();
    if (trimmedTitle.length < 2 || trimmedTitle.length > 150) {
      nextErrors.title = 'Title must be between 2 and 150 characters.';
    }

    const parsedDate = new Date(scheduledAt);
    if (!scheduledAt || Number.isNaN(parsedDate.getTime())) {
      nextErrors.scheduledAt = 'Select a valid date and time.';
    }

    if (isAdmin && !organizerId) {
      nextErrors.organizerId = 'Select an organizer for this meeting.';
    }

    if (agenda.trim().length > 2000) {
      nextErrors.agenda = 'Agenda must be 2000 characters or fewer.';
    }

    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors);
      return;
    }

    setFieldErrors({});
    setSubmitting(true);
    try {
      const payload = {
        title: trimmedTitle,
        scheduledAt: parsedDate.toISOString(),
        agenda: agenda.trim(),
        participants: selectedIds,
        ...(isAdmin ? { organizerId } : {}),
      };
      const res = await api.createMeeting(payload);
      if (isAdmin) {
        const orgName = res.meeting.organizer?.name || 'organizer';
        showToast(`Meeting scheduled for ${orgName}`);
        navigate('/', { replace: true });
      } else {
        navigate(`/meetings/${res.meeting._id}`, { replace: true });
      }
    } catch (err) {
      setError(err.message || "Couldn't schedule the meeting. Try again.");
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
            className="inline-flex min-h-[36px] items-center gap-1.5 text-sm font-medium text-blue-600 hover:underline rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Back to meetings
          </Link>
          <h1 className="mt-1 text-2xl font-semibold text-slate-900">Schedule a meeting</h1>
        </div>

        {error && (
          <div
            role="alert"
            className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-700"
          >
            {error}
          </div>
        )}

        <form
          onSubmit={handleSubmit}
          noValidate
          className="rounded-lg border border-slate-200 bg-white p-5 space-y-4"
        >
          <div>
            <label htmlFor="meeting-title" className="block text-sm font-medium text-slate-700">
              Title
            </label>
            <input
              id="meeting-title"
              type="text"
              value={title}
              onChange={(e) => {
                setTitle(e.target.value);
                setFieldErrors((prev) => ({ ...prev, title: '' }));
              }}
              placeholder="Weekly HR sync"
              className="input-field mt-1"
            />
            {fieldErrors.title && (
              <p className="mt-1 text-xs text-red-600">{fieldErrors.title}</p>
            )}
          </div>

          {isAdmin && (
            <div>
              <label
                htmlFor="meeting-organizer"
                className="block text-sm font-medium text-slate-700"
              >
                Organizer
              </label>
              <select
                id="meeting-organizer"
                value={organizerId}
                disabled={loadingUsers}
                onChange={(e) => {
                  setOrganizerId(e.target.value);
                  setFieldErrors((prev) => ({ ...prev, organizerId: '' }));
                }}
                className="input-field mt-1"
              >
                <option value="">
                  {loadingUsers ? 'Loading organizers...' : 'Select organizer...'}
                </option>
                {organizers.map((org) => (
                  <option key={org._id} value={org._id}>
                    {org.name} ({org.email})
                  </option>
                ))}
              </select>
              {fieldErrors.organizerId && (
                <p className="mt-1 text-xs text-red-600">{fieldErrors.organizerId}</p>
              )}
              {!loadingUsers && organizers.length === 0 && (
                <p className="mt-1 text-xs text-slate-500">
                  No organizer accounts found. Create an organizer in Users first.
                </p>
              )}
            </div>
          )}

          <div>
            <label htmlFor="meeting-date" className="block text-sm font-medium text-slate-700">
              Date and time
            </label>
            <input
              id="meeting-date"
              type="datetime-local"
              value={scheduledAt}
              onChange={(e) => {
                setScheduledAt(e.target.value);
                setFieldErrors((prev) => ({ ...prev, scheduledAt: '' }));
              }}
              className="input-field mt-1 tabular-nums"
            />
            {fieldErrors.scheduledAt && (
              <p className="mt-1 text-xs text-red-600">{fieldErrors.scheduledAt}</p>
            )}
          </div>

          <div>
            <label htmlFor="meeting-agenda" className="block text-sm font-medium text-slate-700">
              Agenda (optional)
            </label>
            <textarea
              id="meeting-agenda"
              rows={3}
              value={agenda}
              onChange={(e) => {
                setAgenda(e.target.value);
                setFieldErrors((prev) => ({ ...prev, agenda: '' }));
              }}
              placeholder="List the main topics to cover"
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
            />
            {fieldErrors.agenda && (
              <p className="mt-1 text-xs text-red-600">{fieldErrors.agenda}</p>
            )}
          </div>

          <fieldset>
            <legend className="text-sm font-medium text-slate-700">Invite participants</legend>
            {loadingUsers ? (
              <p className="mt-2 text-xs text-slate-500">Loading participants...</p>
            ) : participants.length === 0 ? (
              <p className="mt-2 text-xs text-slate-500">
                No participants found. Create participant accounts in Users first.
              </p>
            ) : (
              <div className="mt-2 flex flex-wrap gap-2">
                {participants.map((p) => {
                  const checked = selectedIds.includes(p._id);
                  return (
                    <label
                      key={p._id}
                      className={`min-h-[40px] sm:min-h-[36px] inline-flex items-center gap-2 rounded-full border px-3 py-1 text-sm cursor-pointer transition-colors duration-150 ${
                        checked
                          ? 'border-blue-600/40 bg-blue-50 text-blue-800'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleParticipant(p._id)}
                        className="rounded text-blue-600 focus:ring-blue-600"
                      />
                      <Avatar name={p.name} size="xs" />
                      <span>{p.name}</span>
                    </label>
                  );
                })}
              </div>
            )}
          </fieldset>

          <div className="pt-2 flex flex-wrap items-center gap-2">
            <button type="submit" disabled={submitting} className="btn-primary">
              {submitting ? 'Scheduling...' : 'Create meeting'}
            </button>
            <Link to="/" className="btn-secondary">
              Cancel
            </Link>
          </div>
        </form>
      </main>
    </div>
  );
}
