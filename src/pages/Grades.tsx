import { useEffect, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useSearchParams } from 'react-router-dom'
import { AlertCircle } from 'lucide-react'
import { ok, supabase } from '../lib/supabase'
import { can, isStaff, useMe } from '../contexts/Auth'
import { useClasses, useClassSubjects, useClosures, useRoster, type RosterLine } from '../lib/queries'
import { fmt, parseGrade } from '../domain/grades'
import { unpublished } from '../domain/pending'
import { ClassPicker } from '../components/ClassPicker'
import { Alert, Badge, Button, Card, Field, Header, Modal, State, Table } from '../components/ui'

type Assessment = { id: string; name: string; maximum_grade: number; period_id: string; academic_periods: { name: string; sequence: number; parent_id: string | null } }
type Grade = { enrollment_id: string; grade_value: number | null; status: string; version: number }
type Entry = { text: string; excused: boolean }

export default function Grades() {
  const me = useMe()
  const [params] = useSearchParams() // atalho vindo do painel
  const [classId, setClassId] = useState(params.get('turma') ?? '')
  const [csId, setCsId] = useState(params.get('disciplina') ?? '')
  const [asId, setAsId] = useState(params.get('avaliacao') ?? '')
  const classes = useClasses()
  const subjects = useClassSubjects(classId)
  const assessments = useQuery({
    queryKey: ['assessments', csId], enabled: !!csId,
    queryFn: async () => (ok(await supabase.from('assessments')
      .select('id, name, maximum_grade, period_id, academic_periods!assessments_period_id_institution_id_fkey(name, sequence, parent_id)')
      .eq('class_subject_id', csId).eq('status', 'active')) as unknown as Assessment[])
      .sort((a, b) => a.academic_periods.sequence - b.academic_periods.sequence || a.name.localeCompare(b.name, 'pt-BR', { numeric: true })),
  })
  const assessment = assessments.data?.find((a) => a.id === asId)

  return (
    <>
      <Header title="Lançar notas" hint="Campo em branco significa nota pendente, nunca zero." />
      <Card className="mb-4 grid gap-4 md:grid-cols-3">
        <ClassPicker value={classId} onChange={(v) => { setClassId(v); setCsId(''); setAsId('') }} />
        <Field label="Disciplina">
          <select className="field" value={csId} disabled={!classId} onChange={(e) => { setCsId(e.target.value); setAsId('') }}>
            <option value="">Escolha</option>{subjects.data?.map((s) => <option key={s.id} value={s.id}>{s.subjects.name}</option>)}
          </select>
        </Field>
        <Field label="Período e avaliação">
          <select className="field" value={asId} disabled={!csId} onChange={(e) => setAsId(e.target.value)}>
            <option value="">Escolha</option>{assessments.data?.map((a) => <option key={a.id} value={a.id}>{a.academic_periods.name}: {a.name}</option>)}
          </select>
        </Field>
      </Card>
      <State q={classes} />
      {assessment && <Sheet key={asId} classId={classId} assessment={assessment} staff={isStaff(me)} />}
    </>
  )
}

function Sheet({ classId, assessment, staff }: { classId: string; assessment: Assessment; staff: boolean }) {
  const qc = useQueryClient()
  const roster = useRoster(classId)
  const closures = useClosures(classId)
  const rule = useQuery({ queryKey: ['class-rule', classId], queryFn: async () => ok(await supabase.rpc('class_rule', { p_class: classId }))[0] as { minimum_average: number } })
  const grades = useQuery({ queryKey: ['grades', assessment.id], queryFn: async () => ok(await supabase.from('grades').select('enrollment_id, grade_value, status, version').eq('assessment_id', assessment.id)) as Grade[] })

  const published = useQuery({ queryKey: ['published', assessment.id], queryFn: async () => ok(await supabase.from('published_grades').select('enrollment_id, grade_value, status').eq('assessment_id', assessment.id)) as Omit<Grade, 'version'>[] })
  const [launching, setLaunching] = useState<string | null>(null) // id idempotente do salvamento que antecede o lançamento

  const draftKey = `rascunho:${assessment.id}`
  const [draft, setDraft] = useState<Record<string, Entry>>(() => { try { return JSON.parse(sessionStorage.getItem(draftKey) ?? '{}') } catch { return {} } })
  useEffect(() => sessionStorage.setItem(draftKey, JSON.stringify(draft)), [draft, draftKey])
  const [review, setReview] = useState<string | null>(null) // id idempotente do lote
  const [justification, setJustification] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null)

  const closed = !!closures.data?.some((c) => c.period_id === assessment.period_id || c.period_id === assessment.academic_periods.parent_id)
  const readOnly = !can(useMe(), 'edit_grades')
  const locked = closed || readOnly
  const max = Number(assessment.maximum_grade)
  const min = Number(rule.data?.minimum_average ?? 6)
  const current = (id: string) => grades.data?.find((g) => g.enrollment_id === id)
  const saved = (id: string): Entry => { const g = current(id); return { text: g?.grade_value == null ? '' : fmt(g.grade_value), excused: g?.status === 'excused' } }
  const entry = (id: string) => draft[id] ?? saved(id)

  const changes = (roster.data ?? []).flatMap((r) => {
    if (!draft[r.id]) return []
    const e = draft[r.id], p = parseGrade(e.excused ? '' : e.text, max), g = current(r.id)
    const status = e.excused ? 'excused' : p.value === null ? 'pending' : 'graded'
    const same = g ? g.status === status && (g.grade_value === null ? null : Number(g.grade_value)) === p.value : status === 'pending'
    return p.error || same ? [] : [{ r, status, value: p.value, version: g?.version ?? null }]
  })
  const hasErrors = Object.values(draft).some((e) => !e.excused && parseGrade(e.text, max).error)
  const label = (status: string, value: number | null) => (status === 'excused' ? 'Dispensada' : status === 'pending' ? 'Pendente' : fmt(value))

  // salvas no banco e ainda não vistas pelo aluno, mais as que estão só na tela
  const waiting = new Set(unpublished(
    (grades.data ?? []).map((g) => ({ ...g, assessment_id: assessment.id })),
    (published.data ?? []).map((g) => ({ ...g, assessment_id: assessment.id })),
  ).map((g) => g.enrollment_id))
  const toLaunch = (roster.data ?? []).flatMap((r) => {
    const change = changes.find((c) => c.r.id === r.id)
    if (!change && !waiting.has(r.id)) return []
    const g = current(r.id)
    return [{ r, status: change?.status ?? g!.status, value: change ? change.value : g!.grade_value }]
  })

  async function refresh() {
    await Promise.all([qc.invalidateQueries({ queryKey: ['grades', assessment.id] }), qc.invalidateQueries({ queryKey: ['published', assessment.id] })])
  }
  const saveChanges = (request: string) => supabase.rpc('save_grades', {
    p_assessment: assessment.id, p_justification: justification || null, p_request: request,
    p_items: changes.map((c) => ({ enrollment_id: c.r.id, status: c.status, grade_value: c.value, version: c.version })),
  })
  async function launch() {
    setBusy(true); setMessage(null)
    if (changes.length) {
      const { error } = await saveChanges(launching!)
      if (error) { setBusy(false); return setMessage({ kind: 'error', text: `${error.message || 'Falha de conexão'}. O rascunho foi mantido.` }) }
      setDraft({})
    }
    const { error } = await supabase.rpc('publish_grades', { p_assessment: assessment.id })
    await refresh()
    setBusy(false); setLaunching(null); setJustification('')
    setMessage(error ? { kind: 'error', text: 'As notas foram salvas, mas não lançadas. Clique em “Lançar notas” novamente.' } : { kind: 'ok', text: 'Notas lançadas. Os alunos já podem vê-las.' })
  }

  async function save() {
    setBusy(true); setMessage(null)
    const { error } = await saveChanges(review!)
    setBusy(false)
    if (error) return setMessage({ kind: 'error', text: `${error.message || 'Falha de conexão'}. O rascunho foi mantido.` })
    setReview(null); setDraft({}); setJustification('')
    setMessage({ kind: 'ok', text: 'Rascunho salvo. Os alunos só veem depois de “Lançar notas”.' })
    await refresh()
  }

  const set = (r: RosterLine, patch: Partial<Entry>) => { setMessage(null); setDraft((d) => ({ ...d, [r.id]: { ...entry(r.id), ...patch } })) }

  if (roster.isLoading || grades.isLoading || published.isLoading || roster.error || grades.error || published.error) {
    return <State q={roster.error || roster.isLoading ? roster : grades.error || grades.isLoading ? grades : published} />
  }
  return (
    <Card className="space-y-4">
      {readOnly && <Alert kind="info">Somente consulta: a permissão “Corrigir notas” está desmarcada para você. Fale com a administração.</Alert>}
      {closed && <Alert kind="info">Período encerrado. Para alterar, o Master precisa reabrir em “Encerramento”.</Alert>}
      {message && <Alert kind={message.kind}>{message.text}</Alert>}
      <Table head={['Aluno', 'Matrícula', `Nota (0 a ${fmt(max)})`, 'Situação', ...(staff ? ['Dispensar'] : [])]}>
        {roster.data!.map((r, i) => {
          const e = entry(r.id), p = parseGrade(e.excused ? '' : e.text, max)
          const low = p.value !== null && p.value < min
          return (
            <tr key={r.id} className={low ? 'bg-yellow-100' : ''}>
              <td className="font-semibold">{r.name}</td>
              <td className="text-[#5d6477]">{r.registration}</td>
              <td className="w-48">
                <input aria-label={`Nota de ${r.name}`} inputMode="decimal" data-row={i} disabled={locked || e.excused} value={e.text}
                  className={`field !w-28 text-right ${p.error ? '!border-red-500' : ''}`}
                  onChange={(ev) => set(r, { text: ev.target.value })}
                  onKeyDown={(ev) => { if (ev.key === 'Enter') document.querySelector<HTMLInputElement>(`input[data-row="${i + 1}"]`)?.focus() }} />
                {p.error && <span className="mt-1 flex items-center gap-1 text-sm text-red-700"><AlertCircle className="size-4" />{p.error}</span>}
              </td>
              <td>
                {e.excused ? <Badge tone="blue">Dispensada</Badge> : p.error ? <Badge tone="red">Corrigir</Badge> : p.value === null ? <Badge>Pendente</Badge> : waiting.has(r.id) || changes.some((c) => c.r.id === r.id) ? <Badge tone="yellow">Não lançada</Badge> : <Badge tone="green">Lançada</Badge>}
                {low && <span className="ml-2 text-xs font-bold">abaixo da média</span>}
                {changes.some((c) => c.r.id === r.id) && <span className="ml-2 text-xs font-bold text-brand">não salva</span>}
              </td>
              {staff && <td><input type="checkbox" aria-label={`Dispensar ${r.name}`} disabled={locked} checked={e.excused} onChange={(ev) => set(r, { excused: ev.target.checked, text: '' })} /></td>}
            </tr>
          )
        })}
      </Table>
      <div className="flex flex-wrap items-center justify-end gap-3">
        <span className="mr-auto text-sm text-[#5d6477]">{changes.length ? `${changes.length} alteração(ões) não salva(s)` : toLaunch.length ? `${toLaunch.length} nota(s) salva(s), ainda não lançada(s)` : 'Nada a lançar'}</span>
        <Button variant="ghost" disabled={!Object.keys(draft).length} onClick={() => setDraft({})}>Descartar</Button>
        <Button variant="ghost" disabled={!changes.length || hasErrors || locked} onClick={() => { setMessage(null); setReview(crypto.randomUUID()) }}>Salvar rascunho</Button>
        <Button disabled={!toLaunch.length || hasErrors || locked} onClick={() => { setMessage(null); setLaunching(crypto.randomUUID()) }}>Lançar notas</Button>
      </div>
      {launching && (
        <Modal title="Lançar notas?" onClose={() => !busy && setLaunching(null)}>
          <p className="mb-3">Confira antes de confirmar. Os alunos passam a ver estas notas de <b>{assessment.academic_periods.name}, {assessment.name}</b>.</p>
          <Table head={['Aluno', 'Nota que o aluno verá']}>
            {toLaunch.map((c) => <tr key={c.r.id}><td>{c.r.name}</td><td className="font-bold">{c.status === 'pending' ? 'Sem nota (retirada)' : label(c.status, c.value)}</td></tr>)}
          </Table>
          <div className="mt-4 space-y-3">
            {staff && changes.length > 0 && <Field label="Justificativa (obrigatória, fica na auditoria)"><textarea className="field" rows={2} value={justification} onChange={(e) => setJustification(e.target.value)} /></Field>}
            {message?.kind === 'error' && <Alert>{message.text}</Alert>}
            <div className="grid grid-cols-2 gap-2">
              <Button variant="ghost" disabled={busy} onClick={() => setLaunching(null)}>Voltar e corrigir</Button>
              <Button busy={busy} disabled={staff && changes.length > 0 && justification.trim().length < 10} onClick={launch}>Sim, lançar</Button>
            </div>
          </div>
        </Modal>
      )}
      {review && (
        <Modal title="Salvar rascunho" onClose={() => setReview(null)}>
          <Table head={['Aluno', 'Antes', 'Depois']}>
            {changes.map((c) => <tr key={c.r.id}><td>{c.r.name}</td><td>{current(c.r.id) ? label(current(c.r.id)!.status, current(c.r.id)!.grade_value) : 'Pendente'}</td><td className="font-bold">{label(c.status, c.value)}</td></tr>)}
          </Table>
          <div className="mt-4 space-y-3">
            {staff && <Field label="Justificativa (obrigatória, fica na auditoria)"><textarea className="field" rows={2} value={justification} onChange={(e) => setJustification(e.target.value)} /></Field>}
            {message?.kind === 'error' && <Alert>{message.text}</Alert>}
            <Button className="w-full" busy={busy} disabled={staff && justification.trim().length < 10} onClick={save}>Salvar {changes.length} nota(s)</Button>
          </div>
        </Modal>
      )}
    </Card>
  )
}
