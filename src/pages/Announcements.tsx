import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ok, supabase } from '../lib/supabase'
import { useMe } from '../contexts/Auth'
import { Alert, Badge, Button, Card, Header, Modal, State, Table } from '../components/ui'
import SendAnnouncement, { audiences, type Audience } from '../components/SendAnnouncement'

type Row = { id: string; audience: Audience; message: string; created_at: string; ended_at: string | null; announcement_reads: { count: number }[] }

export default function Announcements() {
  const me = useMe()
  const [ending, setEnding] = useState<Row | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const q = useQuery({
    queryKey: ['announcements'],
    queryFn: async () => ok(await supabase.from('announcements').select('id, audience, message, created_at, ended_at, announcement_reads(count)')
      .eq('institution_id', me.inst).order('created_at', { ascending: false }).limit(50)) as unknown as Row[],
  })

  async function end() {
    setBusy(true); setError('')
    const r = await supabase.from('announcements').update({ ended_at: new Date().toISOString() }).eq('id', ending!.id)
    setBusy(false)
    if (r.error) return setError('Não foi possível encerrar o aviso.')
    setEnding(null)
    q.refetch()
  }

  return (
    <>
      <Header title="Avisos" hint="Mensagens que aparecem quando o aluno ou o professor entra no sistema" />
      <Card className="mb-4"><SendAnnouncement /></Card>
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
                  <button className="ml-2 text-sm font-bold text-brand underline" onClick={() => { setError(''); setEnding(a) }}>Encerrar</button></>}</td>
              </tr>
            ))}
          </Table>
        )}
      </Card>
      {ending && (
        <Modal title="Encerrar aviso?" onClose={() => !busy && setEnding(null)}>
          <div className="space-y-3">
            <p>A mensagem deixa de aparecer para quem ainda não visualizou. Ela continua nesta lista.</p>
            {error && <Alert>{error}</Alert>}
            <div className="grid grid-cols-2 gap-2">
              <Button variant="ghost" disabled={busy} onClick={() => setEnding(null)}>Cancelar</Button>
              <Button busy={busy} onClick={end}>Sim, encerrar</Button>
            </div>
          </div>
        </Modal>
      )}
    </>
  )
}
