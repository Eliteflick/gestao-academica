import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { callFunction, ok, supabase } from '../lib/supabase'
import { can, useMe } from '../contexts/Auth'
import { byName, roleLabel } from '../domain/grades'
import { AccountActions, TempPassword } from '../components/Accounts'
import { Alert, Badge, Button, Card, Field, Header, Modal, State, Table } from '../components/ui'

type Member = { user_id: string; role: string; profiles: { full_name: string; account_status: string } }
const perms = { edit_grades: 'Corrigir notas', close_periods: 'Encerrar períodos', block_users: 'Bloquear usuários' }

export default function Team() {
  const me = useMe()
  const qc = useQueryClient()
  const [creating, setCreating] = useState(false)
  const [password, setPassword] = useState<{ user: string; value: string } | null>(null)
  const [error, setError] = useState('')
  const q = useQuery({
    queryKey: ['team'],
    queryFn: async () => ({
      members: (ok(await supabase.from('memberships').select('user_id, role, profiles!inner(full_name, account_status)').is('profiles.hidden_at', null).eq('institution_id', me.inst).in('role', ['master', 'admin', 'teacher'])) as unknown as Member[])
        .sort(byName((m) => m.profiles.full_name)),
      perms: ok(await supabase.from('admin_permissions').select('user_id, permission').eq('institution_id', me.inst)),
    }),
  })

  async function toggle(user: string, permission: string, on: boolean) {
    const r = on
      ? await supabase.from('admin_permissions').insert({ user_id: user, institution_id: me.inst, permission })
      : await supabase.from('admin_permissions').delete().eq('user_id', user).eq('institution_id', me.inst).eq('permission', permission)
    setError(r.error ? 'Não foi possível alterar a permissão.' : '')
    q.refetch()
  }

  return (
    <>
      <Header title="Equipe" hint="Administradores e professores"><Button onClick={() => setCreating(true)}>Nova conta</Button></Header>
      <Card className="space-y-3">
        {error && <Alert>{error}</Alert>}
        <State q={q} />
        {q.data && (
          <Table head={['Nome', 'Perfil', 'Permissões', 'Conta', 'Ações']}>
            {q.data.members.map((m) => {
              const manageable = m.user_id !== me.id && m.role !== 'master' && (me.role === 'master' || m.role === 'teacher')
              return (
                <tr key={m.user_id}>
                  <td className="font-semibold">{m.profiles.full_name}</td><td>{roleLabel[m.role]}</td>
                  <td>{m.role === 'admin' ? Object.entries(perms).map(([key, label]) => (
                    <label key={key} className="mr-3 inline-flex items-center gap-1 text-sm">
                      <input type="checkbox" disabled={me.role !== 'master'} checked={q.data.perms.some((p) => p.user_id === m.user_id && p.permission === key)} onChange={(e) => toggle(m.user_id, key, e.target.checked)} />{label}
                    </label>)) : <span className="text-sm text-[#5d6477]">{m.role === 'master' ? 'Todas' : 'Próprias turmas'}</span>}</td>
                  <td>{m.profiles.account_status === 'active' ? <Badge tone="green">Ativa</Badge> : <Badge tone="red">Bloqueada</Badge>}</td>
                  <td>{manageable && <AccountActions userId={m.user_id} blocked={m.profiles.account_status !== 'active'} canBlock={can(me, 'block_users')}
                    onPassword={(value) => setPassword({ user: m.profiles.full_name, value })} onDone={() => q.refetch()} />}</td>
                </tr>
              )
            })}
          </Table>
        )}
      </Card>
      {creating && <NewMember onClose={() => setCreating(false)} onCreated={(p) => { setCreating(false); setPassword(p); qc.invalidateQueries({ queryKey: ['team'] }) }} />}
      {password && <TempPassword {...password} onClose={() => setPassword(null)} />}
    </>
  )
}

export function NewMember({ onlyTeacher, onClose, onCreated }: { onlyTeacher?: boolean; onClose: () => void; onCreated: (p: { user: string; value: string }) => void }) {
  const me = useMe()
  const [fullName, setName] = useState('')
  const [email, setEmail] = useState('')
  const [role, setRole] = useState('teacher')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function submit() {
    setBusy(true); setError('')
    try {
      const r = await callFunction<{ temporaryPassword: string }>('admin-accounts', { action: 'create', role, fullName, email, institutionId: me.inst })
      onCreated({ user: email, value: r.temporaryPassword })
    } catch (e) { setError((e as Error).message); setBusy(false) }
  }
  return (
    <Modal title={onlyTeacher ? 'Novo professor' : 'Nova conta'} onClose={onClose}>
      <div className="space-y-3">
        {!onlyTeacher && <Field label="Perfil"><select className="field" value={role} onChange={(e) => setRole(e.target.value)}>
          <option value="teacher">Professor</option>{me.role === 'master' && <option value="admin">Administrador Geral</option>}
        </select></Field>}
        <Field label="Nome completo"><input className="field" value={fullName} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label="E-mail"><input className="field" type="email" value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
        {error && <Alert>{error}</Alert>}
        <Button className="w-full" busy={busy} disabled={fullName.trim().length < 3 || !/^\S+@\S+\.\S+$/.test(email)} onClick={submit}>Criar conta</Button>
      </div>
    </Modal>
  )
}
