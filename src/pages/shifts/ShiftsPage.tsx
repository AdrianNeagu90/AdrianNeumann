import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { AlertTriangle } from 'lucide-react'
import { PageHeader, Loading, ErrorState, EmptyState, ShiftStatusBadge } from '@/components/common/Page'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useAuth } from '@/hooks/useAuth'
import { useRealtime } from '@/hooks/useRealtime'
import { supabase } from '@/lib/supabase'
import { addDays, formatDate, formatDateTime, formatMoney, todayRO } from '@/lib/format'
import type { Shift } from '@/lib/types'
import { ShiftWorkspace } from './ShiftWorkspace'
import { StartShiftForm } from './StartShiftForm'

function useActiveShift() {
  return useQuery({
    queryKey: ['shifts', 'active'],
    queryFn: async () => {
      const { data, error } = await supabase.from('bar_shifts').select('*').in('status', ['deschisa', 'in_desfasurare']).maybeSingle()
      if (error) throw error
      return (data as Shift) ?? null
    },
  })
}

export default function ShiftsPage() {
  const { can } = useAuth()
  const active = useActiveShift()
  useRealtime([{ table: 'bar_shifts' }], [['shifts']])
  const history = can('bar_shifts.history')

  const current = active.isLoading ? <Loading /> : active.error ? <ErrorState error={active.error} onRetry={() => void active.refetch()} /> : active.data ? (
    <ShiftWorkspace shift={active.data} onChanged={() => void active.refetch()} />
  ) : can('bar_shifts.work') ? (
    <StartShiftForm onStarted={() => void active.refetch()} />
  ) : (
    <EmptyState title="Nicio tură activă" description="Nu există o tură deschisă în acest moment." />
  )

  return (
    <div>
      <PageHeader title="Inventar Bar – Stoc pe ture" description="Cantitate vândută = Stoc început + Intrări − Stoc final − Protocol − Ieșiri fără vânzare." />
      {history ? (
        <Tabs defaultValue="curenta">
          <TabsList>
            <TabsTrigger value="curenta">Tura curentă</TabsTrigger>
            <TabsTrigger value="istoric">Istoric ture</TabsTrigger>
          </TabsList>
          <TabsContent value="curenta">{current}</TabsContent>
          <TabsContent value="istoric"><ShiftHistory /></TabsContent>
        </Tabs>
      ) : current}
    </div>
  )
}

function ShiftHistory() {
  const navigate = useNavigate()
  const [from, setFrom] = useState(addDays(todayRO(), -90))
  const [to, setTo] = useState(todayRO())
  const [barman, setBarman] = useState('all')
  const [status, setStatus] = useState('all')
  const q = useQuery({
    queryKey: ['shifts', 'history', from, to],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('bar_shifts')
        .select('*, bar_shift_items(valoare_vanduta, valoare_protocol, cantitate_vanduta)')
        .gte('start_date', from)
        .lte('start_date', to)
        .order('start_date', { ascending: false })
      if (error) throw error
      return (data as (Shift & { bar_shift_items: { valoare_vanduta: number | null; valoare_protocol: number | null; cantitate_vanduta: number | null }[] })[]).map((s) => ({
        ...s,
        sales: s.bar_shift_items.reduce((a, i) => a + Number(i.valoare_vanduta ?? 0), 0),
        protocol: s.bar_shift_items.reduce((a, i) => a + Number(i.valoare_protocol ?? 0), 0),
        negatives: s.bar_shift_items.filter((i) => Number(i.cantitate_vanduta) < 0).length,
      }))
    },
  })
  const barmen = useMemo(() => [...new Set((q.data ?? []).map((s) => s.barman_name))].sort(), [q.data])
  const rows = (q.data ?? []).filter((s) => (barman === 'all' || s.barman_name === barman) && (status === 'all' || s.status === status))
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-3">
        <div className="grid gap-1"><Label className="text-xs">De la</Label><Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="w-40" /></div>
        <div className="grid gap-1"><Label className="text-xs">Până la</Label><Input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="w-40" /></div>
        <div className="grid gap-1"><Label className="text-xs">Barman</Label>
          <Select value={barman} onValueChange={setBarman}><SelectTrigger className="w-48"><SelectValue /></SelectTrigger>
            <SelectContent><SelectItem value="all">Toți barmanii</SelectItem>{barmen.map((b) => <SelectItem key={b} value={b}>{b}</SelectItem>)}</SelectContent></Select>
        </div>
        <div className="grid gap-1"><Label className="text-xs">Status</Label>
          <Select value={status} onValueChange={setStatus}><SelectTrigger className="w-48"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Toate</SelectItem><SelectItem value="inchisa">Închise</SelectItem><SelectItem value="redeschisa">Redeschise</SelectItem><SelectItem value="in_desfasurare">În desfășurare</SelectItem><SelectItem value="deschisa">Deschise</SelectItem>
            </SelectContent></Select>
        </div>
      </div>
      {q.isLoading ? <Loading /> : !rows.length ? <EmptyState title="Nicio tură în perioada selectată" /> : (
        <div className="rounded-xl border bg-card">
          <Table>
            <TableHeader><TableRow><TableHead>Perioadă</TableHead><TableHead>Barman</TableHead><TableHead>Status</TableHead><TableHead className="text-right">Vânzări</TableHead><TableHead className="text-right">Protocol (cost)</TableHead><TableHead>Semnalări</TableHead><TableHead>Închisă</TableHead></TableRow></TableHeader>
            <TableBody>
              {rows.map((s) => (
                <TableRow key={s.id} className="cursor-pointer" onClick={() => navigate(`/bar/ture/${s.id}`)}>
                  <TableCell className="font-medium whitespace-nowrap">{formatDate(s.start_date)} – {formatDate(s.end_date)}</TableCell>
                  <TableCell>{s.barman_name}</TableCell>
                  <TableCell><ShiftStatusBadge status={s.status} /></TableCell>
                  <TableCell className="num">{formatMoney(s.sales)}</TableCell>
                  <TableCell className="num">{formatMoney(s.protocol)}</TableCell>
                  <TableCell className="text-xs">
                    {s.needs_reconciliation && <span className="mr-2 inline-flex items-center gap-1 text-warning"><AlertTriangle className="h-3.5 w-3.5" /> Reconciliere</span>}
                    {s.negatives > 0 && <span className="text-destructive">{s.negatives} diferențe negative</span>}
                  </TableCell>
                  <TableCell className="text-xs text-muted-foreground">{formatDateTime(s.closed_at)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  )
}
