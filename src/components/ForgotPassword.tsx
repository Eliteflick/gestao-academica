import { useState, type FormEvent } from 'react'
import { supabase } from '../lib/supabase'
import { Alert, Button, Field, Modal } from './ui'

export default function ForgotPassword({ initial, onClose }: { initial: string; onClose: () => void }) {
  const [email, setEmail] = useState(initial)
  const [busy, setBusy] = useState(false)
  const [sent, setSent] = useState(false)
  const [error, setError] = useState('')

  async function send(e: FormEvent) {
    e.preventDefault()
    setBusy(true); setError('')
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: window.location.origin + window.location.pathname })
    setBusy(false)
    if (error?.status === 429) return setError('Muitos pedidos. Aguarde alguns minutos e tente de novo.')
    if (error && !error.status) return setError('Sem conexão com o servidor.')
    setSent(true) // mesma resposta exista ou não a conta, para não revelar quem está cadastrado
  }

  return (
    <Modal title="Recuperar senha" onClose={onClose}>
      {sent ? (
        <div className="space-y-3">
          <Alert kind="info">Se este e-mail estiver cadastrado, você receberá um link para criar uma senha nova. Confira também a caixa de spam.</Alert>
          <Button className="w-full" onClick={onClose}>Voltar</Button>
        </div>
      ) : (
        <form onSubmit={send} className="space-y-3">
          <p className="text-sm">Informe o e-mail da sua conta. Administradores também precisarão do código do aplicativo autenticador.</p>
          <Field label="E-mail da conta"><input className="field" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
          {error && <Alert>{error}</Alert>}
          <Button type="submit" busy={busy} disabled={!/^\S+@\S+\.\S+$/.test(email.trim())} className="w-full">Enviar link</Button>
        </form>
      )}
    </Modal>
  )
}
