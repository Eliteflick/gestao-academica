import { useState, type ChangeEvent } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { callFunction } from '../lib/supabase'
import { useMe } from '../contexts/Auth'
import { decodeText, MAX_NAMES, parseStudentList } from '../domain/studentList'
import { exportAccessPdf, type Access } from '../lib/classPdf'
import { Alert, Button, Modal, Table } from './ui'

/** Lista de alunos em .txt: confere, cria matrícula e login de cada um e entrega as senhas uma única vez. */
export default function ImportStudents({ classId, className, enrolled, onClose }: { classId: string; className: string; enrolled: string[]; onClose: () => void }) {
  const me = useMe()
  const qc = useQueryClient()
  const [list, setList] = useState<ReturnType<typeof parseStudentList> | null>(null)
  const [done, setDone] = useState<Access[]>([])
  const [failed, setFailed] = useState<{ name: string; reason: string }[]>([])
  const [step, setStep] = useState<'pick' | 'running' | 'result'>('pick')
  const [saved, setSaved] = useState(false)
  const [leaving, setLeaving] = useState(false)
  const [error, setError] = useState('')

  async function read(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    setList(null); setError('')
    if (!file) return
    if (!/\.txt$/i.test(file.name) || file.size > 100_000) return setError('Escolha um arquivo .txt de até 100 KB.')
    const parsed = parseStudentList(decodeText(await file.arrayBuffer()), enrolled)
    if (parsed.names.length > MAX_NAMES) return setError(`Envie no máximo ${MAX_NAMES} nomes por vez.`)
    setList(parsed)
  }

  async function run() {
    setStep('running')
    for (const name of list!.names) {
      try {
        const r = await callFunction<{ registration: string; temporaryPassword: string }>('admin-accounts', { action: 'import_student', institutionId: me.inst, classId, fullName: name })
        setDone((d) => [...d, { name, registration: r.registration, password: r.temporaryPassword }])
      } catch (e) {
        setFailed((f) => [...f, { name, reason: (e as Error).message }])
      }
    }
    setStep('result')
    qc.invalidateQueries()
  }

  async function download() {
    try { await exportAccessPdf(done, me.instName || 'Colégio Santo Antônio', className); setSaved(true) }
    catch { setError('Não foi possível gerar o PDF.') }
  }

  // enquanto cria, não fecha; sem o PDF baixado, pergunta antes
  const close = () => {
    if (step === 'running') return
    if (step === 'result' && done.length && !saved) return setLeaving(true)
    onClose()
  }

  return (
    <Modal title={`Lista de alunos: ${className}`} onClose={close}>
      <div className="space-y-3">
        {step === 'pick' && (
          <>
            <p className="text-sm">Arquivo <b>.txt</b> com um nome completo por linha. A matrícula é gerada automaticamente. A senha do primeiro acesso é a matrícula, @ e o ano (ex.: 20260001@2026).</p>
            <input type="file" accept=".txt,text/plain" aria-label="Arquivo com os nomes" onChange={read} className="field" />
            {list && (
              <>
                {!!list.names.length && <Table head={[`${list.names.length} aluno(s) a cadastrar`]}>{list.names.map((n) => <tr key={n}><td>{n}</td></tr>)}</Table>}
                {!!list.skipped.length && <Alert>Não serão cadastrados: {list.skipped.map((s) => `${s.line} (${s.reason})`).join('; ')}.</Alert>}
                {!list.names.length && <Alert>Nenhum nome novo no arquivo.</Alert>}
                <Button className="w-full" disabled={!list.names.length} onClick={run}>Confirmar e criar logins</Button>
              </>
            )}
          </>
        )}
        {step === 'running' && <p role="status">Criando… {done.length + failed.length} de {list!.names.length}. Não feche esta página.</p>}
        {step === 'result' && (
          <>
            <Alert kind="info">{done.length} aluno(s) cadastrado(s). A senha do primeiro acesso é <b>matrícula@ano</b> e o aluno cria outra ao entrar. Baixe o PDF para entregar os acessos.</Alert>
            {!!failed.length && <Alert>Falharam: {failed.map((f) => `${f.name} (${f.reason})`).join('; ')}. Envie o arquivo de novo: quem já entrou é ignorado.</Alert>}
            {!!done.length && (
              <>
                <Table head={['Nome', 'Matrícula', 'Senha']}>{done.map((a) => <tr key={a.registration}><td>{a.name}</td><td>{a.registration}</td><td className="font-mono text-sm select-all">{a.password}</td></tr>)}</Table>
                <Button className="w-full" onClick={download}>Baixar acessos (PDF)</Button>
              </>
            )}
            {leaving
              ? <><Alert>Você ainda não baixou o PDF com os acessos.</Alert><Button variant="danger" className="w-full" onClick={onClose}>Fechar sem baixar</Button></>
              : <Button variant="ghost" className="w-full" onClick={close}>Fechar</Button>}
          </>
        )}
        {error && <Alert>{error}</Alert>}
      </div>
    </Modal>
  )
}
