import { useQuery } from '@tanstack/react-query'
import { supabase } from './supabase'
import type { AppSetting, Category, CategoryScope, Product, Supplier } from './types'
import { collator } from './format'

export const qk = {
  categories: ['categories'] as const,
  products: ['products'] as const,
  suppliers: ['suppliers'] as const,
  settings: ['settings'] as const,
}

export async function fetchAll<T>(build: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>, pageSize = 1000): Promise<T[]> {
  const out: T[] = []
  for (let page = 0; ; page++) {
    const { data, error } = await build(page * pageSize, page * pageSize + pageSize - 1)
    if (error) throw error
    out.push(...(data ?? []))
    if (!data || data.length < pageSize) break
  }
  return out
}

export function useCategories(scope?: CategoryScope) {
  return useQuery({
    queryKey: qk.categories,
    queryFn: async () => {
      const { data, error } = await supabase.from('categories').select('*').order('scope').order('sort_order').order('name')
      if (error) throw error
      return data as Category[]
    },
    select: (rows) => (scope ? rows.filter((r) => r.scope === scope) : rows),
  })
}

export function useProducts() {
  return useQuery({
    queryKey: qk.products,
    queryFn: async () => {
      const rows = await fetchAll<Product>((a, b) => supabase.from('products').select('*').order('name').range(a, b))
      return rows.sort((x, y) => collator.compare(x.name, y.name))
    },
  })
}

export function useSuppliers(enabled = true) {
  return useQuery({
    queryKey: qk.suppliers,
    enabled,
    queryFn: async () => {
      const { data, error } = await supabase.from('suppliers').select('*').order('name')
      if (error) throw error
      return data as Supplier[]
    },
  })
}

export function useSettings() {
  return useQuery({
    queryKey: qk.settings,
    queryFn: async () => {
      const { data, error } = await supabase.from('app_settings').select('*').order('key')
      if (error) throw error
      return data as AppSetting[]
    },
    staleTime: 60_000,
  })
}

export function settingValue<T>(settings: AppSetting[] | undefined, key: string, fallback: T): T {
  const s = settings?.find((x) => x.key === key)
  return (s?.value as T) ?? fallback
}
