import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ChevronDown } from 'lucide-react'
import { callFunction, ok, supabase } from '../lib/supabase'
import { useMe } from '../contexts/Auth'
import { Alert, Button, Modal } from './ui'
import { actionsButton } from './UserActions'

type Account = { id: string; status: string; blockedBy: string | null; hidden: boolean }

/** Situação da conta dos alunos da turma, por aluno. */
export const useStudentAccounts = (classId: string) => useQuery({
  queryKey: ['student-accounts', classId], enabled: !!classId,
  queryFn: async () => {
    const rows = ok(await supabase.from('enrollments').select('student_id, students(profile_id, profiles(account_status, blocked_by, hidden_at))')
      .eq('class_id', classId).eq('enrollment_status', 'active')) as unknown as { student_id: string; students: { profile_id: string; profiles: { account_status: string; blocked_by: string | null; hidden_at: string | null } | null } }[]
    return new Map<string, Account>(rows.map((r) => [r.student_id, { id: r.students.profile_id, status: r.students.profiles?.account_status ?? '', blockedBy: r.students.profiles?.blocked_by ?? null, hidden: !!r.students.profiles?.hidden_at }]))
  },
})

/** Botão Ações do professor: só o que a permissão dele libera, sem os dados pessoais do aluno. */
export default function BlockStudent({ name, registration, account, onDone }: { name: string; registration: string; account?: Account; onDone: () => void }) {
  const me = useMe()
  const [open, setOpen] = useState(false)
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  if (!account) return null
  const blocked = account.status !== 'active'
  const byStaff = blocked && account.blockedBy !== me.id
  const close = () => { if (!busy) { setOpen(false); setAsking(false); setError('') } }

  async function run() {
    setBusy(true); setError('')
    try {
      await callFunction('admin-accounts', { action: blocked ? 'unblock' : 'block', userId: account!.id, institutionId: me.inst })
      setOpen(false); setAsking(false); onDone()
    } catch (e) { setError((e as Error).message) }
    setBusy(false)
  }
  return (
    <>
      <button className={actionsButton} onClick={() => setOpen(true)}>Ações<ChevronDown className="size-4" /></button>
      {open && (
        <Modal title={name} onClose={close}>
          <div className="space-y-3 whitespace-normal">
            <p className="text-sm">Matrícula {registration} · Conta {blocked ? 'bloqueada' : 'ativa'}</p>
            {byStaff ? <p className="text-sm text-[#5d6477]">Bloqueada pela administração. Só ela pode desbloquear.</p>
              : !asking ? <Button className="w-full" onClick={() => setAsking(true)}>{blocked ? 'Desbloquear conta' : 'Bloquear conta'}</Button>
              : <>
                <p>{blocked ? <><b>{name}</b> volta a entrar no sistema.</> : <><b>{name}</b> deixa de entrar no sistema até ser desbloqueado.</>} A ação fica registrada na auditoria.</p>
                {error && <Alert>{error}</Alert>}
                <div className="grid grid-cols-2 gap-2">
                  <Button variant="ghost" disabled={busy} onClick={() => setAsking(false)}>Cancelar</Button>
                  <Button busy={busy} onClick={run}>Confirmar</Button>
                </div>
              </>}
          </div>
        </Modal>
      )}
    </>
  )
}
