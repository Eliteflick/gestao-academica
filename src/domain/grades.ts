// Só validação e apresentação. Médias são calculadas exclusivamente no banco.
export type Parsed = { value: number | null; error: string | null }

export const fmt = (n: number | null | undefined, decimals = 1) =>
  n === null || n === undefined ? '—' : Number(n).toLocaleString('pt-BR', { minimumFractionDigits: decimals, maximumFractionDigits: 3 })

export function parseGrade(text: string, max: number): Parsed {
  const t = text.trim().replace(',', '.')
  if (t === '') return { value: null, error: null } // em branco é pendente, nunca zero
  if (!/^\d+(\.\d{1,3})?$/.test(t)) return { value: null, error: 'Use um número, como 7,5' }
  const value = Number(t)
  if (value > max) return { value: null, error: `Máximo ${fmt(max)}` }
  return { value, error: null }
}

export const statusLabel: Record<string, string> = {
  approved: 'Aprovado por nota, frequência não verificada',
  recovery: 'Em recuperação',
  failed: 'Reprovado',
}
export const statusTone = { approved: 'green', recovery: 'yellow', failed: 'red' } as const
export const roleLabel: Record<string, string> = { master: 'Administrador Master', admin: 'Administrador Geral', teacher: 'Professor', student: 'Aluno' }
export const byName = <T,>(get: (x: T) => string) => (a: T, b: T) => get(a).localeCompare(get(b), 'pt-BR')
