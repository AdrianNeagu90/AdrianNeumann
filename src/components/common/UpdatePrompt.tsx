import { useRegisterSW } from 'virtual:pwa-register/react'
import { Button } from '@/components/ui/button'

/** Actualizare aplicație (PWA): datele NU sunt afectate – ele se află în baza de date centrală. */
export function UpdatePrompt() {
  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW()
  if (!needRefresh) return null
  return (
    <div className="fixed bottom-4 right-4 z-50 max-w-sm rounded-xl border bg-card p-4 shadow-lg print:hidden">
      <p className="text-sm font-medium">Este disponibilă o versiune nouă a aplicației.</p>
      <p className="mt-1 text-xs text-muted-foreground">Datele sunt păstrate pe server; actualizarea nu șterge nimic.</p>
      <div className="mt-3 flex justify-end gap-2">
        <Button size="sm" variant="ghost" onClick={() => setNeedRefresh(false)}>Mai târziu</Button>
        <Button size="sm" onClick={() => void updateServiceWorker(true)}>Actualizează</Button>
      </div>
    </div>
  )
}
