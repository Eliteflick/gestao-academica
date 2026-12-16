import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useSearchParams } from 'react-router-dom'
import { ok, supabase } from '../lib/supabase'
import { can, useMe } from '../contexts/Auth'
import { useClasses, useClassPeriods, useClassSubjects, useRoster } from '../lib/queries'
import { fmt, parseGrade, statusLabel, statusTone } from '../domain/grades'
import { ClassPicker } from '../components/ClassPicker'
import { Alert, Badge, Button, Card, Field, Header, Modal, State, Table } from '../components/ui'

type Target = { enrollment: string; name: string; type: 'semester' | 'final'; period: string | null; current: number | null }

export default function Results() {
  const me = useMe()
  const qc = useQueryClient()
  const [params] = useSearchParams()
  const [classId, setClassId] = useState(params.get('turma') ?? '')
  const [csId, setCsId] = useState(params.get('disciplina') ?? '')
  const [target, setTarget] = useState<Target | null>(null)
  const [value, setValue] = useState('')
  const [why, setWhy] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const cls = useClasses().data?.find((c) => c.id === classId)
  const subjects = useClassSubjects(classId)
  const periods = useClassPeriods(cls)
  const roster = useRoster(classId)
  const results = useQuery({
    queryKey: ['results', csId], enabled: !!csId,
    queryFn: async () => ({
      periods: ok(await supabase.from('period_results').select('enrollment_id, period_id, average, recovery_grade, final_average').eq('class_subject_id', csId).is('superseded_at', null)),
      annual: ok(await supabase.from('academic_results').select('enrollment_id, annual_average, recovery_grade, final_average, final_status').eq('class_subject_id', csId).is('superseded_at', null)),
    }),
  })
  const rule = periods.data?.rule
  const min = Number(rule?.minimum_average ?? 6)
  const semesters = periods.data?.periods.filter((p) => p.kind === 'semester') ?? []
  const writer = me.role === 'teacher' || can(me, 'edit_grades')
  // professor precisa justificar apenas ao corrigir uma recuperação já lançada
  const needsWhy = !!target && (me.role !== 'teacher' || target.current !== null)

  const open = (t: Target) => { setTarget(t); setValue(t.current === null ? '' : fmt(t.current)); setWhy(''); setError('') }
  async function save() {
    const p = parseGrade(value, Number(rule.maximum_grade))
    if (p.value === null) return setError(p.error ?? 'Informe a nota')
    setBusy(true)
    const { error } = await supabase.rpc('save_recovery', { p_enrollment: target!.enrollment, p_class_subject: csId, p_type: target!.type, p_period: target!.period, p_value: p.value, p_justification: why || null })
    setBusy(false)
    if (error) return setError(error.message)
    setTarget(null); qc.invalidateQueries({ queryKey: ['results', csId] })
  }

  return (
    <>
      <Header title="Médias e recuperação" hint="As médias aparecem depois que o período é encerrado." />
      <Card className="mb-4 grid gap-4 md:grid-cols-2">
        <ClassPicker value={classId} onChange={(v) => { setClassId(v); setCsId('') }} />
        <Field label="Disciplina">
          <select className="field" value={csId} disabled={!classId} onChange={(e) => setCsId(e.target.value)}>
            <option value="">Escolha</option>{subjects.data?.map((s) => <option key={s.id} value={s.id}>{s.subjects.name}</option>)}
          </select>
        </Field>
      </Card>
      {csId && (
        <Card>
          <State q={results} />
          {results.data && (
            <Table head={['Aluno', ...semesters.map((s) => s.name), 'Média anual', 'Média final', 'Resultado']}>
              {roster.data?.map((r) => {
                const a = results.data.annual.find((x) => x.enrollment_id === r.id)
                return (
                  <tr key={r.id}>
                    <td className="font-semibold">{r.name}</td>
                    {semesters.map((s) => {
                      const pr = results.data.periods.find((x) => x.enrollment_id === r.id && x.period_id === s.id)
                      if (!pr) return <td key={s.id}>—</td>
                      const eligible = writer && rule.semester_recovery !== 'nenhuma' && Number(pr.average) < min
                      return (
                        <td key={s.id} className={Number(pr.final_average) < min ? 'bg-yellow-100' : ''}>
                          <b>{fmt(pr.final_average)}</b>
                          {pr.recovery_grade !== null && <span className="block text-xs text-[#5d6477]">média {fmt(pr.average)}, recup. {fmt(pr.recovery_grade)}</span>}
                          {eligible && <button className="block text-xs font-bold text-brand underline" onClick={() => open({ enrollment: r.id, name: r.name, type: 'semester', period: s.id, current: pr.recovery_grade })}>{pr.recovery_grade === null ? 'Lançar recuperação' : 'Corrigir recuperação'}</button>}
                        </td>
                      )
                    })}
                    <td>{a ? fmt(a.annual_average) : '—'}</td>
                    <td>
                      {a ? <b>{fmt(a.final_average)}</b> : '—'}
                      {a && writer && Number(a.annual_average) < min && <button className="block text-xs font-bold text-brand underline" onClick={() => open({ enrollment: r.id, name: r.name, type: 'final', period: null, current: a.recovery_grade })}>{a.recovery_grade === null ? 'Lançar recuperação final' : 'Corrigir recuperação final'}</button>}
                    </td>
                    <td>{a ? <Badge tone={statusTone[a.final_status as keyof typeof statusTone]}>{statusLabel[a.final_status]}</Badge> : <Badge>Em andamento</Badge>}</td>
                  </tr>
                )
              })}
            </Table>
          )}
        </Card>
      )}
      {target && (
        <Modal title={`Recuperação ${target.type === 'final' ? 'final' : 'do semestre'}: ${target.name}`} onClose={() => setTarget(null)}>
          <div className="space-y-3">
            <Field label="Nota da recuperação"><input className="field" inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} /></Field>
            {needsWhy && <Field label="Justificativa (mínimo 10 caracteres)"><textarea className="field" value={why} onChange={(e) => setWhy(e.target.value)} /></Field>}
            {error && <Alert>{error}</Alert>}
            <Button className="w-full" busy={busy} disabled={needsWhy && why.trim().length < 10} onClick={save}>Salvar</Button>
          </div>
        </Modal>
      )}
    </>
  )
}
