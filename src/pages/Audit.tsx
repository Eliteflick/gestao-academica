import { useState } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { ok, supabase } from '../lib/supabase'
import { isStaff, useMe } from '../contexts/Auth'
import { exportAuditPdf } from '../lib/classPdf'
import { roleLabel } from '../domain/grades'
import { Alert, Button, Card, Field, Header, State, Table } from '../components/ui'

const PAGE = 25
type Log = { id: number; occurred_at: string; actor_id: string | null; actor_role: string | null; action: string; table_name: string; old_data: Record<string, unknown> | null; new_data: Record<string, unknown> | null; justification: string | null }
export const tables: Record<string, string> = { grades: 'Notas', recovery_grades: 'Recuperação', academic_closures: 'Encerramentos', period_results: 'Médias de período', academic_results: 'Resultados finais', students: 'Alunos', enrollments: 'Matrículas', classes: 'Turmas', assessments: 'Avaliações', profiles: 'Contas', memberships: 'Perfis', admin_permissions: 'Permissões', academic_rules: 'Regras', auth: 'Acessos', announcements: 'Avisos' }
const actions: Record<string, string> = { INSERT: 'Criou', UPDATE: 'Alterou', DELETE: 'Removeu', LOGIN: 'Entrou', LOGIN_FALHOU: 'Falha de acesso', MFA_REMOVIDO: 'Removeu autenticador' }

function summary(l: Log) {
  const after = l.new_data ?? l.old_data ?? {}
  const skip = ['id', 'institution_id', 'updated_at', 'created_at', 'version', 'inputs', 'entered_by', 'calculated_at']
  const keys = Object.keys(after).filter((k) => !skip.includes(k) && !k.endsWith('_id') && after[k] !== null && (l.action !== 'UPDATE' || JSON.stringify(l.old_data?.[k]) !== JSON.stringify(after[k])))
  return keys.slice(0, 4).map((k) => (l.action === 'UPDATE' ? `${k}: ${l.old_data?.[k] ?? 'vazio'} → ${after[k]}` : `${k}: ${after[k]}`)).join('; ')
}

const MAX_EXPORT = 5000

async function fetchLogs(inst: string, table: string, from: string, to: string, limit: number, offset: number) {
  const rows = ok(await supabase.rpc('audit_search', { p_institution: inst, p_table: table || null, p_record: null, p_limit: limit, p_offset: offset, p_from: from || null, p_to: to || null })) as Log[]
  const ids = [...new Set(rows.map((r) => r.actor_id).filter(Boolean))] as string[]
  const people = ids.length ? ok(await supabase.from('profiles').select('id, full_name').in('id', ids)) : []
  return { rows, names: new Map(people.map((p) => [p.id, p.full_name])) }
}
const who = (l: Log, names: Map<string, string>) => (l.actor_id && names.get(l.actor_id)) || (l.table_name === 'auth' ? '—' : 'Sistema')
const what = (l: Log) => `${actions[l.action] ?? l.action} · ${tables[l.table_name] ?? l.table_name}`
const day = (iso: string) => iso.split('-').reverse().join('/')

export default function Audit() {
  const me = useMe()
  const [table, setTable] = useState('')
  const [page, setPage] = useState(0)
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [exporting, setExporting] = useState(false)
  const [message, setMessage] = useState('')
  const inverted = !!from && !!to && from > to
  const q = useQuery({
    queryKey: ['audit', table, from, to, page], placeholderData: keepPreviousData, enabled: !inverted,
    queryFn: () => fetchLogs(me.inst, table, from, to, PAGE, page * PAGE),
  })

  async function exportPdf() {
    setExporting(true); setMessage('')
    try {
      const seen = new Map<number, Log>() // registros novos durante a leitura empurram as páginas; o id evita repetição
      const names = new Map<string, string>()
      for (let offset = 0; seen.size <= MAX_EXPORT; offset += 200) {
        const batch = await fetchLogs(me.inst, table, from, to, 200, offset)
        batch.rows.forEach((l) => seen.set(l.id, l))
        batch.names.forEach((v, k) => names.set(k, v))
        if (batch.rows.length < 200) break
      }
      if (!seen.size) setMessage('Não há registros no período escolhido.')
      else if (seen.size > MAX_EXPORT) setMessage(`São mais de ${MAX_EXPORT} registros. Escolha um período menor.`)
      else await exportAuditPdf(
        [...seen.values()].map((l) => [new Date(l.occurred_at).toLocaleString('pt-BR'), who(l, names), what(l), summary(l), l.justification ?? '']),
        me.instName || 'Colégio Santo Antônio',
        `Período: ${from ? day(from) : 'início'} a ${to ? day(to) : 'hoje'} · ${table ? tables[table] : 'Todos os assuntos'}`,
      )
    } catch { setMessage('Não foi possível gerar o PDF.') }
    setExporting(false)
  }
  return (
    <>
      <Header title="Auditoria" hint={me.role === 'teacher' ? 'Suas alterações de notas.' : 'Registros que não podem ser editados nem apagados.'} />
      <Card className="space-y-3">
        <div className="flex flex-wrap items-end gap-3">
          <Field label="Assunto">
            <select className="field" value={table} onChange={(e) => { setTable(e.target.value); setPage(0) }}>
              <option value="">Todos os assuntos</option>{Object.entries(tables).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </Field>
          <Field label="De (dia/mês/ano)"><input type="date" className="field" value={from} onChange={(e) => { setFrom(e.target.value); setPage(0) }} /></Field>
          <Field label="Até (dia/mês/ano)"><input type="date" className="field" value={to} onChange={(e) => { setTo(e.target.value); setPage(0) }} /></Field>
          {(from || to) && <Button variant="ghost" onClick={() => { setFrom(''); setTo(''); setPage(0) }}>Limpar datas</Button>}
          {isStaff(me) && <Button busy={exporting} disabled={inverted} onClick={exportPdf}>Exportar PDF</Button>}
        </div>
        {inverted && <Alert>A data inicial é posterior à data final.</Alert>}
        {message && <Alert kind="info">{message}</Alert>}
        <State q={q} empty={q.data?.rows.length === 0} />
        {!!q.data?.rows.length && (
          <Table head={['Quando', 'Quem', 'Ação', 'Detalhe', 'Justificativa']}>
            {q.data.rows.map((l) => (
              <tr key={l.id} className="align-top text-sm">
                <td className="whitespace-nowrap">{new Date(l.occurred_at).toLocaleString('pt-BR')}</td>
                <td>{who(l, q.data.names)}{l.actor_role && <span className="block text-xs text-[#5d6477]">{roleLabel[l.actor_role]}</span>}</td>
                <td>{what(l)}</td>
                <td className="max-w-md break-words text-[#5d6477]">{summary(l)}</td>
                <td>{l.justification}</td>
              </tr>
            ))}
          </Table>
        )}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" disabled={page === 0} onClick={() => setPage(page - 1)}>Mais recentes</Button>
          <Button variant="ghost" disabled={(q.data?.rows.length ?? 0) < PAGE} onClick={() => setPage(page + 1)}>Mais antigas</Button>
        </div>
      </Card>
    </>
  )
}
