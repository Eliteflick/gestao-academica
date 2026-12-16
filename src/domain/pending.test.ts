import { describe, expect, it } from 'vitest'
import { pendingByAssessment, unpublished } from './pending'

describe('pendingByAssessment', () => {
  it('conta sem nota e nota em branco; dispensa e nota zero não contam', () => {
    const grades = [
      { assessment_id: 'a', enrollment_id: '1', status: 'graded' },
      { assessment_id: 'a', enrollment_id: '2', status: 'excused' },
      { assessment_id: 'a', enrollment_id: '3', status: 'pending' },
    ]
    expect(pendingByAssessment(['a', 'b'], ['1', '2', '3', '4'], grades)).toEqual({ a: 2, b: 4 })
  })
})

describe('unpublished', () => {
  const g = (enrollment_id: string, status: string, grade_value: number | null) => ({ assessment_id: 'a', enrollment_id, status, grade_value })
  it('aponta só o que o aluno ainda não vê como está', () => {
    const saved = [g('1', 'graded', 7), g('2', 'graded', 8), g('3', 'graded', 0), g('4', 'pending', null), g('5', 'pending', null)]
    const published = [g('1', 'graded', 7), g('2', 'graded', 6), g('4', 'graded', 5)]
    expect(unpublished(saved, published).map((x) => x.enrollment_id)).toEqual(['2', '3', '4'])
  })
})
