import { useState, type ReactNode } from 'react'
import { NavLink } from 'react-router-dom'
import { Activity, BarChart3, BookOpen, CalendarCheck, ClipboardList, GraduationCap, History, Home, KeyRound, LogOut, Megaphone, Menu, PencilLine, Presentation, Scale, Users, UsersRound } from 'lucide-react'
import Avatar from './Avatar'
import AnnouncementPopup from './AnnouncementPopup'
import { useAuth, type Role } from '../contexts/Auth'
import { roleLabel } from '../domain/grades'

const items: [string, string, typeof Home, Role[]][] = [
  ['/', 'Início', Home, ['master', 'admin', 'teacher']],
  ['/', 'Meu boletim', ClipboardList, ['student']],
  ['/avisos', 'Avisos', Megaphone, ['master', 'admin']],
  ['/notas', 'Lançar notas', PencilLine, ['master', 'admin', 'teacher']],
  ['/resultados', 'Médias e recuperação', BarChart3, ['master', 'admin', 'teacher']],
  ['/encerramento', 'Encerramento', CalendarCheck, ['master', 'admin']],
  ['/alunos', 'Alunos', GraduationCap, ['master', 'admin']],
  ['/professores', 'Professores', Presentation, ['master', 'admin']],
  ['/turmas', 'Turmas', UsersRound, ['master', 'admin', 'teacher']],
  ['/disciplinas', 'Disciplinas', BookOpen, ['master', 'admin']],
  ['/equipe', 'Equipe', Users, ['master', 'admin']],
  ['/regras', 'Regras acadêmicas', Scale, ['master', 'admin', 'teacher']],
  ['/auditoria', 'Auditoria', History, ['master', 'admin', 'teacher']],
  ['/monitor', 'Monitor', Activity, ['master']],
  ['/conta', 'Minha senha', KeyRound, ['master', 'admin', 'teacher', 'student']],
]

export default function Layout({ children }: { children: ReactNode }) {
  const { me, signOut } = useAuth()
  const [open, setOpen] = useState(false)
  const nav = (
    <nav className="flex h-full flex-col gap-1 overflow-y-auto p-4 text-white">
      <div className="mb-4 flex items-center gap-3 border-b border-white/15 px-1 pb-4">
        <Avatar />
        <p className="font-display text-lg leading-tight">{me!.instName || 'Colégio Santo Antônio'}</p>
      </div>
      {items.filter((i) => i[3].includes(me!.role) || (i[0] === '/encerramento' && me!.role === 'teacher' && me!.perms.includes('close_periods'))).map(([to, label, Icon]) => (
        <NavLink key={label} to={to} end={to === '/'} onClick={() => setOpen(false)}
          className={({ isActive }) => `flex items-center gap-3 rounded-lg px-3 py-2 font-semibold ${isActive ? 'bg-white text-ink' : 'text-white/80 hover:bg-ink-2'}`}>
          <Icon className="size-4" />{label}
        </NavLink>
      ))}
      <div className="mt-auto border-t border-white/15 px-2 pt-4 text-sm">
        <p className="font-bold">{me!.name}</p>{me!.name !== roleLabel[me!.role] && <p className="text-white/60">{roleLabel[me!.role]}</p>}
        <button onClick={signOut} className="mt-3 flex items-center gap-2 text-white/80 hover:text-white"><LogOut className="size-4" />Sair</button>
      </div>
    </nav>
  )
  return (
    <div className="min-h-screen lg:grid lg:grid-cols-[16rem_1fr]">
      <aside className="sticky top-0 hidden h-screen bg-ink lg:block">{nav}</aside>
      <div className="flex items-center justify-between bg-ink p-3 text-white lg:hidden">
        <button aria-label="Abrir menu" onClick={() => setOpen(true)}><Menu /></button><span className="font-display flex items-center gap-2"><Avatar className="size-8" />Colégio Santo Antônio</span><span className="w-6" />
      </div>
      {open && <div className="fixed inset-0 z-30 bg-ink/50 lg:hidden" onClick={() => setOpen(false)}><div className="h-full w-64 bg-ink" onClick={(e) => e.stopPropagation()}>{nav}</div></div>}
      <main className="min-w-0 p-4 sm:p-8">
        <p className="mb-4 rounded-lg bg-sun/25 px-3 py-1.5 text-sm">Protótipo com dados fictícios. Não cadastre informações reais de alunos.</p>
        {children}
      </main>
      {(me!.role === 'student' || me!.role === 'teacher') && <AnnouncementPopup />}
    </div>
  )
}
