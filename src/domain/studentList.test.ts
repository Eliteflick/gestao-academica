import { describe, expect, it } from 'vitest'
import { decodeText, parseStudentList } from './studentList'

describe('parseStudentList', () => {
  it('limpa numeração e separa repetidos e linhas que não são nomes', () => {
    const r = parseStudentList('1. Ana  Souza\r\n2) João D’Ávila\n\n- Maria\nana souza\nPedro Lima\n2027001;x\n', ['Pedro Lima'])
    expect(r.names).toEqual(['Ana Souza', 'João D’Ávila', 'Maria'])
    expect(r.skipped).toHaveLength(3)
  })
  it('lê acentos em arquivo antigo do Windows', () => {
    expect(decodeText(new Uint8Array([74, 111, 0xe3, 111]).buffer)).toBe('João')
  })
})
