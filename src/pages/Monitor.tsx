import { useQuery } from '@tanstack/react-query'
import { ok, supabase } from '../lib/supabase'
import { Button, Card, Header, State } from '../components/ui'

const groups = [['admin', 'Administradores'], ['teacher', 'Professores'], ['student', 'Alunos']] as const

/** Quantas pessoas estão com o sistema aberto agora. Só o Master; o banco recusa os demais. */
export default function Monitor() {
  const q = useQuery({
    queryKey: ['online'], refetchInterval: 30_000,
    queryFn: async () => ok(await supabase.rpc('online_summary')) as { role: string; total: number }[],
  })
  const count = (role: string) => q.data?.find((x) => x.role === role)?.total ?? 0
  const total = groups.reduce((sum, [role]) => sum + count(role), 0)
  return (
    <>
      <Header title="Monitor" hint="Quem está usando o sistema agora, sem contar o Master">
        <Button variant="ghost" busy={q.isFetching} onClick={() => q.refetch()}>Atualizar</Button>
      </Header>
      <State q={q} />
      {q.data && !q.error && (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {[['Total ativos', total] as const, ...groups.map(([role, label]) => [label, count(role)] as const)].map(([label, value]) => (
              <Card key={label}><p className="text-[#5d6477]">{label}</p><p className="font-display text-5xl font-semibold text-brand">{value}</p></Card>
            ))}
          </div>
          <p className="mt-4 text-sm text-[#5d6477]">Atualiza sozinho a cada 30 segundos. Quem fecha o navegador sem sair deixa de contar em até 3 minutos. Última leitura: {new Date(q.dataUpdatedAt).toLocaleTimeString('pt-BR')}.</p>
        </>
      )}
    </>
  )
}
