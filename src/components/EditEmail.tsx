import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { callFunction, ok, supabase } from '../lib/supabase'
import { useMe } from '../contexts/Auth'
import { Alert, Button, Field, Modal, State } from './ui'

/** E-mail do professor: é o login dele e o endereço da recuperação de senha. */
export default function EditEmail({ userId, name }: { userId: string; name: string }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button className="text-sm font-bold text-brand underline" onClick={() => setOpen(true)}>Editar e-mail</button>
      {open && <Form userId={userId} name={name} onClose={() => setOpen(false)} />}
    </>
  )
}

function Form({ userId, name, onClose }: { userId: string; name: string; onClose: () => void }) {
  const me = useMe()
  const qc = useQueryClient()
  const current = useQuery({
    queryKey: ['contact-email', userId],
    queryFn: async () => ok(await supabase.from('profile_private').select('contact_email').eq('user_id', userId))[0]?.contact_email ?? '',
  })
  const [typed, setTyped] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const email = (typed ?? current.data ?? '').trim().toLowerCase()

  async function save() {
    setBusy(true); setError('')
    try {
      await callFunction('admin-accounts', { action: 'change_email', userId, email, institutionId: me.inst })
      await qc.invalidateQueries({ queryKey: ['contact-email', userId] })
      onClose()
    } catch (e) { setError((e as Error).message); setBusy(false) }
  }

  return (
    <Modal title={`E-mail de ${name}`} onClose={onClose}>
      <div className="space-y-3 whitespace-normal">
        <State q={current} />
        {current.data !== undefined && (
          <>
            <p className="text-sm">O professor passa a entrar com o novo e-mail. A senha continua a mesma.</p>
            <Field label="E-mail"><input className="field" type="email" value={typed ?? current.data} onChange={(e) => setTyped(e.target.value)} /></Field>
            {error && <Alert>{error}</Alert>}
            <Button className="w-full" busy={busy} disabled={!/^\S+@\S+\.\S+$/.test(email) || email === current.data.toLowerCase()} onClick={save}>Salvar e-mail</Button>
          </>
        )}
      </div>
    </Modal>
  )
}
