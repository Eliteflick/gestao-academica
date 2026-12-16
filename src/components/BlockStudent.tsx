import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { callFunction, ok, supabase } from '../lib/supabase'
import { useMe } from '../contexts/Auth'
import { Alert, Button, Modal } from './ui'

type Account = { id: string; status: string; blockedBy: string | null }

/** Situação da conta dos alunos da turma, por aluno. Usado pelo professor com permissão de bloquear. */
export const useStudentAccounts = (classId: string) => useQuery({
  queryKey: ['student-accounts', classId], enabled: !!classId,
  queryFn: async () => {
    const rows = ok(await supabase.from('enrollments').select('student_id, students(profile_id, profiles(account_status, blocked_by))')
      .eq('class_id', classId).eq('enrollment_status', 'active')) as unknown as { student_id: string; students: { profile_id: string; profiles: { account_status: string; blocked_by: string | null } | null } }[]
    return new Map<string, Account>(rows.map((r) => [r.student_id, { id: r.students.profile_id, status: r.students.profiles?.account_status ?? '', blockedBy: r.students.profiles?.blocked_by ?? null }]))
  },
})

export default function BlockStudent({ name, account, onDone }: { name: string; account?: Account; onDone: () => void }) {
  const me = useMe()
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  if (!account) return null
  const blocked = account.status !== 'active'
  if (blocked && account.blockedBy !== me.id) return <span className="text-sm text-[#5d6477]">Bloqueada pela administração</span>

  async function run() {
    setBusy(true); setError('')
    try {
      await callFunction('admin-accounts', { action: blocked ? 'unblock' : 'block', userId: account!.id, institutionId: me.inst })
      setAsking(false); onDone()
    } catch (e) { setError((e as Error).message) }
    setBusy(false)
  }
  return (
    <>
      <button className="text-sm font-bold text-brand underline" onClick={() => setAsking(true)}>{blocked ? 'Desbloquear' : 'Bloquear'}</button>
      {asking && (
        <Modal title={blocked ? 'Desbloquear aluno?' : 'Bloquear aluno?'} onClose={() => !busy && setAsking(false)}>
          <div className="space-y-3">
            <p>{blocked ? <><b>{name}</b> volta a entrar no sistema.</> : <><b>{name}</b> deixa de entrar no sistema até ser desbloqueado.</>} A ação fica registrada na auditoria.</p>
            {error && <Alert>{error}</Alert>}
            <div className="grid grid-cols-2 gap-2">
              <Button variant="ghost" disabled={busy} onClick={() => setAsking(false)}>Cancelar</Button>
              <Button busy={busy} onClick={run}>Confirmar</Button>
            </div>
          </div>
        </Modal>
      )}
    </>
  )
}
