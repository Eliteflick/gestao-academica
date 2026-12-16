import { useQuery } from '@tanstack/react-query'
import { ok, supabase } from './supabase'
import { byName } from '../domain/grades'

export type ClassRow = { id: string; name: string; shift: string; grade_level: number; education_stage: string; school_year_id: string; created_on: string; school_years: { year: number } | null }
export type ClassSubject = { id: string; class_id: string; subjects: { name: string; code: string } }
export type Period = { id: string; name: string; kind: 'semester' | 'bimester'; sequence: number; parent_id: string | null; rule_id: string }
export type RosterLine = { id: string; student_id: string; name: string; registration: string }

export const useClasses = () => useQuery({
  queryKey: ['classes'],
  queryFn: async () => ok(await supabase.from('classes')
    .select('id, name, shift, grade_level, education_stage, school_year_id, created_on, school_years!classes_school_year_id_institution_id_fkey(year)')
    .eq('status', 'active').order('name')) as unknown as ClassRow[],
})

export const useClassSubjects = (classId: string) => useQuery({
  queryKey: ['class-subjects', classId], enabled: !!classId,
  queryFn: async () => (ok(await supabase.from('class_subjects').select('id, class_id, subjects(name, code)').eq('class_id', classId)) as unknown as ClassSubject[])
    .sort(byName((x) => x.subjects.name)),
})

export async function roster(classId: string): Promise<RosterLine[]> {
  const rows = ok(await supabase.from('enrollments').select('id, student_id, students(registration_number, profiles(full_name))')
    .eq('class_id', classId).eq('enrollment_status', 'active')) as unknown as { id: string; student_id: string; students: { registration_number: string; profiles: { full_name: string } | null } }[]
  return rows.map((r) => ({ id: r.id, student_id: r.student_id, name: r.students.profiles?.full_name ?? '(sem nome)', registration: r.students.registration_number }))
    .sort(byName((x) => x.name))
}
export const useRoster = (classId: string) => useQuery({ queryKey: ['roster', classId], enabled: !!classId, queryFn: () => roster(classId) })

/** Regra ativa e períodos da turma (equipe e professor) */
export const useClassPeriods = (c: ClassRow | undefined) => useQuery({
  queryKey: ['periods', c?.id], enabled: !!c,
  queryFn: async () => {
    const rule = ok(await supabase.from('academic_rules').select('*').eq('school_year_id', c!.school_year_id).eq('education_stage', c!.education_stage).eq('status', 'active').single())
    const periods = ok(await supabase.from('academic_periods').select('id, name, kind, sequence, parent_id, rule_id').eq('rule_id', rule.id)) as Period[]
    // bimestres antes do respectivo semestre, na ordem em que são encerrados
    const semesters = periods.filter((p) => p.kind === 'semester').sort((a, b) => a.sequence - b.sequence)
    const ordered = semesters.flatMap((s) => [...periods.filter((p) => p.parent_id === s.id).sort((a, b) => a.sequence - b.sequence), s])
    return { rule, periods: ordered }
  },
})

export const useClosures = (classId: string) => useQuery({
  queryKey: ['closures', classId], enabled: !!classId,
  queryFn: async () => ok(await supabase.from('academic_closures').select('period_id, closed_at').eq('class_id', classId).eq('status', 'closed')),
})
