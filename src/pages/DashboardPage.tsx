import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { AlertTriangle, ChefHat, ClipboardList, Coins, Gift, Store, TrendingDown, Wine } from 'lucide-react'
import { Bar, BarChart, CartesianGrid, Cell, Legend, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { PageHeader, Loading, ErrorState, StatCard, ShiftStatusBadge, SessionStatusBadge } from '@/components/common/Page'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { useRealtime } from '@/hooks/useRealtime'
import { rpc } from '@/lib/sync'
import { formatDate, formatMoney, formatMonth, formatNumber } from '@/lib/format'
import type { SessionStatus, ShiftStatus, UnitMeasure } from '@/lib/types'
import { UNIT_SHORT } from '@/lib/units'

interface Summary {
  bar_stock_value: number | null
  bar_stock_ref: { source: string; label: string; date: string; barman?: string } | null
  kitchen_stock_value: number | null
  kitchen_stock_ref: { label: string; date: string } | null
  restaurant_stock_value: number
  bar_sales_month: number
  protocol_month: number
  sales_source: string
  month_start: string
  month_end: string
  low_stock: { count: number; items: { product_name: string; unit: UnitMeasure; qty: number; min_stock: number; dept: string }[] }
  negative_stock: { count: number; items: { product_name: string; qty: number; source: string; date: string }[] }
  active_shift: { id: string; barman_name: string; start_date: string; end_date: string; status: ShiftStatus; completed: number; total: number } | null
  last_kitchen: { id: string; date: string; status: SessionStatus; value: number } | null
  pending_reconciliation: number
}
interface Charts {
  sales_daily: { date: string; value: number }[]
  sales_by_category: { category: string; value: number }[]
  top_products: { product: string; unit: UnitMeasure; qty: number; value: number }[]
  stock_evolution: { date: string; bar: number | null; bucatarie: number | null }[]
  protocol_monthly: { month: string; value: number }[]
  kitchen_monthly: { date: string; value: number }[]
  sales_source: string
  stock_source: string
}

const PALETTE = ['#2f5d46', '#5fa57c', '#a3c9a8', '#c9a227', '#8a6d3b', '#4b6f8a', '#9a5b4f', '#6b716c', '#b08fc7', '#3f8f8b']
const SRC: Record<string, string> = { bar_ture: 'ture închise', bar_general: 'inventarul general bar' }
const money = (v: unknown) => formatMoney(Number(v))
const shortMoney = (v: number) => (Math.abs(v) >= 1000 ? `${formatNumber(v / 1000, 1)}k` : formatNumber(v, 0))

export default function DashboardPage() {
  const summary = useQuery({ queryKey: ['dashboard', 'summary'], queryFn: () => rpc<Summary>('dashboard_summary') })
  const charts = useQuery({ queryKey: ['dashboard', 'charts'], queryFn: () => rpc<Charts>('dashboard_charts', { p_days: 30 }) })
  useRealtime(
    [{ table: 'bar_shifts' }, { table: 'bar_inventory_sessions' }, { table: 'kitchen_inventory_sessions' }],
    [['dashboard']],
  )

  if (summary.isLoading) return <Loading />
  if (summary.error) return <ErrorState error={summary.error} onRetry={() => void summary.refetch()} />
  const s = summary.data!
  const c = charts.data

  return (
    <div className="space-y-5">
      <PageHeader title="Panou principal" description={`Luna curentă: ${formatDate(s.month_start)} – ${formatDate(s.month_end)} · fus orar Europe/Bucharest`} />

      {s.pending_reconciliation > 0 && (
        <div className="flex items-center gap-2 rounded-lg border border-warning/40 bg-warning-bg px-4 py-2 text-sm text-warning">
          <AlertTriangle className="h-4 w-4" /> {s.pending_reconciliation} perioade necesită reconciliere de către administrator.
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard testId="stat-bar-stock" label="Valoare totală stoc bar" value={money(s.bar_stock_value ?? 0)} icon={<Wine className="h-4 w-4" />}
          hint={s.bar_stock_ref ? `Sursă: ${s.bar_stock_ref.label} (${formatDate(s.bar_stock_ref.date)})` : 'Nicio sursă finalizată încă'} />
        <StatCard testId="stat-kitchen-stock" label="Valoare totală stoc bucătărie" value={money(s.kitchen_stock_value ?? 0)} icon={<ChefHat className="h-4 w-4" />}
          hint={s.kitchen_stock_ref ? `Sursă: ${s.kitchen_stock_ref.label} (${formatDate(s.kitchen_stock_ref.date)})` : 'Niciun inventar finalizat'} />
        <StatCard testId="stat-restaurant" label="Valoare totală stoc restaurant" value={money(s.restaurant_stock_value)} icon={<Store className="h-4 w-4" />}
          hint="Bar (o singură sursă, fără dublă numărare) + bucătărie" />
        <StatCard testId="stat-sales" label="Vânzări calculate bar – luna curentă" value={money(s.bar_sales_month)} icon={<Coins className="h-4 w-4" />} tone="success"
          hint={`Sursă: ${SRC[s.sales_source] ?? s.sales_source}`} />
        <StatCard label="Valoare protocol – luna curentă" value={money(s.protocol_month)} icon={<Gift className="h-4 w-4" />} hint="La cost de achiziție; nu generează venit" />
        <StatCard label="Produse sub stoc minim" value={s.low_stock.count} icon={<TrendingDown className="h-4 w-4" />} tone={s.low_stock.count ? 'warning' : undefined} hint="Bar (sursa autoritară) + bucătărie" />
        <StatCard label="Produse cu stoc negativ" value={s.negative_stock.count} icon={<AlertTriangle className="h-4 w-4" />} tone={s.negative_stock.count ? 'danger' : undefined} hint="Inclusiv vânzări negative pe ultima tură" />
        <div className="rounded-xl border bg-card p-4 shadow-sm">
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Tură activă</p>
          {s.active_shift ? (
            <Link to="/bar/ture" className="mt-2 block">
              <p className="text-lg font-semibold">{s.active_shift.barman_name}</p>
              <p className="text-xs text-muted-foreground">Barman responsabil · {formatDate(s.active_shift.start_date)} – {formatDate(s.active_shift.end_date)}</p>
              <div className="mt-1 flex items-center gap-2"><ShiftStatusBadge status={s.active_shift.status} /><span className="text-xs">{s.active_shift.completed}/{s.active_shift.total} completate</span></div>
            </Link>
          ) : <p className="mt-2 text-sm text-muted-foreground"><ClipboardList className="mr-1 inline h-4 w-4" /> Nicio tură deschisă</p>}
        </div>
      </div>

      <div className="grid gap-3 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader><CardTitle>Vânzări bar pe zile</CardTitle><CardDescription>Ultimele 30 de zile · sursă: {SRC[c?.sales_source ?? s.sales_source]} (atribuite datei de sfârșit a turei)</CardDescription></CardHeader>
          <CardContent className="h-64">
            {c?.sales_daily.length ? (
              <ResponsiveContainer>
                <BarChart data={c.sales_daily.map((d) => ({ ...d, label: formatDate(d.date).slice(0, 5) }))}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)" />
                  <XAxis dataKey="label" fontSize={11} stroke="var(--muted-foreground)" />
                  <YAxis tickFormatter={shortMoney} fontSize={11} stroke="var(--muted-foreground)" width={44} />
                  <Tooltip formatter={money} labelFormatter={(l) => `Data: ${l}`} contentStyle={{ background: 'var(--popover)', borderColor: 'var(--border)' }} />
                  <Bar dataKey="value" name="Vânzări" fill="#2f5d46" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            ) : <Empty />}
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>Vânzări pe categorii</CardTitle><CardDescription>Luna curentă</CardDescription></CardHeader>
          <CardContent className="h-64">
            {c?.sales_by_category.filter((x) => x.value > 0).length ? (
              <ResponsiveContainer>
                <PieChart>
                  <Pie data={c.sales_by_category.filter((x) => x.value > 0)} dataKey="value" nameKey="category" innerRadius={45} outerRadius={80} paddingAngle={2}>
                    {c.sales_by_category.map((_, i) => <Cell key={i} fill={PALETTE[i % PALETTE.length]} />)}
                  </Pie>
                  <Tooltip formatter={money} contentStyle={{ background: 'var(--popover)', borderColor: 'var(--border)' }} />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                </PieChart>
              </ResponsiveContainer>
            ) : <Empty />}
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>Top 10 produse vândute</CardTitle><CardDescription>Luna curentă, după valoare</CardDescription></CardHeader>
          <CardContent>
            {c?.top_products.length ? (
              <ol className="space-y-1.5 text-sm">
                {c.top_products.map((p, i) => (
                  <li key={p.product} className="flex items-center gap-2">
                    <span className="w-5 text-xs text-muted-foreground">{i + 1}.</span>
                    <span className="flex-1 truncate">{p.product}</span>
                    <span className="text-xs text-muted-foreground">{formatNumber(p.qty)} {UNIT_SHORT[p.unit]}</span>
                    <span className="w-24 text-right font-medium tabular-nums">{formatMoney(p.value)}</span>
                  </li>
                ))}
              </ol>
            ) : <Empty />}
          </CardContent>
        </Card>
        <Card className="lg:col-span-2">
          <CardHeader><CardTitle>Evoluția valorii stocului</CardTitle><CardDescription>Bar: {SRC[c?.stock_source ?? 'bar_ture']} · Bucătărie: inventare finalizate · ultimele 12 luni</CardDescription></CardHeader>
          <CardContent className="h-64">
            {c?.stock_evolution.length ? (
              <ResponsiveContainer>
                <LineChart data={c.stock_evolution.map((d) => ({ ...d, label: formatDate(d.date) }))}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)" />
                  <XAxis dataKey="label" fontSize={11} stroke="var(--muted-foreground)" />
                  <YAxis tickFormatter={shortMoney} fontSize={11} stroke="var(--muted-foreground)" width={44} />
                  <Tooltip formatter={money} contentStyle={{ background: 'var(--popover)', borderColor: 'var(--border)' }} />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Line type="monotone" dataKey="bar" name="Bar" stroke="#2f5d46" strokeWidth={2} connectNulls dot={false} />
                  <Line type="monotone" dataKey="bucatarie" name="Bucătărie" stroke="#c9a227" strokeWidth={2} connectNulls />
                </LineChart>
              </ResponsiveContainer>
            ) : <Empty />}
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>Evoluția protocolului</CardTitle><CardDescription>Valoare lunară la cost</CardDescription></CardHeader>
          <CardContent className="h-56">
            {c?.protocol_monthly.length ? (
              <ResponsiveContainer>
                <BarChart data={c.protocol_monthly.map((d) => ({ ...d, label: formatMonth(d.month).slice(0, 3) + ' ' + d.month.slice(2, 4) }))}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)" />
                  <XAxis dataKey="label" fontSize={11} stroke="var(--muted-foreground)" />
                  <YAxis tickFormatter={shortMoney} fontSize={11} stroke="var(--muted-foreground)" width={40} />
                  <Tooltip formatter={money} contentStyle={{ background: 'var(--popover)', borderColor: 'var(--border)' }} />
                  <Bar dataKey="value" name="Protocol" fill="#9a5b4f" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            ) : <Empty />}
          </CardContent>
        </Card>
        <Card className="lg:col-span-2">
          <CardHeader><CardTitle>Comparație inventare lunare bucătărie</CardTitle><CardDescription>Ultimele 12 inventare finalizate</CardDescription></CardHeader>
          <CardContent className="h-56">
            {c?.kitchen_monthly.length ? (
              <ResponsiveContainer>
                <BarChart data={[...c.kitchen_monthly].map((d) => ({ ...d, label: formatDate(d.date) }))}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)" />
                  <XAxis dataKey="label" fontSize={11} stroke="var(--muted-foreground)" />
                  <YAxis tickFormatter={shortMoney} fontSize={11} stroke="var(--muted-foreground)" width={44} />
                  <Tooltip formatter={money} contentStyle={{ background: 'var(--popover)', borderColor: 'var(--border)' }} />
                  <Bar dataKey="value" name="Valoare stoc" fill="#c9a227" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            ) : <Empty />}
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-3 lg:grid-cols-3">
        <Card>
          <CardHeader><CardTitle>Produse sub stoc minim</CardTitle></CardHeader>
          <CardContent>
            {s.low_stock.items.length ? (
              <ul className="max-h-64 space-y-1 overflow-auto text-sm">
                {s.low_stock.items.map((i) => (
                  <li key={`${i.dept}-${i.product_name}`} className="flex justify-between gap-2">
                    <span className="truncate">{i.product_name} <span className="text-xs text-muted-foreground">({i.dept === 'bar' ? 'Bar' : 'Bucătărie'})</span></span>
                    <span className="tabular-nums text-warning">{formatNumber(i.qty)} / {formatNumber(i.min_stock)} {UNIT_SHORT[i.unit]}</span>
                  </li>
                ))}
              </ul>
            ) : <p className="text-sm text-muted-foreground">Niciun produs sub stocul minim.</p>}
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>Stocuri negative / diferențe</CardTitle><CardDescription>Necesită verificarea administratorului</CardDescription></CardHeader>
          <CardContent>
            {s.negative_stock.items.length ? (
              <ul className="max-h-64 space-y-1 overflow-auto text-sm">
                {s.negative_stock.items.map((i, n) => (
                  <li key={n} className="flex justify-between gap-2"><span className="truncate">{i.product_name} <span className="text-xs text-muted-foreground">({i.source})</span></span><span className="tabular-nums text-destructive">{formatNumber(i.qty)}</span></li>
                ))}
              </ul>
            ) : <p className="text-sm text-muted-foreground">Nu există stocuri negative.</p>}
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>Ultimul inventar bucătărie</CardTitle></CardHeader>
          <CardContent>
            {s.last_kitchen ? (
              <Link to={`/bucatarie/${s.last_kitchen.id}`} className="block">
                <p className="text-lg font-semibold">{formatDate(s.last_kitchen.date)}</p>
                <div className="mt-1 flex items-center gap-2"><SessionStatusBadge status={s.last_kitchen.status} /><span className="text-sm tabular-nums">{formatMoney(s.last_kitchen.value)}</span></div>
              </Link>
            ) : <p className="text-sm text-muted-foreground">Niciun inventar.</p>}
          </CardContent>
        </Card>
      </div>
    </div>
  )
}

function Empty() {
  return <div className="flex h-full min-h-24 items-center justify-center text-sm text-muted-foreground">Nu există încă date finalizate.</div>
}
