import { ok, supabase } from './supabase'
import { roster, type ClassRow } from './queries'
import { byName, fmt, statusLabel } from '../domain/grades'
import avatar from '../assets/avatar.png'

const shifts: Record<string, string> = { manha: 'Manhã', tarde: 'Tarde', noite: 'Noite', integral: 'Integral' }
type Subject = { id: string; subjects: { name: string; code: string } }
type Link = { class_subject_id: string; teachers: { profiles: { full_name: string } | null } | null }

async function classData(c: ClassRow) {
  const subjects = (ok(await supabase.from('class_subjects').select('id, subjects(name, code)').eq('class_id', c.id)) as unknown as Subject[])
    .sort(byName((s) => s.subjects.name))
  const links = subjects.length ? ok(await supabase.from('teacher_assignments')
    .select('class_subject_id, teachers!teacher_assignments_teacher_id_institution_id_fkey(profiles(full_name))')
    .in('class_subject_id', subjects.map((s) => s.id)).eq('status', 'active')) as unknown as Link[] : []
  const teacher = (id: string) => links.find((l) => l.class_subject_id === id)?.teachers?.profiles?.full_name ?? 'Sem professor'
  return { subjects: subjects.map((s) => [s.subjects.name, s.subjects.code, teacher(s.id)]), students: await roster(c.id) }
}

function image(src: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = reject
    img.src = src
  })
}

type Doc = InstanceType<typeof import('jspdf').jsPDF>
const style = { headStyles: { fillColor: [134, 16, 31] as [number, number, number] }, margin: { left: 14, right: 14, bottom: 18 } }
const lastY = (doc: Doc) => (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY
const libs = () => Promise.all([import('jspdf'), import('jspdf-autotable'), image(avatar)]) // carregado só quando alguém exporta

function header(doc: Doc, logo: HTMLImageElement, schoolName: string, line: string) {
  doc.addImage(logo, 'PNG', 14, 10, 20, 20)
  doc.setFont('helvetica', 'bold').setFontSize(15).text(schoolName, 38, 18)
  doc.setFont('helvetica', 'normal').setFontSize(11).text(line, 38, 25)
}

function save(doc: Doc, file: string) {
  const pages = doc.getNumberOfPages()
  const today = new Date().toLocaleDateString('pt-BR')
  const bottom = doc.internal.pageSize.getHeight() - 8
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p).setFontSize(8).text(`Gerado em ${today} · Protótipo com dados fictícios · Página ${p} de ${pages}`, 14, bottom)
  }
  doc.save(`${file.replace(/[^\p{L}\p{N} _-]/gu, '')}.pdf`)
}

const classLine = (c: ClassRow) => `Turma ${c.name} · ${shifts[c.shift] ?? c.shift} · Ano letivo ${c.school_years?.year ?? ''}`

/** Gera o PDF das turmas, uma por página, com disciplinas, professores e alunos. */
export async function exportClassesPdf(classes: ClassRow[], schoolName: string) {
  const [[{ jsPDF }, { autoTable }, logo], data] = await Promise.all([libs(), Promise.all(classes.map(classData))])
  const doc = new jsPDF()
  const table = { ...style, styles: { fontSize: 10 } }

  classes.forEach((c, i) => {
    if (i) doc.addPage()
    header(doc, logo, schoolName, classLine(c))
    const { subjects, students } = data[i]
    autoTable(doc, { ...table, startY: 36, head: [['Disciplina', 'Código', 'Professor']], body: subjects.length ? subjects : [['Nenhuma disciplina', '', '']] })
    autoTable(doc, {
      ...table, startY: lastY(doc) + 8, head: [['Nº', 'Matrícula', `Aluno (${students.length})`]],
      body: students.length ? students.map((s, n) => [n + 1, s.registration, s.name]) : [['', '', 'Nenhum aluno matriculado']],
    })
  })
  save(doc, classes.length === 1 ? `turma ${classes[0].name}` : 'turmas')
}

type Period = { id: string; name: string; kind: string; sequence: number; parent_id: string | null }
type Assessment = { id: string; name: string; period_id: string }

/**
 * Boletim da turma: uma página (ou mais) por disciplina, com as notas lançadas.
 * As médias e a situação são as gravadas pelo banco no encerramento; nada é recalculado aqui.
 * O banco entrega ao professor somente as disciplinas dele; `subjectId` limita a uma delas.
 */
export async function exportReportPdf(c: ClassRow, schoolName: string, subjectId?: string) {
  const rule = ok(await supabase.from('academic_rules').select('id').eq('school_year_id', c.school_year_id).eq('education_stage', c.education_stage).eq('status', 'active').single())
  const [[{ jsPDF }, { autoTable }, logo], periods, students, subjectRows] = await Promise.all([
    libs(),
    supabase.from('academic_periods').select('id, name, kind, sequence, parent_id').eq('rule_id', rule.id).then((r) => ok(r) as Period[]),
    roster(c.id),
    supabase.from('class_subjects').select('id, subjects(name, code)').eq('class_id', c.id).then((r) => (ok(r) as unknown as Subject[]).filter((s) => !subjectId || s.id === subjectId).sort(byName((s) => s.subjects.name))),
  ])
  const semesters = periods.filter((p) => p.kind === 'semester').sort((a, b) => a.sequence - b.sequence)
  const sequence = (id: string) => periods.find((p) => p.id === id)!.sequence

  const data = await Promise.all(subjectRows.map(async (s) => {
    const assessments = ok(await supabase.from('assessments').select('id, name, period_id').eq('class_subject_id', s.id).eq('status', 'active')) as Assessment[]
    const [grades, partial, annual] = await Promise.all([
      supabase.from('published_grades').select('assessment_id, enrollment_id, grade_value, status').in('assessment_id', assessments.map((a) => a.id)),
      supabase.from('period_results').select('enrollment_id, period_id, final_average, recovery_grade').eq('class_subject_id', s.id).is('superseded_at', null),
      supabase.from('academic_results').select('enrollment_id, annual_average, final_average, recovery_grade, final_status').eq('class_subject_id', s.id).is('superseded_at', null),
    ])
    return { subject: s, assessments, grades: ok(grades), partial: ok(partial), annual: ok(annual) }
  }))

  const doc = new jsPDF({ orientation: 'landscape' })
  const average = (value: unknown, recovered: unknown) => `${fmt(Number(value))}${recovered == null ? '' : '*'}`
  data.forEach((d, i) => {
    if (i) doc.addPage()
    header(doc, logo, schoolName, `Boletim da turma · ${classLine(c)}`)
    doc.setFont('helvetica', 'bold').setFontSize(12).text(d.subject.subjects.name, 14, 37)

    const columns = semesters.map((sem) => d.assessments
      .filter((a) => a.period_id === sem.id || periods.some((p) => p.id === a.period_id && p.parent_id === sem.id))
      .sort((a, b) => sequence(a.period_id) - sequence(b.period_id) || a.name.localeCompare(b.name, 'pt-BR', { numeric: true })))
    const head = [
      [{ content: 'Aluno', rowSpan: 2 }, ...semesters.map((sem, n) => ({ content: sem.name, colSpan: columns[n].length + 1 })),
        { content: 'Média anual', rowSpan: 2 }, { content: 'Média final', rowSpan: 2 }, { content: 'Situação', rowSpan: 2 }],
      columns.flatMap((list) => [...list.map((a) => a.name.replace('Avaliação', 'Av.')), 'Média']),
    ]
    const body = students.map((st) => {
      const year = d.annual.find((x) => x.enrollment_id === st.id)
      return [st.name,
        ...semesters.flatMap((sem, n) => {
          const result = d.partial.find((x) => x.enrollment_id === st.id && x.period_id === sem.id)
          return [...columns[n].map((a) => {
            const g = d.grades.find((x) => x.enrollment_id === st.id && x.assessment_id === a.id)
            return g?.status === 'excused' ? 'Disp.' : g?.grade_value == null ? '—' : fmt(Number(g.grade_value)) // em branco não é zero
          }), result ? average(result.final_average, result.recovery_grade) : '—']
        }),
        year ? fmt(Number(year.annual_average)) : '—',
        year ? average(year.final_average, year.recovery_grade) : '—',
        year ? statusLabel[year.final_status] : 'Em andamento']
    })
    autoTable(doc, { ...style, theme: 'grid', startY: 41, head, body, styles: { fontSize: 8, halign: 'center' }, columnStyles: { 0: { halign: 'left', cellWidth: 48 } } })
    doc.setFont('helvetica', 'normal').setFontSize(8).text('— nota ainda não lançada ou média ainda não calculada · Disp.: dispensado · * média com recuperação', 14, Math.min(lastY(doc) + 6, 196))
  })
  if (!data.length) header(doc, logo, schoolName, `${classLine(c)} · sem disciplinas cadastradas`)
  save(doc, `boletim ${c.name}${subjectId && data[0] ? ` ${data[0].subject.subjects.name}` : ''}`)
}

export type Access = { name: string; registration: string; password: string }

/** Folha de entrega dos logins criados pela lista. É a única cópia das senhas temporárias. */
export async function exportAccessPdf(list: Access[], schoolName: string, className: string) {
  const [{ jsPDF }, { autoTable }, logo] = await libs()
  const doc = new jsPDF()
  header(doc, logo, schoolName, `Acessos dos alunos · ${className}`)
  doc.setFontSize(9).text(`Entre em ${location.origin}${location.pathname} com a matrícula e a senha. A senha é trocada no primeiro acesso.`, 14, 36)
  autoTable(doc, { ...style, startY: 41, head: [['Aluno', 'Matrícula', 'Senha temporária']], body: list.map((a) => [a.name, a.registration, a.password]),
    styles: { fontSize: 10 }, columnStyles: { 2: { font: 'courier' } } })
  save(doc, `Acessos ${className}`)
}

/** Auditoria do período escolhido, em paisagem. As linhas já chegam filtradas pelo banco. */
export async function exportAuditPdf(rows: string[][], schoolName: string, subtitle: string) {
  const [{ jsPDF }, { autoTable }, logo] = await libs()
  const doc = new jsPDF({ orientation: 'landscape' })
  header(doc, logo, schoolName, 'Relatório de auditoria')
  doc.setFontSize(9).text(`${subtitle} · ${rows.length} registro(s)`, 14, 36)
  autoTable(doc, { ...style, startY: 41, head: [['Quando', 'Quem', 'Ação', 'Detalhe', 'Justificativa']], body: rows,
    styles: { fontSize: 8, overflow: 'linebreak' }, columnStyles: { 0: { cellWidth: 32 }, 1: { cellWidth: 34 }, 2: { cellWidth: 36 }, 4: { cellWidth: 45 } } })
  save(doc, `Auditoria ${new Date().toLocaleDateString('pt-BR').replace(/\//g, '-')}`)
}
