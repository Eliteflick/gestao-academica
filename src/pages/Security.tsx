import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { supabase } from '../lib/supabase'
import { RECOVERY } from '../lib/recovery'
import { useAuth } from '../contexts/Auth'
import { Alert, Button, Card, Field, Header } from '../components/ui'

const schema = z.object({
  password: z.string().min(10, 'Use pelo menos 10 caracteres').regex(/[a-z]/, 'Inclua letra minúscula')
    .regex(/[A-Z]/, 'Inclua letra maiúscula').regex(/\d/, 'Inclua um número'),
  confirm: z.string(),
}).refine((v) => v.password === v.confirm, { path: ['confirm'], message: 'As senhas não conferem' })

function PasswordForm({ onDone }: { onDone: () => void }) {
  const [error, setError] = useState('')
  const { register, handleSubmit, reset, formState: { errors, isSubmitting } } = useForm<z.infer<typeof schema>>({ resolver: zodResolver(schema) })
  const submit = handleSubmit(async ({ password }) => {
    setError('')
    const { error } = await supabase.auth.updateUser({ password })
    if (error) return setError(error.code === 'same_password' ? 'Escolha uma senha diferente da atual' : 'Não foi possível trocar a senha. Saia, entre novamente e tente outra senha.')
    reset(); onDone()
  })
  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      <Field label="Nova senha" error={errors.password?.message}><input className="field" type="password" autoComplete="new-password" {...register('password')} /></Field>
      <Field label="Repita a nova senha" error={errors.confirm?.message}><input className="field" type="password" autoComplete="new-password" {...register('confirm')} /></Field>
      <p className="text-sm text-[#5d6477]">Mínimo de 10 caracteres, com letra maiúscula, minúscula e número.</p>
      {error && <Alert>{error}</Alert>}
      <Button type="submit" busy={isSubmitting} className="w-full">Salvar senha</Button>
    </form>
  )
}

function Mfa({ enroll }: { enroll: boolean }) {
  const { refresh } = useAuth()
  const [factor, setFactor] = useState<{ id: string; qr?: string; secret?: string } | null>(null)
  const [code, setCode] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const started = useRef(false)

  useEffect(() => {
    if (started.current) return // evita cadastro duplicado no modo estrito do React
    started.current = true
    ;(async () => {
      const { data: list } = await supabase.auth.mfa.listFactors()
      if (!enroll) return void (list?.totp[0] && setFactor({ id: list.totp[0].id }))
      for (const f of list?.all ?? []) if (f.status === 'unverified') await supabase.auth.mfa.unenroll({ factorId: f.id })
      const { data, error } = await supabase.auth.mfa.enroll({ factorType: 'totp', friendlyName: `app-${Date.now()}` })
      if (error) return setError('Não foi possível iniciar o segundo fator. Recarregue a página.')
      setFactor({ id: data.id, qr: data.totp.qr_code, secret: data.totp.secret })
    })()
  }, [enroll])

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!factor) return
    setBusy(true); setError('')
    const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: factor.id, code: code.trim() })
    setBusy(false)
    if (error) return setError('Código incorreto ou expirado')
    await refresh()
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      {enroll && <p>Administradores usam um segundo fator. Abra um aplicativo autenticador (Google Authenticator, Microsoft Authenticator ou similar), leia o código abaixo e digite os 6 números que aparecerem.</p>}
      {enroll && factor?.qr && <>
        <img src={factor.qr} alt="Código QR do segundo fator" className="mx-auto size-48 rounded-lg border" />
        <p className="text-center text-sm break-all text-[#5d6477]">Sem câmera? Digite no aplicativo: <b>{factor.secret}</b></p>
      </>}
      {!enroll && <p>Digite o código que aparece no seu aplicativo autenticador.</p>}
      <Field label="Código de 6 números"><input className="field text-center text-2xl tracking-widest" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value)} /></Field>
      {error && <Alert>{error}</Alert>}
      <Button type="submit" busy={busy} disabled={code.length !== 6 || !factor} className="w-full">Confirmar</Button>
    </form>
  )
}

function Shell({ title, children }: { title: string; children: ReactNode }) {
  const { signOut } = useAuth()
  return (
    <div className="grid min-h-screen place-items-center p-6">
      <Card className="w-full max-w-md">
        <h1 className="font-display mb-4 text-2xl font-semibold">{title}</h1>
        {children}
        <button onClick={signOut} className="mt-4 w-full text-sm font-semibold text-[#5d6477]">Sair</button>
      </Card>
    </div>
  )
}

export function Gate() {
  const { stage, refresh } = useAuth()
  if (stage === 'password') return <Shell title="Crie sua senha"><p className="mb-4">{sessionStorage.getItem(RECOVERY) ? 'Escolha uma senha nova para a sua conta.' : 'Este é o primeiro acesso. Troque a senha temporária por uma só sua.'}</p><PasswordForm onDone={() => { sessionStorage.removeItem(RECOVERY); refresh() }} /></Shell>
  if (stage === 'mfa-enroll') return <Shell title="Proteja sua conta"><Mfa key="enroll" enroll /></Shell>
  if (stage === 'mfa-verify') return <Shell title="Segundo fator"><Mfa key="verify" enroll={false} /></Shell>
  return <Shell title="Acesso indisponível"><Alert>Sua conta está bloqueada ou sem perfil. Procure a secretaria.</Alert></Shell>
}

export function Account() {
  const [done, setDone] = useState(false)
  return (
    <div className="max-w-md">
      <Header title="Minha senha" />
      <Card className="space-y-4">{done && <Alert kind="ok">Senha alterada.</Alert>}<PasswordForm onDone={() => setDone(true)} /></Card>
    </div>
  )
}
