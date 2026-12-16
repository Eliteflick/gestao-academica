import { useState } from 'react'
import { callFunction } from '../lib/supabase'
import { useMe } from '../contexts/Auth'
import { Alert, Button, Modal } from './ui'
import UserExtras from './UserExtras'

export function TempPassword({ user, value, onClose }: { user: string; value: string; onClose: () => void }) {
  return (
    <Modal title="Senha temporária" onClose={onClose}>
      <p>Entregue a <b>{user}</b>. Ela aparece só agora e deve ser trocada no primeiro acesso.</p>
      <p className="my-4 rounded-lg bg-paper p-3 text-center font-mono text-xl select-all">{value}</p>
      <Button className="w-full" onClick={onClose}>Já anotei</Button>
    </Modal>
  )
}

export function AccountActions({ userId, blocked, canBlock, extrasFor, hidden = false, onPassword, onDone }:
  { userId: string; blocked: boolean; canBlock: boolean; extrasFor?: string; hidden?: boolean; onPassword: (p: string) => void; onDone: () => void }) {
  const me = useMe()
  const [ask, setAsk] = useState<'block' | 'unblock' | 'reset_password' | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const title = { block: 'Bloquear conta', unblock: 'Desbloquear conta', reset_password: 'Gerar senha temporária' }

  async function run() {
    setBusy(true); setError('')
    try {
      const r = await callFunction<{ temporaryPassword?: string }>('admin-accounts', { action: ask, userId, institutionId: me.inst })
      setAsk(null)
      if (r.temporaryPassword) onPassword(r.temporaryPassword)
      onDone()
    } catch (e) { setError((e as Error).message) }
    setBusy(false)
  }
  const link = 'text-sm font-bold text-brand underline'
  return (
    <span className="flex gap-3 whitespace-nowrap">
      <button className={link} onClick={() => setAsk('reset_password')}>Nova senha</button>
      {canBlock && <button className={link} onClick={() => setAsk(blocked ? 'unblock' : 'block')}>{blocked ? 'Desbloquear' : 'Bloquear'}</button>}
      {extrasFor && <UserExtras userId={userId} name={extrasFor} hidden={hidden} />}
      {ask && (
        <Modal title={title[ask]} onClose={() => setAsk(null)}>
          <div className="space-y-3 whitespace-normal">
            <p>Confirma a ação? Ela fica registrada na auditoria.</p>
            {error && <Alert>{error}</Alert>}
            <Button className="w-full" busy={busy} onClick={run}>Confirmar</Button>
          </div>
        </Modal>
      )}
    </span>
  )
}
