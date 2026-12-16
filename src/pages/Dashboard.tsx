import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { BarChart3, CalendarCheck, Megaphone, PencilLine } from 'lucide-react'
import { ok, supabase } from '../lib/supabase'
import { isStaff, useMe } from '../contexts/Auth'
import { useClasses } from '../lib/queries'
import { roleLabel } from '../domain/grades'
import { Button, Card, Header, Modal, State } from '../components/ui'
import SendAnnouncement from '../components/SendAnnouncement'
import TeacherPanel from './TeacherPanel'

async function countActive(table: 'students' | 'teachers' | 'subjects') {
  const r = await supabase.from(table).select('id', { count: 'exact', head: true }).eq('status', 'active')
  if (r.error) throw r.error
  return r.count ?? 0
}

export default function Dashboard() {
  return useMe().role === 'teacher' ? <TeacherPanel /> : <StaffDashboard />
}

function StaffDashboard() {
  const me = useMe()
  const staff = isStaff(me)
  const classes = useClasses()
  const [announcing, setAnnouncing] = useState(false)
  const q = useQuery({
    queryKey: ['dashboard'], enabled: staff,
    queryFn: async () => {
      const [students, teachers, subjects] = await Promise.all([countActive('students'), countActive('teachers'), countActive('subjects')])
      const closed = ok(await supabase.from('academic_closures').select('class_id').eq('status', 'closed'))
      return { students, teachers, subjects, closed }
    },
  })
  const stats = q.data ? [['Alunos', q.data.students], ['Professores', q.data.teachers], ['Turmas', classes.data?.length ?? 0], ['Disciplinas', q.data.subjects]] : []
  const shortcuts = [['/notas', 'Lançar notas', PencilLine], ['/resultados', 'Médias e recuperação', BarChart3], ...(staff ? [['/encerramento', 'Encerrar períodos', CalendarCheck] as const] : [])] as const
  return (
    <>
      <Header title={`Olá, ${me.name.split(' ')[0]}`} hint={roleLabel[me.role]}>
        {staff && <Button onClick={() => setAnnouncing(true)}><Megaphone className="mr-2 inline size-4" />Enviar aviso</Button>}
      </Header>
      {announcing && <Modal title="Enviar aviso" onClose={() => setAnnouncing(false)}><SendAnnouncement /></Modal>}
      {staff && <State q={q} />}
      <div className="mb-4 grid grid-cols-2 gap-4 lg:grid-cols-4">
        {stats.map(([label, value]) => <Card key={label}><p className="text-sm font-bold text-[#5d6477]">{label}</p><p className="font-display text-4xl font-semibold">{value}</p></Card>)}
      </div>
      <div className="mb-4 grid gap-4 sm:grid-cols-3">
        {shortcuts.map(([to, label, Icon]) => <Link key={to} to={to}><Card className="flex items-center gap-3 font-bold transition hover:border-brand hover:shadow-md"><Icon className="size-6 text-brand" />{label}</Card></Link>)}
      </div>
      <Card>
        <h2 className="font-display mb-3 text-xl font-semibold">{staff ? 'Turmas' : 'Minhas turmas'}</h2>
        <State q={classes} empty={classes.data?.length === 0} />
        <ul className="divide-y divide-[#eeebe3]">
          {classes.data?.map((c) => (
            <li key={c.id} className="flex items-center justify-between py-2">
              <Link to={`/turmas/${c.id}`} className="font-semibold text-brand underline">{c.name}</Link>
              {staff && <span className="text-sm text-[#5d6477]">{q.data?.closed.filter((x) => x.class_id === c.id).length ?? 0} período(s) encerrado(s)</span>}
            </li>
          ))}
        </ul>
      </Card>
    </>
  )
}
