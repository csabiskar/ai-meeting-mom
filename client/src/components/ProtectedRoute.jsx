import { Link, Navigate, Outlet } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth.jsx';
import Navbar from './Navbar.jsx';

// Client-side route checks are UI convenience only; the backend enforces the real RBAC rules.
export default function ProtectedRoute({ allowedRoles }) {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 text-sm text-slate-600">
        Loading session...
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  if (allowedRoles && !allowedRoles.includes(user.role)) {
    return (
      <div className="min-h-screen bg-slate-50">
        <Navbar />
        <main className="mx-auto max-w-lg p-6 mt-10">
          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm text-center space-y-3">
            <h1 className="text-lg font-semibold text-slate-900">
              You don&apos;t have access to this page
            </h1>
            <p className="text-sm text-slate-600">
              Your account role ({user.role}) does not have permission to view this section.
            </p>
            <Link
              to="/"
              className="min-h-[40px] inline-flex items-center rounded-xl bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
            >
              Back to Meetings
            </Link>
          </div>
        </main>
      </div>
    );
  }

  return <Outlet />;
}
