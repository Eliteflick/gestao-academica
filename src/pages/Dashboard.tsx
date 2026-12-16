import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { BarChart3, CalendarCheck, PencilLine } from 'lucide-react'
import { ok, supabase } from '../lib/supabase'
import { isStaff, useMe } from '../contexts/Auth'
import { useClasses } from '../lib/queries'
import { roleLabel } from '../domain/grades'
import { Card, Header, State } from '../components/ui'
import TeacherPanel from './TeacherPanel'

const count = async (table: string) => {
  const { count, error } = await supabase.from(table).select('*', { count: 'exact', head: true })
  if (error) throw new Error(error.message)
  return count ?? 0
}

export default function Dashboard() {
  return useMe().role === 'teacher' ? <TeacherPanel /> : <StaffDashboard />
}

function StaffDashboard() {
  const me = useMe()
  const staff = isStaff(me)
  const classes = useClasses()
  const q = useQuery({
    queryKey: ['dashboard'], enabled: staff,
    queryFn: async () => {
      const [students, teachers, subjects] = await Promise.all([count('students'), count('teachers'), supabase.from('subjects').select('id', { count: 'exact', head: true }).eq('status', 'active').then((r) => { if (r.error) throw r.error; return r.count ?? 0 })])
      const closed = ok(await supabase.from('academic_closures').select('class_id').eq('status', 'closed'))
      return { students, teachers, subjects, closed }
    },
  })
  const stats = q.data ? [['Alunos', q.data.students], ['Professores', q.data.teachers], ['Turmas', classes.data?.length ?? 0], ['Disciplinas', q.data.subjects]] : []
  const shortcuts = [['/notas', 'Lançar notas', PencilLine], ['/resultados', 'Médias e recuperação', BarChart3], ...(staff ? [['/encerramento', 'Encerrar períodos', CalendarCheck] as const] : [])] as const
  return (
    <>
      <Header title={`Olá, ${me.name.split(' ')[0]}`} hint={roleLabel[me.role]} />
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
