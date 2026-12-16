import { describe, expect, it } from 'vitest'
import { pendingByAssessment } from './pending'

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
