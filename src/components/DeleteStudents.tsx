import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { callFunction } from '../lib/supabase'
import { useMe } from '../contexts/Auth'
import { Alert, Button, Modal } from './ui'

export type Picked = Map<string, string> // id do perfil → nome

/** Pergunta antes e exclui um aluno por vez, contando o que deu certo. */
export default function DeleteStudents({ picked, onClose }: { picked: Picked; onClose: (removed: string[]) => void }) {
  const me = useMe()
  const qc = useQueryClient()
  const [list] = useState(() => [...picked])
  const [step, setStep] = useState<'ask' | 'running' | 'result'>('ask')
  const [removed, setRemoved] = useState<{ id: string; kept: boolean }[]>([])
  const [failed, setFailed] = useState<string[]>([])

  async function run() {
    setStep('running')
    for (const [userId, name] of list) {
      try {
        const r = await callFunction<{ result: string }>('admin-accounts', { action: 'delete_student', userId, institutionId: me.inst })
        setRemoved((x) => [...x, { id: userId, kept: r.result === 'arquivado' }])
      } catch (e) {
        setFailed((x) => [...x, `${name} (${(e as Error).message})`])
      }
    }
    setStep('result')
    qc.invalidateQueries()
  }
  const close = () => step !== 'running' && onClose(removed.map((r) => r.id))
  const kept = removed.filter((r) => r.kept).length

  return (
    <Modal title={step === 'result' ? 'Exclusão concluída' : `Excluir ${list.length} aluno(s)?`} onClose={close}>
      <div className="space-y-3">
        {step === 'ask' && (
          <>
            <p>Deseja mesmo excluir os alunos marcados? O login deles deixa de funcionar e <b>não há como desfazer</b>.</p>
            <ul className="max-h-48 overflow-y-auto rounded-lg border p-3 text-sm">{list.map(([id, name]) => <li key={id}>{name}</li>)}</ul>
            <p className="text-sm">Quem já tem notas ou médias sai das telas, mas esses registros ficam guardados no banco.</p>
            <div className="grid grid-cols-2 gap-2">
              <Button variant="ghost" onClick={close}>Cancelar</Button>
              <Button variant="danger" onClick={run}>Sim, excluir</Button>
            </div>
          </>
        )}
        {step === 'running' && <p role="status">Excluindo… {removed.length + failed.length} de {list.length}. Não feche esta página.</p>}
        {step === 'result' && (
          <>
            <Alert kind="info">{removed.length} aluno(s) excluído(s).{kept ? ` De ${kept}, o histórico de notas foi guardado.` : ''}</Alert>
            {!!failed.length && <Alert>Não excluídos: {failed.join('; ')}.</Alert>}
            <Button className="w-full" onClick={close}>Fechar</Button>
          </>
        )}
      </div>
    </Modal>
  )
}
