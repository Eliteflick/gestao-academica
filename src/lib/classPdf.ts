import { ok, supabase } from './supabase'
import { roster, type ClassRow } from './queries'
import { byName } from '../domain/grades'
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

/** Gera o PDF das turmas, uma por página, com disciplinas, professores e alunos. */
export async function exportClassesPdf(classes: ClassRow[], schoolName: string) {
  // carregado só quando alguém exporta
  const [{ jsPDF }, { autoTable }, logo, data] = await Promise.all([
    import('jspdf'), import('jspdf-autotable'), image(avatar), Promise.all(classes.map(classData)),
  ])
  const doc = new jsPDF()
  const style = { headStyles: { fillColor: [134, 16, 31] as [number, number, number] }, styles: { fontSize: 10 }, margin: { left: 14, right: 14, bottom: 18 } }
  const lastY = () => (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY

  classes.forEach((c, i) => {
    if (i) doc.addPage()
    doc.addImage(logo, 'PNG', 14, 10, 20, 20)
    doc.setFont('helvetica', 'bold').setFontSize(15).text(schoolName, 38, 18)
    doc.setFont('helvetica', 'normal').setFontSize(11)
      .text(`Turma ${c.name} · ${shifts[c.shift] ?? c.shift} · Ano letivo ${c.school_years?.year ?? ''}`, 38, 25)

    const { subjects, students } = data[i]
    autoTable(doc, { ...style, startY: 36, head: [['Disciplina', 'Código', 'Professor']], body: subjects.length ? subjects : [['Nenhuma disciplina', '', '']] })
    autoTable(doc, {
      ...style, startY: lastY() + 8, head: [['Nº', 'Matrícula', `Aluno (${students.length})`]],
      body: students.length ? students.map((s, n) => [n + 1, s.registration, s.name]) : [['', '', 'Nenhum aluno matriculado']],
    })
  })

  const pages = doc.getNumberOfPages()
  const today = new Date().toLocaleDateString('pt-BR')
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p).setFontSize(8).text(`Gerado em ${today} · Protótipo com dados fictícios · Página ${p} de ${pages}`, 14, 289)
  }
  const file = classes.length === 1 ? `turma ${classes[0].name}` : 'turmas'
  doc.save(`${file.replace(/[^\p{L}\p{N} _-]/gu, '')}.pdf`)
}
