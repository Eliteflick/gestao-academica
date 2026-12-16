import { useClasses, type ClassRow } from '../lib/queries'
import { Field } from './ui'

export const classLabel = (c: ClassRow) => `${c.name} (${c.school_years?.year ?? ''})`
export function ClassPicker({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  const q = useClasses()
  return (
    <Field label="Turma">
      <select className="field" value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">Escolha</option>
        {q.data?.map((c) => <option key={c.id} value={c.id}>{classLabel(c)}</option>)}
      </select>
    </Field>
  )
}
