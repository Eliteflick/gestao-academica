import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { can, useMe } from '../contexts/Auth'
import { supabase } from '../lib/supabase'
import { useClasses, useClassPeriods, useClosures, type Period } from '../lib/queries'
import { ClassPicker } from '../components/ClassPicker'
import { Alert, Badge, Button, Card, Field, Header, Modal, State, Table } from '../components/ui'

export default function Closing() {
  const me = useMe()
  const qc = useQueryClient()
  const [classId, setClassId] = useState('')
  const cls = useClasses().data?.find((c) => c.id === classId)
  const periods = useClassPeriods(cls)
  const closures = useClosures(classId)
  const [action, setAction] = useState<{ period: Period; reopen: boolean } | null>(null)
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null)

  async function run() {
    const { period, reopen } = action!
    setBusy(true)
    const { error } = reopen
      ? await supabase.rpc('reopen_period', { p_period: period.id, p_class: classId, p_reason: reason })
      : await supabase.rpc('close_period', { p_period: period.id, p_class: classId })
    setBusy(false); setAction(null); setReason('')
    setMessage(error ? { kind: 'error', text: error.message } : { kind: 'ok', text: reopen ? `${period.name} reaberto.` : `${period.name} encerrado e médias calculadas.` })
    qc.invalidateQueries()
  }

  return (
    <>
      <Header title="Encerramento" hint="Encerrar calcula as médias e bloqueia novos lançamentos no período." />
      <Card className="mb-4 max-w-sm"><ClassPicker value={classId} onChange={(v) => { setClassId(v); setMessage(null) }} /></Card>
      {message && <div className="mb-4"><Alert kind={message.kind}>{message.text}</Alert></div>}
      {classId && (
        <Card>
          <State q={periods} />
          <Table head={['Período', 'Situação', '']}>
            {periods.data?.periods.map((p) => {
              const closed = closures.data?.some((c) => c.period_id === p.id)
              return (
                <tr key={p.id}>
                  <td className={p.parent_id ? 'pl-8' : 'font-bold'}>{p.name}</td>
                  <td>{closed ? <Badge tone="blue">Fechado</Badge> : <Badge tone="green">Aberto</Badge>}</td>
                  <td className="text-right">
                    {!closed && can(me, 'close_periods') && <Button variant="ghost" onClick={() => setAction({ period: p, reopen: false })}>Encerrar</Button>}
                    {closed && me.role === 'master' && <Button variant="danger" onClick={() => setAction({ period: p, reopen: true })}>Reabrir</Button>}
                  </td>
                </tr>
              )
            })}
          </Table>
        </Card>
      )}
      {action && (
        <Modal title={`${action.reopen ? 'Reabrir' : 'Encerrar'} ${action.period.name}`} onClose={() => setAction(null)}>
          <div className="space-y-4">
            <p>{action.reopen ? 'As médias atuais vão para o histórico e serão recalculadas no próximo encerramento.' : 'Só é possível encerrar sem notas obrigatórias pendentes.'}</p>
            {action.reopen && <Field label="Justificativa (mínimo 10 caracteres)"><textarea className="field" value={reason} onChange={(e) => setReason(e.target.value)} /></Field>}
            <Button className="w-full" busy={busy} disabled={action.reopen && reason.trim().length < 10} onClick={run}>Confirmar</Button>
          </div>
        </Modal>
      )}
    </>
  )
}
