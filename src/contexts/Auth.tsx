import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { supabase } from '../lib/supabase'
import { RECOVERY } from '../lib/recovery'

export type Role = 'master' | 'admin' | 'teacher' | 'student'
export type Me = { id: string; name: string; role: Role; inst: string; instName: string; perms: string[] }
type Stage = 'loading' | 'anon' | 'mfa-verify' | 'password' | 'mfa-enroll' | 'blocked' | 'ready'
type Ctx = { stage: Stage; me: Me | null; refresh: () => Promise<void>; signOut: () => Promise<void> }

const AuthContext = createContext<Ctx>(null!)
export const useAuth = () => useContext(AuthContext)
export const useMe = () => useAuth().me!
export const can = (me: Me, perm: string) => me.role === 'master' || me.perms.includes(perm) // o banco confere de novo, e no professor só vale nas turmas dele
export const isStaff = (me: Me) => me.role === 'master' || me.role === 'admin'

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<{ stage: Stage; me: Me | null }>({ stage: 'loading', me: null })
  const queryClient = useQueryClient()

  const refresh = useCallback(async () => {
    const { data: { session } } = await supabase.auth.getSession()
    if (!session) return setState({ stage: 'anon', me: null })
    const id = session.user.id
    const [p, m] = await Promise.all([
      supabase.from('profiles').select('full_name, account_status, must_change_password').eq('id', id).maybeSingle(),
      supabase.from('memberships').select('role, institution_id').eq('user_id', id).maybeSingle(),
    ])
    if (!p.data || !m.data || p.data.account_status !== 'active') return setState({ stage: 'blocked', me: null })
    const me: Me = { id, name: p.data.full_name, role: m.data.role, inst: m.data.institution_id, instName: '', perms: [] }
    const admin = me.role === 'master' || me.role === 'admin'
    const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel()
    const secondFactorPending = admin && aal?.currentLevel !== 'aal2'
    if (secondFactorPending && aal?.nextLevel === 'aal2') return setState({ stage: 'mfa-verify', me })
    if (p.data.must_change_password || sessionStorage.getItem(RECOVERY)) return setState({ stage: 'password', me })
    if (secondFactorPending) return setState({ stage: 'mfa-enroll', me })
    const [i, perms] = await Promise.all([
      supabase.from('institutions').select('name').eq('id', me.inst).maybeSingle(),
      supabase.from('admin_permissions').select('permission').eq('user_id', id),
    ])
    me.instName = i.data?.name ?? ''
    me.perms = perms.data?.map((x) => x.permission) ?? []
    setState({ stage: 'ready', me })
  }, [])

  const signOut = useCallback(async () => {
    await supabase.rpc('heartbeat', { p_leaving: true }) // sai do Monitor na hora
    await supabase.auth.signOut()
    queryClient.clear()
    sessionStorage.clear()
    setState({ stage: 'anon', me: null })
  }, [queryClient])

  useEffect(() => {
    refresh()
    const { data } = supabase.auth.onAuthStateChange((event) => {
      // fora do callback para não travar o cliente de autenticação
      if (event === 'SIGNED_IN' || event === 'SIGNED_OUT') setTimeout(refresh, 0)
    })
    return () => data.subscription.unsubscribe()
  }, [refresh])

  // avisa o Monitor que esta sessão está aberta
  useEffect(() => {
    if (state.stage !== 'ready') return
    const beat = () => void supabase.rpc('heartbeat', { p_leaving: false }).then(() => {})
    beat()
    const timer = window.setInterval(beat, 60_000)
    return () => window.clearInterval(timer)
  }, [state.stage])

  // encerra a sessão após 30 minutos sem uso
  useEffect(() => {
    if (state.stage !== 'ready') return
    let timer = window.setTimeout(signOut, 30 * 60_000)
    const reset = () => { window.clearTimeout(timer); timer = window.setTimeout(signOut, 30 * 60_000) }
    const events = ['pointerdown', 'keydown'] as const
    events.forEach((e) => window.addEventListener(e, reset))
    return () => { window.clearTimeout(timer); events.forEach((e) => window.removeEventListener(e, reset)) }
  }, [state.stage, signOut])

  return <AuthContext.Provider value={{ ...state, refresh, signOut }}>{children}</AuthContext.Provider>
}
