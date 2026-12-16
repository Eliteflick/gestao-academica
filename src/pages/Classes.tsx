import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useParams } from 'react-router-dom'
import { ok, supabase } from '../lib/supabase'
import { isStaff, useMe } from '../contexts/Auth'
import { useClasses, useClassSubjects, useRoster } from '../lib/queries'
import { classLabel } from '../components/ClassPicker'
import { Alert, Button, Card, Field, Header, Modal, State, Table } from '../components/ui'
import EditName from '../components/EditName'
import { exportClassesPdf, exportReportPdf } from '../lib/classPdf'
import type { ClassRow } from '../lib/queries'

// só é exibido para Master e Administrador
function ExportPdf({ classes, label, report }: { classes: ClassRow[]; label: string; report?: boolean }) {
  const me = useMe()
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  async function run() {
    setBusy(true); setFailed(false)
    const school = me.instName || 'Colégio Santo Antônio'
    try { await (report ? exportReportPdf(classes[0], school) : exportClassesPdf(classes, school)) } catch { setFailed(true) }
    setBusy(false)
  }
  return (
    <>
      {failed && <span role="alert" className="text-sm text-red-700">Não foi possível gerar o PDF.</span>}
      <Button variant="ghost" busy={busy} disabled={!classes.length} onClick={run}>{label}</Button>
    </>
  )
}

const shifts: Record<string, string> = { manha: 'Manhã', tarde: 'Tarde', noite: 'Noite', integral: 'Integral' }

export function Classes() {
  const me = useMe()
  const qc = useQueryClient()
  const q = useClasses()
  const [creating, setCreating] = useState(false)
  const [form, setForm] = useState({ name: '', education_stage: 'fundamental', grade_level: '1', shift: 'manha', school_year_id: '' })
  const [error, setError] = useState('')
  const years = useQuery({ queryKey: ['years'], queryFn: async () => ok(await supabase.from('school_years').select('id, year').order('year', { ascending: false })) })
  async function create() {
    const { error } = await supabase.from('classes').insert({ ...form, grade_level: Number(form.grade_level), school_year_id: form.school_year_id || years.data![0].id, institution_id: me.inst })
    if (error) return setError('Não foi possível criar a turma. Verifique se ela já existe.')
    setCreating(false); setError(''); qc.invalidateQueries({ queryKey: ['classes'] })
  }
  const field = (k: keyof typeof form) => ({ className: 'field', value: form[k], onChange: (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value }) })
  return (
    <>
      <Header title="Turmas">{isStaff(me) && <><ExportPdf classes={q.data ?? []} label="Exportar PDF" /><Button onClick={() => setCreating(true)}>Nova turma</Button></>}</Header>
      <State q={q} empty={q.data?.length === 0} />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {q.data?.map((c) => (
          <Link key={c.id} to={`/turmas/${c.id}`}>
            <Card className="transition hover:border-brand hover:shadow-md">
              <p className="font-display text-2xl font-semibold">{c.name}</p>
              <p className="text-[#5d6477]">{shifts[c.shift]} · {c.school_years?.year}</p>
            </Card>
          </Link>
        ))}
      </div>
      {creating && (
        <Modal title="Nova turma" onClose={() => setCreating(false)}>
          <div className="space-y-3">
            <Field label="Nome"><input {...field('name')} placeholder="Ex.: 8º B" /></Field>
            <Field label="Ano letivo"><select {...field('school_year_id')}>{years.data?.map((y) => <option key={y.id} value={y.id}>{y.year}</option>)}</select></Field>
            <Field label="Ano ou série"><input type="number" min={1} max={9} {...field('grade_level')} /></Field>
            <Field label="Turno"><select {...field('shift')}>{Object.entries(shifts).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
            {error && <Alert>{error}</Alert>}
            <Button className="w-full" disabled={!form.name.trim() || !years.data?.length} onClick={create}>Criar</Button>
          </div>
        </Modal>
      )}
    </>
  )
}

export function ClassDetail() {
  const { id = '' } = useParams()
  const me = useMe()
  const qc = useQueryClient()
  const staff = isStaff(me)
  const c = useClasses().data?.find((x) => x.id === id)
  const subjects = useClassSubjects(id)
  const roster = useRoster(id)
  const [error, setError] = useState('')
  const [renaming, setRenaming] = useState(false)
  const extra = useQuery({
    queryKey: ['class-extra', id], enabled: staff,
    queryFn: async () => ({
      catalog: ok(await supabase.from('subjects').select('id, name, education_stage').order('name')),
      teachers: ok(await supabase.from('teachers').select('id, profiles(full_name)').eq('status', 'active')) as unknown as { id: string; profiles: { full_name: string } }[],
      links: ok(await supabase.from('teacher_assignments').select('id, teacher_id, class_subject_id').eq('status', 'active')),
    }),
  })

  async function addSubject(subjectId: string) {
    const { data, error } = await supabase.from('class_subjects').insert({ institution_id: me.inst, class_id: id, subject_id: subjectId, school_year_id: c!.school_year_id }).select('id').single()
    if (error) return setError('Não foi possível incluir a disciplina.')
    const g = await supabase.rpc('generate_assessments', { p_class_subject: data.id })
    setError(g.error?.message ?? ''); qc.invalidateQueries()
  }
  async function assign(csId: string, teacherId: string) {
    const old = extra.data!.links.find((l) => l.class_subject_id === csId)
    // o vínculo anterior é encerrado, não apagado
    if (old) await supabase.from('teacher_assignments').update({ status: 'inactive', ends_on: new Date().toLocaleDateString('en-CA') }).eq('id', old.id)
    if (teacherId) {
      const { error } = await supabase.from('teacher_assignments').insert({ institution_id: me.inst, teacher_id: teacherId, class_subject_id: csId })
      setError(error ? 'Não foi possível vincular o professor.' : '')
    }
    extra.refetch()
  }
  const available = extra.data?.catalog.filter((s) => s.education_stage === c?.education_stage && !subjects.data?.some((cs) => cs.subjects.name === s.name))

  return (
    <>
      <Header title={c ? classLabel(c) : 'Turma'}>
        <Link to="/turmas" className="font-bold text-brand underline">Todas as turmas</Link>
        {staff && c && <><Button variant="ghost" onClick={() => setRenaming(true)}>Editar nome</Button><ExportPdf classes={[c]} label="Exportar PDF" /><ExportPdf classes={[c]} label="Boletim da turma (PDF)" report /></>}
      </Header>
      {renaming && c && (
        <EditName title="Editar nome da turma" current={c.name} onClose={() => setRenaming(false)}
          onSave={async (name) => {
            const { data, error } = await supabase.from('classes').update({ name }).eq('id', c.id).select('id')
            if (error?.code === '23505') return 'Já existe uma turma com esse nome neste ano e turno.'
            return error || !data.length ? 'Não foi possível salvar o nome.' : undefined
          }} />
      )}
      {error && <div className="mb-4"><Alert>{error}</Alert></div>}
      <div className="grid gap-4 xl:grid-cols-2">
        <Card>
          <h2 className="font-display mb-2 text-xl font-semibold">Disciplinas</h2>
          <State q={subjects} empty={subjects.data?.length === 0} />
          <Table head={['Disciplina', staff ? 'Professor' : 'Código']}>
            {subjects.data?.map((s) => (
              <tr key={s.id}><td className="font-semibold">{s.subjects.name}</td><td>
                {staff ? (
                  <select aria-label={`Professor de ${s.subjects.name}`} className="field !py-1" value={extra.data?.links.find((l) => l.class_subject_id === s.id)?.teacher_id ?? ''} onChange={(e) => assign(s.id, e.target.value)}>
                    <option value="">Sem professor</option>{extra.data?.teachers.map((t) => <option key={t.id} value={t.id}>{t.profiles.full_name}</option>)}
                  </select>
                ) : s.subjects.code}
              </td></tr>
            ))}
          </Table>
          {staff && !!available?.length && (
            <select aria-label="Incluir disciplina" className="field mt-3" value="" onChange={(e) => e.target.value && addSubject(e.target.value)}>
              <option value="">Incluir disciplina…</option>{available.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          )}
        </Card>
        <Card>
          <h2 className="font-display mb-2 text-xl font-semibold">Alunos ({roster.data?.length ?? 0})</h2>
          <State q={roster} empty={roster.data?.length === 0} />
          <Table head={['Nome', 'Matrícula']}>{roster.data?.map((r) => <tr key={r.id}><td>{r.name}</td><td>{r.registration}</td></tr>)}</Table>
        </Card>
      </div>
    </>
  )
}

export function Subjects() {
  const me = useMe()
  const [form, setForm] = useState({ name: '', code: '', education_stage: 'fundamental' })
  const [error, setError] = useState('')
  const q = useQuery({ queryKey: ['subjects'], queryFn: async () => ok(await supabase.from('subjects').select('id, name, code').eq('status', 'active').order('name')) })
  async function create() {
    const { error } = await supabase.from('subjects').insert({ ...form, institution_id: me.inst })
    if (error) return setError('Não foi possível criar. O código já pode estar em uso.')
    setForm({ ...form, name: '', code: '' }); setError(''); q.refetch()
  }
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
        <State q={q} empty={q.data?.length === 0} />
        <Table head={['Nome', 'Código']}>{q.data?.map((s) => <tr key={s.id}><td className="font-semibold">{s.name}</td><td>{s.code}</td></tr>)}</Table>
      </Card>
    </>
  )
}
