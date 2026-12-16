import { supabase } from './supabase'

export const RECOVERY = 'recovery' // sessão aberta pelo link do e-mail: falta criar a senha nova
export const LINK_ERROR = 'recovery-error'

/** O link do e-mail volta com os dados no "#", antes do roteador. Lê, limpa o endereço e abre a sessão. */
export async function openRecoveryLink() {
  const params = new URLSearchParams(window.location.hash.slice(1))
  const access_token = params.get('access_token')
  const refresh_token = params.get('refresh_token')
  const failed = params.has('error_code')
  if (!failed && !(access_token && refresh_token && params.get('type') === 'recovery')) return
  window.history.replaceState(null, '', `${window.location.pathname}#/`) // tira o token da barra e do histórico
  if (!failed) {
    const { error } = await supabase.auth.setSession({ access_token: access_token!, refresh_token: refresh_token! })
    if (!error) return sessionStorage.setItem(RECOVERY, '1')
  }
  sessionStorage.setItem(LINK_ERROR, '1')
}
