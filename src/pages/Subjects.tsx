import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ok, supabase } from '../lib/supabase'
import { useMe } from '../contexts/Auth'
import { useClasses, type ClassRow } from '../lib/queries'
import { classLabel } from '../components/ClassPicker'
import { byName } from '../domain/grades'
import { Alert, Button, Card, Field, Header, Modal, State, Table } from '../components/ui'

type Subject = { id: string; name: string; code: string; education_stage: string }
type ClassLink = { id: string; subject_id: string; class_id: string }
type Teacher = { id: string; profiles: { full_name: string } }
type Assignment = { teacher_id: string; class_subject_id: string }

export default function Subjects() {
  const me = useMe()
  const classes = useClasses()
  const [form, setForm] = useState({ name: '', code: '', education_stage: 'fundamental' })
  const [action, setAction] = useState<{ kind: 'edit' | 'assign' | 'delete'; subject: Subject } | null>(null)
  const [error, setError] = useState('')
  const q = useQuery({
    queryKey: ['subjects'],
    queryFn: async () => ({
      subjects: ok(await supabase.from('subjects').select('id, name, code, education_stage').eq('status', 'active').order('name')) as Subject[],
      links: ok(await supabase.from('class_subjects').select('id, subject_id, class_id')) as ClassLink[],
      teachers: (ok(await supabase.from('teachers').select('id, profiles!inner(full_name, hidden_at)').eq('status', 'active').is('profiles.hidden_at', null)) as unknown as Teacher[])
        .sort(byName((t) => t.profiles.full_name)),
      assignments: ok(await supabase.from('teacher_assignments').select('teacher_id, class_subject_id').eq('status', 'active')) as Assignment[],
    }),
  })

  async function create() {
    const { error } = await supabase.from('subjects').insert({ ...form, institution_id: me.inst })
    if (error) return setError('Não foi possível criar. O código já pode estar em uso.')
    setForm({ ...form, name: '', code: '' }); setError(''); q.refetch()
  }

  /** "9º A: Fulano" para cada turma ativa que tem a disciplina */
  const taughtBy = (s: Subject) => (classes.data ?? []).flatMap((c) => {
    const link = q.data!.links.find((l) => l.subject_id === s.id && l.class_id === c.id)
    if (!link) return []
    const a = q.data!.assignments.find((x) => x.class_subject_id === link.id)
    return [`${c.name}: ${q.data!.teachers.find((t) => t.id === a?.teacher_id)?.profiles.full_name ?? 'sem professor'}`]
  })
  const link = 'text-sm font-bold text-brand underline'

  return (
    <>
      <Header title="Disciplinas" />
      <Card className="mb-4 grid items-end gap-3 md:grid-cols-3">
        <Field label="Nome"><input className="field" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
        <Field label="Código"><input className="field" value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })} /></Field>
        <Button disabled={!form.name.trim() || !form.code.trim()} onClick={create}>Adicionar</Button>
      </Card>
      {error && <div className="mb-4"><Alert>{error}</Alert></div>}
      <Card>
        <State q={q} empty={q.data?.subjects.length === 0} />
        {q.data && (
          <Table head={['Nome', 'Código', 'Professor por turma', 'Ações']}>
            {q.data.subjects.map((s) => (
              <tr key={s.id} className="align-top">
                <td className="font-semibold">{s.name}</td><td>{s.code}</td>
                <td className="text-sm">{taughtBy(s).map((line) => <span key={line} className="block">{line}</span>)}{!taughtBy(s).length && <span className="text-[#5d6477]">Em nenhuma turma</span>}</td>
                <td>
                  <span className="flex flex-wrap gap-3">
                    <button className={link} onClick={() => setAction({ kind: 'assign', subject: s })}>Atribuir professor</button>
                    <button className={link} onClick={() => setAction({ kind: 'edit', subject: s })}>Editar</button>
                    <button className="text-sm font-bold text-red-700 underline" onClick={() => setAction({ kind: 'delete', subject: s })}>Excluir</button>
                  </span>
                </td>
              </tr>
            ))}
          </Table>
        )}
      </Card>
      {action?.kind === 'edit' && <Edit subject={action.subject} onClose={() => setAction(null)} />}
      {action?.kind === 'delete' && <Remove subject={action.subject} onClose={() => setAction(null)} />}
      {action?.kind === 'assign' && q.data && (
        <Assign subject={action.subject} {...q.data} classes={(classes.data ?? []).filter((c) => c.education_stage === action.subject.education_stage)} onClose={() => setAction(null)} />
      )}
    </>
  )
}

function Edit({ subject, onClose }: { subject: Subject; onClose: () => void }) {
  const qc = useQueryClient()
  const [name, setName] = useState(subject.name)
  const [code, setCode] = useState(subject.code)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function save() {
    setBusy(true); setError('')
    const { data, error } = await supabase.from('subjects').update({ name: name.trim(), code: code.trim() }).eq('id', subject.id).select('id')
    setBusy(false)
    if (error || !data.length) return setError(error?.code === '23505' ? 'Este código já está em uso.' : 'Não foi possível salvar.')
    await qc.invalidateQueries(); onClose()
  }
  return (
    <Modal title="Editar disciplina" onClose={onClose}>
      <div className="space-y-3">
        <Field label="Nome"><input className="field" value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label="Código"><input className="field" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} /></Field>
        {error && <Alert>{error}</Alert>}
        <Button className="w-full" busy={busy} disabled={!name.trim() || !code.trim()} onClick={save}>Salvar</Button>
      </div>
    </Modal>
  )
}

function Remove({ subject, onClose }: { subject: Subject; onClose: () => void }) {
  const qc = useQueryClient()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function run() {
    setBusy(true); setError('')
    const { error } = await supabase.rpc('delete_subject', { p_subject: subject.id })
    setBusy(false)
    if (error) return setError(error.message === 'disciplina com notas' ? 'Esta disciplina já tem notas registradas e não pode ser excluída, para não apagar o histórico dos alunos.' : 'Não foi possível excluir.')
    await qc.invalidateQueries(); onClose()
  }
  return (
    <Modal title="Excluir disciplina?" onClose={onClose}>
      <div className="space-y-3">
        <p><b>{subject.name}</b> sai do cadastro e de todas as turmas, junto com os vínculos de professores. Não há como desfazer.</p>
        {error && <Alert>{error}</Alert>}
        <div className="grid grid-cols-2 gap-2">
          <Button variant="ghost" disabled={busy} onClick={onClose}>Cancelar</Button>
          <Button variant="danger" busy={busy} onClick={run}>Sim, excluir</Button>
        </div>
      </div>
    </Modal>
  )
}

function Assign({ subject, classes, teachers, links, assignments, onClose }:
  { subject: Subject; classes: ClassRow[]; teachers: Teacher[]; links: ClassLink[]; assignments: Assignment[]; onClose: () => void }) {
  const qc = useQueryClient()
  const [teacher, setTeacher] = useState('')
  const [chosen, setChosen] = useState<string[]>([])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const current = (classId: string) => {
    const link = links.find((l) => l.subject_id === subject.id && l.class_id === classId)
    return assignments.find((a) => a.class_subject_id === link?.id)?.teacher_id
  }
  const name = (id?: string) => teachers.find((t) => t.id === id)?.profiles.full_name
  function pick(id: string) {
    setTeacher(id)
    setChosen(classes.filter((c) => id && current(c.id) === id).map((c) => c.id))
  }
  async function save() {
    setBusy(true); setError('')
    const { error } = await supabase.rpc('set_subject_teacher', { p_subject: subject.id, p_teacher: teacher, p_classes: chosen })
    setBusy(false)
    if (error) return setError('Não foi possível atribuir.')
    await qc.invalidateQueries(); onClose()
  }
  return (
    <Modal title={`Professor de ${subject.name}`} onClose={onClose}>
      <div className="space-y-3">
        {!teachers.length && <Alert kind="info">Cadastre um professor na aba Professores para poder atribuir.</Alert>}
        {!classes.length && <Alert kind="info">Crie uma turma na aba Turmas para poder atribuir.</Alert>}
        <Field label="Professor"><select className="field" value={teacher} onChange={(e) => pick(e.target.value)}>
          <option value="">Escolha…</option>{teachers.map((t) => <option key={t.id} value={t.id}>{t.profiles.full_name}</option>)}
        </select></Field>
        {teacher && !!classes.length && (
          <fieldset className="space-y-2">
            <legend className="mb-1 text-sm font-bold">Turmas em que leciona esta disciplina</legend>
            {classes.map((c) => (
              <label key={c.id} className="flex items-center gap-2">
                <input type="checkbox" checked={chosen.includes(c.id)} onChange={(e) => setChosen(e.target.checked ? [...chosen, c.id] : chosen.filter((x) => x !== c.id))} />
                {classLabel(c)}{current(c.id) && current(c.id) !== teacher && <span className="text-sm text-[#5d6477]">(hoje: {name(current(c.id)) ?? 'outro professor'})</span>}
              </label>
            ))}
          </fieldset>
        )}
        {error && <Alert>{error}</Alert>}
        <Button className="w-full" busy={busy} disabled={!teacher || !classes.length} onClick={save}>Salvar</Button>
      </div>
    </Modal>
  )
}
