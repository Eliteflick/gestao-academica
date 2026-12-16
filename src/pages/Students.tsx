import { useState } from 'react'
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { callFunction, ok, supabase } from '../lib/supabase'
import { can, useMe } from '../contexts/Auth'
import { useClasses } from '../lib/queries'
import { classLabel } from '../components/ClassPicker'
import { TempPassword } from '../components/Accounts'
import UserActions from '../components/UserActions'
import DeleteStudents, { type Picked } from '../components/DeleteStudents'
import { Alert, Badge, Button, Card, Field, Header, Modal, State, Table } from '../components/ui'

const PAGE = 15
const like = (search: string) => `%${search.replace(/[%_\\]/g, '')}%`
type Row = { id: string; registration_number: string; profile_id: string; profiles: { full_name: string; account_status: string }; enrollments: { class_id: string; enrollment_status: string }[] }
const schema = z.object({
  fullName: z.string().trim().min(3, 'Informe o nome completo'),
  registration: z.string().trim().regex(/^[A-Za-z0-9.\-]{1,30}$/, 'Use letras, números, ponto ou hífen'),
  email: z.union([z.literal(''), z.string().email('E-mail inválido')]),
  birthDate: z.string(),
})

export default function Students() {
  const me = useMe()
  const qc = useQueryClient()
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(0)
  const [creating, setCreating] = useState(false)
  const [showHidden, setShowHidden] = useState(false)
  const [password, setPassword] = useState<{ user: string; value: string } | null>(null)
  const [error, setError] = useState('')
  const [picked, setPicked] = useState<Picked>(new Map()) // vale entre páginas e buscas
  const [deleting, setDeleting] = useState(false)
  const classes = useClasses()
  const q = useQuery({
    queryKey: ['students', search, page, showHidden], placeholderData: keepPreviousData,
    queryFn: async () => {
      let query = supabase.from('students')
        .select('id, registration_number, profile_id, profiles!inner(full_name, account_status), enrollments(class_id, enrollment_status)', { count: 'exact' })
        .eq('status', 'active') // excluído com histórico guardado não volta à tela
        .ilike('profiles.full_name', like(search))
        .order('profiles(full_name)').range(page * PAGE, page * PAGE + PAGE - 1)
      query = showHidden ? query.not('profiles.hidden_at', 'is', null) : query.is('profiles.hidden_at', null)
      const r = await query
      return { rows: ok(r) as unknown as Row[], count: r.count ?? 0 }
    },
  })

  function pick(rows: Row[], on: boolean) {
    setPicked((old) => {
      const next = new Map(old)
      rows.forEach((s) => (on ? next.set(s.profile_id, s.profiles.full_name) : next.delete(s.profile_id)))
      return next
    })
  }
  async function pickAll() {
    let query = supabase.from('students').select('profile_id, profiles!inner(full_name)').eq('status', 'active').ilike('profiles.full_name', like(search)).limit(1000)
    query = showHidden ? query.not('profiles.hidden_at', 'is', null) : query.is('profiles.hidden_at', null)
    const r = await query
    if (r.error) return setError('Não foi possível marcar todos.')
    pick(r.data as unknown as Row[], true)
  }

  async function enroll(studentId: string, classId: string) {
    const c = classes.data!.find((x) => x.id === classId)!
    const { error } = await supabase.from('enrollments').insert({ institution_id: me.inst, student_id: studentId, class_id: classId, school_year_id: c.school_year_id })
    setError(error ? 'Não foi possível matricular este aluno.' : '')
    qc.invalidateQueries()
  }

  return (
    <>
      <Header title={showHidden ? 'Alunos ocultos' : 'Alunos'} hint={`${q.data?.count ?? 0} ${showHidden ? 'ocultos' : 'cadastrados'}`}><Button variant="ghost" onClick={() => { setShowHidden(!showHidden); setPage(0); setPicked(new Map()) }}>{showHidden ? 'Voltar à lista' : 'Ver ocultos'}</Button><Button onClick={() => setCreating(true)}>Novo aluno</Button></Header>
      <Card className="space-y-3">
        <input className="field max-w-sm" placeholder="Buscar pelo nome" aria-label="Buscar pelo nome" value={search} onChange={(e) => { setSearch(e.target.value); setPage(0) }} />
        {error && <Alert>{error}</Alert>}
        {!!q.data?.rows.length && (
          <div className="flex flex-wrap items-center gap-4">
            <label className="flex items-center gap-2 text-sm font-bold">
              <input type="checkbox" checked={q.data.rows.every((s) => picked.has(s.profile_id))} onChange={(e) => pick(q.data.rows, e.target.checked)} />Marcar esta página
            </label>
            {q.data.count > q.data.rows.length && <button className="text-sm font-bold text-brand underline" onClick={pickAll}>Marcar todos os {q.data.count}</button>}
            {!!picked.size && <>
              <button className="text-sm font-bold text-brand underline" onClick={() => setPicked(new Map())}>Desmarcar</button>
              <span className="ml-auto"><Button variant="danger" onClick={() => setDeleting(true)}>Excluir marcados ({picked.size})</Button></span>
            </>}
          </div>
        )}
        <State q={q} empty={q.data?.rows.length === 0} />
        {!!q.data?.rows.length && (
          <Table head={['Nome', 'Matrícula', 'Turma', 'Conta', 'Ações']}>
            {q.data.rows.map((s) => {
              const current = s.enrollments.find((e) => e.enrollment_status === 'active')
              const c = classes.data?.find((x) => x.id === current?.class_id)
              return (
                <tr key={s.id}>
                  <td className="font-semibold">
                    <label className="flex items-center gap-2"><input type="checkbox" checked={picked.has(s.profile_id)} onChange={(e) => pick([s], e.target.checked)} />{s.profiles.full_name}</label>
                  </td><td>{s.registration_number}</td>
                  <td>{c ? classLabel(c) : (
                    <select aria-label="Matricular em turma" className="field !w-44 !py-1" value="" onChange={(e) => e.target.value && enroll(s.id, e.target.value)}>
                      <option value="">Matricular em…</option>{classes.data?.map((x) => <option key={x.id} value={x.id}>{classLabel(x)}</option>)}
                    </select>)}</td>
                  <td>{s.profiles.account_status === 'active' ? <Badge tone="green">Ativa</Badge> : <Badge tone="red">Bloqueada</Badge>}</td>
                  <td><UserActions userId={s.profile_id} name={s.profiles.full_name} role="student" hidden={showHidden} blocked={s.profiles.account_status !== 'active'} canBlock={can(me, 'block_users')}
                    info={[['Matrícula', s.registration_number], ['Turma', c ? classLabel(c) : 'Sem turma'], ['Conta', s.profiles.account_status === 'active' ? 'Ativa' : 'Bloqueada']]}
                    onPassword={(value) => setPassword({ user: s.registration_number, value })} onDone={() => q.refetch()} /></td>
                </tr>
              )
            })}
          </Table>
        )}
        <div className="flex items-center justify-end gap-2">
          <Button variant="ghost" disabled={page === 0} onClick={() => setPage(page - 1)}>Anterior</Button>
          <span className="text-sm">Página {page + 1} de {Math.max(1, Math.ceil((q.data?.count ?? 0) / PAGE))}</span>
          <Button variant="ghost" disabled={(page + 1) * PAGE >= (q.data?.count ?? 0)} onClick={() => setPage(page + 1)}>Próxima</Button>
        </div>
      </Card>
      {deleting && <DeleteStudents picked={picked} onClose={(removed) => {
        setDeleting(false)
        if (!removed.length) return
        setPicked((old) => new Map([...old].filter(([id]) => !removed.includes(id))))
        setPage(0)
      }} />}
      {creating && <NewStudent onClose={() => setCreating(false)} onCreated={(p) => { setCreating(false); setPassword(p); qc.invalidateQueries({ queryKey: ['students'] }) }} />}
      {password && <TempPassword {...password} onClose={() => setPassword(null)} />}
    </>
  )
}

function NewStudent({ onClose, onCreated }: { onClose: () => void; onCreated: (p: { user: string; value: string }) => void }) {
  const me = useMe()
  const [error, setError] = useState('')
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<z.infer<typeof schema>>({ resolver: zodResolver(schema), defaultValues: { email: '', birthDate: '' } })
  const submit = handleSubmit(async (v) => {
    setError('')
    try {
      const r = await callFunction<{ temporaryPassword: string }>('admin-accounts', { action: 'create', role: 'student', institutionId: me.inst, ...v, birthDate: v.birthDate || null, email: v.email || null })
      onCreated({ user: v.registration, value: r.temporaryPassword })
    } catch (e) { setError((e as Error).message) }
  })
  return (
    <Modal title="Novo aluno" onClose={onClose}>
      <form onSubmit={submit} className="space-y-3" noValidate>
        <Alert kind="info">Use apenas dados fictícios neste protótipo.</Alert>
        <Field label="Nome completo" error={errors.fullName?.message}><input className="field" {...register('fullName')} /></Field>
        <Field label="Matrícula" error={errors.registration?.message}><input className="field" {...register('registration')} /></Field>
        <p className="text-sm text-[#5d6477]">Senha do primeiro acesso: matrícula, @ e o ano. O aluno cria outra ao entrar.</p>
        <Field label="E-mail pessoal ou do responsável (opcional)" error={errors.email?.message}><input className="field" type="email" {...register('email')} /></Field>
        <Field label="Data de nascimento (opcional)"><input className="field" type="date" {...register('birthDate')} /></Field>
        {error && <Alert>{error}</Alert>}
        <Button type="submit" busy={isSubmitting} className="w-full">Cadastrar</Button>
      </form>
    </Modal>
  )
}
