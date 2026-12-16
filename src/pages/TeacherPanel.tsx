import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { BarChart3, PencilLine } from 'lucide-react'
import { ok, supabase } from '../lib/supabase'
import { useMe } from '../contexts/Auth'
import { byName } from '../domain/grades'
import { pendingByAssessment, unpublished } from '../domain/pending'
import { Badge, Card, Header, State } from '../components/ui'
import ExportPdf from '../components/ExportPdf'
import { useClasses } from '../lib/queries'

type Subject = { id: string; class_id: string; subjects: { name: string }; classes: { name: string; status: string } }
type Assessment = { id: string; name: string; class_subject_id: string; period_id: string; academic_periods: { name: string; sequence: number; parent_id: string | null } }
type Grade = { assessment_id: string; enrollment_id: string; status: string; grade_value: number | null }
const PAGE = 1000

async function load() {
  // o banco devolve apenas as disciplinas em que o professor está vinculado
  const subjects = ok(await supabase.from('class_subjects')
    .select('id, class_id, subjects(name), classes!class_subjects_class_id_institution_id_fkey(name, status)')).filter((s) => (s.classes as unknown as { status: string }).status === 'active') as unknown as Subject[]
  if (!subjects.length) return []
  const ids = subjects.map((s) => s.id)
  const [assessments, enrollments, closures] = await Promise.all([
    supabase.from('assessments').select('id, name, class_subject_id, period_id, academic_periods!assessments_period_id_institution_id_fkey(name, sequence, parent_id)').in('class_subject_id', ids).eq('status', 'active'),
    supabase.from('enrollments').select('id, class_id').eq('enrollment_status', 'active'),
    supabase.from('academic_closures').select('class_id, period_id').eq('status', 'closed'),
  ])
  const all = ok(assessments) as unknown as Assessment[]
  // em páginas de 1000, o limite de cada consulta
  async function every(table: 'grades' | 'published_grades') {
    const list: Grade[] = []
    for (let from = 0; ; from += PAGE) {
      const rows = ok(await supabase.from(table).select('assessment_id, enrollment_id, status, grade_value')
        .in('assessment_id', all.map((a) => a.id)).order('assessment_id').order('enrollment_id').range(from, from + PAGE - 1)) as Grade[]
      list.push(...rows)
      if (rows.length < PAGE) return list
    }
  }
  const [grades, published] = await Promise.all([every('grades'), every('published_grades')])
  const closed = ok(closures)
  const students = ok(enrollments)

  return subjects.map((s) => {
    const roster = students.filter((e) => e.class_id === s.class_id).map((e) => e.id)
    const isClosed = (a: Assessment) => closed.some((c) => c.class_id === s.class_id && (c.period_id === a.period_id || c.period_id === a.academic_periods.parent_id))
    // todas as notas do ano, período a período
    const mine = all.filter((a) => a.class_subject_id === s.id)
      .sort((a, b) => a.academic_periods.sequence - b.academic_periods.sequence || a.name.localeCompare(b.name, 'pt-BR', { numeric: true }))
    const pending = pendingByAssessment(mine.map((a) => a.id), roster, grades)
    const waiting = unpublished(grades, published).filter((g) => roster.includes(g.enrollment_id))
    const periods = [...new Set(mine.map((a) => a.period_id))].map((id) => {
      const items = mine.filter((a) => a.period_id === id)
      const done = isClosed(items[0])
      return { id, name: items[0].academic_periods.name, closed: done, assessments: items.map((a) => ({ id: a.id, name: a.name, pending: done ? 0 : pending[a.id], waiting: done ? 0 : waiting.filter((g) => g.assessment_id === a.id).length })) }
    })
    return { ...s, students: roster.length, periods }
  }).sort(byName((s) => `${s.classes.name} ${s.subjects.name}`))
}

export default function TeacherPanel() {
  const me = useMe()
  const classRows = useClasses().data
  const q = useQuery({ queryKey: ['teacher-panel', me.id], queryFn: load })
  const total = q.data?.reduce((n, s) => n + s.periods.flatMap((p) => p.assessments).reduce((m, a) => m + a.pending, 0), 0) ?? 0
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
              {s.periods.map((p) => (
                <section key={p.id} className="mb-3">
                  <h3 className="flex items-center gap-2 text-sm font-bold">{p.name}{p.closed && <Badge>Encerrado</Badge>}</h3>
                  <ul className="divide-y divide-[#eeebe3]">
                    {p.assessments.map((a) => (
                      <li key={a.id} className="flex items-center justify-between gap-2 py-2">
                        <span className="font-semibold">{a.name}</span>
                        <span className="ml-auto">{!p.closed && (a.waiting ? <Badge tone="blue">{a.waiting} a lançar</Badge> : a.pending ? <Badge tone="yellow">{a.pending} pendente(s)</Badge> : <Badge tone="green">Lançada</Badge>)}</span>
                        <Link className="flex items-center gap-1 text-sm font-bold text-brand underline" to={`/notas?turma=${s.class_id}&disciplina=${s.id}&avaliacao=${a.id}`}>
                          <PencilLine className="size-4" />{p.closed || !me.perms.includes('edit_grades') ? 'Ver' : 'Editar notas'}
                        </Link>
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
              <Link className="mt-3 flex items-center gap-1 text-sm font-bold text-brand underline" to={`/resultados?turma=${s.class_id}&disciplina=${s.id}`}>
                <BarChart3 className="size-4" />Médias e recuperação
              </Link>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <ExportPdf classes={classRows?.filter((c) => c.id === s.class_id) ?? []} subjectId={s.id} label="Boletim (PDF)" report />
              </div>
            </Card>
          ))}
        </div>
      </>}
    </>
  )
}
