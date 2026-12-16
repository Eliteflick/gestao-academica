import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { ok, supabase } from '../lib/supabase'
import { useMe } from '../contexts/Auth'
import { Alert, Button, Modal } from './ui'
import EditName from './EditName'

const link = 'text-sm font-bold text-brand underline'

/** Observação interna e ocultar/reexibir um aluno ou professor (telas de Master e Administrador) */
export default function UserExtras({ userId, name, hidden }: { userId: string; name: string; hidden: boolean }) {
  const me = useMe()
  const qc = useQueryClient()
  const [open, setOpen] = useState<'name' | 'note' | 'hide' | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const close = () => { setOpen(null); setError(''); setNote(null) }

  async function openNote() {
    setOpen('note')
    try {
      const row = ok(await supabase.from('staff_notes').select('note').eq('user_id', userId).maybeSingle()) as { note: string } | null
      setNote(row?.note ?? '')
    } catch { setError('Não foi possível carregar a observação.') }
  }
  async function save() {
    setBusy(true); setError('')
    const { error } = await supabase.from('staff_notes').upsert({ user_id: userId, institution_id: me.inst, note: note!.trim() })
    setBusy(false)
    if (error) return setError('Não foi possível salvar a observação.')
    close()
  }
  async function setHidden(value: boolean) {
    setBusy(true); setError('')
    const { error } = await supabase.rpc('set_hidden', { p_user: userId, p_hidden: value })
    setBusy(false)
    if (error) return setError('Não foi possível concluir.')
    close(); await qc.invalidateQueries()
  }

  return (
    <>
      <button className={link} onClick={() => setOpen('name')}>Editar nome</button>
      <button className={link} onClick={openNote}>Observação</button>
      {hidden
        ? <button className={link} disabled={busy} onClick={() => setHidden(false)}>Reexibir</button>
        : <button className={link} onClick={() => setOpen('hide')}>Ocultar</button>}
      {error && !open && <span role="alert" className="text-sm text-red-700">{error}</span>}
      {open === 'name' && (
        <EditName title="Editar nome" current={name} onClose={close}
          onSave={async (value) => (await supabase.rpc('set_full_name', { p_user: userId, p_name: value })).error ? 'Não foi possível salvar o nome.' : undefined} />
      )}
      {open === 'note' && (
        <Modal title={`Observação: ${name}`} onClose={close}>
          <div className="space-y-3 whitespace-normal">
            <textarea className="field min-h-32" aria-label="Observação" maxLength={2000} disabled={note === null} value={note ?? ''} onChange={(e) => setNote(e.target.value)} />
            <p className="text-sm text-[#5d6477]">Visível apenas para Master e Administrador.</p>
            {error && <Alert>{error}</Alert>}
            <Button className="w-full" busy={busy} disabled={note === null} onClick={save}>Salvar</Button>
          </div>
        </Modal>
      )}
      {open === 'hide' && (
        <Modal title="Ocultar usuário" onClose={close}>
          <div className="space-y-3 whitespace-normal">
            <p>Tem certeza que deseja ocultar <b>{name}</b>?</p>
            <p className="text-sm text-[#5d6477]">O nome sai desta lista e pode ser reexibido em “Ver ocultos”. Acesso e notas não mudam; para impedir o acesso, use “Bloquear”.</p>
            {error && <Alert>{error}</Alert>}
            <div className="grid grid-cols-2 gap-2">
              <Button variant="ghost" onClick={close}>Cancelar</Button>
              <Button busy={busy} onClick={() => setHidden(true)}>Sim, ocultar</Button>
            </div>
          </div>
        </Modal>
      )}
    </>
  )
}
