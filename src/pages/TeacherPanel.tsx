import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { BarChart3, PencilLine } from 'lucide-react'
import { ok, supabase } from '../lib/supabase'
import { useMe } from '../contexts/Auth'
import { byName } from '../domain/grades'
import { pendingByAssessment } from '../domain/pending'
import { Badge, Card, Header, State } from '../components/ui'

type Subject = { id: string; class_id: string; subjects: { name: string }; classes: { name: string } }
type Assessment = { id: string; name: string; class_subject_id: string; period_id: string; academic_periods: { name: string; sequence: number; parent_id: string | null } }
type Grade = { assessment_id: string; enrollment_id: string; status: string }
const PAGE = 1000

async function load() {
  // o banco devolve apenas as disciplinas em que o professor está vinculado
  const subjects = ok(await supabase.from('class_subjects')
    .select('id, class_id, subjects(name), classes!class_subjects_class_id_institution_id_fkey(name)')) as unknown as Subject[]
  if (!subjects.length) return []
  const ids = subjects.map((s) => s.id)
  const [assessments, enrollments, closures] = await Promise.all([
    supabase.from('assessments').select('id, name, class_subject_id, period_id, academic_periods!assessments_period_id_institution_id_fkey(name, sequence, parent_id)').in('class_subject_id', ids).eq('status', 'active'),
    supabase.from('enrollments').select('id, class_id').eq('enrollment_status', 'active'),
    supabase.from('academic_closures').select('class_id, period_id').eq('status', 'closed'),
  ])
  const all = ok(assessments) as unknown as Assessment[]
  const grades: Grade[] = []
  for (let from = 0; ; from += PAGE) {
    const rows = ok(await supabase.from('grades').select('assessment_id, enrollment_id, status')
      .in('assessment_id', all.map((a) => a.id)).order('id').range(from, from + PAGE - 1)) as Grade[]
    grades.push(...rows)
    if (rows.length < PAGE) break
  }
  const closed = ok(closures)
  const students = ok(enrollments)

  return subjects.map((s) => {
    const roster = students.filter((e) => e.class_id === s.class_id).map((e) => e.id)
    const open = all.filter((a) => a.class_subject_id === s.id &&
      !closed.some((c) => c.class_id === s.class_id && (c.period_id === a.period_id || c.period_id === a.academic_periods.parent_id)))
      .sort((a, b) => a.academic_periods.sequence - b.academic_periods.sequence || a.name.localeCompare(b.name, 'pt-BR', { numeric: true }))
    // mostra o primeiro período ainda aberto
    const period = open[0]?.period_id
    const current = open.filter((a) => a.period_id === period)
    const pending = pendingByAssessment(current.map((a) => a.id), roster, grades)
    return { ...s, students: roster.length, periodName: open[0]?.academic_periods.name, assessments: current.map((a) => ({ id: a.id, name: a.name, pending: pending[a.id] })) }
  }).sort(byName((s) => `${s.classes.name} ${s.subjects.name}`))
}

export default function TeacherPanel() {
  const me = useMe()
  const q = useQuery({ queryKey: ['teacher-panel', me.id], queryFn: load })
  const total = q.data?.reduce((n, s) => n + s.assessments.reduce((m, a) => m + a.pending, 0), 0) ?? 0
  const classes = new Set(q.data?.map((s) => s.class_id)).size

  return (
    <>
      <Header title={`Olá, ${me.name.split(' ')[0]}`} hint="Painel do Professor" />
      <State q={q} empty={q.data?.length === 0} />
      {!!q.data?.length && <>
        <div className="mb-4 grid grid-cols-3 gap-4">
          {[['Turmas', classes], ['Disciplinas', q.data.length], ['Notas pendentes', total]].map(([label, value]) =>
            <Card key={label}><p className="text-sm font-bold text-[#5d6477]">{label}</p><p className="font-display text-4xl font-semibold">{value}</p></Card>)}
        </div>
        <div className="grid gap-4 xl:grid-cols-2">
          {q.data.map((s) => (
            <Card key={s.id}>
              <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="font-display text-xl font-semibold">{s.subjects.name} · {s.classes.name}</h2>
                <span className="text-sm text-[#5d6477]">{s.students} alunos</span>
              </div>
              <p className="mb-2 text-sm font-bold">{s.periodName ? `Em aberto: ${s.periodName}` : 'Todos os períodos encerrados'}</p>
              <ul className="divide-y divide-[#eeebe3]">
                {s.assessments.map((a) => (
                  <li key={a.id} className="flex items-center justify-between gap-2 py-2">
                    <span className="font-semibold">{a.name}</span>
                    <span className="ml-auto">{a.pending ? <Badge tone="yellow">{a.pending} pendente(s)</Badge> : <Badge tone="green">Completa</Badge>}</span>
                    <Link className="flex items-center gap-1 text-sm font-bold text-brand underline" to={`/notas?turma=${s.class_id}&disciplina=${s.id}&avaliacao=${a.id}`}>
                      <PencilLine className="size-4" />Lançar
                    </Link>
                  </li>
                ))}
              </ul>
              <Link className="mt-3 flex items-center gap-1 text-sm font-bold text-brand underline" to={`/resultados?turma=${s.class_id}&disciplina=${s.id}`}>
                <BarChart3 className="size-4" />Médias e recuperação
              </Link>
            </Card>
          ))}
        </div>
      </>}
    </>
  )
}
