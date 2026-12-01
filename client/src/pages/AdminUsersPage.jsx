import { useEffect, useState } from 'react';
import { api } from '../api/client.js';
import Navbar from '../components/Navbar.jsx';
import Avatar from '../components/Avatar.jsx';
import { showToast } from '../components/Toast.jsx';

export default function AdminUsersPage() {
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState('participant');

  const [submitting, setSubmitting] = useState(false);
  const [fieldErrors, setFieldErrors] = useState({});
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    api
      .getUsers()
      .then((res) => {
        if (!cancelled) setUsers(res.users || []);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(
            err.status
              ? err.message
              : "Couldn't load users. Check your connection and try again."
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function handleCreateUser(e) {
    e.preventDefault();
    setError('');

    const nextErrors = {};
    if (name.trim().length < 2) {
      nextErrors.name = 'Name must be at least 2 characters.';
    }
    if (!email.trim() || !email.includes('@')) {
      nextErrors.email = 'Enter a valid email address.';
    }
    if (password.length < 8) {
      nextErrors.password = 'Password must be at least 8 characters.';
    }
    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors);
      return;
    }

    setFieldErrors({});
    setSubmitting(true);
    try {
      const res = await api.createUser({
        name: name.trim(),
        email: email.trim(),
        password,
        role,
      });
      setUsers((prev) => [res.user, ...prev]);
      showToast('User created');
      setName('');
      setEmail('');
      setPassword('');
      setRole('participant');
    } catch (err) {
      setError(err.message || "Couldn't create user. Try again.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-slate-50">
      <Navbar />

      <main className="mx-auto max-w-6xl p-4 sm:p-6 space-y-6">
        <h1 className="text-2xl font-semibold text-slate-900">Users</h1>

        {error && (
          <div
            role="alert"
            className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-700"
          >
            {error}
          </div>
        )}

        <section className="rounded-lg border border-slate-200 bg-white p-5 space-y-4">
          <h2 className="text-base font-semibold text-slate-900">Create user</h2>
          <form onSubmit={handleCreateUser} noValidate className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label htmlFor="user-name" className="block text-sm font-medium text-slate-700">
                Full name
              </label>
              <input
                id="user-name"
                type="text"
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  setFieldErrors((prev) => ({ ...prev, name: '' }));
                }}
                placeholder="Jane Doe"
                className="input-field mt-1"
              />
              {fieldErrors.name && (
                <p className="mt-1 text-xs text-red-600">{fieldErrors.name}</p>
              )}
            </div>

            <div>
              <label htmlFor="user-email" className="block text-sm font-medium text-slate-700">
                Email
              </label>
              <input
                id="user-email"
                type="email"
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  setFieldErrors((prev) => ({ ...prev, email: '' }));
                }}
                placeholder="jane@company.com"
                className="input-field mt-1"
              />
              {fieldErrors.email && (
                <p className="mt-1 text-xs text-red-600">{fieldErrors.email}</p>
              )}
            </div>

            <div>
              <label htmlFor="user-password" className="block text-sm font-medium text-slate-700">
                Password (min 8)
              </label>
              <input
                id="user-password"
                type="password"
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  setFieldErrors((prev) => ({ ...prev, password: '' }));
                }}
                placeholder="At least 8 characters"
                className="input-field mt-1"
              />
              {fieldErrors.password && (
                <p className="mt-1 text-xs text-red-600">{fieldErrors.password}</p>
              )}
            </div>

            <div>
              <label htmlFor="user-role" className="block text-sm font-medium text-slate-700">
                Role
              </label>
              <select
                id="user-role"
                value={role}
                onChange={(e) => setRole(e.target.value)}
                className="input-field mt-1"
              >
                <option value="participant">Participant</option>
                <option value="organizer">Organizer</option>
                <option value="admin">Admin</option>
              </select>
            </div>

            <div className="sm:col-span-2 lg:col-span-4">
              <button type="submit" disabled={submitting} className="btn-primary">
                {submitting ? 'Creating...' : 'Create user'}
              </button>
            </div>
          </form>
        </section>

        <section className="overflow-hidden rounded-lg border border-slate-200 bg-white">
          <div className="border-b border-slate-200 px-5 py-3 flex items-center justify-between">
            <h2 className="text-base font-semibold text-slate-900">All users</h2>
            <span className="text-xs text-slate-500 tabular-nums">{users.length} total</span>
          </div>

          {loading ? (
            <div className="p-5 space-y-2.5">
              {[1, 2, 3].map((n) => (
                <div
                  key={n}
                  className="h-9 rounded bg-slate-100 animate-pulse motion-reduce:animate-none"
                />
              ))}
            </div>
          ) : users.length === 0 ? (
            <p className="p-5 text-sm text-slate-500">No users yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-200 text-sm">
                <thead className="bg-slate-50 text-left text-xs font-medium text-slate-500">
                  <tr>
                    <th className="px-5 py-2.5">User</th>
                    <th className="px-5 py-2.5">Email</th>
                    <th className="px-5 py-2.5">Role</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {users.map((u) => (
                    <tr key={u._id} className="hover:bg-slate-50 transition-colors duration-150">
                      <td className="px-5 py-3 font-medium text-slate-900 max-w-[220px]">
                        <div className="flex items-center gap-2.5">
                          <Avatar name={u.name} size="sm" />
                          <span className="truncate" title={u.name}>
                            {u.name}
                          </span>
                        </div>
                      </td>
                      <td className="px-5 py-3 text-slate-600 max-w-[260px]">
                        <span className="block truncate" title={u.email}>
                          {u.email}
                        </span>
                      </td>
                      <td className="px-5 py-3">
                        <span
                          className={`rounded-full border px-2.5 py-0.5 text-xs font-medium capitalize ${
                            u.role === 'admin'
                              ? 'border-blue-200 bg-blue-50 text-blue-700'
                              : u.role === 'organizer'
                              ? 'border-slate-300 bg-slate-100 text-slate-800'
                              : 'border-slate-200 bg-white text-slate-600'
                          }`}
                        >
                          {u.role}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
