export const MAX_NAMES = 200

/** Um nome por linha; ignora linhas vazias e a numeração que costuma vir em listas ("1.", "2)", "-"). */
export function parseStudentList(text: string, enrolled: string[]) {
  const key = (name: string) => name.toLocaleLowerCase('pt-BR')
  const seen = new Set(enrolled.map(key))
  const names: string[] = []
  const skipped: { line: string; reason: string }[] = []
  for (const raw of text.split(/\r?\n/)) {
    const name = raw.replace(/^\s*(\d+\s*[.)\-–]?|[-*•])\s*/, '').replace(/\s+/g, ' ').trim()
    if (!name) continue
    if (name.length < 3 || name.length > 120 || !/^[\p{L}\p{M} .'’\-]+$/u.test(name)) skipped.push({ line: name.slice(0, 60), reason: 'não parece um nome' })
    else if (seen.has(key(name))) skipped.push({ line: name, reason: 'já está na turma ou repetido no arquivo' })
    else { seen.add(key(name)); names.push(name) }
  }
  return { names, skipped }
}

/** Bloco de Notas pode salvar em UTF-8 ou no padrão antigo do Windows. */
export function decodeText(bytes: ArrayBuffer) {
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes) } catch { return new TextDecoder('windows-1252').decode(bytes) }
}
