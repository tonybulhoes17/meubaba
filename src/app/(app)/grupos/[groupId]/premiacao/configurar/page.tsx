'use client'

import { useEffect, useMemo, useState } from 'react'
import { useParams, useRouter } from 'next/navigation'
import { ArrowLeft, CalendarClock, Loader2, Lock, Plus, Trash2, Users } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { notificarMembros } from '@/lib/notificacoes'
import {
  SLOTS, SLOT_INFO, PREMIOS_SUGERIDOS, EMOJIS_PREMIO,
  type Award, type Membro, type Slot,
  buscarMembros, buscarPerfis, buscarPremiacao, buscarParticipacao, faseDaPremiacao,
  formatarDataHora, mensagemErro, tempoRestante,
} from '@/lib/premiacao'
import { Avatar } from '@/components/premiacao/CardsPremiacao'
import SeletorJogadores from '@/components/premiacao/SeletorJogadores'

interface CatDraft {
  key: string
  id?: string
  kind: 'position' | 'custom'
  slot: Slot | null
  title: string
  emoji: string
  winners_count: number
  candidatos: string[]
  originais: string[]
  votantes: number
}

function paraInputLocal(d: Date) {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`
}

function diasAFrente(dias: number) {
  const d = new Date()
  d.setDate(d.getDate() + dias)
  d.setHours(23, 59, 0, 0)
  return paraInputLocal(d)
}

const minimoCandidatos = (c: Pick<CatDraft, 'winners_count'>) => c.winners_count + 1

let seq = 0
const novaChave = () => `novo-${Date.now()}-${seq++}`

export default function ConfigurarPremiacaoPage() {
  const { groupId } = useParams<{ groupId: string }>()
  const router = useRouter()
  const supabase = createClient()

  const [loading, setLoading] = useState(true)
  const [salvando, setSalvando] = useState<null | 'salvar' | 'liberar' | 'encerrar' | 'descartar'>(null)
  const [myUserId, setMyUserId] = useState('')
  const [season, setSeason] = useState<{ id: string; name: string } | null>(null)
  const [award, setAward] = useState<Award | null>(null)
  const [membros, setMembros] = useState<Membro[]>([])
  const [perfisExtras, setPerfisExtras] = useState<Record<string, Membro>>({})
  const [cats, setCats] = useState<CatDraft[]>([])
  const [removidas, setRemovidas] = useState<string[]>([])
  const [closesAt, setClosesAt] = useState('')
  const [sujo, setSujo] = useState(false)
  const [erro, setErro] = useState('')
  const [aviso, setAviso] = useState('')
  const [editando, setEditando] = useState<string | null>(null)
  const [novoPremio, setNovoPremio] = useState<{ title: string; emoji: string } | null>(null)

  useEffect(() => { carregar() }, [groupId]) // eslint-disable-line react-hooks/exhaustive-deps

  async function carregar() {
    setLoading(true)
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return
    setMyUserId(user.id)

    const { data: member } = await supabase.from('group_members').select('role')
      .eq('group_id', groupId).eq('user_id', user.id).single()
    if (member?.role !== 'admin') { router.replace(`/grupos/${groupId}/premiacao`); return }

    // Temporada ativa; se não houver, a mais recente (premiação pode acontecer após o encerramento)
    let { data: temp } = await supabase.from('seasons').select('id, name')
      .eq('group_id', groupId).eq('status', 'active').maybeSingle()
    if (!temp) {
      const { data: ultima } = await supabase.from('seasons').select('id, name')
        .eq('group_id', groupId).order('created_at', { ascending: false }).limit(1).maybeSingle()
      temp = ultima
    }
    setSeason(temp ?? null)
    if (!temp) { setLoading(false); return }

    const [lista, res] = await Promise.all([buscarMembros(supabase, groupId), buscarPremiacao(supabase, groupId, temp.id)])
    setMembros(lista)

    if (res.error && (res.error as any).code === '42P01') {
      setErro('As tabelas da premiação ainda não existem no banco. Rode a migração SQL no Supabase.')
    }

    if (res.award) {
      const part = await buscarParticipacao(supabase, res.award.id)
      setAward(res.award)
      setClosesAt(paraInputLocal(new Date(res.award.closes_at)))
      setCats(res.categorias.map(c => ({
        key: c.id, id: c.id, kind: c.kind, slot: c.slot, title: c.title, emoji: c.emoji ?? '🏆',
        winners_count: c.winners_count, candidatos: c.candidatos, originais: c.candidatos, votantes: part[c.id] ?? 0,
      })))
      // candidatos que não são mais membros ativos
      const ativos = new Set(lista.map(m => m.user_id))
      const faltando = Array.from(new Set(res.categorias.flatMap(c => c.candidatos))).filter(id => !ativos.has(id))
      setPerfisExtras(await buscarPerfis(supabase, faltando))
    } else {
      setAward(null)
      setClosesAt(diasAFrente(7))
      setCats(SLOTS.map(s => {
        const ids = lista.filter(m => m.position_1 && s.fromPositions.includes(m.position_1)).map(m => m.user_id)
        return {
          key: novaChave(), kind: 'position' as const, slot: s.slot, title: s.title, emoji: s.emoji,
          winners_count: s.winners, candidatos: ids, originais: [], votantes: 0,
        }
      }))
    }
    setRemovidas([])
    setSujo(false)
    setLoading(false)
  }

  const fase = award ? faseDaPremiacao(award) : 'rascunho'
  const porId = useMemo(() => {
    const m: Record<string, Membro> = { ...perfisExtras }
    for (const x of membros) m[x.user_id] = x
    return m
  }, [membros, perfisExtras])
  const membrosSeletor = useMemo(() => {
    // inclui candidatos que saíram do grupo para não "sumirem" da seleção
    const extras = Object.values(perfisExtras).filter(p => !membros.some(m => m.user_id === p.user_id))
    return [...membros, ...extras]
  }, [membros, perfisExtras])

  const posicoes = cats.filter(c => c.kind === 'position').sort((a, b) =>
    SLOTS.findIndex(s => s.slot === a.slot) - SLOTS.findIndex(s => s.slot === b.slot))
  const especiais = cats.filter(c => c.kind === 'custom')
  const catEditando = cats.find(c => c.key === editando) ?? null

  function atualizar(key: string, patch: Partial<CatDraft>) {
    setCats(prev => prev.map(c => c.key === key ? { ...c, ...patch } : c))
    setSujo(true)
  }

  function adicionarPremio(title: string, emoji: string) {
    const key = novaChave()
    setCats(prev => [...prev, {
      key, kind: 'custom', slot: null, title: title.trim(), emoji, winners_count: 1,
      candidatos: membros.map(m => m.user_id), originais: [], votantes: 0,
    }])
    setNovoPremio(null)
    setSujo(true)
    setEditando(key) // já abre o seletor para ajustar quem participa
  }

  function removerPremio(c: CatDraft) {
    if (c.votantes > 0) return
    setCats(prev => prev.filter(x => x.key !== c.key))
    if (c.id) setRemovidas(prev => [...prev, c.id!])
    setSujo(true)
  }

  function validar(paraLiberar: boolean): string | null {
    for (const c of especiais) {
      if (!c.title.trim()) return 'Dê um nome para todos os prêmios especiais.'
    }
    if (!paraLiberar && fase === 'rascunho') return null
    for (const c of cats) {
      if (c.candidatos.length < minimoCandidatos(c)) {
        return `"${c.title}" precisa de pelo menos ${minimoCandidatos(c)} jogadores.`
      }
    }
    if (!closesAt) return 'Defina a data de encerramento.'
    if (paraLiberar && new Date(closesAt) <= new Date()) return 'A data de encerramento precisa ser no futuro.'
    return null
  }

  async function persistir(): Promise<Award> {
    const closesISO = new Date(closesAt).toISOString()
    let atual = award
    if (!atual) {
      const { data, error } = await supabase.from('season_awards').insert({
        group_id: groupId, season_id: season!.id, closes_at: closesISO, status: 'draft', created_by: myUserId,
      }).select().single()
      if (error) throw error
      atual = data as Award
    } else if (new Date(atual.closes_at).getTime() !== new Date(closesISO).getTime()) {
      const { data, error } = await supabase.from('season_awards').update({ closes_at: closesISO }).eq('id', atual.id).select().single()
      if (error) throw error
      atual = data as Award
    }

    for (const id of removidas) {
      const { error } = await supabase.from('award_categories').delete().eq('id', id)
      if (error) throw error
    }

    const ordenadas = [...posicoes, ...especiais]
    for (let i = 0; i < ordenadas.length; i++) {
      const c = ordenadas[i]
      let catId = c.id
      if (!catId) {
        const { data, error } = await supabase.from('award_categories').insert({
          award_id: atual.id, kind: c.kind, slot: c.slot, title: c.title.trim(), emoji: c.emoji,
          winners_count: c.winners_count, sort_order: i,
        }).select('id').single()
        if (error) throw error
        catId = data.id
      } else {
        const { error } = await supabase.from('award_categories')
          .update({ title: c.title.trim(), emoji: c.emoji, sort_order: i }).eq('id', catId)
        if (error) throw error
      }

      const antes = new Set(c.originais)
      const depois = new Set(c.candidatos)
      const add = c.candidatos.filter(id => !antes.has(id))
      const rem = c.originais.filter(id => !depois.has(id))
      if (add.length) {
        const { error } = await supabase.from('award_candidates').insert(add.map(user_id => ({ category_id: catId, user_id })))
        if (error) throw error
      }
      if (rem.length) {
        const { error } = await supabase.from('award_candidates').delete().eq('category_id', catId).in('user_id', rem)
        if (error) throw error
      }
    }
    return atual
  }

  async function salvar() {
    setErro(''); setAviso('')
    const v = validar(false)
    if (v) { setErro(v); return }
    if (fase === 'aberta' && new Date(closesAt) <= new Date()
        && !confirm('A data escolhida já passou: isso encerra a votação agora. Continuar?')) return
    setSalvando('salvar')
    try {
      await persistir()
      await carregar()
      setAviso(fase === 'rascunho' ? 'Rascunho salvo. Só você vê até liberar a votação.' : 'Alterações salvas.')
    } catch (e) {
      await carregar() // recarrega o que foi gravado para não duplicar nada no próximo salvamento
      setErro(mensagemErro(e))
    } finally { setSalvando(null) }
  }

  async function liberar() {
    setErro(''); setAviso('')
    const v = validar(true)
    if (v) { setErro(v); return }
    if (!confirm(`Liberar a votação para todos os membros?\n\nEncerra em ${formatarDataHora(new Date(closesAt).toISOString())}. Depois de liberada você ainda pode ajustar a configuração, mas nunca os votos.`)) return
    setSalvando('liberar')
    try {
      const a = await persistir()
      const { error } = await supabase.from('season_awards').update({ status: 'open' }).eq('id', a.id)
      if (error) throw error
      await notificarMembros(groupId, 'poll_open', '🏆 Melhores da Temporada',
        `A votação está aberta! Vote até ${formatarDataHora(new Date(closesAt).toISOString())}.`,
        { group_id: groupId, award_id: a.id }, myUserId)
      router.push(`/grupos/${groupId}/premiacao`)
    } catch (e) {
      await carregar()
      setErro(mensagemErro(e))
      setSalvando(null)
    }
  }

  async function encerrarAgora() {
    if (!award) return
    if (!confirm('Encerrar a votação agora? O resultado será revelado para todos.')) return
    setSalvando('encerrar')
    const { error } = await supabase.from('season_awards').update({ closes_at: new Date().toISOString() }).eq('id', award.id)
    if (error) { setErro(mensagemErro(error)); setSalvando(null); return }
    router.push(`/grupos/${groupId}/premiacao`)
  }

  async function descartar() {
    if (!award) return
    if (!confirm('Descartar este rascunho? A configuração será apagada.')) return
    setSalvando('descartar')
    const { error } = await supabase.from('season_awards').delete().eq('id', award.id)
    if (error) { setErro(mensagemErro(error)); setSalvando(null); return }
    router.push(`/grupos/${groupId}/enquetes`)
  }

  if (loading) return (
    <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', backgroundColor: '#f8fafc' }}>
      <Loader2 size={28} color="#16a34a" className="animate-spin" />
    </div>
  )

  const statusChip = {
    rascunho:  { label: 'Rascunho', bg: 'rgba(255,255,255,0.12)', cor: 'rgba(255,255,255,0.85)' },
    aberta:    { label: 'Votação aberta', bg: 'rgba(34,197,94,0.2)', cor: '#86efac' },
    encerrada: { label: 'Encerrada', bg: 'rgba(251,191,36,0.18)', cor: '#fcd34d' },
  }[fase]

  const carregando = salvando !== null

  return (
    <div style={{ minHeight: '100vh', backgroundColor: '#f8fafc', paddingBottom: '11rem' }}>
      {/* Header */}
      <div style={{ background: 'linear-gradient(135deg, #020617, #052e16)', padding: '3rem 1rem 1.5rem' }}>
        <div style={{ maxWidth: 640, margin: '0 auto' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.875rem' }}>
            <button onClick={() => router.back()} aria-label="Voltar" style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'rgba(255,255,255,0.7)' }}>
              <ArrowLeft size={22} />
            </button>
            <div style={{ flex: 1, minWidth: 0 }}>
              <p style={{ color: '#fbbf24', fontSize: 10, fontWeight: 800, letterSpacing: '0.2em', margin: 0 }}>CONFIGURAR</p>
              <h1 style={{ color: 'white', fontWeight: 900, margin: '2px 0 0', fontSize: '1.15rem' }}>Melhores da Temporada</h1>
              <p style={{ color: 'rgba(255,255,255,0.5)', fontSize: '0.75rem', margin: '2px 0 0' }}>{season?.name ?? 'Sem temporada'}</p>
            </div>
            <span style={{ fontSize: 11, fontWeight: 800, padding: '5px 10px', borderRadius: 9999, backgroundColor: statusChip.bg, color: statusChip.cor, flexShrink: 0 }}>{statusChip.label}</span>
          </div>
        </div>
      </div>

      <div style={{ maxWidth: 640, margin: '0 auto', padding: '1rem', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
        {!season && (
          <div style={{ backgroundColor: 'white', borderRadius: 16, padding: 20, textAlign: 'center', border: '1px solid #e2e8f0' }}>
            <p style={{ fontWeight: 800, color: '#0f172a', margin: 0 }}>Crie uma temporada primeiro</p>
            <p style={{ color: '#64748b', fontSize: 13, margin: '4px 0 0' }}>A premiação fica ligada a uma temporada do grupo.</p>
          </div>
        )}

        {season && (
          <>
            {fase !== 'rascunho' && (
              <div style={{ backgroundColor: '#eff6ff', border: '1px solid #bfdbfe', borderRadius: 14, padding: '10px 12px', display: 'flex', gap: 10, alignItems: 'flex-start' }}>
                <Lock size={16} color="#1d4ed8" style={{ flexShrink: 0, marginTop: 2 }} />
                <p style={{ fontSize: 12, color: '#1e3a8a', margin: 0, lineHeight: 1.5 }}>
                  Você pode ajustar datas, nomes e jogadores a qualquer momento. Os votos são anônimos e ninguém consegue alterá-los —
                  por isso categorias que já receberam votos aceitam novos jogadores, mas não remoções.
                </p>
              </div>
            )}

            {/* Encerramento */}
            <section style={secao}>
              <p style={tituloSecao}><CalendarClock size={14} /> Encerramento da votação</p>
              <input type="datetime-local" value={closesAt} onChange={e => { setClosesAt(e.target.value); setSujo(true) }}
                style={{ width: '100%', padding: '0.75rem', border: '2px solid #e2e8f0', borderRadius: 12, fontSize: 15, outline: 'none', boxSizing: 'border-box', color: '#0f172a', fontWeight: 600 }} />
              <div style={{ display: 'flex', gap: 6, marginTop: 8, flexWrap: 'wrap' }}>
                {[3, 7, 15, 30].map(d => (
                  <button key={d} onClick={() => { setClosesAt(diasAFrente(d)); setSujo(true) }} style={chip}>+{d} dias</button>
                ))}
              </div>
              {closesAt && (
                <p style={{ fontSize: 12, color: '#64748b', margin: '8px 0 0' }}>
                  {new Date(closesAt) > new Date() ? `⏳ ${tempoRestante(new Date(closesAt).toISOString())}` : '⚠️ Data no passado'}
                </p>
              )}
            </section>

            {/* Seleção */}
            <section style={secao}>
              <p style={tituloSecao}>⚽ Seleção da temporada</p>
              <p style={{ fontSize: 12, color: '#64748b', margin: '-4px 0 10px' }}>
                Já preenchido com a posição principal de cada jogador. Toque para incluir ou retirar.
              </p>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {posicoes.map(c => (
                  <LinhaCategoria key={c.key} c={c} porId={porId} onGerenciar={() => setEditando(c.key)}
                    detalhe={c.winners_count === 2 ? 'Cada eleitor escolhe 2 · os 2 mais votados entram no time' : undefined} />
                ))}
              </div>
            </section>

            {/* Prêmios especiais */}
            <section style={secao}>
              <p style={tituloSecao}>🏅 Prêmios especiais</p>
              <p style={{ fontSize: 12, color: '#64748b', margin: '-4px 0 10px' }}>Crie categorias livres e escolha quem concorre.</p>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {especiais.map(c => (
                  <div key={c.key} style={{ border: '1px solid #e2e8f0', borderRadius: 14, padding: 10 }}>
                    <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                      <select value={c.emoji} onChange={e => atualizar(c.key, { emoji: e.target.value })} aria-label="Ícone"
                        style={{ fontSize: 20, border: '1.5px solid #e2e8f0', borderRadius: 10, padding: '4px 2px', backgroundColor: '#f8fafc', cursor: 'pointer' }}>
                        {Array.from(new Set([c.emoji, ...EMOJIS_PREMIO])).map(e => <option key={e} value={e}>{e}</option>)}
                      </select>
                      <input value={c.title} maxLength={60} onChange={e => atualizar(c.key, { title: e.target.value })} placeholder="Nome do prêmio"
                        style={{ flex: 1, minWidth: 0, padding: '9px 10px', border: '1.5px solid #e2e8f0', borderRadius: 10, fontSize: 14, fontWeight: 700, outline: 'none', color: '#0f172a' }} />
                      <button onClick={() => removerPremio(c)} disabled={c.votantes > 0} aria-label="Remover prêmio"
                        title={c.votantes > 0 ? 'Já recebeu votos' : 'Remover'}
                        style={{ width: 36, height: 36, borderRadius: 10, border: 'none', backgroundColor: c.votantes > 0 ? '#f1f5f9' : '#fee2e2', cursor: c.votantes > 0 ? 'not-allowed' : 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                        {c.votantes > 0 ? <Lock size={14} color="#94a3b8" /> : <Trash2 size={15} color="#ef4444" />}
                      </button>
                    </div>
                    <div style={{ marginTop: 8 }}>
                      <LinhaCategoria c={c} porId={porId} compacta onGerenciar={() => setEditando(c.key)} />
                    </div>
                  </div>
                ))}
              </div>

              {/* Sugestões */}
              {PREMIOS_SUGERIDOS.filter(p => !especiais.some(c => c.title.trim().toLowerCase() === p.title.toLowerCase())).length > 0 && (
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: especiais.length ? 12 : 0 }}>
                  {PREMIOS_SUGERIDOS.filter(p => !especiais.some(c => c.title.trim().toLowerCase() === p.title.toLowerCase())).map(p => (
                    <button key={p.title} onClick={() => adicionarPremio(p.title, p.emoji)} style={chip}>
                      <Plus size={12} /> {p.emoji} {p.title}
                    </button>
                  ))}
                </div>
              )}

              {novoPremio ? (
                <div style={{ marginTop: 12, border: '1.5px dashed #cbd5e1', borderRadius: 14, padding: 12 }}>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 10 }}>
                    {EMOJIS_PREMIO.map(e => (
                      <button key={e} onClick={() => setNovoPremio({ ...novoPremio, emoji: e })}
                        style={{ width: 36, height: 36, fontSize: 18, borderRadius: 10, cursor: 'pointer', border: novoPremio.emoji === e ? '2px solid #0f172a' : '1.5px solid #e2e8f0', backgroundColor: novoPremio.emoji === e ? '#f1f5f9' : 'white' }}>
                        {e}
                      </button>
                    ))}
                  </div>
                  <input autoFocus value={novoPremio.title} maxLength={60} placeholder="Ex.: Pior Penteado, Paredão do Ano…"
                    onChange={e => setNovoPremio({ ...novoPremio, title: e.target.value })}
                    onKeyDown={e => { if (e.key === 'Enter' && novoPremio.title.trim()) adicionarPremio(novoPremio.title, novoPremio.emoji) }}
                    style={{ width: '100%', padding: '10px 12px', border: '1.5px solid #e2e8f0', borderRadius: 10, fontSize: 14, fontWeight: 600, outline: 'none', boxSizing: 'border-box' }} />
                  <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
                    <button onClick={() => setNovoPremio(null)} style={{ ...botaoSecundario, flex: 1 }}>Cancelar</button>
                    <button disabled={!novoPremio.title.trim()} onClick={() => adicionarPremio(novoPremio.title, novoPremio.emoji)}
                      style={{ ...botaoPrimario, flex: 2, opacity: novoPremio.title.trim() ? 1 : 0.5 }}>Adicionar e escolher jogadores</button>
                  </div>
                </div>
              ) : (
                <button onClick={() => setNovoPremio({ title: '', emoji: '🏆' })}
                  style={{ marginTop: 12, width: '100%', padding: 12, borderRadius: 14, border: '1.5px dashed #94a3b8', backgroundColor: 'transparent', color: '#334155', fontSize: 13, fontWeight: 800, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}>
                  <Plus size={15} /> Criar prêmio personalizado
                </button>
              )}
            </section>

            {award && fase === 'rascunho' && (
              <button onClick={descartar} disabled={carregando}
                style={{ background: 'none', border: 'none', color: '#ef4444', fontSize: 13, fontWeight: 700, cursor: 'pointer', padding: 8 }}>
                Descartar rascunho
              </button>
            )}
          </>
        )}
      </div>

      {/* Barra de ações */}
      {season && (
        <div style={{ position: 'fixed', left: 0, right: 0, bottom: 64, zIndex: 40, background: 'linear-gradient(180deg, rgba(248,250,252,0) 0%, #f8fafc 22%)', padding: '20px 16px 12px' }}>
          <div style={{ maxWidth: 640, margin: '0 auto' }}>
            {erro && <p style={{ ...msg, backgroundColor: '#fee2e2', color: '#b91c1c' }}>{erro}</p>}
            {aviso && !erro && <p style={{ ...msg, backgroundColor: '#dcfce7', color: '#166534' }}>{aviso}</p>}
            {fase === 'rascunho' ? (
              <div style={{ display: 'flex', gap: 8 }}>
                <button onClick={salvar} disabled={carregando} style={{ ...botaoSecundario, flex: 1 }}>
                  {salvando === 'salvar' ? <Loader2 size={16} className="animate-spin" /> : 'Salvar rascunho'}
                </button>
                <button onClick={liberar} disabled={carregando} style={{ ...botaoPrimario, flex: 1.4, background: 'linear-gradient(135deg, #f59e0b, #d97706)' }}>
                  {salvando === 'liberar' ? <Loader2 size={16} className="animate-spin" /> : '🚀 Liberar votação'}
                </button>
              </div>
            ) : (
              <div style={{ display: 'flex', gap: 8 }}>
                {fase === 'aberta' && (
                  <button onClick={encerrarAgora} disabled={carregando} style={{ ...botaoSecundario, flex: 1 }}>
                    {salvando === 'encerrar' ? <Loader2 size={16} className="animate-spin" /> : 'Encerrar agora'}
                  </button>
                )}
                <button onClick={salvar} disabled={carregando || !sujo} style={{ ...botaoPrimario, flex: 1.4, opacity: sujo ? 1 : 0.5 }}>
                  {salvando === 'salvar' ? <Loader2 size={16} className="animate-spin" /> : fase === 'encerrada' ? 'Salvar (reabre se a data for futura)' : 'Salvar alterações'}
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {catEditando && <SeletorJogadores
        key={catEditando.key}
        aberto
        titulo={catEditando ? `${catEditando.emoji} ${catEditando.title || 'Prêmio'}` : ''}
        subtitulo={catEditando?.kind === 'position' ? 'Quem concorre nesta posição' : 'Quem pode receber este prêmio'}
        membros={membrosSeletor}
        selecionados={catEditando?.candidatos ?? []}
        sugeridos={catEditando?.slot
          ? membros.filter(m => m.position_1 && SLOT_INFO[catEditando.slot!].fromPositions.includes(m.position_1)).map(m => m.user_id)
          : undefined}
        bloqueados={catEditando && catEditando.votantes > 0 ? catEditando.originais : []}
        onFechar={() => setEditando(null)}
        onConfirmar={ids => { atualizar(catEditando.key, { candidatos: ids }); setEditando(null) }}
      />}
    </div>
  )
}

function LinhaCategoria({ c, porId, onGerenciar, detalhe, compacta }: {
  c: CatDraft
  porId: Record<string, Membro>
  onGerenciar: () => void
  detalhe?: string
  compacta?: boolean
}) {
  const faltam = c.candidatos.length < c.winners_count + 1
  const mostrar = c.candidatos.slice(0, 5)
  return (
    <button onClick={onGerenciar}
      style={{ width: '100%', display: 'flex', alignItems: 'center', gap: 10, padding: compacta ? 0 : '10px 12px', borderRadius: 14, border: compacta ? 'none' : `1px solid ${faltam ? '#fecaca' : '#e2e8f0'}`, backgroundColor: compacta ? 'transparent' : faltam ? '#fff7f7' : 'white', cursor: 'pointer', textAlign: 'left' }}>
      {!compacta && <span style={{ fontSize: 20, width: 28, textAlign: 'center', flexShrink: 0 }}>{c.emoji}</span>}
      <div style={{ flex: 1, minWidth: 0 }}>
        {!compacta && <p style={{ fontSize: 14, fontWeight: 800, color: '#0f172a', margin: 0 }}>{c.title}</p>}
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: compacta ? 0 : 4 }}>
          {mostrar.length > 0 && (
            <div style={{ display: 'flex' }}>
              {mostrar.map((id, i) => (
                <div key={id} style={{ marginLeft: i ? -8 : 0 }}>
                  <Avatar membro={porId[id] ?? null} size={24} ring="white" fundo="#e2e8f0" texto="#475569" />
                </div>
              ))}
            </div>
          )}
          <span style={{ fontSize: 12, color: faltam ? '#dc2626' : '#64748b', fontWeight: 600 }}>
            {c.candidatos.length === 0 ? 'Nenhum jogador' : `${c.candidatos.length} jogador${c.candidatos.length !== 1 ? 'es' : ''}`}
            {faltam && ` · mínimo ${c.winners_count + 1}`}
          </span>
          {c.votantes > 0 && (
            <span style={{ fontSize: 10, fontWeight: 800, color: '#92400e', backgroundColor: '#fef3c7', borderRadius: 9999, padding: '2px 7px', display: 'inline-flex', alignItems: 'center', gap: 3 }}>
              <Lock size={9} /> {c.votantes} votaram
            </span>
          )}
        </div>
        {detalhe && <p style={{ fontSize: 11, color: '#94a3b8', margin: '4px 0 0' }}>{detalhe}</p>}
      </div>
      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 12, fontWeight: 800, color: '#16a34a', flexShrink: 0 }}>
        <Users size={13} /> Gerenciar
      </span>
    </button>
  )
}

const secao: React.CSSProperties = { backgroundColor: 'white', borderRadius: 18, padding: '1rem', boxShadow: '0 2px 8px rgba(0,0,0,0.05)', border: '1px solid #f1f5f9' }
const tituloSecao: React.CSSProperties = { fontSize: 12, fontWeight: 800, color: '#475569', textTransform: 'uppercase', letterSpacing: '0.06em', margin: '0 0 10px', display: 'flex', alignItems: 'center', gap: 6 }
const chip: React.CSSProperties = { display: 'inline-flex', alignItems: 'center', gap: 4, padding: '6px 10px', borderRadius: 9999, border: '1.5px solid #e2e8f0', backgroundColor: 'white', color: '#334155', fontSize: 12, fontWeight: 700, cursor: 'pointer' }
const botaoPrimario: React.CSSProperties = { padding: 14, borderRadius: 14, border: 'none', background: '#0f172a', color: 'white', fontSize: 14, fontWeight: 800, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: '0 6px 18px rgba(15,23,42,0.25)' }
const botaoSecundario: React.CSSProperties = { padding: 14, borderRadius: 14, border: '1.5px solid #e2e8f0', background: 'white', color: '#0f172a', fontSize: 14, fontWeight: 800, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }
const msg: React.CSSProperties = { fontSize: 12, fontWeight: 700, borderRadius: 10, padding: '8px 10px', margin: '0 0 8px' }
