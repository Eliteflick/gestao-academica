import { useState, type ReactNode } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Ban, ChevronDown, Eye, EyeOff, KeyRound, Pencil } from 'lucide-react'
import { callFunction, ok, supabase } from '../lib/supabase'
import { useMe } from '../contexts/Auth'
import { Alert, Button, Field, Modal, State } from './ui'

type Props = {
  userId: string; name: string; role: 'student' | 'teacher'; blocked: boolean; canBlock: boolean; hidden: boolean
  info: [string, string][] // o que a tela já sabe: matrícula, turma, disciplinas
  onPassword: (p: string) => void; onDone: () => void
}
export const actionsButton = 'inline-flex items-center gap-1 rounded-lg border border-[#cfccc3] bg-white px-3 py-1.5 text-sm font-bold hover:bg-[#efede7]'
type View = 'menu' | 'view' | 'edit' | 'password' | 'block' | 'hide'

const empty = { full_name: '', email: '', phone: '', address: '', guardian_name: '', birth_date: '', professional_information: '', note: '' }
type Data = typeof empty

async function load(userId: string, role: Props['role']): Promise<Data> {
  const profile = ok(await supabase.from('profiles').select('full_name').eq('id', userId).single())
  const contact = ok(await supabase.from('profile_private').select('contact_email, phone, address, guardian_name').eq('user_id', userId))[0]
  const note = ok(await supabase.from('staff_notes').select('note').eq('user_id', userId))[0]
  let birth = '', professional = ''
  if (role === 'student') {
    const s = ok(await supabase.from('students').select('id').eq('profile_id', userId).single())
    birth = ok(await supabase.from('student_private').select('birth_date').eq('student_id', s.id))[0]?.birth_date ?? ''
  } else {
    professional = ok(await supabase.from('teachers').select('professional_information').eq('profile_id', userId).single()).professional_information ?? ''
  }
  return {
    full_name: profile.full_name, email: contact?.contact_email ?? '', phone: contact?.phone ?? '', address: contact?.address ?? '',
    guardian_name: contact?.guardian_name ?? '', birth_date: birth, professional_information: professional, note: note?.note ?? '',
  }
}

/** Um só botão por pessoa (Master e Administrador): ver, editar, senha, bloqueio e ocultar. */
export default function UserActions(props: Props) {
  const [view, setView] = useState<View | null>(null)
  return (
    <>
      <button className={actionsButton} onClick={() => setView('menu')}>
        Ações<ChevronDown className="size-4" />
      </button>
      {view && <div className="whitespace-normal font-normal"><Window {...props} view={view} go={setView} /></div>}
    </>
  )
}

function Window({ userId, name, role, blocked, canBlock, hidden, info, onPassword, onDone, view, go }: Props & { view: View; go: (v: View | null) => void }) {
  const me = useMe()
  const qc = useQueryClient()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const close = () => !busy && go(null)
  const open = (v: View) => { setError(''); go(v) }

  async function confirm() {
    setBusy(true); setError('')
    try {
      if (view === 'hide') {
        const { error } = await supabase.rpc('set_hidden', { p_user: userId, p_hidden: !hidden })
        if (error) throw new Error('Não foi possível concluir.')
        go(null); await qc.invalidateQueries()
      } else {
        const action = view === 'password' ? 'reset_password' : blocked ? 'unblock' : 'block'
        const r = await callFunction<{ temporaryPassword?: string }>('admin-accounts', { action, userId, institutionId: me.inst })
        go(null)
        if (r.temporaryPassword) onPassword(r.temporaryPassword)
        onDone()
      }
    } catch (e) { setError((e as Error).message) }
    setBusy(false)
  }

  if (view === 'view' || view === 'edit') return <Record userId={userId} name={name} role={role} info={info} view={view} go={go} />

  if (view === 'menu') {
    const item = (label: string, icon: ReactNode, onClick: () => void) =>
      <button key={label} className="flex w-full items-center gap-3 rounded-lg border border-[#e4e1d8] px-4 py-2.5 text-left font-semibold hover:bg-paper" onClick={onClick}>{icon}{label}</button>
    return (
      <Modal title={name} onClose={close}>
        <div className="space-y-2">
          {item('Ver dados cadastrados', <Eye className="size-4 text-brand" />, () => open('view'))}
          {item('Editar dados', <Pencil className="size-4 text-brand" />, () => open('edit'))}
          {item('Nova senha', <KeyRound className="size-4 text-brand" />, () => open('password'))}
          {canBlock && item(blocked ? 'Desbloquear conta' : 'Bloquear conta', <Ban className="size-4 text-brand" />, () => open('block'))}
          {item(hidden ? 'Reexibir na lista' : 'Ocultar da lista', hidden ? <Eye className="size-4 text-brand" /> : <EyeOff className="size-4 text-brand" />, () => open('hide'))}
        </div>
      </Modal>
    )
  }

  const title = view === 'password' ? 'Gerar senha temporária?' : view === 'block' ? (blocked ? 'Desbloquear conta?' : 'Bloquear conta?') : hidden ? 'Reexibir?' : 'Ocultar da lista?'
  return (
    <Modal title={title} onClose={close}>
      <div className="space-y-3">
        <p><b>{name}</b></p>
        <p className="text-sm text-[#5d6477]">{view === 'hide'
          ? (hidden ? 'O nome volta para a lista.' : `O nome sai da lista de ${role === 'student' ? 'Alunos' : 'Professores'} e pode ser reexibido em “Ver ocultos”. Acesso, turma e notas não mudam.`)
          : 'A ação fica registrada na auditoria.'}</p>
        {error && <Alert>{error}</Alert>}
        <div className="grid grid-cols-2 gap-2">
          <Button variant="ghost" disabled={busy} onClick={() => open('menu')}>Voltar</Button>
          <Button busy={busy} onClick={confirm}>Confirmar</Button>
        </div>
      </div>
    </Modal>
  )
}

function Record({ userId, name, role, info, view, go }: { userId: string; name: string; role: Props['role']; info: [string, string][]; view: 'view' | 'edit'; go: (v: View | null) => void }) {
  const q = useQuery({ queryKey: ['user-data', userId], queryFn: () => load(userId, role), gcTime: 0 })
  const student = role === 'student'
  return (
    <Modal title={view === 'view' ? `Dados de ${name}` : `Editar dados de ${name}`} onClose={() => go(null)}>
      <State q={q} />
      {q.data && view === 'view' && <>
        <dl className="grid gap-x-4 gap-y-2 sm:grid-cols-[11rem_1fr]">
          {([['Nome completo', q.data.full_name], ...info,
            ...(student ? [['Data de nascimento', q.data.birth_date.split('-').reverse().join('/')], ['Nome do responsável', q.data.guardian_name]] : [['Formação ou área', q.data.professional_information]]),
            ['Telefone para contato', q.data.phone], [student ? 'E-mail de contato' : 'E-mail (login)', q.data.email], ['Endereço', q.data.address], ['Observação interna', q.data.note],
          ] as [string, string][]).map(([label, value]) => (
            <div key={label} className="contents"><dt className="text-sm font-bold text-[#5d6477]">{label}</dt><dd className="mb-1 break-words whitespace-pre-wrap">{value || '—'}</dd></div>
          ))}
        </dl>
        <Button className="mt-4 w-full" onClick={() => go('edit')}>Editar dados</Button>
      </>}
      {q.data && view === 'edit' && <Edit userId={userId} role={role} start={q.data} onSaved={() => go('view')} />}
    </Modal>
  )
}

function Edit({ userId, role, start, onSaved }: { userId: string; role: Props['role']; start: Data; onSaved: () => void }) {
  const me = useMe()
  const qc = useQueryClient()
  const [form, setForm] = useState(start)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const student = role === 'student'
  const today = new Date().toLocaleDateString('en-CA')
  const email = form.email.trim().toLowerCase()
  const emailChanged = email !== start.email.toLowerCase()
  const problems = {
    full_name: form.full_name.trim().length < 3 ? 'Informe o nome completo' : '',
    email: (email || (!student && emailChanged)) && !/^\S+@\S+\.\S+$/.test(email) ? 'E-mail inválido' : '',
    phone: form.phone.trim() && !/^[0-9()+\-.\s]{8,20}$/.test(form.phone.trim()) ? 'Use números, como (11) 91234-5678' : '',
    birth_date: form.birth_date > today ? 'Data inválida' : '',
  }
  const bind = (k: keyof Data) => ({ className: 'field', value: form[k], onChange: (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value }) })

  async function save() {
    setBusy(true); setError('')
    try {
      const { error } = await supabase.rpc('update_user_data', { p_user: userId, p_data: { ...form, email } })
      if (error) throw new Error('Não foi possível salvar os dados.')
      if (form.note.trim() !== start.note) {
        const r = await supabase.from('staff_notes').upsert({ user_id: userId, institution_id: me.inst, note: form.note.trim() })
        if (r.error) throw new Error('Os dados foram salvos, mas a observação não.')
      }
      // o e-mail do professor é o login: muda pela função de contas
      if (!student && emailChanged) {
        try { await callFunction('admin-accounts', { action: 'change_email', userId, email, institutionId: me.inst }) }
        catch (e) { throw new Error(`${(e as Error).message}. Os demais dados foram salvos.`) }
      }
      await qc.invalidateQueries()
      onSaved()
    } catch (e) { setError((e as Error).message); setBusy(false) }
  }

  return (
    <form className="space-y-3" noValidate onSubmit={(e) => { e.preventDefault(); save() }}>
      <Field label="Nome completo" error={problems.full_name}><input {...bind('full_name')} /></Field>
      {student && <>
        <Field label="Data de nascimento" error={problems.birth_date}><input type="date" max={today} {...bind('birth_date')} /></Field>
        <Field label="Nome do responsável"><input maxLength={120} {...bind('guardian_name')} /></Field>
      </>}
      {!student && <Field label="Formação ou área"><input maxLength={300} {...bind('professional_information')} /></Field>}
      <Field label="Telefone para contato" error={problems.phone}><input type="tel" maxLength={20} {...bind('phone')} /></Field>
      <Field label={student ? 'E-mail de contato' : 'E-mail'} error={problems.email}><input type="email" maxLength={254} {...bind('email')} /></Field>
      {!student && emailChanged && <Alert kind="info">O professor passará a entrar com o novo e-mail. A senha continua a mesma.</Alert>}
      <Field label="Endereço"><input maxLength={200} {...bind('address')} /></Field>
      <Field label="Observação interna (só Master e Administrador)"><textarea maxLength={2000} rows={3} {...bind('note')} /></Field>
      {error && <Alert>{error}</Alert>}
      <Button type="submit" className="w-full" busy={busy} disabled={Object.values(problems).some(Boolean)}>Salvar dados</Button>
    </form>
  )
}
