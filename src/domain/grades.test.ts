import { describe, expect, it } from 'vitest'
import { fmt, parseGrade } from './grades'

describe('parseGrade', () => {
  it('em branco é pendente, não zero', () => expect(parseGrade('  ', 10)).toEqual({ value: null, error: null }))
  it('zero é uma nota', () => expect(parseGrade('0', 10).value).toBe(0))
  it('aceita vírgula', () => expect(parseGrade('5,9', 10).value).toBe(5.9))
  it('recusa acima do máximo', () => expect(parseGrade('10,1', 10).error).toBeTruthy())
  it('recusa negativo e texto', () => {
    expect(parseGrade('-1', 10).error).toBeTruthy()
    expect(parseGrade('abc', 10).error).toBeTruthy()
    expect(parseGrade('1e1', 10).error).toBeTruthy()
  })
})
describe('fmt', () => {
  it('usa vírgula', () => expect(fmt(6)).toBe('6,0'))
  it('mostra travessão quando não há nota', () => expect(fmt(null)).toBe('—'))
})
