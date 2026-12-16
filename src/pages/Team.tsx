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
  const [creating, setCreating] = useState<'admin' | 'teacher' | null>(null)
  const [removing, setRemoving] = useState<Member | null>(null)
  const [busy, setBusy] = useState(false)
  const [password, setPassword] = useState<{ user: string; value: string } | null>(null)
  const [error, setError] = useState('')
  const [resetting, setResetting] = useState<Member | null>(null)
  const [notice, setNotice] = useState('')
  const q = useQuery({
    queryKey: ['team'],
    queryFn: async () => ({
      members: (ok(await supabase.from('memberships').select('user_id, role, profiles!inner(full_name, account_status)').is('profiles.hidden_at', null).eq('institution_id', me.inst).in('role', ['master', 'admin', 'teacher'])) as unknown as Member[])
        .sort(byName((m) => m.profiles.full_name)),
      perms: ok(await supabase.from('admin_permissions').select('user_id, permission').eq('institution_id', me.inst)),
      withMfa: new Set((ok(await supabase.rpc('admins_with_mfa', { p_institution: me.inst })) ?? []) as string[]),
    }),
  })

  async function toggle(user: string, permission: string, on: boolean) {
    const r = on
      ? await supabase.from('admin_permissions').insert({ user_id: user, institution_id: me.inst, permission })
      : await supabase.from('admin_permissions').delete().eq('user_id', user).eq('institution_id', me.inst).eq('permission', permission)
    setError(r.error ? 'Não foi possível alterar a permissão.' : '')
    q.refetch()
  }

  async function remove() {
    setBusy(true); setError('')
    try {
      const r = await callFunction<{ warning?: string }>('admin-accounts', { action: 'delete_admin', userId: removing!.user_id, institutionId: me.inst })
      setError(r.warning ?? '')
      setRemoving(null)
      await qc.invalidateQueries({ queryKey: ['team'] })
    } catch (e) { setError((e as Error).message) }
    setBusy(false)
  }

  async function resetMfa() {
    setBusy(true); setError('')
    const r = await supabase.rpc('reset_admin_mfa', { p_institution: me.inst, p_user: resetting!.user_id })
    if (r.error) setError('Não foi possível remover o autenticador.')
    else {
      setNotice(`Autenticador de ${resetting!.profiles.full_name} removido. No próximo login, um novo QR Code aparece para cadastro.`)
      setResetting(null)
      await q.refetch()
    }
    setBusy(false)
  }

  return (
    <>
      <Header title="Equipe" hint="Administradores e professores">
        {me.role === 'master' && <Button onClick={() => setCreating('admin')}>Novo administrador</Button>}
        <Button variant={me.role === 'master' ? 'ghost' : 'primary'} onClick={() => setCreating('teacher')}>Novo professor</Button>
      </Header>
      <Card className="space-y-3">
        {error && !resetting && <Alert>{error}</Alert>}
        {notice && <p role="status" className="rounded-lg bg-green-50 px-3 py-2 text-sm font-semibold text-green-800">{notice}</p>}
        <State q={q} />
        {q.data && (
          <Table head={['Nome', 'Perfil', 'Permissões', 'Conta', 'Ações']}>
            {q.data.members.map((m) => {
              const manageable = m.user_id !== me.id && m.role !== 'master' && (me.role === 'master' || m.role === 'teacher')
              return (
                <tr key={m.user_id}>
                  <td className="font-semibold">{m.profiles.full_name}</td><td>{roleLabel[m.role]}</td>
                  <td>{m.role === 'master' ? <span className="text-sm text-[#5d6477]">Todas</span> : <>
                    {Object.entries(perms).map(([key, label]) => (
                      <label key={key} className="mr-3 inline-flex items-center gap-1 text-sm">
                        <input type="checkbox" aria-label={`${label}: ${m.profiles.full_name}`} disabled={me.role !== 'master' && m.role !== 'teacher'} checked={q.data.perms.some((p) => p.user_id === m.user_id && p.permission === key)} onChange={(e) => toggle(m.user_id, key, e.target.checked)} />{label}
                      </label>))}
                    {m.role === 'teacher' && <span className="block text-xs text-[#5d6477]">Valem só nas turmas em que leciona</span>}
                  </>}</td>
                  <td>{m.profiles.account_status === 'active' ? <Badge tone="green">Ativa</Badge> : <Badge tone="red">Bloqueada</Badge>}</td>
                  <td>{manageable && <AccountActions userId={m.user_id} blocked={m.profiles.account_status !== 'active'} canBlock={can(me, 'block_users')}
                    onPassword={(value) => setPassword({ user: m.profiles.full_name, value })} onDone={() => q.refetch()} />}
                    {me.role === 'master' && m.role === 'admin' && <button className="mt-1 text-sm font-bold text-red-700 underline" onClick={() => { setError(''); setRemoving(m) }}>Excluir</button>}
                    {m.role === 'admin' && m.user_id !== me.id && q.data.withMfa.has(m.user_id) && <button className="mt-1 block text-sm font-bold text-red-700 underline" onClick={() => { setError(''); setNotice(''); setResetting(m) }}>Remover autenticador</button>}</td>
                </tr>
              )
            })}
          </Table>
        )}
      </Card>
      {creating && <NewMember role={creating} onClose={() => setCreating(null)} onCreated={(p) => { setCreating(null); setPassword(p); qc.invalidateQueries({ queryKey: ['team'] }) }} />}
      {removing && (
        <Modal title="Excluir administrador?" onClose={() => !busy && setRemoving(null)}>
          <div className="space-y-3">
            <p><b>{removing.profiles.full_name}</b> perde o acesso agora e não há como desfazer. O que essa pessoa fez continua na auditoria.</p>
            {error && <Alert>{error}</Alert>}
            <div className="grid grid-cols-2 gap-2">
              <Button variant="ghost" disabled={busy} onClick={() => setRemoving(null)}>Cancelar</Button>
              <Button variant="danger" busy={busy} onClick={remove}>Sim, excluir</Button>
            </div>
          </div>
        </Modal>
      )}
      {resetting && (
        <Modal title="Remover autenticador?" onClose={() => !busy && setResetting(null)}>
          <div className="space-y-3">
            <p>Use quando <b>{resetting.profiles.full_name}</b> perdeu ou trocou o celular. Confirme que o pedido veio mesmo dessa pessoa.</p>
            <p>As sessões abertas dela são encerradas e, no próximo login, um novo QR Code aparece. A ação fica registrada na auditoria.</p>
            {error && <Alert>{error}</Alert>}
            <div className="grid grid-cols-2 gap-2">
              <Button variant="ghost" disabled={busy} onClick={() => setResetting(null)}>Cancelar</Button>
              <Button variant="danger" busy={busy} onClick={resetMfa}>Sim, remover</Button>
            </div>
          </div>
        </Modal>
      )}
      {password && <TempPassword {...password} onClose={() => setPassword(null)} />}
    </>
  )
}

export function NewMember({ role, onClose, onCreated }: { role: 'admin' | 'teacher'; onClose: () => void; onCreated: (p: { user: string; value: string }) => void }) {
  const me = useMe()
  const [fullName, setName] = useState('')
  const [email, setEmail] = useState('')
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
    <Modal title={role === 'admin' ? 'Novo administrador' : 'Novo professor'} onClose={onClose}>
      <div className="space-y-3">
        <Field label="Nome completo"><input className="field" value={fullName} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label="E-mail"><input className="field" type="email" value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
        {error && <Alert>{error}</Alert>}
        <Button className="w-full" busy={busy} disabled={fullName.trim().length < 3 || !/^\S+@\S+\.\S+$/.test(email)} onClick={submit}>Criar conta</Button>
      </div>
    </Modal>
  )
}
