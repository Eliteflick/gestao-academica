// Quantos alunos ativos ainda não têm nota (ou dispensa) em cada avaliação.
export function pendingByAssessment(assessments: string[], roster: string[], grades: { assessment_id: string; enrollment_id: string; status: string }[]) {
  const done = new Set(grades.filter((g) => g.status !== 'pending').map((g) => `${g.assessment_id}:${g.enrollment_id}`))
  return Object.fromEntries(assessments.map((a) => [a, roster.filter((e) => !done.has(`${a}:${e}`)).length])) as Record<string, number>
}
