import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import logo from '../assets/logo-csa.png'
import { callFunction, supabase } from '../lib/supabase'
import { Alert, Button, Field } from '../components/ui'

const slogan = 'Colégio Santo Antônio — Conhecimento, valores e educação para o futuro!'
const schema = z.object({ user: z.string().trim().min(1, 'Preencha este campo'), password: z.string().min(1, 'Digite a senha') })
type Form = z.infer<typeof schema>

export default function Login() {
  const [student, setStudent] = useState(true)
  const [error, setError] = useState('')
  const { register, handleSubmit, reset, formState: { errors, isSubmitting } } = useForm<Form>({ resolver: zodResolver(schema) })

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
    <div className="grid min-h-screen lg:grid-cols-2">
      <div className="hidden flex-col justify-between bg-ink p-12 text-white lg:flex">
        <img src={logo} alt="Colégio Santo Antônio" className="w-72 rounded-2xl bg-white p-4" />
        <div>
          <p className="font-display text-5xl leading-tight font-semibold">Notas, médias e boletins em um só lugar.</p>
          <p className="mt-4 max-w-md text-lg text-white/80">{slogan}</p>
        </div>
        <p className="text-sm text-white/50">Protótipo com dados fictícios</p>
      </div>
      <div className="grid place-items-center p-6">
        <form onSubmit={submit} className="w-full max-w-sm space-y-4" noValidate>
          <div className="text-center lg:hidden">
            <img src={logo} alt="Colégio Santo Antônio" className="mx-auto w-56" />
            <p className="mt-2 text-sm text-[#5d6477]">{slogan}</p>
          </div>
          <h1 className="font-display text-3xl font-semibold">Entrar</h1>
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
          <p className="text-sm text-[#5d6477]">Esqueceu a senha? Peça à secretaria uma senha temporária.</p>
        </form>
      </div>
    </div>
  )
}
