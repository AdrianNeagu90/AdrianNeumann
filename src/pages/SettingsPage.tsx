import { useEffect, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Loader2, Save } from 'lucide-react'
import { PageHeader, Loading } from '@/components/common/Page'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { NumberInput } from '@/components/common/NumberInput'
import { qk, useSettings } from '@/lib/queries'
import { supabase } from '@/lib/supabase'
import { toRomanianError } from '@/lib/errors'

type Values = {
  restaurant_name: string
  shift_default_days: number
  shift_max_days: number
  default_portion_ml: number
  bar_stock_source: string
  bar_sales_source: string
  kitchen_inventory_day: number
}

export default function SettingsPage() {
  const settings = useSettings()
  const qc = useQueryClient()
  const [v, setV] = useState<Values | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!settings.data) return
    const g = <T,>(k: string, d: T) => (settings.data!.find((s) => s.key === k)?.value as T) ?? d
    setV({
      restaurant_name: g('restaurant_name', 'Nord Bistro'),
      shift_default_days: Number(g('shift_default_days', 2)),
      shift_max_days: Number(g('shift_max_days', 7)),
      default_portion_ml: Number(g('default_portion_ml', 50)),
      bar_stock_source: g('bar_stock_source', 'bar_ture'),
      bar_sales_source: g('bar_sales_source', 'bar_ture'),
      kitchen_inventory_day: Number(g('kitchen_inventory_day', 1)),
    })
  }, [settings.data])

  if (settings.isLoading || !v) return <Loading />

  const save = async () => {
    if (v.shift_default_days < 1 || v.shift_max_days < v.shift_default_days) return toast.error('Durata maximă a turei trebuie să fie cel puțin egală cu durata implicită.')
    if (v.default_portion_ml <= 0) return toast.error('Cantitatea porției trebuie să fie mai mare decât zero.')
    setBusy(true)
    try {
      for (const [key, value] of Object.entries(v)) {
        const existing = settings.data!.find((s) => s.key === key)
        if (existing && JSON.stringify(existing.value) === JSON.stringify(value)) continue
        const res = existing
          ? await supabase.from('app_settings').update({ value }).eq('id', existing.id)
          : await supabase.from('app_settings').insert({ key, value })
        if (res.error) throw res.error
      }
      toast.success('Setările au fost salvate.')
      await qc.invalidateQueries({ queryKey: qk.settings })
    } catch (e) {
      toast.error(toRomanianError(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="max-w-4xl">
      <PageHeader title="Setări" description="Setări regionale: RON (lei), Europe/Bucharest, DD.MM.YYYY, virgulă zecimală."
        actions={<Button onClick={() => void save()} disabled={busy}>{busy ? <Loader2 className="animate-spin" /> : <Save />} Salvează</Button>} />
      <div className="grid gap-4">
        <Card>
          <CardHeader><CardTitle>Restaurant</CardTitle></CardHeader>
          <CardContent className="grid gap-1.5"><Label>Denumire</Label><Input value={v.restaurant_name} onChange={(e) => setV({ ...v, restaurant_name: e.target.value })} /></CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>Ture bar</CardTitle><CardDescription>O tură normală durează 2 zile; durata poate fi configurată.</CardDescription></CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            <div className="grid gap-1.5"><Label>Durată implicită (zile)</Label><NumberInput value={v.shift_default_days} maxDecimals={0} onValueChange={(n) => setV({ ...v, shift_default_days: n ?? 1 })} /></div>
            <div className="grid gap-1.5"><Label>Durată maximă (zile)</Label><NumberInput value={v.shift_max_days} maxDecimals={0} onValueChange={(n) => setV({ ...v, shift_max_days: n ?? 1 })} /></div>
            <div className="grid gap-1.5"><Label>Porție implicită pentru produsele la ML</Label><NumberInput value={v.default_portion_ml} onValueChange={(n) => setV({ ...v, default_portion_ml: n ?? 50 })} /></div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Surse autoritare (fără dublă numărare)</CardTitle>
            <CardDescription>Stocul fizic al barului este același în ambele module de bar. Indicatorii folosesc o singură sursă pentru a nu număra de două ori același stoc.</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            <div className="grid gap-1.5"><Label>Valoarea stocului bar provine din</Label>
              <Select value={v.bar_stock_source} onValueChange={(x) => setV({ ...v, bar_stock_source: x })}><SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value="bar_ture">Ultima tură închisă (stoc fizic numărat)</SelectItem><SelectItem value="bar_general">Ultimul inventar general bar finalizat</SelectItem></SelectContent></Select></div>
            <div className="grid gap-1.5"><Label>Vânzările bar provin din</Label>
              <Select value={v.bar_sales_source} onValueChange={(x) => setV({ ...v, bar_sales_source: x })}><SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value="bar_ture">Turele închise</SelectItem><SelectItem value="bar_general">Inventarele generale finalizate</SelectItem></SelectContent></Select></div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>Bucătărie</CardTitle><CardDescription>Inventarul standard se face în prima zi a lunii. Administratorul poate alege alte date.</CardDescription></CardHeader>
          <CardContent className="grid gap-1.5 sm:max-w-xs"><Label>Ziua standard a lunii</Label><NumberInput value={v.kitchen_inventory_day} maxDecimals={0} onValueChange={(n) => setV({ ...v, kitchen_inventory_day: n ?? 1 })} disabled /></CardContent>
        </Card>
      </div>
    </div>
  )
}
