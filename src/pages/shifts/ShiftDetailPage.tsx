import { Link, Navigate, useParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { ArrowLeft } from 'lucide-react'
import { Loading, ErrorState } from '@/components/common/Page'
import { useAuth } from '@/hooks/useAuth'
import { supabase } from '@/lib/supabase'
import type { Shift } from '@/lib/types'
import { ShiftWorkspace } from './ShiftWorkspace'

export default function ShiftDetailPage() {
  const { id = '' } = useParams()
  const { can } = useAuth()
  const q = useQuery({
    queryKey: ['shift', id],
    queryFn: async () => {
      const { data, error } = await supabase.from('bar_shifts').select('*').eq('id', id).maybeSingle()
      if (error) throw error
      return data as Shift | null
    },
  })
  if (q.isLoading) return <Loading />
  if (q.error) return <ErrorState error={q.error} />
  // Barmanul vede doar tura curentă: o tură închisă nu îi mai este accesibilă (RLS).
  if (!q.data) return <Navigate to="/bar/ture" replace />
  return (
    <div>
      {can('bar_shifts.history') && <Link to="/bar/ture" className="mb-2 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="h-4 w-4" /> Istoric ture</Link>}
      <ShiftWorkspace shift={q.data} onChanged={() => void q.refetch()} />
    </div>
  )
}
