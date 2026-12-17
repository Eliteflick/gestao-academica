import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import Avatar from '../components/Avatar'
import ForgotPassword from '../components/ForgotPassword'
import { LINK_ERROR } from '../lib/recovery'
import { callFunction, supabase } from '../lib/supabase'
import { Alert, Button, Field } from '../components/ui'

const schema = z.object({ user: z.string().trim().min(1, 'Preencha este campo'), password: z.string().min(1, 'Digite a senha') })
type Form = z.infer<typeof schema>

export default function Login() {
  const [student, setStudent] = useState(() => !sessionStorage.getItem(LINK_ERROR))
  const [error, setError] = useState('')
  const [forgot, setForgot] = useState<string | null>(null)
  const [linkFailed] = useState(() => !!sessionStorage.getItem(LINK_ERROR))
  const { register, handleSubmit, reset, getValues, formState: { errors, isSubmitting } } = useForm<Form>({ resolver: zodResolver(schema) })

  const submit = handleSubmit(async ({ user, password }) => {
    setError('')
    try {
      if (student) {
        const s = await callFunction<{ access_token: string; refresh_token: string }>('student-login', { registration: user, password })
        const { error } = await supabase.auth.setSession(s)
        if (error) throw new Error('Não foi possível entrar')
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email: user, password })
        if (error) throw new Error('E-mail ou senha inválidos')
      }
    } catch (e) { setError((e as Error).message) }
  })

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-gradient-to-b from-ink from-0% via-ink via-45% to-paper to-45% p-4">
      <main className="w-full max-w-md overflow-hidden rounded-3xl bg-white shadow-2xl">
        <div className="h-2 bg-sun" />
        <form onSubmit={submit} className="space-y-4 px-6 pt-8 pb-8 sm:px-10" noValidate>
          <header className="flex flex-col items-center text-center">
            <Avatar className="size-24 shadow-md" />
            <h1 className="font-display mt-4 text-2xl font-semibold text-brand">Colégio Santo Antônio</h1>
            <p className="mt-1 text-[#5d6477]">Conhecimento, valores e educação para o futuro!</p>
          </header>
          {linkFailed && <Alert>Este link de recuperação venceu ou já foi usado. Peça um novo em “Esqueci minha senha”.</Alert>}
          <div className="grid grid-cols-2 rounded-lg bg-[#e8e5dc] p-1">
            {([['Aluno', true], ['Equipe', false]] as const).map(([label, value]) => (
              <button type="button" key={label} aria-pressed={student === value}
                onClick={() => { setStudent(value); setError(''); reset() }}
                className={`rounded-md py-1.5 font-semibold ${student === value ? 'bg-white shadow-sm' : 'text-[#5d6477]'}`}>{label}</button>
            ))}
          </div>
          <Field label={student ? 'Matrícula' : 'E-mail'} error={errors.user?.message}>
            <input className="field" autoComplete="username" inputMode={student ? 'numeric' : 'email'} {...register('user')} />
          </Field>
          <Field label="Senha" error={errors.password?.message}>
            <input className="field" type="password" autoComplete="current-password" {...register('password')} />
          </Field>
          {error && <Alert>{error}</Alert>}
          <Button type="submit" busy={isSubmitting} className="w-full">Entrar</Button>
          {student
            ? <p className="text-center text-sm text-[#5d6477]">Esqueceu a senha? Peça à secretaria uma senha temporária.</p>
            : <button type="button" className="w-full text-sm font-bold text-brand underline" onClick={() => { sessionStorage.removeItem(LINK_ERROR); setForgot(getValues('user') ?? '') }}>Esqueci minha senha</button>}
        </form>
        {forgot !== null && <ForgotPassword initial={forgot} onClose={() => setForgot(null)} />}
      </main>
      <p className="mt-6 text-center text-sm text-[#5d6477]">Notas, médias e boletins em um só lugar.<br />Protótipo com dados fictícios<br /><a href="../" className="font-bold text-brand underline">Voltar ao site do colégio</a></p>
    </div>
  )
}
