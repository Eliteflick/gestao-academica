import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { supabase } from '../lib/supabase'
import { useMe } from '../contexts/Auth'
import { Alert, Button, Field } from './ui'

export const audiences = { students: 'Alunos', teachers: 'Professores', both: 'Alunos e Professores' }
export type Audience = keyof typeof audiences
const options: [Audience, string][] = [['teachers', 'Todos os Professores ativos'], ['students', 'Todos os Alunos ativos'], ['both', 'Professores e Alunos ativos']]

/** Formulário de aviso, usado na tela inicial e na aba Avisos. Pede confirmação antes de enviar. */
export default function SendAnnouncement() {
  const me = useMe()
  const qc = useQueryClient()
  const [audience, setAudience] = useState<Audience | ''>('')
  const [message, setMessage] = useState('')
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [sent, setSent] = useState(false)

  async function send() {
    setBusy(true); setError('')
    const r = await supabase.from('announcements').insert({ institution_id: me.inst, audience, message: message.trim() })
    setBusy(false)
    if (r.error) return setError('Não foi possível enviar o aviso.')
    setMessage(''); setAudience(''); setConfirming(false); setSent(true)
    qc.invalidateQueries({ queryKey: ['announcements'] })
  }

  return (
    <div className="space-y-3">
      <fieldset className="flex flex-wrap gap-x-5 gap-y-2" disabled={confirming}>
        <legend className="mb-1 text-sm font-semibold">Enviar para</legend>
        {options.map(([key, label]) => (
          <label key={key} className="flex items-center gap-2"><input type="radio" name="audience" checked={audience === key} onChange={() => { setAudience(key); setSent(false) }} />{label}</label>
        ))}
      </fieldset>
      <Field label="Mensagem">
        <textarea className="field min-h-28" maxLength={1000} disabled={confirming} value={message} onChange={(e) => { setMessage(e.target.value); setSent(false) }} />
        <span className="block text-right text-sm text-[#5d6477]">{message.length}/1000</span>
      </Field>
      {sent && <Alert kind="ok">Aviso enviado.</Alert>}
      {error && <Alert>{error}</Alert>}
      {!confirming ? <Button disabled={!audience || !message.trim()} onClick={() => { setError(''); setSent(false); setConfirming(true) }}>Enviar aviso</Button> : <>
        <p>A mensagem vai aparecer para <b>{options.find(([k]) => k === audience)?.[1]}</b> no próximo acesso. O texto não pode ser editado depois.</p>
        <div className="flex flex-wrap gap-2">
          <Button variant="ghost" disabled={busy} onClick={() => setConfirming(false)}>Cancelar</Button>
          <Button busy={busy} onClick={send}>Sim, enviar</Button>
        </div>
      </>}
    </div>
  )
}
