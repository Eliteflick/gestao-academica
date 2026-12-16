import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Megaphone } from 'lucide-react'
import { ok, supabase } from '../lib/supabase'
import { useMe } from '../contexts/Auth'
import { Alert, Button } from './ui'

// Aviso da administração. Só fecha depois de marcar "Visualizado"; sem confirmar, volta no próximo acesso.
export default function AnnouncementPopup() {
  const me = useMe()
  const [seen, setSeen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const q = useQuery({
    queryKey: ['pending-announcements', me.id],
    queryFn: async () => {
      // o banco já devolve só os avisos ativos destinados a este perfil
      const all = ok(await supabase.from('announcements').select('id, message, created_at').is('ended_at', null).order('created_at'))
      const read = ok(await supabase.from('announcement_reads').select('announcement_id').eq('user_id', me.id))
      return all.filter((a) => !read.some((r) => r.announcement_id === a.id))
    },
  })
  const current = q.data?.[0]
  if (!current) return null

  async function close() {
    setBusy(true); setError('')
    const r = await supabase.from('announcement_reads').insert({ announcement_id: current!.id })
    // 23505: já confirmado em outra aba ou aparelho
    if (r.error && r.error.code !== '23505') setError('Não foi possível registrar. Confira a internet e tente de novo.')
    else { await q.refetch(); setSeen(false) }
    setBusy(false)
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink/70 p-4">
      <div role="alertdialog" aria-modal="true" aria-labelledby="aviso-titulo" aria-describedby="aviso-texto" className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-6 shadow-xl">
        <h2 id="aviso-titulo" className="font-display flex items-center gap-2 text-xl font-semibold"><Megaphone className="size-5 text-brand" />Aviso da administração</h2>
        <p className="mt-1 text-sm text-[#5d6477]">
          {new Date(current.created_at).toLocaleDateString('pt-BR')}{q.data!.length > 1 && ` · ${q.data!.length} avisos para ler`}
        </p>
        <p id="aviso-texto" className="my-4 whitespace-pre-wrap break-words">{current.message}</p>
        {error && <Alert>{error}</Alert>}
        <label className="my-3 flex items-center gap-2 font-semibold">
          <input type="checkbox" className="size-5" autoFocus checked={seen} onChange={(e) => setSeen(e.target.checked)} />Visualizado
        </label>
        <Button className="w-full" busy={busy} disabled={!seen} onClick={close}>Fechar</Button>
      </div>
    </div>
  )
}
