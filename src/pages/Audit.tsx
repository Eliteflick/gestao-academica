import { useState } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { ok, supabase } from '../lib/supabase'
import { useMe } from '../contexts/Auth'
import { roleLabel } from '../domain/grades'
import { Button, Card, Header, State, Table } from '../components/ui'

const PAGE = 25
type Log = { id: number; occurred_at: string; actor_id: string | null; actor_role: string | null; action: string; table_name: string; old_data: Record<string, unknown> | null; new_data: Record<string, unknown> | null; justification: string | null }
export const tables: Record<string, string> = { grades: 'Notas', recovery_grades: 'Recuperação', academic_closures: 'Encerramentos', period_results: 'Médias de período', academic_results: 'Resultados finais', students: 'Alunos', enrollments: 'Matrículas', classes: 'Turmas', assessments: 'Avaliações', profiles: 'Contas', memberships: 'Perfis', admin_permissions: 'Permissões', academic_rules: 'Regras', auth: 'Acessos' }
const actions: Record<string, string> = { INSERT: 'Criou', UPDATE: 'Alterou', DELETE: 'Removeu', LOGIN: 'Entrou', LOGIN_FALHOU: 'Falha de acesso' }

function summary(l: Log) {
  const after = l.new_data ?? l.old_data ?? {}
  const skip = ['id', 'institution_id', 'updated_at', 'created_at', 'version', 'inputs', 'entered_by', 'calculated_at']
  const keys = Object.keys(after).filter((k) => !skip.includes(k) && !k.endsWith('_id') && after[k] !== null && (l.action !== 'UPDATE' || JSON.stringify(l.old_data?.[k]) !== JSON.stringify(after[k])))
  return keys.slice(0, 4).map((k) => (l.action === 'UPDATE' ? `${k}: ${l.old_data?.[k] ?? 'vazio'} → ${after[k]}` : `${k}: ${after[k]}`)).join('; ')
}

export default function Audit() {
  const me = useMe()
  const [table, setTable] = useState('')
  const [page, setPage] = useState(0)
  const q = useQuery({
    queryKey: ['audit', table, page], placeholderData: keepPreviousData,
    queryFn: async () => {
      const rows = ok(await supabase.rpc('audit_search', { p_institution: me.inst, p_table: table || null, p_record: null, p_limit: PAGE, p_offset: page * PAGE })) as Log[]
      const ids = [...new Set(rows.map((r) => r.actor_id).filter(Boolean))] as string[]
      const people = ids.length ? ok(await supabase.from('profiles').select('id, full_name').in('id', ids)) : []
      return { rows, names: new Map(people.map((p) => [p.id, p.full_name])) }
    },
  })
  return (
    <>
      <Header title="Auditoria" hint={me.role === 'teacher' ? 'Suas alterações de notas.' : 'Registros que não podem ser editados nem apagados.'} />
      <Card className="space-y-3">
        <select aria-label="Filtrar por assunto" className="field max-w-xs" value={table} onChange={(e) => { setTable(e.target.value); setPage(0) }}>
          <option value="">Todos os assuntos</option>{Object.entries(tables).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <State q={q} empty={q.data?.rows.length === 0} />
        {!!q.data?.rows.length && (
          <Table head={['Quando', 'Quem', 'Ação', 'Detalhe', 'Justificativa']}>
            {q.data.rows.map((l) => (
              <tr key={l.id} className="align-top text-sm">
                <td className="whitespace-nowrap">{new Date(l.occurred_at).toLocaleString('pt-BR')}</td>
                <td>{(l.actor_id && q.data.names.get(l.actor_id)) || (l.table_name === 'auth' ? '—' : 'Sistema')}{l.actor_role && <span className="block text-xs text-[#5d6477]">{roleLabel[l.actor_role]}</span>}</td>
                <td>{actions[l.action] ?? l.action} · {tables[l.table_name] ?? l.table_name}</td>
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
