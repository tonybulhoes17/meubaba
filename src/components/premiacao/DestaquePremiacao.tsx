'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import { type Award, buscarMeusVotos, buscarPremiacao, faseDaPremiacao, tempoRestante } from '@/lib/premiacao'

const DIAS_RESULTADO_NA_HOME = 45

/** Card de destaque da premiação. `local="home"` some quando não há nada relevante. */
export default function DestaquePremiacao({ groupId, isAdmin, local }: { groupId: string; isAdmin: boolean; local: 'home' | 'enquetes' }) {
  const router = useRouter()
  const [award, setAward] = useState<Award | null>(null)
  const [progresso, setProgresso] = useState<{ feitas: number; total: number } | null>(null)
  const [pronto, setPronto] = useState(false)
  const [carregadoEm] = useState(() => Date.now())

  useEffect(() => {
    let ativo = true
    ;(async () => {
      const supabase = createClient()
      const { data: { user } } = await supabase.auth.getUser()
      const res = await buscarPremiacao(supabase, groupId)
      if (!ativo) return
      setAward(res.award)
      if (res.award && user && faseDaPremiacao(res.award) === 'aberta') {
        const mv = await buscarMeusVotos(supabase, res.award.id)
        const votaveis = res.categorias.filter(c => c.candidatos.some(id => id !== user.id))
        if (ativo) setProgresso({ feitas: votaveis.filter(c => mv[c.id]?.length).length, total: votaveis.length })
      }
      if (ativo) setPronto(true)
    })()
    return () => { ativo = false }
  }, [groupId])

  if (!pronto) return null
  const ir = (sub = '') => router.push(`/grupos/${groupId}/premiacao${sub}`)

  if (!award) {
    if (!isAdmin || local === 'home') return null
    return (
      <Cartao onClick={() => ir('/configurar')} rotulo="Votação do ano" titulo="Configurar Melhores da Temporada"
        sub="Seleção por posição + prêmios como Craque e Bola Murcha" acao="Configurar" />
    )
  }

  const fase = faseDaPremiacao(award)

  if (fase === 'rascunho') {
    if (!isAdmin) return null
    return <Cartao onClick={() => ir('/configurar')} rotulo="Rascunho · só você vê" titulo="Melhores da Temporada" sub="Revise a configuração e libere a votação" acao="Revisar" />
  }

  if (fase === 'aberta') {
    const tudo = progresso && progresso.total > 0 && progresso.feitas === progresso.total
    return (
      <Cartao onClick={() => ir()} destaque
        rotulo={`● Votação aberta · ${tempoRestante(award.closes_at)}`}
        titulo="Melhores da Temporada"
        sub={progresso ? (tudo ? 'Você já votou em todas as categorias ✓' : `Você votou em ${progresso.feitas} de ${progresso.total} categorias`) : 'Escolha a seleção do ano'}
        acao={tudo ? 'Ver' : 'Votar'}
        barra={progresso && progresso.total ? progresso.feitas / progresso.total : undefined} />
    )
  }

  // encerrada, resultado ainda não liberado
  if (!award.results_released_at) {
    if (isAdmin) {
      return <Cartao onClick={() => ir()} destaque rotulo="🔒 Só administradores veem" titulo="Votação encerrada"
        sub="Confira o resultado e libere para o grupo" acao="Liberar" />
    }
    return <Cartao onClick={() => ir()} rotulo="Votação encerrada" titulo="Melhores da Temporada"
      sub="O resultado será revelado em breve" acao="Ver" />
  }

  // resultado liberado
  const dias = (carregadoEm - new Date(award.results_released_at).getTime()) / 86400000
  if (local === 'home' && dias > DIAS_RESULTADO_NA_HOME) return null
  return <Cartao onClick={() => ir()} destaque rotulo="🎉 Resultado saiu!" titulo="Melhores da Temporada" sub="Veja a seleção do ano e compartilhe os cards" acao="Ver" />
}

function Cartao({ onClick, rotulo, titulo, sub, acao, destaque, barra }: {
  onClick: () => void
  rotulo: string
  titulo: string
  sub: string
  acao: string
  destaque?: boolean
  barra?: number
}) {
  return (
    <button onClick={onClick}
      style={{
        width: '100%', textAlign: 'left', border: 'none', cursor: 'pointer', borderRadius: 18, padding: '14px 16px', position: 'relative', overflow: 'hidden',
        background: destaque ? 'radial-gradient(120% 140% at 0% 0%, #166534 0%, #052e16 45%, #020617 100%)' : 'linear-gradient(135deg, #0f172a, #1e293b)',
        boxShadow: destaque ? '0 10px 28px rgba(5,46,22,0.4)' : '0 4px 16px rgba(15,23,42,0.25)',
      }}>
      <div style={{ position: 'absolute', right: -18, top: -22, fontSize: 96, opacity: 0.12, transform: 'rotate(12deg)' }}>🏆</div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, position: 'relative' }}>
        <div style={{ width: 46, height: 46, borderRadius: 14, flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 24, background: 'linear-gradient(135deg, #fbbf24, #d97706)', boxShadow: '0 4px 14px rgba(217,119,6,0.4)' }}>🏆</div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <p style={{ color: '#fcd34d', fontSize: 10, fontWeight: 800, letterSpacing: '0.08em', textTransform: 'uppercase', margin: 0 }}>{rotulo}</p>
          <p style={{ color: 'white', fontSize: 16, fontWeight: 900, margin: '2px 0 0' }}>{titulo}</p>
          <p style={{ color: 'rgba(255,255,255,0.65)', fontSize: 12, margin: '2px 0 0' }}>{sub}</p>
        </div>
        <span style={{ backgroundColor: '#fbbf24', color: '#020617', fontSize: 12, fontWeight: 900, borderRadius: 9999, padding: '7px 14px', flexShrink: 0 }}>{acao}</span>
      </div>
      {barra !== undefined && (
        <div style={{ height: 5, backgroundColor: 'rgba(255,255,255,0.12)', borderRadius: 9999, overflow: 'hidden', marginTop: 12, position: 'relative' }}>
          <div style={{ height: '100%', width: `${Math.round(barra * 100)}%`, backgroundColor: '#fbbf24', borderRadius: 9999 }} />
        </div>
      )}
    </button>
  )
}
