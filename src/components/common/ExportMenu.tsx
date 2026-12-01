import { useState } from 'react'
import { Download, FileSpreadsheet, FileText, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import type { ReportDoc } from '@/lib/export/model'
import { toRomanianError } from '@/lib/errors'

export function ExportMenu({ build, disabled, label = 'Export' }: { build: () => ReportDoc | Promise<ReportDoc>; disabled?: boolean; label?: string }) {
  const [busy, setBusy] = useState(false)
  const run = async (kind: 'xlsx' | 'pdf') => {
    setBusy(true)
    try {
      const doc = await build()
      if (kind === 'xlsx') await (await import('@/lib/export/xlsx')).exportXlsx(doc)
      else await (await import('@/lib/export/pdf')).exportPdf(doc)
      toast.success(kind === 'xlsx' ? 'Fișierul Excel a fost generat.' : 'Fișierul PDF a fost generat.')
    } catch (e) {
      toast.error(`Exportul a eșuat: ${toRomanianError(e)}`)
    } finally {
      setBusy(false)
    }
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" disabled={disabled || busy} data-testid="export-menu">
          {busy ? <Loader2 className="animate-spin" /> : <Download />} {label}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onSelect={() => void run('xlsx')}><FileSpreadsheet /> Excel (.xlsx)</DropdownMenuItem>
        <DropdownMenuItem onSelect={() => void run('pdf')}><FileText /> PDF</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
