import { useQuery } from '@tanstack/react-query'
import { ok, supabase } from '../lib/supabase'
import { useMe } from '../contexts/Auth'
import { byName, fmt, statusLabel, statusTone } from '../domain/grades'
import { Badge, Card, Header, State } from '../components/ui'

type Enrollment = { id: string; class_id: string; classes: { name: string; school_years: { year: number } } }
type Subject = { id: string; subjects: { name: string } }
type Assessment = { id: string; name: string; class_subject_id: string; period_id: string }
type Period = { id: string; name: string; kind: string; sequence: number; parent_id: string | null }

async function load(userId: string) {
  const student = ok(await supabase.from('students').select('id, registration_number').eq('profile_id', userId).single())
  const enrollment = ok(await supabase.from('enrollments')
    .select('id, class_id, classes!enrollments_class_id_institution_id_fkey(name, school_years!classes_school_year_id_institution_id_fkey(year))')
    .eq('student_id', student.id).eq('enrollment_status', 'active').order('created_at', { ascending: false }).limit(1).maybeSingle()) as unknown as Enrollment
  const subjects = ok(await supabase.from('class_subjects').select('id, subjects(name)').eq('class_id', enrollment.class_id)) as unknown as Subject[]
  const assessments = ok(await supabase.from('assessments').select('id, name, class_subject_id, period_id').in('class_subject_id', subjects.map((s) => s.id)).eq('status', 'active')) as Assessment[]
  const [grades, periodResults, annual, rule, periods] = await Promise.all([
    supabase.from('published_grades').select('assessment_id, grade_value, status').eq('enrollment_id', enrollment.id),
    supabase.from('period_results').select('class_subject_id, period_id, final_average').eq('enrollment_id', enrollment.id).is('superseded_at', null),
    supabase.from('academic_results').select('class_subject_id, final_average, final_status').eq('enrollment_id', enrollment.id).is('superseded_at', null),
    supabase.rpc('class_rule', { p_class: enrollment.class_id }),
    supabase.from('academic_periods').select('id, name, kind, sequence, parent_id'),
  ])
  const used = new Set(assessments.map((a) => a.period_id))
  const all = ok(periods) as Period[]
  const semesters = all.filter((p) => p.kind === 'semester' && (used.has(p.id) || all.some((c) => c.parent_id === p.id && used.has(c.id)))).sort((a, b) => a.sequence - b.sequence)
  return { student, enrollment, assessments, semesters, periods: all, subjects: subjects.sort(byName((s) => s.subjects.name)),
    grades: ok(grades), periodResults: ok(periodResults), annual: ok(annual), min: Number((ok(rule) as { minimum_average: number }[])[0]?.minimum_average ?? 6) }
}

export default function Boletim() {
  const me = useMe()
  const q = useQuery({ queryKey: ['boletim', me.id], queryFn: () => load(me.id) })
  if (!q.data) return <><Header title="Meu boletim" /><State q={q} /></>
  const d = q.data

  const chip = (a: Assessment) => {
    const g = d.grades.find((x) => x.assessment_id === a.id)
    const low = g?.grade_value != null && Number(g.grade_value) < d.min
    return (
      <span key={a.id} className={`rounded-lg border px-2.5 py-1 text-sm ${low ? 'border-yellow-400 bg-yellow-100' : 'border-[#e4e1d8]'} ${g?.grade_value == null ? 'border-dashed text-[#5d6477]' : ''}`}>
        {a.name}: <b>{g?.status === 'excused' ? 'dispensada' : g?.grade_value == null ? 'não lançada' : fmt(g.grade_value)}</b>
      </span>
    )
  }

  return (
    <>
      <Header title="Meu boletim" hint={`Turma ${d.enrollment.classes.name}, ${d.enrollment.classes.school_years.year}. Matrícula ${d.student.registration_number}. Média mínima ${fmt(d.min)}.`} />
      <div className="space-y-4">
        {d.subjects.map((s) => {
          const year = d.annual.find((x) => x.class_subject_id === s.id)
          const mine = d.assessments.filter((a) => a.class_subject_id === s.id).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR', { numeric: true }))
          return (
            <Card key={s.id}>
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-display text-xl font-semibold">{s.subjects.name}</h2>
                {year ? <span className="flex items-center gap-2"><b className="text-2xl">{fmt(year.final_average)}</b><Badge tone={statusTone[year.final_status as keyof typeof statusTone]}>{statusLabel[year.final_status]}</Badge></span> : <Badge>Em andamento</Badge>}
              </div>
              <div className="grid gap-3 md:grid-cols-2">
                {d.semesters.map((sem) => {
                  const result = d.periodResults.find((r) => r.class_subject_id === s.id && r.period_id === sem.id)
                  const children = d.periods.filter((p) => p.parent_id === sem.id).sort((a, b) => a.sequence - b.sequence)
                  return (
                    <div key={sem.id} className="rounded-xl bg-paper p-3">
                      <div className="mb-2 flex justify-between"><h3 className="font-bold">{sem.name}</h3>
                        <span className={result && Number(result.final_average) < d.min ? 'rounded bg-yellow-200 px-1.5' : ''}>Média: <b>{result ? fmt(result.final_average) : 'a calcular'}</b></span></div>
                      {(children.length ? children : [sem]).map((p) => (
                        <div key={p.id} className="mb-2">
                          {children.length > 0 && <p className="text-sm font-semibold text-[#5d6477]">{p.name}</p>}
                          <div className="flex flex-wrap gap-2">{mine.filter((a) => a.period_id === p.id).map(chip)}</div>
                        </div>
                      ))}
                    </div>
                  )
                })}
              </div>
            </Card>
          )
        })}
      </div>
    </>
  )
}
