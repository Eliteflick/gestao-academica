// Quantos alunos ativos ainda não têm nota (ou dispensa) em cada avaliação.
export function pendingByAssessment(assessments: string[], roster: string[], grades: { assessment_id: string; enrollment_id: string; status: string }[]) {
  const done = new Set(grades.filter((g) => g.status !== 'pending').map((g) => `${g.assessment_id}:${g.enrollment_id}`))
  return Object.fromEntries(assessments.map((a) => [a, roster.filter((e) => !done.has(`${a}:${e}`)).length])) as Record<string, number>
}

type Saved = { assessment_id: string; enrollment_id: string; status: string; grade_value: number | null }

// Notas salvas que o aluno ainda não vê como estão: novas, alteradas ou apagadas depois do lançamento.
export function unpublished(grades: Saved[], published: Saved[]) {
  const key = (g: Saved) => `${g.assessment_id}:${g.enrollment_id}`
  const seen = new Map(published.map((p) => [key(p), p]))
  return grades.filter((g) => {
    const p = seen.get(key(g))
    if (g.status === 'pending') return !!p
    return !p || p.status !== g.status || Number(p.grade_value) !== Number(g.grade_value)
  })
}
