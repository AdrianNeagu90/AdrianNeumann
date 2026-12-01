import { useState } from 'react'
import { NavLink, Outlet, useNavigate } from 'react-router-dom'
import {
  LayoutDashboard, Wine, ClipboardList, ChefHat, Package, BarChart3, History, Users, Settings, DatabaseBackup, LogOut, Menu, X, Moon, Sun,
} from 'lucide-react'
import { useAuth } from '@/hooks/useAuth'
import { useTheme } from '@/hooks/useTheme'
import type { Permission } from '@/lib/permissions'
import { ROLE_LABELS } from '@/lib/types'
import { SyncStatus } from '@/components/common/SyncStatus'
import { ConflictBanner } from '@/components/common/ConflictBanner'
import { UpdatePrompt } from '@/components/common/UpdatePrompt'
import { cn } from '@/lib/utils'

const NAV: { to: string; label: string; icon: React.ComponentType<{ className?: string }>; perm: Permission; end?: boolean }[] = [
  { to: '/', label: 'Panou principal', icon: LayoutDashboard, perm: 'dashboard.view', end: true },
  { to: '/bar/general', label: 'Inventar Bar – Stoc general', icon: Wine, perm: 'bar_general.view' },
  { to: '/bar/ture', label: 'Inventar Bar – Stoc pe ture', icon: ClipboardList, perm: 'bar_shifts.work' },
  { to: '/bar/ture', label: 'Inventar Bar – Stoc pe ture', icon: ClipboardList, perm: 'bar_shifts.history' },
  { to: '/bucatarie', label: 'Inventar Bucătărie', icon: ChefHat, perm: 'kitchen.view' },
  { to: '/produse', label: 'Nomenclator produse', icon: Package, perm: 'products.view' },
  { to: '/rapoarte', label: 'Rapoarte', icon: BarChart3, perm: 'reports.view' },
  { to: '/audit', label: 'Istoric modificări', icon: History, perm: 'audit.view' },
  { to: '/utilizatori', label: 'Utilizatori', icon: Users, perm: 'users.manage' },
  { to: '/setari', label: 'Setări', icon: Settings, perm: 'settings.manage' },
  { to: '/backup', label: 'Backup și restaurare', icon: DatabaseBackup, perm: 'backup.manage' },
]

export function AppLayout() {
  const { profile, role, can, signOut } = useAuth()
  const { theme, toggle } = useTheme()
  const [open, setOpen] = useState(false)
  const navigate = useNavigate()
  const seen = new Set<string>()
  const items = NAV.filter((n) => {
    if (!can(n.perm) || seen.has(n.to)) return false
    seen.add(n.to)
    return true
  })

  const sidebar = (
    <div className="flex h-full flex-col bg-sidebar text-sidebar-foreground">
      <div className="flex items-center gap-3 px-5 pb-5 pt-6">
        <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-sidebar-active font-serif text-xl font-bold text-sidebar-accent">N</div>
        <div className="min-w-0">
          <p className="font-serif text-lg font-semibold leading-tight text-white">Nord Bistro</p>
          <p className="text-xs text-sidebar-muted">Gestiune Stocuri</p>
        </div>
      </div>
      <nav className="flex-1 space-y-0.5 overflow-y-auto px-3" aria-label="Meniu principal">
        {items.map((n) => (
          <NavLink
            key={n.to}
            to={n.to}
            end={n.end}
            onClick={() => setOpen(false)}
            className={({ isActive }) =>
              cn(
                'flex items-center gap-3 rounded-md px-3 py-2 text-sm transition-colors',
                isActive ? 'bg-sidebar-active font-medium text-white shadow-inner' : 'text-sidebar-foreground/85 hover:bg-white/5 hover:text-white',
              )
            }
          >
            {({ isActive }) => (
              <>
                <n.icon className={cn('h-4 w-4 shrink-0', isActive && 'text-sidebar-accent')} />
                <span className="truncate">{n.label}</span>
              </>
            )}
          </NavLink>
        ))}
      </nav>
      <div className="border-t border-white/10 p-3">
        <div className="mb-2 px-2">
          <p className="truncate text-sm font-medium text-white">{profile?.full_name || profile?.email}</p>
          <p className="text-xs text-sidebar-muted">{role ? ROLE_LABELS[role] : ''}</p>
        </div>
        <div className="flex gap-1">
          <button onClick={toggle} className="flex flex-1 items-center justify-center gap-2 rounded-md px-3 py-2 text-sm text-sidebar-foreground/85 hover:bg-white/5" aria-label="Comută tema">
            {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            {theme === 'dark' ? 'Luminos' : 'Întunecat'}
          </button>
          <button
            onClick={async () => {
              await signOut()
              navigate('/autentificare')
            }}
            className="flex flex-1 items-center justify-center gap-2 rounded-md px-3 py-2 text-sm text-sidebar-foreground/85 hover:bg-white/5"
            data-testid="logout"
          >
            <LogOut className="h-4 w-4" /> Deconectare
          </button>
        </div>
      </div>
    </div>
  )

  return (
    <div className="flex min-h-dvh">
      <aside className="sticky top-0 hidden h-dvh w-64 shrink-0 lg:block print:hidden">{sidebar}</aside>
      {open && (
        <div className="fixed inset-0 z-40 lg:hidden" role="dialog" aria-modal="true">
          <div className="absolute inset-0 bg-black/50" onClick={() => setOpen(false)} />
          <aside className="absolute inset-y-0 left-0 w-72 max-w-[85vw] shadow-xl">{sidebar}</aside>
          <button className="absolute right-3 top-3 rounded-md bg-black/40 p-2 text-white" onClick={() => setOpen(false)} aria-label="Închide meniul">
            <X className="h-5 w-5" />
          </button>
        </div>
      )}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center gap-2 border-b bg-background/90 px-3 backdrop-blur lg:px-6 print:hidden">
          <button className="rounded-md p-2 hover:bg-muted lg:hidden" onClick={() => setOpen(true)} aria-label="Deschide meniul">
            <Menu className="h-5 w-5" />
          </button>
          <span className="font-serif text-lg font-semibold lg:hidden">Nord Bistro</span>
          <div className="ml-auto">
            <SyncStatus />
          </div>
        </header>
        <ConflictBanner />
        <main className="mx-auto w-full max-w-[1600px] flex-1 px-3 py-5 sm:px-4 lg:px-6">
          <Outlet />
        </main>
      </div>
      <UpdatePrompt />
    </div>
  )
}
