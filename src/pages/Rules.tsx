import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ok, supabase } from '../lib/supabase'
import { useMe } from '../contexts/Auth'
import { Alert, Button, Card, Field, Header, State } from '../components/ui'

type Rule = { id: string; education_stage: string; regime: string; minimum_average: number; maximum_grade: number; decimal_places: number; assessments_per_period: number; final_recovery_minimum: number; semester_recovery: string; school_years: { year: number } }

export default function Rules() {
  const q = useQuery({
    queryKey: ['rules'],
    queryFn: async () => ok(await supabase.from('academic_rules').select('*, school_years!academic_rules_school_year_id_institution_id_fkey(year)').eq('status', 'active').order('education_stage')) as unknown as Rule[],
  })
  return (
    <>
      <Header title="Regras acadêmicas" hint="Uma regra já usada em um encerramento não muda: o histórico fica preservado." />
      <State q={q} />
      <div className="grid gap-4 xl:grid-cols-2">{q.data?.map((r) => <RuleCard key={r.id} rule={r} onSaved={() => q.refetch()} />)}</div>
    </>
  )
}

function RuleCard({ rule, onSaved }: { rule: Rule; onSaved: () => void }) {
  const me = useMe()
  const editable = me.role === 'master'
  const [f, setF] = useState({ minimum_average: String(rule.minimum_average), final_recovery_minimum: String(rule.final_recovery_minimum), decimal_places: String(rule.decimal_places), semester_recovery: rule.semester_recovery })
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null)
  async function save() {
    const { error } = await supabase.from('academic_rules').update({
      minimum_average: Number(f.minimum_average.replace(',', '.')), final_recovery_minimum: Number(f.final_recovery_minimum.replace(',', '.')),
      decimal_places: Number(f.decimal_places), semester_recovery: f.semester_recovery,
    }).eq('id', rule.id)
    setMessage(error ? { kind: 'error', text: error.message.includes('regra já utilizada') ? error.message : 'Valores inválidos.' } : { kind: 'ok', text: 'Regra salva.' })
    if (!error) onSaved()
  }
  const bind = (k: keyof typeof f) => ({ className: 'field', disabled: !editable, value: f[k], onChange: (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value }) })
  return (
    <Card className="space-y-3">
      <h2 className="font-display text-xl font-semibold">Ensino {rule.education_stage === 'medio' ? 'Médio' : 'Fundamental'} · {rule.school_years.year}</h2>
      <p className="text-[#5d6477]">Regime {rule.regime}, {rule.assessments_per_period} avaliações por {rule.regime === 'bimestral' ? 'bimestre' : 'semestre'}, escala até {Number(rule.maximum_grade)}.</p>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Média mínima"><input {...bind('minimum_average')} /></Field>
        <Field label="Mínimo na recuperação final"><input {...bind('final_recovery_minimum')} /></Field>
        <Field label="Casas decimais"><select {...bind('decimal_places')}>{[0, 1, 2, 3].map((n) => <option key={n}>{n}</option>)}</select></Field>
        <Field label="Recuperação semestral"><select {...bind('semester_recovery')}><option value="maior">Vale a maior nota</option><option value="nenhuma">Não há</option></select></Field>
      </div>
      {message && <Alert kind={message.kind}>{message.text}</Alert>}
      {editable && <Button onClick={save}>Salvar regra</Button>}
    </Card>
  )
}
