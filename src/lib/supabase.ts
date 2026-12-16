import { createClient, FunctionsHttpError } from '@supabase/supabase-js'

// Valores públicos (protegidos por RLS). Nunca colocar secret key aqui.
const url = import.meta.env.VITE_SUPABASE_URL ?? 'https://kgtzthwnajlqqjfsnkfe.supabase.co'
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? 'sb_publishable_whalKenVLrP-M94nEh8P0g_4MMcLicI'

// sessionStorage: a sessão termina ao fechar o navegador (computadores compartilhados)
export const supabase = createClient(url, key, { auth: { storage: window.sessionStorage, detectSessionInUrl: false } })

export function ok<T>(r: { data: T; error: { message: string } | null }): NonNullable<T> {
  if (r.error) throw new Error(r.error.message)
  return r.data as NonNullable<T>
}

export async function callFunction<T>(name: string, body: object): Promise<T> {
  const { data, error } = await supabase.functions.invoke(name, { body })
  if (error) {
    if (error instanceof FunctionsHttpError) {
      const detail = await error.context.json().catch(() => null)
      throw new Error(detail?.error ?? 'Não foi possível concluir')
    }
    throw new Error('Sem conexão com o servidor')
  }
  return data as T
}
