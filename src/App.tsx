import type { ReactNode } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'
import { Loader2 } from 'lucide-react'
import { useAuth, type Role } from './contexts/Auth'
import Layout from './components/Layout'
import Login from './pages/Login'
import Teachers from './pages/Teachers'
import { Gate, Account } from './pages/Security'
import Dashboard from './pages/Dashboard'
import Students from './pages/Students'
import Team from './pages/Team'
import { Classes, ClassDetail } from './pages/Classes'
import Subjects from './pages/Subjects'
import Grades from './pages/Grades'
import Results from './pages/Results'
import Closing from './pages/Closing'
import Rules from './pages/Rules'
import Audit from './pages/Audit'
import Monitor from './pages/Monitor'
import Announcements from './pages/Announcements'
import Boletim from './pages/Boletim'

export default function App() {
  const { stage, me } = useAuth()
  if (stage === 'loading') return <div className="grid min-h-screen place-items-center"><Loader2 className="size-8 animate-spin text-brand" /></div>
  if (stage === 'anon') return <Login />
  if (stage !== 'ready' || !me) return <Gate />

  const staff: Role[] = ['master', 'admin']
  const all: Role[] = ['master', 'admin', 'teacher']
  // a proteção real é do banco (RLS); isto só evita telas que ficariam vazias
  const only = (roles: Role[], page: ReactNode) => (roles.includes(me.role) ? page : <Navigate to="/" replace />)

  return (
    <Layout>
      <Routes>
        <Route path="/" element={me.role === 'student' ? <Boletim /> : <Dashboard />} />
        <Route path="/alunos" element={only(staff, <Students />)} />
        <Route path="/professores" element={only(staff, <Teachers />)} />
        <Route path="/equipe" element={only(staff, <Team />)} />
        <Route path="/turmas" element={only(all, <Classes />)} />
        <Route path="/turmas/:id" element={only(all, <ClassDetail />)} />
        <Route path="/disciplinas" element={only(staff, <Subjects />)} />
        <Route path="/notas" element={only(all, <Grades />)} />
        <Route path="/resultados" element={only(all, <Results />)} />
        <Route path="/encerramento" element={only(me.perms.includes('close_periods') ? all : staff, <Closing />)} />
        <Route path="/regras" element={only(all, <Rules />)} />
        <Route path="/auditoria" element={only(all, <Audit />)} />
        <Route path="/avisos" element={only(staff, <Announcements />)} />
        <Route path="/monitor" element={only(['master'], <Monitor />)} />
        <Route path="/conta" element={<Account />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Layout>
  )
}
