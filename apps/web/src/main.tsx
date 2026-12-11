import { QueryClient, QueryClientProvider, useQuery, useQueryClient } from '@tanstack/react-query';
import { StrictMode, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Navigate, NavLink, Outlet, Route, Routes, useNavigate } from 'react-router';
import { Api, ApiError, setUnauthorizedHandler, type Me } from './api';
import { ConflictPromptProvider } from './components/ui';
import { ApiKeysPage } from './pages/ApiKeys';
import { LoginPage } from './pages/Login';
import { ResourcesPage } from './pages/Resources';
import { TimelinePage } from './pages/Timeline';
import { TourPage } from './pages/Tour';
import { ToursPage } from './pages/Tours';
import { UsersPage } from './pages/Users';
import './styles.css';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 15_000,
      retry: (count, err) => !(err instanceof ApiError && err.status < 500) && count < 2,
    },
  },
});

export function useMe() {
  return useQuery({ queryKey: ['me'], queryFn: Api.me, retry: false, staleTime: Infinity });
}

function Shell() {
  const me = useMe();
  const qc = useQueryClient();
  const navigate = useNavigate();

  useEffect(() => {
    setUnauthorizedHandler(() => qc.setQueryData(['me'], null));
  }, [qc]);

  if (me.isPending) return <div className="splash">Loading…</div>;
  if (!me.data) return <Navigate to="/login" replace />;
  const user: Me = me.data;

  const logout = async () => {
    await Api.logout();
    qc.clear();
    navigate('/login');
  };

  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand">
          <img src="/favicon.svg" alt="" width={28} height={28} />
          <div>
            <strong>Belanka Plan</strong>
            <small>Tour scheduler</small>
          </div>
        </div>
        <nav>
          <NavLink to="/" end>
            Timeline
          </NavLink>
          <NavLink to="/tours">Tours</NavLink>
          <NavLink to="/resources">Guides &amp; vehicles</NavLink>
          {user.role === 'admin' && (
            <>
              <div className="nav-section">Admin</div>
              <NavLink to="/users">Users</NavLink>
              <NavLink to="/api-keys">API keys</NavLink>
              <a href="/api/docs" target="_blank" rel="noreferrer">
                API docs ↗
              </a>
            </>
          )}
        </nav>
        <div className="me">
          <div>
            <strong>{user.name}</strong>
            <small>{user.email}</small>
          </div>
          <button className="btn btn-small" onClick={logout}>
            Sign out
          </button>
        </div>
      </aside>
      <main className="content">
        <Outlet context={user} />
      </main>
    </div>
  );
}

function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route element={<Shell />}>
        <Route index element={<TimelinePage />} />
        <Route path="tours" element={<ToursPage />} />
        <Route path="tours/:id" element={<TourPage />} />
        <Route path="resources" element={<ResourcesPage />} />
        <Route path="users" element={<UsersPage />} />
        <Route path="api-keys" element={<ApiKeysPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <ConflictPromptProvider>
          <App />
        </ConflictPromptProvider>
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
);
