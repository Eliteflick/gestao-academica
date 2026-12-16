import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ok, supabase } from '../lib/supabase'
import { useMe } from '../contexts/Auth'
import { Alert, Badge, Button, Card, Field, Header, Modal, State, Table } from '../components/ui'

const audiences = { students: 'Alunos', teachers: 'Professores', both: 'Alunos e Professores' }
type Audience = keyof typeof audiences
type Row = { id: string; audience: Audience; message: string; created_at: string; ended_at: string | null; announcement_reads: { count: number }[] }

export default function Announcements() {
  const me = useMe()
  const [audience, setAudience] = useState<Audience | ''>('')
  const [message, setMessage] = useState('')
  const [confirming, setConfirming] = useState<'send' | Row | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [sent, setSent] = useState(false)
  const q = useQuery({
    queryKey: ['announcements'],
    queryFn: async () => ok(await supabase.from('announcements').select('id, audience, message, created_at, ended_at, announcement_reads(count)')
      .eq('institution_id', me.inst).order('created_at', { ascending: false }).limit(50)) as unknown as Row[],
  })

  async function confirm() {
    setBusy(true); setError('')
    const r = confirming === 'send'
      ? await supabase.from('announcements').insert({ institution_id: me.inst, audience, message: message.trim() })
      : await supabase.from('announcements').update({ ended_at: new Date().toISOString() }).eq('id', (confirming as Row).id)
    setBusy(false)
    if (r.error) return setError(confirming === 'send' ? 'Não foi possível enviar o aviso.' : 'Não foi possível encerrar o aviso.')
    if (confirming === 'send') { setMessage(''); setAudience(''); setSent(true) }
    setConfirming(null)
    q.refetch()
  }

  return (
    <>
      <Header title="Avisos" hint="Mensagens que aparecem quando o aluno ou o professor entra no sistema" />
      <Card className="mb-4 space-y-3">
        <fieldset className="flex flex-wrap gap-x-5 gap-y-2">
          <legend className="mb-1 text-sm font-semibold">Enviar para</legend>
          {(Object.keys(audiences) as Audience[]).map((key) => (
            <label key={key} className="flex items-center gap-2"><input type="radio" name="audience" checked={audience === key} onChange={() => { setAudience(key); setSent(false) }} />{key === 'both' ? 'Ambos' : audiences[key]}</label>
          ))}
        </fieldset>
        <Field label="Mensagem">
          <textarea className="field min-h-28" maxLength={1000} value={message} onChange={(e) => { setMessage(e.target.value); setSent(false) }} />
          <span className="block text-right text-sm text-[#5d6477]">{message.length}/1000</span>
        </Field>
        {sent && <Alert kind="ok">Aviso enviado.</Alert>}
        <Button disabled={!audience || !message.trim()} onClick={() => { setError(''); setSent(false); setConfirming('send') }}>Enviar aviso</Button>
      </Card>
      <Card>
        <h2 className="font-display mb-3 text-xl font-semibold">Avisos enviados</h2>
        <State q={q} empty={q.data?.length === 0} />
        {!!q.data?.length && (
          <Table head={['Mensagem', 'Para', 'Enviado em', 'Visualizaram', 'Situação']}>
            {q.data.map((a) => (
              <tr key={a.id}>
                <td className="max-w-md whitespace-pre-wrap break-words">{a.message}</td>
                <td>{audiences[a.audience]}</td>
                <td>{new Date(a.created_at).toLocaleDateString('pt-BR')}</td>
                <td>{a.announcement_reads[0]?.count ?? 0}</td>
                <td>{a.ended_at ? <Badge>Encerrado</Badge> : <><Badge tone="green">No ar</Badge>
                  <button className="ml-2 text-sm font-bold text-brand underline" onClick={() => { setError(''); setConfirming(a) }}>Encerrar</button></>}</td>
              </tr>
            ))}
          </Table>
        )}
      </Card>
      {confirming && (
        <Modal title={confirming === 'send' ? 'Enviar aviso?' : 'Encerrar aviso?'} onClose={() => !busy && setConfirming(null)}>
          <div className="space-y-3">
            <p>{confirming === 'send'
              ? <>A mensagem vai aparecer para <b>{audiences[audience as Audience]}</b> no próximo acesso. O texto não pode ser editado depois.</>
              : 'A mensagem deixa de aparecer para quem ainda não visualizou. Ela continua nesta lista.'}</p>
            {error && <Alert>{error}</Alert>}
            <div className="grid grid-cols-2 gap-2">
              <Button variant="ghost" disabled={busy} onClick={() => setConfirming(null)}>Cancelar</Button>
              <Button busy={busy} onClick={confirm}>{confirming === 'send' ? 'Sim, enviar' : 'Sim, encerrar'}</Button>
            </div>
          </div>
        </Modal>
      )}
    </>
  )
}
