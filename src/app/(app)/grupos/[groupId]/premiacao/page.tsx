'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { useParams, useRouter } from 'next/navigation'
import { ArrowLeft, Check, ChevronRight, Loader2, Lock, Search, Settings, Share2, X } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import {
  SLOTS, SLOT_INFO, type Award, type Categoria, type Membro, type Slot,
  buscarMembros, buscarMeusVotos, buscarParticipacao, buscarPerfis, buscarPremiacao, buscarResultado,
  faseDaPremiacao, formatarDataHora, mensagemErro, primeiroNome, tempoRestante,
} from '@/lib/premiacao'
import { Avatar, CampoMelhores, CardVencedor, LinhaVencedor, compartilharCard } from '@/components/premiacao/CardsPremiacao'
import { notificarMembros } from '@/lib/notificacoes'

export default function PremiacaoPage() {
  const { groupId } = useParams<{ groupId: string }>()
  const router = useRouter()
  const supabase = createClient()

  const [loading, setLoading] = useState(true)
  const [myUserId, setMyUserId] = useState('')
  const [isAdmin, setIsAdmin] = useState(false)
  const [grupo, setGrupo] = useState('')
  const [temporada, setTemporada] = useState('')
  const [award, setAward] = useState<Award | null>(null)
  const [categorias, setCategorias] = useState<Categoria[]>([])
  const [porId, setPorId] = useState<Record<string, Membro>>({})
  const [meusVotos, setMeusVotos] = useState<Record<string, string[]>>({})
  const [participacao, setParticipacao] = useState<Record<string, number>>({})
  const [resultado, setResultado] = useState<Record<string, string[]>>({})
  const [agora, setAgora] = useState(() => new Date())
  const [votando, setVotando] = useState<string | null>(null)
  const [cardAberto, setCardAberto] = useState<{ membro: Membro; titulo: string; emoji: string; variante: 'selecao' | 'especial' } | null>(null)
  const [gerando, setGerando] = useState(false)
  const [liberando, setLiberando] = useState(false)
  const campoRef = useRef<HTMLDivElement>(null)
  const cardRef = useRef<HTMLDivElement>(null)

  useEffect(() => { carregar() }, [groupId]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const t = setInterval(() => setAgora(new Date()), 30000)
    return () => clearInterval(t)
  }, [])

  async function carregar() {
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return
    setMyUserId(user.id)

    const [{ data: member }, { data: g }, membros, res] = await Promise.all([
      supabase.from('group_members').select('role').eq('group_id', groupId).eq('user_id', user.id).single(),
      supabase.from('groups').select('name').eq('id', groupId).single(),
      buscarMembros(supabase, groupId),
      buscarPremiacao(supabase, groupId),
    ])
    setIsAdmin(member?.role === 'admin')
    setGrupo(g?.name ?? '')

    const mapa: Record<string, Membro> = Object.fromEntries(membros.map(m => [m.user_id, m]))
    if (res.award) {
      const faltando = Array.from(new Set(res.categorias.flatMap(c => c.candidatos))).filter(id => !mapa[id])
      Object.assign(mapa, await buscarPerfis(supabase, faltando))
      const { data: s } = await supabase.from('seasons').select('name').eq('id', res.award.season_id).single()
      setTemporada(s?.name ?? '')

      const fase = faseDaPremiacao(res.award)
      if (fase === 'aberta') {
        const [mv, part] = await Promise.all([buscarMeusVotos(supabase, res.award.id), buscarParticipacao(supabase, res.award.id)])
        setMeusVotos(mv); setParticipacao(part)
      } else if (fase === 'encerrada') {
        setResultado(await buscarResultado(supabase, res.award.id))
      }
    }
    setPorId(mapa)
    setAward(res.award)
    setCategorias(res.categorias)
    setLoading(false)
  }

  const fase = award ? faseDaPremiacao(award, agora) : null
  const liberado = !!award?.results_released_at
  // Encerrada mas ainda não liberada: membros aguardam, admins já veem
  const aguardandoLiberacao = fase === 'encerrada' && !liberado

  async function liberarResultado() {
    if (!award) return
    if (!confirm('Liberar o resultado para todos os membros do grupo? Depois de liberado, todos poderão ver e compartilhar os vencedores.')) return
    setLiberando(true)
    const { data, error } = await supabase.from('season_awards')
      .update({ results_released_at: new Date().toISOString() }).eq('id', award.id).select('*').single()
    setLiberando(false)
    if (error) { alert(mensagemErro(error, 'Não foi possível liberar o resultado.')); return }
    setAward(data as Award)
    notificarMembros(groupId, 'poll_open', '🏆 Melhores da Temporada',
      'O resultado saiu! Veja a seleção do ano e os premiados.', { group_id: groupId, award_id: award.id }, myUserId)
      .catch(() => {})
  }
  // Se o prazo vencer com a tela aberta, busca o resultado
  useEffect(() => {
    if (award && fase === 'encerrada' && Object.keys(resultado).length === 0) {
      buscarResultado(supabase, award.id).then(setResultado)
    }
  }, [fase]) // eslint-disable-line react-hooks/exhaustive-deps

  const posicoes = useMemo(() => categorias.filter(c => c.kind === 'position')
    .sort((a, b) => SLOTS.findIndex(s => s.slot === a.slot) - SLOTS.findIndex(s => s.slot === b.slot)), [categorias])
  const especiais = useMemo(() => categorias.filter(c => c.kind === 'custom'), [categorias])
  const ordemVoto = useMemo(() => [...posicoes, ...especiais], [posicoes, especiais])
  // Categorias em que o usuário pode votar (precisa haver alguém além dele)
  const votaveis = ordemVoto.filter(c => c.candidatos.some(id => id !== myUserId))
  const feitas = votaveis.filter(c => meusVotos[c.id]?.length).length
  const totalVotantes = Math.max(0, ...Object.values(participacao))

  const vencedoresPorSlot = useMemo(() => {
    const m: Partial<Record<Slot, Membro[]>> = {}
    for (const c of posicoes) if (c.slot) m[c.slot] = (resultado[c.id] ?? []).map(id => porId[id]).filter(Boolean)
    return m
  }, [posicoes, resultado, porId])

  async function compartilhar(el: HTMLElement | null, nome: string) {
    if (!el) return
    setGerando(true)
    try { await compartilharCard(el, nome) } catch (e) { alert(mensagemErro(e, 'Não foi possível gerar a imagem.')) }
    finally { setGerando(false) }
  }

  if (loading) return (
    <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', backgroundColor: '#020617' }}>
      <Loader2 size={28} color="#fbbf24" className="animate-spin" />
    </div>
  )

  const catVotando = ordemVoto.find(c => c.id === votando) ?? null

  return (
    <div style={{ minHeight: '100vh', backgroundColor: '#f8fafc', paddingBottom: '6rem' }}>
      {/* Hero */}
      <div style={{ background: 'radial-gradient(120% 90% at 50% 0%, #14532d 0%, #052e16 45%, #020617 100%)', padding: '3rem 1rem 1.75rem', position: 'relative', overflow: 'hidden' }}>
        <div style={{ maxWidth: 640, margin: '0 auto', position: 'relative' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <button onClick={() => router.push(`/grupos/${groupId}`)} aria-label="Voltar" style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'rgba(255,255,255,0.7)' }}>
              <ArrowLeft size={22} />
            </button>
            {isAdmin && (
              <button onClick={() => router.push(`/grupos/${groupId}/premiacao/configurar`)}
                style={{ display: 'flex', alignItems: 'center', gap: 6, backgroundColor: 'rgba(255,255,255,0.1)', border: '1px solid rgba(255,255,255,0.18)', borderRadius: 9999, padding: '6px 12px', color: 'white', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>
                <Settings size={13} /> Configurar
              </button>
            )}
          </div>
          <div style={{ textAlign: 'center', marginTop: 14 }}>
            <p style={{ fontSize: 34, margin: 0 }}>🏆</p>
            <p style={{ color: '#fbbf24', fontSize: 10, fontWeight: 800, letterSpacing: '0.28em', margin: '6px 0 0' }}>MELHORES DA TEMPORADA</p>
            <h1 style={{ color: 'white', fontSize: 22, fontWeight: 900, margin: '4px 0 0', textTransform: 'uppercase' }}>{grupo}</h1>
            {temporada && <p style={{ color: 'rgba(255,255,255,0.5)', fontSize: 12, margin: '2px 0 0' }}>{temporada}</p>}
            {award && fase !== 'rascunho' && (
              <span style={{ display: 'inline-block', marginTop: 12, fontSize: 11, fontWeight: 800, padding: '5px 12px', borderRadius: 9999,
                backgroundColor: fase === 'aberta' ? 'rgba(34,197,94,0.18)' : 'rgba(251,191,36,0.18)', color: fase === 'aberta' ? '#86efac' : '#fcd34d' }}>
                {fase === 'aberta' ? `● Votação aberta · ${tempoRestante(award.closes_at, agora)}`
                  : aguardandoLiberacao ? `Votação encerrada · ${isAdmin ? 'resultado ainda não liberado' : 'aguardando o resultado'}`
                  : `Resultado final · encerrada em ${formatarDataHora(award.closes_at)}`}
              </span>
            )}
          </div>
        </div>
      </div>

      <div style={{ maxWidth: 640, margin: '0 auto', padding: '1rem', display: 'flex', flexDirection: 'column', gap: '1rem' }}>

        {/* Sem premiação */}
        {!award && (
          <div style={{ ...caixa, textAlign: 'center', padding: '2rem 1.25rem' }}>
            <p style={{ fontSize: 15, fontWeight: 800, color: '#0f172a', margin: 0 }}>
              {isAdmin ? 'Monte a votação do ano' : 'A votação ainda não foi aberta'}
            </p>
            <p style={{ fontSize: 13, color: '#64748b', margin: '6px 0 0', lineHeight: 1.5 }}>
              {isAdmin
                ? 'Escolha quem concorre em cada posição, crie prêmios como Craque e Bola Murcha e defina até quando vale a votação.'
                : 'Quando o administrador liberar, você vota aqui na seleção da temporada.'}
            </p>
            {isAdmin && (
              <button onClick={() => router.push(`/grupos/${groupId}/premiacao/configurar`)} style={{ ...botaoOuro, marginTop: 16 }}>
                Configurar Melhores da Temporada
              </button>
            )}
          </div>
        )}

        {/* Rascunho (só admin enxerga) */}
        {award && fase === 'rascunho' && (
          <div style={{ ...caixa, textAlign: 'center', padding: '1.75rem 1.25rem' }}>
            <p style={{ fontSize: 11, fontWeight: 800, color: '#92400e', backgroundColor: '#fef3c7', display: 'inline-block', padding: '4px 10px', borderRadius: 9999, margin: 0 }}>RASCUNHO</p>
            <p style={{ fontSize: 15, fontWeight: 800, color: '#0f172a', margin: '10px 0 0' }}>Só você está vendo esta premiação</p>
            <p style={{ fontSize: 13, color: '#64748b', margin: '6px 0 0' }}>
              {categorias.length} categorias configuradas · encerra em {formatarDataHora(award.closes_at)}
            </p>
            <button onClick={() => router.push(`/grupos/${groupId}/premiacao/configurar`)} style={{ ...botaoOuro, marginTop: 16 }}>
              Revisar e liberar votação
            </button>
          </div>
        )}

        {/* Votação aberta */}
        {award && fase === 'aberta' && (
          <>
            <div style={caixa}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
                <p style={{ fontSize: 14, fontWeight: 800, color: '#0f172a', margin: 0 }}>
                  {feitas === votaveis.length && votaveis.length > 0 ? '✅ Você votou em tudo!' : `Você votou em ${feitas} de ${votaveis.length}`}
                </p>
                <span style={{ fontSize: 12, color: '#64748b', fontWeight: 600 }}>{totalVotantes} já votaram</span>
              </div>
              <div style={{ height: 8, backgroundColor: '#f1f5f9', borderRadius: 9999, overflow: 'hidden', marginTop: 10 }}>
                <div style={{ height: '100%', width: `${votaveis.length ? (feitas / votaveis.length) * 100 : 0}%`, background: 'linear-gradient(90deg, #16a34a, #fbbf24)', borderRadius: 9999, transition: 'width 0.4s' }} />
              </div>
              <p style={{ fontSize: 11, color: '#64748b', margin: '10px 0 0', display: 'flex', gap: 6, alignItems: 'center' }}>
                <Lock size={12} /> Voto secreto e definitivo: ninguém vê em quem você votou, nem o administrador.
              </p>
              {feitas < votaveis.length && (
                <button onClick={() => setVotando(votaveis.find(c => !meusVotos[c.id]?.length)?.id ?? null)} style={{ ...botaoOuro, marginTop: 12, width: '100%' }}>
                  {feitas === 0 ? 'Começar a votar' : 'Continuar votando'}
                </button>
              )}
            </div>

            <ListaCategorias titulo="⚽ Seleção da temporada" cats={posicoes} meusVotos={meusVotos} porId={porId} myUserId={myUserId} onVotar={setVotando} />
            {especiais.length > 0 && (
              <ListaCategorias titulo="🏅 Prêmios especiais" cats={especiais} meusVotos={meusVotos} porId={porId} myUserId={myUserId} onVotar={setVotando} />
            )}
          </>
        )}

        {/* Encerrada, aguardando o admin liberar (visão do membro) */}
        {award && aguardandoLiberacao && !isAdmin && (
          <div style={{ backgroundColor: 'white', borderRadius: 18, padding: '28px 20px', textAlign: 'center', border: '1px solid #e2e8f0' }}>
            <p style={{ fontSize: 40, margin: 0 }}>🔒</p>
            <p style={{ fontSize: 17, fontWeight: 900, color: '#0f172a', margin: '8px 0 0' }}>Votação encerrada!</p>
            <p style={{ fontSize: 13, color: '#64748b', margin: '6px auto 0', maxWidth: 300, lineHeight: 1.5 }}>
              Os votos já foram apurados. O resultado será revelado pelos administradores do grupo em breve.
            </p>
          </div>
        )}

        {/* Encerrada, aguardando liberação (visão do admin) */}
        {award && aguardandoLiberacao && isAdmin && (
          <div style={{ borderRadius: 18, padding: 16, background: 'linear-gradient(135deg, #0f172a, #1e293b)', boxShadow: '0 8px 24px rgba(15,23,42,0.25)' }}>
            <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start' }}>
              <div style={{ width: 40, height: 40, borderRadius: 12, flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(251,191,36,0.15)' }}>
                <Lock size={18} color="#fbbf24" />
              </div>
              <div style={{ flex: 1 }}>
                <p style={{ color: '#fcd34d', fontSize: 10, fontWeight: 800, letterSpacing: '0.08em', textTransform: 'uppercase', margin: 0 }}>Só administradores veem</p>
                <p style={{ color: 'white', fontSize: 15, fontWeight: 900, margin: '2px 0 0' }}>Resultado ainda não liberado</p>
                <p style={{ color: 'rgba(255,255,255,0.6)', fontSize: 12, margin: '3px 0 0', lineHeight: 1.45 }}>
                  Confira os vencedores abaixo. Quando quiser, revele para o grupo: todos recebem uma notificação.
                </p>
              </div>
            </div>
            <button onClick={liberarResultado} disabled={liberando} style={{ ...botaoOuro, width: '100%', marginTop: 14 }}>
              {liberando ? <Loader2 size={16} className="animate-spin" /> : '🎉 Liberar resultado para todos'}
            </button>
          </div>
        )}

        {/* Resultado (membros: após liberação; admins: assim que encerra) */}
        {award && fase === 'encerrada' && (liberado || isAdmin) && (
          <>
            {posicoes.length > 0 && (
              <div>
                <CampoMelhores ref={campoRef} grupo={grupo} temporada={temporada} vencedores={vencedoresPorSlot}
                  onSelecionar={(slot, m) => setCardAberto({ membro: m, titulo: SLOT_INFO[slot].title, emoji: SLOT_INFO[slot].emoji, variante: 'selecao' })} />
                <button onClick={() => compartilhar(campoRef.current, 'melhores-da-temporada.png')} disabled={gerando}
                  style={{ ...botaoOuro, width: '100%', maxWidth: 360, margin: '12px auto 0', display: 'flex' }}>
                  {gerando ? <Loader2 size={16} className="animate-spin" /> : <><Share2 size={16} /> Compartilhar seleção</>}
                </button>
                <p style={{ textAlign: 'center', fontSize: 11, color: '#94a3b8', margin: '6px 0 0' }}>Toque num jogador para ver o card dele</p>
              </div>
            )}

            {posicoes.length > 0 && (
              <div>
                <p style={tituloLista}>🥇 Vencedores por posição</p>
                <div style={{ borderRadius: 16, overflow: 'hidden', border: '1px solid #e2e8f0' }}>
                  {posicoes.map(c => {
                    const ms = (resultado[c.id] ?? []).map(id => porId[id]).filter(Boolean)
                    return (
                      <LinhaVencedor key={c.id} emoji={c.emoji ?? '🏆'} titulo={c.title} membros={ms}
                        onClick={ms.length ? () => setCardAberto({ membro: ms[0], titulo: c.title, emoji: c.emoji ?? '🏆', variante: 'selecao' }) : undefined} />
                    )
                  })}
                </div>
              </div>
            )}

            {especiais.length > 0 && (
              <div>
                <p style={tituloLista}>🏅 Prêmios especiais</p>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: 10 }}>
                  {especiais.map(c => {
                    const m = porId[(resultado[c.id] ?? [])[0]]
                    return (
                      <button key={c.id} disabled={!m}
                        onClick={() => m && setCardAberto({ membro: m, titulo: c.title, emoji: c.emoji ?? '🏆', variante: 'especial' })}
                        style={{ border: 'none', borderRadius: 18, padding: '16px 10px', cursor: m ? 'pointer' : 'default', textAlign: 'center',
                          background: m ? 'linear-gradient(160deg, #1e1b4b, #4c1d95)' : '#f1f5f9', boxShadow: m ? '0 8px 24px rgba(76,29,149,0.25)' : 'none' }}>
                        <div style={{ display: 'flex', justifyContent: 'center' }}>
                          <Avatar membro={m ?? null} size={64} ring={m ? '#fbbf24' : '#e2e8f0'} fundo={m ? '#312e81' : '#e2e8f0'} texto={m ? 'white' : '#94a3b8'} />
                        </div>
                        <p style={{ fontSize: 11, fontWeight: 800, color: m ? '#fcd34d' : '#94a3b8', margin: '10px 0 0', textTransform: 'uppercase', letterSpacing: '0.06em' }}>{c.emoji} {c.title}</p>
                        <p style={{ fontSize: 14, fontWeight: 900, color: m ? 'white' : '#cbd5e1', margin: '3px 0 0' }}>{m ? m.full_name : 'Sem votos'}</p>
                      </button>
                    )
                  })}
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* Folha de voto */}
      {catVotando && award && (
        <FolhaVoto
          key={catVotando.id}
          cat={catVotando}
          porId={porId}
          myUserId={myUserId}
          jaVotou={meusVotos[catVotando.id] ?? []}
          posicao={votaveis.findIndex(c => c.id === catVotando.id) + 1}
          total={votaveis.length}
          onFechar={() => setVotando(null)}
          onVotou={async ids => {
            const novos = { ...meusVotos, [catVotando.id]: ids }
            setMeusVotos(novos)
            buscarParticipacao(supabase, award.id).then(setParticipacao)
            const proxima = votaveis.find(c => !novos[c.id]?.length)
            setVotando(proxima?.id ?? null)
          }}
          onErroPrazo={() => { setVotando(null); setAgora(new Date()); carregar() }}
        />
      )}

      {/* Card individual */}
      {cardAberto && (
        <div onClick={() => setCardAberto(null)} style={{ position: 'fixed', inset: 0, zIndex: 100, backgroundColor: 'rgba(2,6,23,0.85)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
          <div onClick={e => e.stopPropagation()} style={{ width: '100%', maxWidth: 360 }}>
            <CardVencedor ref={cardRef} membro={cardAberto.membro} titulo={cardAberto.titulo} emoji={cardAberto.emoji}
              grupo={grupo} temporada={temporada} variante={cardAberto.variante} />
            <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
              <button onClick={() => setCardAberto(null)} style={{ flex: 1, padding: 13, borderRadius: 14, border: '1px solid rgba(255,255,255,0.25)', background: 'transparent', color: 'white', fontWeight: 800, cursor: 'pointer' }}>Fechar</button>
              <button disabled={gerando} onClick={() => compartilhar(cardRef.current, `${primeiroNome(cardAberto.membro.full_name).toLowerCase()}-${cardAberto.titulo.toLowerCase().replace(/\s+/g, '-')}.png`)}
                style={{ ...botaoOuro, flex: 2 }}>
                {gerando ? <Loader2 size={16} className="animate-spin" /> : <><Share2 size={16} /> Compartilhar card</>}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

function ListaCategorias({ titulo, cats, meusVotos, porId, myUserId, onVotar }: {
  titulo: string
  cats: Categoria[]
  meusVotos: Record<string, string[]>
  porId: Record<string, Membro>
  myUserId: string
  onVotar: (id: string) => void
}) {
  return (
    <div>
      <p style={tituloLista}>{titulo}</p>
      <div style={{ borderRadius: 16, overflow: 'hidden', border: '1px solid #e2e8f0', backgroundColor: 'white' }}>
        {cats.map((c, i) => {
          const voto = meusVotos[c.id] ?? []
          const podeVotar = c.candidatos.some(id => id !== myUserId)
          return (
            <button key={c.id} onClick={() => podeVotar && !voto.length && onVotar(c.id)} disabled={!podeVotar || voto.length > 0}
              style={{ width: '100%', display: 'flex', alignItems: 'center', gap: 12, padding: '12px 14px', background: 'white', border: 'none', borderTop: i ? '1px solid #f1f5f9' : 'none', cursor: podeVotar && !voto.length ? 'pointer' : 'default', textAlign: 'left' }}>
              <span style={{ fontSize: 20, width: 28, textAlign: 'center', flexShrink: 0 }}>{c.emoji ?? '🏆'}</span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <p style={{ fontSize: 14, fontWeight: 800, color: '#0f172a', margin: 0 }}>{c.title}</p>
                <p style={{ fontSize: 12, color: voto.length ? '#16a34a' : '#94a3b8', margin: '2px 0 0', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {voto.length
                    ? `Seu voto: ${voto.map(id => porId[id]?.full_name ?? 'Jogador').join(' e ')}`
                    : !podeVotar ? 'Você é o único concorrente'
                    : `${c.candidatos.filter(id => id !== myUserId).length} concorrentes${c.winners_count === 2 ? ' · escolha 2' : ''}`}
                </p>
              </div>
              {voto.length
                ? <span style={{ width: 26, height: 26, borderRadius: 9999, backgroundColor: '#dcfce7', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}><Check size={15} color="#16a34a" strokeWidth={3} /></span>
                : podeVotar && <span style={{ fontSize: 12, fontWeight: 800, color: '#b45309', display: 'flex', alignItems: 'center', gap: 2, flexShrink: 0 }}>Votar <ChevronRight size={15} /></span>}
            </button>
          )
        })}
      </div>
    </div>
  )
}

function FolhaVoto({ cat, porId, myUserId, jaVotou, posicao, total, onFechar, onVotou, onErroPrazo }: {
  cat: Categoria
  porId: Record<string, Membro>
  myUserId: string
  jaVotou: string[]
  posicao: number
  total: number
  onFechar: () => void
  onVotou: (ids: string[]) => void
  onErroPrazo: () => void
}) {
  const supabase = createClient()
  const [sel, setSel] = useState<string[]>([])
  const [busca, setBusca] = useState('')
  const [confirmando, setConfirmando] = useState(false)
  const [enviando, setEnviando] = useState(false)
  const [erro, setErro] = useState('')

  const candidatos = useMemo(() => cat.candidatos
    .filter(id => id !== myUserId)
    .map(id => porId[id] ?? { user_id: id, full_name: 'Jogador', photo_url: null, position_1: null })
    .sort((a, b) => a.full_name.localeCompare(b.full_name, 'pt-BR')), [cat, porId, myUserId])
  const precisa = Math.min(cat.winners_count, candidatos.length)
  const termo = busca.trim().toLowerCase()
  const visiveis = termo ? candidatos.filter(m => m.full_name.toLowerCase().includes(termo)) : candidatos

  function alternar(id: string) {
    setErro('')
    setSel(prev => prev.includes(id) ? prev.filter(x => x !== id)
      : precisa === 1 ? [id]
      : prev.length < precisa ? [...prev, id] : [...prev.slice(1), id])
  }

  async function enviar() {
    setEnviando(true); setErro('')
    const { error } = await supabase.rpc('cast_award_vote', { p_category_id: cat.id, p_candidate_ids: sel })
    setEnviando(false)
    if (error) {
      if (error.message.includes('encerrada')) { alert(error.message); onErroPrazo(); return }
      setConfirmando(false); setErro(mensagemErro(error)); return
    }
    onVotou(sel)
  }

  const nomes = sel.map(id => porId[id]?.full_name ?? 'Jogador')

  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 100, backgroundColor: 'rgba(2,6,23,0.6)', display: 'flex', alignItems: 'flex-end', justifyContent: 'center' }} onClick={onFechar}>
      <div onClick={e => e.stopPropagation()} style={{ width: '100%', maxWidth: 560, height: '92vh', backgroundColor: '#f8fafc', borderRadius: '22px 22px 0 0', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
        {/* topo */}
        <div style={{ background: 'linear-gradient(135deg, #020617, #052e16)', padding: '10px 16px 16px' }}>
          <div style={{ width: 40, height: 4, borderRadius: 9999, backgroundColor: 'rgba(255,255,255,0.25)', margin: '0 auto 12px' }} />
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <span style={{ fontSize: 30 }}>{cat.emoji ?? '🏆'}</span>
            <div style={{ flex: 1, minWidth: 0 }}>
              <p style={{ color: '#fbbf24', fontSize: 10, fontWeight: 800, letterSpacing: '0.18em', margin: 0 }}>{posicao > 0 ? `CATEGORIA ${posicao} DE ${total}` : 'VOTAÇÃO'}</p>
              <p style={{ color: 'white', fontSize: 18, fontWeight: 900, margin: '2px 0 0' }}>{cat.kind === 'position' ? `Melhor ${cat.title}` : cat.title}</p>
              <p style={{ color: 'rgba(255,255,255,0.6)', fontSize: 12, margin: '2px 0 0' }}>
                {precisa === 2 ? 'Escolha 2 jogadores — os 2 mais votados entram no time' : 'Escolha 1 jogador'}
              </p>
            </div>
            <button onClick={onFechar} aria-label="Fechar" style={{ background: 'rgba(255,255,255,0.12)', border: 'none', borderRadius: 9999, width: 34, height: 34, display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}>
              <X size={16} color="white" />
            </button>
          </div>
          {candidatos.length > 9 && (
            <div style={{ position: 'relative', marginTop: 12 }}>
              <Search size={15} color="#94a3b8" style={{ position: 'absolute', left: 12, top: '50%', transform: 'translateY(-50%)' }} />
              <input value={busca} onChange={e => setBusca(e.target.value)} placeholder="Buscar jogador..."
                style={{ width: '100%', padding: '10px 12px 10px 34px', border: 'none', borderRadius: 12, fontSize: 14, outline: 'none', boxSizing: 'border-box' }} />
            </div>
          )}
        </div>

        {/* grade */}
        <div style={{ flex: 1, overflowY: 'auto', padding: 14 }}>
          {jaVotou.length > 0 && <p style={{ textAlign: 'center', color: '#16a34a', fontWeight: 700 }}>Você já votou nesta categoria.</p>}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10 }}>
            {visiveis.map(m => {
              const marcado = sel.includes(m.user_id)
              return (
                <button key={m.user_id} onClick={() => alternar(m.user_id)}
                  style={{ position: 'relative', padding: '14px 6px 10px', borderRadius: 16, cursor: 'pointer', textAlign: 'center',
                    border: marcado ? '2px solid #f59e0b' : '2px solid transparent', backgroundColor: marcado ? '#fffbeb' : 'white',
                    boxShadow: marcado ? '0 6px 18px rgba(245,158,11,0.25)' : '0 1px 4px rgba(15,23,42,0.06)' }}>
                  <div style={{ display: 'flex', justifyContent: 'center' }}>
                    <Avatar membro={m} size={62} ring={marcado ? '#f59e0b' : '#e2e8f0'} fundo="#f1f5f9" texto="#64748b" />
                  </div>
                  <p style={{ fontSize: 12, fontWeight: 800, color: '#0f172a', margin: '8px 0 0', lineHeight: 1.2, overflow: 'hidden', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical' as const }}>{m.full_name}</p>
                  {marcado && (
                    <span style={{ position: 'absolute', top: 8, right: 8, width: 22, height: 22, borderRadius: 9999, backgroundColor: '#f59e0b', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                      <Check size={13} color="white" strokeWidth={3} />
                    </span>
                  )}
                </button>
              )
            })}
          </div>
          {visiveis.length === 0 && <p style={{ textAlign: 'center', color: '#94a3b8', fontSize: 13, padding: 24 }}>Nenhum jogador encontrado.</p>}
        </div>

        {/* rodapé */}
        <div style={{ padding: '12px 16px calc(14px + env(safe-area-inset-bottom))', backgroundColor: 'white', borderTop: '1px solid #e2e8f0' }}>
          {erro && <p style={{ fontSize: 12, fontWeight: 700, color: '#b91c1c', backgroundColor: '#fee2e2', borderRadius: 10, padding: '8px 10px', margin: '0 0 8px' }}>{erro}</p>}
          {confirmando ? (
            <div>
              <p style={{ fontSize: 13, color: '#0f172a', margin: '0 0 4px', fontWeight: 700 }}>Confirmar voto em {nomes.join(' e ')}?</p>
              <p style={{ fontSize: 12, color: '#64748b', margin: '0 0 10px', display: 'flex', gap: 5, alignItems: 'center' }}><Lock size={12} /> O voto é secreto e não pode ser alterado depois.</p>
              <div style={{ display: 'flex', gap: 8 }}>
                <button onClick={() => setConfirmando(false)} disabled={enviando} style={{ flex: 1, padding: 13, borderRadius: 14, border: '1.5px solid #e2e8f0', backgroundColor: 'white', fontWeight: 800, cursor: 'pointer', color: '#0f172a' }}>Voltar</button>
                <button onClick={enviar} disabled={enviando} style={{ ...botaoOuro, flex: 2 }}>
                  {enviando ? <Loader2 size={16} className="animate-spin" /> : 'Confirmar voto'}
                </button>
              </div>
            </div>
          ) : (
            <button onClick={() => setConfirmando(true)} disabled={sel.length !== precisa || precisa === 0}
              style={{ ...botaoOuro, width: '100%', opacity: sel.length === precisa && precisa > 0 ? 1 : 0.45 }}>
              {sel.length === precisa && precisa > 0
                ? `Votar em ${sel.map(id => primeiroNome(porId[id]?.full_name ?? 'Jogador')).join(' e ')}`
                : precisa === 2 ? `Escolha ${2 - sel.length} jogador${2 - sel.length !== 1 ? 'es' : ''}` : 'Escolha um jogador'}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

const caixa: React.CSSProperties = { backgroundColor: 'white', borderRadius: 18, padding: '1rem', boxShadow: '0 2px 10px rgba(15,23,42,0.06)', border: '1px solid #f1f5f9' }
const tituloLista: React.CSSProperties = { fontSize: 12, fontWeight: 800, color: '#475569', textTransform: 'uppercase', letterSpacing: '0.06em', margin: '0 0 8px' }
const botaoOuro: React.CSSProperties = { padding: '13px 18px', borderRadius: 14, border: 'none', background: 'linear-gradient(135deg, #f59e0b, #d97706)', color: 'white', fontSize: 14, fontWeight: 800, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6, boxShadow: '0 6px 18px rgba(217,119,6,0.3)' }
