import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { X } from 'lucide-react'
import { ok, supabase } from '../lib/supabase'
import { can, useMe } from '../contexts/Auth'
import { byName } from '../domain/grades'
import { TempPassword } from '../components/Accounts'
import { Alert, Badge, Button, Card, Header, State, Table } from '../components/ui'
import { NewMember } from './Team'
import UserActions from '../components/UserActions'

type Teacher = { id: string; profile_id: string; status: string; profiles: { full_name: string; account_status: string; hidden_at: string | null } }
type Subject = { id: string; subjects: { name: string }; classes: { name: string; status: string } }
type Link = { id: string; teacher_id: string; class_subject_id: string }

async function load() {
  const [teachers, subjects, links] = await Promise.all([
    supabase.from('teachers').select('id, profile_id, status, profiles!inner(full_name, account_status, hidden_at)'),
    supabase.from('class_subjects').select('id, subjects(name), classes!class_subjects_class_id_institution_id_fkey(name, status)'),
    supabase.from('teacher_assignments').select('id, teacher_id, class_subject_id').eq('status', 'active'),
  ])
  const label = (s: Subject) => `${s.subjects.name} · ${s.classes.name}`
  return {
    teachers: (ok(teachers) as unknown as Teacher[]).sort(byName((t) => t.profiles.full_name)),
    subjects: (ok(subjects) as unknown as Subject[]).filter((s) => s.classes.status === 'active').map((s) => ({ id: s.id, label: label(s) })).sort(byName((s) => s.label)),
    links: ok(links) as Link[],
  }
}

export default function Teachers() {
  const me = useMe()
  const qc = useQueryClient()
  const [showHidden, setShowHidden] = useState(false)
  const q = useQuery({ queryKey: ['teachers-page'], queryFn: load })
  const [creating, setCreating] = useState(false)
  const [password, setPassword] = useState<{ user: string; value: string } | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  // o vínculo é encerrado, não apagado
  async function end(link: Link) {
    const { error } = await supabase.from('teacher_assignments').update({ status: 'inactive', ends_on: new Date().toLocaleDateString('en-CA') }).eq('id', link.id)
    return error
  }
  async function run(action: () => Promise<unknown>) {
    setBusy(true)
    const failed = await action()
    setError(failed ? 'Não foi possível alterar o vínculo.' : '')
    await qc.invalidateQueries()
    setBusy(false)
  }
  const assign = (teacherId: string, subjectId: string) => run(async () => {
    const old = q.data!.links.find((l) => l.class_subject_id === subjectId)
    if (old) { const failed = await end(old); if (failed) return failed }
    return (await supabase.from('teacher_assignments').insert({ institution_id: me.inst, teacher_id: teacherId, class_subject_id: subjectId })).error
  })

  const nameOf = (subjectId: string) => {
    const link = q.data?.links.find((l) => l.class_subject_id === subjectId)
    return q.data?.teachers.find((t) => t.id === link?.teacher_id)?.profiles.full_name
  }

  const listed = q.data?.teachers.filter((t) => !!t.profiles.hidden_at === showHidden) ?? []

  return (
    <>
      <Header title={showHidden ? 'Professores ocultos' : 'Professores'} hint="Contas, turmas e disciplinas"><Button variant="ghost" onClick={() => setShowHidden(!showHidden)}>{showHidden ? 'Voltar à lista' : 'Ver ocultos'}</Button><Button onClick={() => setCreating(true)}>Novo professor</Button></Header>
      <Card className="space-y-3">
        {error && <Alert>{error}</Alert>}
        <State q={q} empty={!!q.data && !listed.length} />
        {q.data && !!listed.length && (
          <Table head={['Nome', 'Turmas e disciplinas', 'Conta', 'Ações']}>
            {listed.map((t) => {
              const mine = q.data.links.filter((l) => l.teacher_id === t.id)
              return (
                <tr key={t.id}>
                  <td className="font-semibold">{t.profiles.full_name}</td>
                  <td>
                    <div className="flex flex-wrap items-center gap-2">
                      {mine.map((l) => {
                        const name = q.data.subjects.find((s) => s.id === l.class_subject_id)?.label
                        return (
                          <span key={l.id} className="inline-flex items-center gap-1 rounded-full bg-paper px-3 py-1 text-sm">
                            {name}
                            <button aria-label={`Desvincular ${name} de ${t.profiles.full_name}`} disabled={busy} onClick={() => run(() => end(l))}><X className="size-3" /></button>
                          </span>
                        )
                      })}
                      <select aria-label={`Vincular disciplina a ${t.profiles.full_name}`} className="field !w-auto !py-1 text-sm" value="" disabled={busy}
                        onChange={(e) => e.target.value && assign(t.id, e.target.value)}>
                        <option value="">Vincular disciplina…</option>
                        {q.data.subjects.filter((s) => !mine.some((l) => l.class_subject_id === s.id)).map((s) =>
                          <option key={s.id} value={s.id}>{s.label}{nameOf(s.id) ? ` (substitui ${nameOf(s.id)})` : ''}</option>)}
                      </select>
                    </div>
                  </td>
                  <td>{t.profiles.account_status === 'active' ? <Badge tone="green">Ativa</Badge> : <Badge tone="red">Bloqueada</Badge>}</td>
                  <td><UserActions userId={t.profile_id} name={t.profiles.full_name} role="teacher" hidden={showHidden} blocked={t.profiles.account_status !== 'active'} canBlock={can(me, 'block_users')}
                    info={[['Turmas e disciplinas', mine.map((l) => q.data!.subjects.find((s) => s.id === l.class_subject_id)?.label).filter(Boolean).join(', ')], ['Conta', t.profiles.account_status === 'active' ? 'Ativa' : 'Bloqueada']]}
                    onPassword={(value) => setPassword({ user: t.profiles.full_name, value })} onDone={() => q.refetch()} /></td>
                </tr>
              )
            })}
          </Table>
        )}
      </Card>
      {creating && <NewMember role="teacher" onClose={() => setCreating(false)} onCreated={(p) => { setCreating(false); setPassword(p); qc.invalidateQueries() }} />}
      {password && <TempPassword {...password} onClose={() => setPassword(null)} />}
    </>
  )
}
