import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider } from './hooks/useAuth.jsx';
import ProtectedRoute from './components/ProtectedRoute.jsx';
import Toast from './components/Toast.jsx';
import LoginPage from './pages/LoginPage.jsx';
import DashboardPage from './pages/DashboardPage.jsx';
import ScheduleMeetingPage from './pages/ScheduleMeetingPage.jsx';
import AdminUsersPage from './pages/AdminUsersPage.jsx';
import MeetingRoomPage from './pages/MeetingRoomPage.jsx';

export default function App() {
  return (
    <AuthProvider>
      <Toast />
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<LoginPage />} />

          <Route element={<ProtectedRoute />}>
            <Route path="/" element={<DashboardPage />} />
            <Route path="/meetings/:id" element={<MeetingRoomPage />} />
          </Route>

          <Route element={<ProtectedRoute allowedRoles={['admin', 'organizer']} />}>
            <Route path="/schedule" element={<ScheduleMeetingPage />} />
          </Route>

          <Route element={<ProtectedRoute allowedRoles={['admin']} />}>
            <Route path="/admin/users" element={<AdminUsersPage />} />
          </Route>

          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}
