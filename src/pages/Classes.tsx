import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { ok, supabase } from '../lib/supabase'
import { can, isStaff, useMe } from '../contexts/Auth'
import { useClasses, useClassSubjects, useRoster, type ClassRow } from '../lib/queries'
import { classLabel } from '../components/ClassPicker'
import { Alert, Badge, Button, Card, Field, Header, Modal, State, Table } from '../components/ui'
import ExportPdf from '../components/ExportPdf'
import BlockStudent, { useStudentAccounts } from '../components/BlockStudent'
import UserActions from '../components/UserActions'
import { TempPassword } from '../components/Accounts'
import ImportStudents from '../components/ImportStudents'

const shifts: Record<string, string> = { manha: 'Manhã', tarde: 'Tarde', noite: 'Noite', integral: 'Integral' }

const date = (iso: string) => iso.split('-').reverse().join('/')

/** Só Master e Administrador chegam aqui; o banco recusa os demais. */
function EditClass({ turma, onClose }: { turma: ClassRow; onClose: () => void }) {
  const qc = useQueryClient()
  const today = new Date().toLocaleDateString('en-CA')
  const [form, setForm] = useState({ name: turma.name, grade_level: String(turma.grade_level), shift: turma.shift, created_on: turma.created_on })
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const badDate = !form.created_on || form.created_on > today
  async function save() {
    setBusy(true)
    const { data, error } = await supabase.from('classes').update({ ...form, name: form.name.trim(), grade_level: Number(form.grade_level) }).eq('id', turma.id).select('id')
    setBusy(false)
    if (error?.code === '23505') return setError('Já existe uma turma com esse nome neste ano e turno.')
    if (error || !data.length) return setError('Não foi possível salvar a turma.')
    await qc.invalidateQueries(); onClose()
  }
  const field = (k: keyof typeof form) => ({ className: 'field', value: form[k], onChange: (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value }) })
  return (
    <Modal title="Editar turma" onClose={onClose}>
      <div className="space-y-3">
        <Field label="Nome"><input {...field('name')} /></Field>
        <Field label="Ano ou série"><input type="number" min={1} max={9} {...field('grade_level')} /></Field>
        <Field label="Turno"><select {...field('shift')}>{Object.entries(shifts).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
        <Field label="Data de criação"><input type="date" max={today} {...field('created_on')} /></Field>
        {badDate && <Alert>Data inválida</Alert>}
        {error && <Alert>{error}</Alert>}
        <Button className="w-full" busy={busy} disabled={!form.name.trim() || badDate} onClick={save}>Salvar</Button>
      </div>
    </Modal>
  )
}

export function Classes() {
  const me = useMe()
  const qc = useQueryClient()
  const q = useClasses()
  const notice = (useLocation().state as { notice?: string } | null)?.notice
  const [creating, setCreating] = useState(false)
  const thisYear = new Date().getFullYear()
  const [form, setForm] = useState({ name: '', year: String(thisYear), grade_level: '1', shift: 'manha' })
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const badYear = !/^\d{4}$/.test(form.year) || Number(form.year) < thisYear || Number(form.year) > thisYear + 5
  async function create() {
    setBusy(true)
    const { error } = await supabase.rpc('create_class', { p_year: Number(form.year), p_name: form.name, p_grade: Number(form.grade_level), p_shift: form.shift })
    setBusy(false)
    if (error) return setError(error.message === 'Ano inválido' ? 'Ano inválido' : error.code === '23505' ? 'Já existe uma turma com esse nome neste ano e turno.' : 'Não foi possível criar a turma.')
    setCreating(false); setError(''); setForm({ ...form, name: '' }); qc.invalidateQueries()
  }
  const field = (k: keyof typeof form) => ({ className: 'field', value: form[k], onChange: (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value }) })
  return (
    <>
      <Header title="Turmas">{isStaff(me) && <><ExportPdf classes={q.data ?? []} label="Exportar PDF" /><Button onClick={() => setCreating(true)}>Nova turma</Button></>}</Header>
      {notice && <div className="mb-4"><Alert kind="info">{notice}</Alert></div>}
      <State q={q} empty={q.data?.length === 0} />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {q.data?.map((c) => (
          <Link key={c.id} to={`/turmas/${c.id}`}>
            <Card className="transition hover:border-brand hover:shadow-md">
              <p className="font-display text-2xl font-semibold">{c.name}</p>
              <p className="text-[#5d6477]">{shifts[c.shift]} · {c.school_years?.year}</p>
              <p className="mt-1 text-sm text-[#5d6477]">Criada em {date(c.created_on)}</p>
            </Card>
          </Link>
        ))}
      </div>
      {creating && (
        <Modal title="Nova turma" onClose={() => setCreating(false)}>
          <div className="space-y-3">
            <Field label="Nome"><input {...field('name')} placeholder="Ex.: 8º B" /></Field>
            <Field label="Ano letivo"><input inputMode="numeric" maxLength={4} aria-invalid={badYear} {...field('year')} /></Field>
            {badYear && <Alert>Ano inválido</Alert>}
            <Field label="Ano ou série"><input type="number" min={1} max={9} {...field('grade_level')} /></Field>
            <Field label="Turno"><select {...field('shift')}>{Object.entries(shifts).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
            {error && <Alert>{error}</Alert>}
            <Button className="w-full" busy={busy} disabled={!form.name.trim() || badYear} onClick={create}>Criar</Button>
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
  const canBlock = me.role === 'teacher' && can(me, 'block_users')
  const accounts = useStudentAccounts(staff || canBlock ? id : '')
  const [password, setPassword] = useState<{ user: string; value: string } | null>(null)
  const [importing, setImporting] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [removing, setRemoving] = useState(false)
  const navigate = useNavigate()
  const extra = useQuery({
    queryKey: ['class-extra', id], enabled: staff,
    queryFn: async () => ({
      catalog: ok(await supabase.from('subjects').select('id, name, education_stage').order('name')),
      teachers: ok(await supabase.from('teachers').select('id, profile_id, profiles(full_name, account_status, hidden_at)').eq('status', 'active')) as unknown as { id: string; profile_id: string; profiles: { full_name: string; account_status: string; hidden_at: string | null } }[],
      links: ok(await supabase.from('teacher_assignments').select('id, teacher_id, class_subject_id').eq('status', 'active')),
    }),
  })

  async function removeClass() {
    setRemoving(true)
    const { data, error } = await supabase.rpc('delete_class', { p_class: id })
    setRemoving(false)
    if (error) { setDeleting(false); return setError('Não foi possível excluir a turma.') }
    navigate('/turmas', { replace: true, state: { notice: data === 'arquivada' ? 'Turma excluída das telas. O histórico de notas foi preservado.' : 'Turma excluída.' } })
    await qc.invalidateQueries()
  }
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
  const teacherActions = (csId: string) => {
    const teacherId = extra.data?.links.find((l) => l.class_subject_id === csId)?.teacher_id
    const t = extra.data?.teachers.find((x) => x.id === teacherId)
    if (!t) return null
    const teaching = subjects.data?.filter((cs) => extra.data!.links.some((l) => l.class_subject_id === cs.id && l.teacher_id === t.id)).map((cs) => cs.subjects.name).join(', ') ?? ''
    return <UserActions userId={t.profile_id} name={t.profiles.full_name} role="teacher" hidden={!!t.profiles.hidden_at} blocked={t.profiles.account_status !== 'active'} canBlock={can(me, 'block_users')}
      info={[['Disciplinas nesta turma', teaching], ['Conta', t.profiles.account_status === 'active' ? 'Ativa' : 'Bloqueada']]}
      onPassword={(value) => setPassword({ user: t.profiles.full_name, value })} onDone={() => extra.refetch()} />
  }
  const studentActions = (r: { student_id: string; name: string; registration: string }) => {
    const account = accounts.data?.get(r.student_id)
    if (!staff) return <BlockStudent name={r.name} registration={r.registration} account={account} onDone={() => accounts.refetch()} />
    if (!account) return null
    return <UserActions userId={account.id} name={r.name} role="student" hidden={account.hidden} blocked={account.status !== 'active'} canBlock={can(me, 'block_users')}
      info={[['Matrícula', r.registration], ['Turma', c ? classLabel(c) : ''], ['Conta', account.status === 'active' ? 'Ativa' : 'Bloqueada']]}
      onPassword={(value) => setPassword({ user: r.registration, value })} onDone={() => accounts.refetch()} />
  }
  const available = extra.data?.catalog.filter((s) => s.education_stage === c?.education_stage && !subjects.data?.some((cs) => cs.subjects.name === s.name))

  return (
    <>
      <Header title={c ? classLabel(c) : 'Turma'} hint={c ? `${shifts[c.shift]} · Criada em ${date(c.created_on)}` : undefined}>
        <Link to="/turmas" className="font-bold text-brand underline">Todas as turmas</Link>
        {staff && c && <><Button variant="ghost" onClick={() => setRenaming(true)}>Editar turma</Button><ExportPdf classes={[c]} label="Exportar PDF" /><Button variant="danger" onClick={() => setDeleting(true)}>Excluir turma</Button></>}
        {c && <ExportPdf classes={[c]} label={staff ? 'Boletim da turma (PDF)' : 'Boletim das minhas disciplinas (PDF)'} report />}
      </Header>
      {deleting && c && (
        <Modal title="Excluir turma?" onClose={() => !removing && setDeleting(false)}>
          <div className="space-y-3">
            <p><b>{classLabel(c)}</b>, com {roster.data?.length ?? 0} aluno(s), deixa de existir nas telas. Não há como desfazer.</p>
            <p className="text-sm">Os logins dos alunos continuam e eles podem ser matriculados em outra turma. Se a turma já tiver notas ou encerramentos, eles ficam guardados no banco e na auditoria, mas somem também do boletim dos alunos.</p>
            <div className="grid grid-cols-2 gap-2">
              <Button variant="ghost" disabled={removing} onClick={() => setDeleting(false)}>Cancelar</Button>
              <Button variant="danger" busy={removing} disabled={!roster.data} onClick={removeClass}>Sim, excluir</Button>
            </div>
          </div>
        </Modal>
      )}
      {password && <TempPassword {...password} onClose={() => setPassword(null)} />}
      {importing && c && <ImportStudents classId={c.id} className={classLabel(c)} enrolled={(roster.data ?? []).map((r) => r.name)} onClose={() => setImporting(false)} />}
      {renaming && c && <EditClass turma={c} onClose={() => setRenaming(false)} />}
      {error && <div className="mb-4"><Alert>{error}</Alert></div>}
      <div className="grid gap-4 xl:grid-cols-2">
        <Card>
          <h2 className="font-display mb-2 text-xl font-semibold">Disciplinas</h2>
          <State q={subjects} empty={subjects.data?.length === 0} />
          <Table head={['Disciplina', staff ? 'Professor' : 'Código']}>
            {subjects.data?.map((s) => (
              <tr key={s.id}><td className="font-semibold">{s.subjects.name}</td><td>
                {staff ? (
                  <div className="flex items-center gap-2"><select aria-label={`Professor de ${s.subjects.name}`} className="field !py-1" value={extra.data?.links.find((l) => l.class_subject_id === s.id)?.teacher_id ?? ''} onChange={(e) => assign(s.id, e.target.value)}>
                    <option value="">Sem professor</option>{extra.data?.teachers.map((t) => <option key={t.id} value={t.id}>{t.profiles.full_name}</option>)}
                  </select>{teacherActions(s.id)}</div>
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
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display text-xl font-semibold">Alunos ({roster.data?.length ?? 0})</h2>
            {staff && c && roster.data && <Button onClick={() => setImporting(true)}>Enviar lista de alunos (.txt)</Button>}
          </div>
          <State q={roster} empty={roster.data?.length === 0} />
          <Table head={staff || canBlock ? ['Nome', 'Matrícula', 'Ações'] : ['Nome', 'Matrícula']}>{roster.data?.map((r) => <tr key={r.id}>
            <td>{r.name}{accounts.data?.get(r.student_id)?.status === 'blocked' && <span className="ml-2"><Badge tone="red">Bloqueada</Badge></span>}</td><td>{r.registration}</td>
            {(staff || canBlock) && <td>{studentActions(r)}</td>}</tr>)}</Table>
        </Card>
      </div>
    </>
  )
}
