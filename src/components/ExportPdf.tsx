import { useState } from 'react'
import { useMe } from '../contexts/Auth'
import type { ClassRow } from '../lib/queries'
import { exportClassesPdf, exportReportPdf } from '../lib/classPdf'
import { Button } from './ui'

/**
 * Exportação em PDF. Os dados da turma são só para Master e Administrador (quem chama decide);
 * o boletim (`report`) também atende o professor, com as disciplinas que o banco libera para ele.
 */
export default function ExportPdf({ classes, label, report, subjectId }: { classes: ClassRow[]; label: string; report?: boolean; subjectId?: string }) {
  const me = useMe()
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  async function run() {
    setBusy(true); setFailed(false)
    const school = me.instName || 'Colégio Santo Antônio'
    try { await (report ? exportReportPdf(classes[0], school, subjectId) : exportClassesPdf(classes, school)) } catch { setFailed(true) }
    setBusy(false)
  }
  return (
    <>
      {failed && <span role="alert" className="text-sm text-red-700">Não foi possível gerar o PDF.</span>}
      <Button variant="ghost" busy={busy} disabled={!classes.length} onClick={run}>{label}</Button>
    </>
  )
}
