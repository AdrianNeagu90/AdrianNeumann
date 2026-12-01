import { lazy, Suspense, useEffect, type ReactNode } from 'react'
import { createBrowserRouter, Navigate, Outlet, RouterProvider, useLocation } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { Toaster } from 'sonner'
import { AuthProvider, useAuth } from '@/hooks/useAuth'
import { AppLayout } from '@/components/layout/AppLayout'
import { Loading } from '@/components/common/Page'
import { homePathFor, type Permission } from '@/lib/permissions'
import { startQueueWorker } from '@/lib/sync'
import { supabaseConfigured } from '@/lib/supabase'
import { isNetworkError } from '@/lib/errors'
import LoginPage from '@/pages/LoginPage'

const DashboardPage = lazy(() => import('@/pages/DashboardPage'))
const BarGeneralPage = lazy(() => import('@/pages/bar-general/BarGeneralPage'))
const BarSessionPage = lazy(() => import('@/pages/bar-general/BarSessionPage'))
const ShiftsPage = lazy(() => import('@/pages/shifts/ShiftsPage'))
const ShiftDetailPage = lazy(() => import('@/pages/shifts/ShiftDetailPage'))
const KitchenPage = lazy(() => import('@/pages/kitchen/KitchenPage'))
const KitchenSessionPage = lazy(() => import('@/pages/kitchen/KitchenSessionPage'))
const ProductsPage = lazy(() => import('@/pages/products/ProductsPage'))
const ReportsPage = lazy(() => import('@/pages/reports/ReportsPage'))
const AuditPage = lazy(() => import('@/pages/AuditPage'))
const UsersPage = lazy(() => import('@/pages/UsersPage'))
const SettingsPage = lazy(() => import('@/pages/SettingsPage'))
const BackupPage = lazy(() => import('@/pages/BackupPage'))

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 15_000,
      retry: (count, err) => count < 3 && isNetworkError(err),
      retryDelay: (n) => Math.min(1000 * 2 ** n, 10_000),
      refetchOnWindowFocus: true,
      networkMode: 'always',
    },
    mutations: { networkMode: 'always' },
  },
})

function RequireAuth() {
  const { session, loading, role } = useAuth()
  const loc = useLocation()
  if (loading) return <Loading label="Se verifică sesiunea…" />
  if (!session) return <Navigate to="/autentificare" replace state={{ from: loc.pathname }} />
  if (!role) return <NoRolePage />
  return <Outlet />
}

function Guard({ perm, children }: { perm: Permission | Permission[]; children: ReactNode }) {
  const { can, role } = useAuth()
  const perms = Array.isArray(perm) ? perm : [perm]
  if (!perms.some((p) => can(p))) return <Navigate to={homePathFor(role)} replace />
  return <>{children}</>
}

function Home() {
  const { role, can } = useAuth()
  if (!can('dashboard.view')) return <Navigate to={homePathFor(role)} replace />
  return <DashboardPage />
}

function NoRolePage() {
  const { signOut, profile } = useAuth()
  return (
    <div className="flex min-h-dvh items-center justify-center p-6">
      <div className="max-w-md rounded-xl border bg-card p-6 text-center shadow-sm">
        <h1 className="font-serif text-xl font-semibold">Cont fără rol activ</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Contul {profile?.email} nu are un rol atribuit sau a fost dezactivat. Contactați administratorul Nord Bistro.
        </p>
        <button className="mt-4 text-sm font-medium text-primary underline" onClick={() => void signOut()}>
          Deconectare
        </button>
      </div>
    </div>
  )
}

const S = (el: ReactNode) => <Suspense fallback={<Loading />}>{el}</Suspense>

const router = createBrowserRouter([
  { path: '/autentificare', element: <LoginPage /> },
  {
    element: <RequireAuth />,
    children: [
      {
        element: <AppLayout />,
        children: [
          { path: '/', element: S(<Home />) },
          { path: '/bar/general', element: S(<Guard perm="bar_general.view"><BarGeneralPage /></Guard>) },
          { path: '/bar/general/:id', element: S(<Guard perm="bar_general.view"><BarSessionPage /></Guard>) },
          { path: '/bar/ture', element: S(<Guard perm={['bar_shifts.work', 'bar_shifts.history']}><ShiftsPage /></Guard>) },
          { path: '/bar/ture/:id', element: S(<Guard perm={['bar_shifts.work', 'bar_shifts.history']}><ShiftDetailPage /></Guard>) },
          { path: '/bucatarie', element: S(<Guard perm="kitchen.view"><KitchenPage /></Guard>) },
          { path: '/bucatarie/:id', element: S(<Guard perm="kitchen.view"><KitchenSessionPage /></Guard>) },
          { path: '/produse', element: S(<Guard perm="products.view"><ProductsPage /></Guard>) },
          { path: '/rapoarte', element: S(<Guard perm="reports.view"><ReportsPage /></Guard>) },
          { path: '/audit', element: S(<Guard perm="audit.view"><AuditPage /></Guard>) },
          { path: '/utilizatori', element: S(<Guard perm="users.manage"><UsersPage /></Guard>) },
          { path: '/setari', element: S(<Guard perm="settings.manage"><SettingsPage /></Guard>) },
          { path: '/backup', element: S(<Guard perm="backup.manage"><BackupPage /></Guard>) },
          { path: '*', element: <Navigate to="/" replace /> },
        ],
      },
    ],
  },
])

export default function App() {
  useEffect(() => startQueueWorker(), [])
  if (!supabaseConfigured) {
    return (
      <div className="flex min-h-dvh items-center justify-center p-6">
        <div className="max-w-lg rounded-xl border bg-card p-6 shadow-sm">
          <h1 className="font-serif text-xl font-semibold">Configurare necesară</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Lipsesc variabilele VITE_SUPABASE_URL și VITE_SUPABASE_ANON_KEY. Consultați fișierul README.md și .env.example.
          </p>
        </div>
      </div>
    )
  }
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <RouterProvider router={router} />
        <Toaster position="top-center" richColors closeButton duration={4000} />
      </AuthProvider>
    </QueryClientProvider>
  )
}
