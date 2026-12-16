import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Alert, Button, Field, Modal } from './ui'

/** Janela para corrigir um nome. `onSave` devolve a mensagem de erro, ou nada quando deu certo. */
export default function EditName({ title, current, onSave, onClose }: { title: string; current: string; onSave: (name: string) => Promise<string | undefined>; onClose: () => void }) {
  const qc = useQueryClient()
  const [name, setName] = useState(current)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function save() {
    setBusy(true); setError('')
    const failed = await onSave(name.trim())
    if (failed) { setError(failed); setBusy(false); return }
    await qc.invalidateQueries()
    onClose()
  }
  return (
    <Modal title={title} onClose={onClose}>
      <form className="space-y-3 whitespace-normal" onSubmit={(e) => { e.preventDefault(); save() }}>
        <Field label="Nome"><input className="field" autoFocus maxLength={120} value={name} onChange={(e) => setName(e.target.value)} /></Field>
        {error && <Alert>{error}</Alert>}
        <Button type="submit" className="w-full" busy={busy} disabled={name.trim().length < 2 || name.trim() === current} onClick={save}>Salvar</Button>
      </form>
    </Modal>
  )
}
