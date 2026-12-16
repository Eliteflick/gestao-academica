import { useState, type ReactNode } from 'react'
import { Ban, ChevronDown, KeyRound, ShieldOff, Trash2 } from 'lucide-react'
import { callFunction } from '../lib/supabase'
import { useMe } from '../contexts/Auth'
import { Alert, Button, Modal } from './ui'
import { actionsButton } from './UserActions'

export function TempPassword({ user, value, onClose }: { user: string; value: string; onClose: () => void }) {
  return (
    <Modal title="Senha temporária" onClose={onClose}>
      <p>Entregue a <b>{user}</b>. Ela aparece só agora e deve ser trocada no primeiro acesso.</p>
      <p className="my-4 rounded-lg bg-paper p-3 text-center font-mono text-xl select-all">{value}</p>
      <Button className="w-full" onClick={onClose}>Já anotei</Button>
    </Modal>
  )
}

/** Botão Ações da aba Equipe. Excluir e remover autenticador pedem confirmação na própria página. */
export function TeamActions({ userId, name, blocked, canAccount, canBlock, onRemoveMfa, onDelete, onPassword, onDone }: {
  userId: string; name: string; blocked: boolean; canAccount: boolean; canBlock: boolean
  onRemoveMfa?: () => void; onDelete?: () => void; onPassword: (p: string) => void; onDone: () => void
}) {
  const me = useMe()
  const [open, setOpen] = useState(false)
  const [ask, setAsk] = useState<'block' | 'unblock' | 'reset_password' | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const close = () => { if (!busy) { setOpen(false); setAsk(null); setError('') } }
  if (!canAccount && !onRemoveMfa && !onDelete) return null

  async function run() {
    setBusy(true); setError('')
    try {
      const r = await callFunction<{ temporaryPassword?: string }>('admin-accounts', { action: ask, userId, institutionId: me.inst })
      setOpen(false); setAsk(null)
      if (r.temporaryPassword) onPassword(r.temporaryPassword)
      onDone()
    } catch (e) { setError((e as Error).message) }
    setBusy(false)
  }
  const item = (label: string, icon: ReactNode, onClick: () => void, danger?: boolean) =>
    <button key={label} className={`flex w-full items-center gap-3 rounded-lg border border-[#e4e1d8] px-4 py-2.5 text-left font-semibold hover:bg-paper ${danger ? 'text-red-700' : ''}`} onClick={onClick}>{icon}{label}</button>
  const then = (f: () => void) => () => { close(); f() }
  return (
    <>
      <button className={actionsButton} onClick={() => setOpen(true)}>Ações<ChevronDown className="size-4" /></button>
      {open && (
        <Modal title={ask === 'reset_password' ? 'Gerar senha temporária?' : ask === 'block' ? 'Bloquear conta?' : ask === 'unblock' ? 'Desbloquear conta?' : name} onClose={close}>
          <div className="space-y-2 whitespace-normal">
            {!ask ? <>
              {canAccount && item('Nova senha', <KeyRound className="size-4 text-brand" />, () => setAsk('reset_password'))}
              {canAccount && canBlock && item(blocked ? 'Desbloquear conta' : 'Bloquear conta', <Ban className="size-4 text-brand" />, () => setAsk(blocked ? 'unblock' : 'block'))}
              {onRemoveMfa && item('Remover autenticador', <ShieldOff className="size-4" />, then(onRemoveMfa), true)}
              {onDelete && item('Excluir administrador', <Trash2 className="size-4" />, then(onDelete), true)}
            </> : <>
              <p><b>{name}</b></p>
              <p className="text-sm text-[#5d6477]">A ação fica registrada na auditoria.</p>
              {error && <Alert>{error}</Alert>}
              <div className="grid grid-cols-2 gap-2">
                <Button variant="ghost" disabled={busy} onClick={() => { setError(''); setAsk(null) }}>Voltar</Button>
                <Button busy={busy} onClick={run}>Confirmar</Button>
              </div>
            </>}
          </div>
        </Modal>
      )}
    </>
  )
}
