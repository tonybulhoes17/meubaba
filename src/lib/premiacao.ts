// Premiação "Melhores da Temporada" — tipos, posições e acesso a dados.
// Os votos ficam em award_votes, que o app NUNCA lê direto: só pelas funções
// cast_award_vote / my_award_votes / award_participation / award_results.
import type { SupabaseClient } from '@supabase/supabase-js'

export type Slot = 'goleiro' | 'zagueiro' | 'lateral_direito' | 'lateral_esquerdo' | 'volante' | 'meio_campo' | 'atacante'

export interface SlotInfo {
  slot: Slot
  title: string
  short: string
  emoji: string
  winners: 1 | 2
  /** posições do perfil (position_1) que entram como candidatos por padrão */
  fromPositions: string[]
  /** coordenadas no campo (%), uma por vencedor */
  field: { top: number; left: number }[]
}

// Ordem de exibição = do gol ao ataque
export const SLOTS: SlotInfo[] = [
  { slot: 'goleiro',          title: 'Goleiro',          short: 'GOL', emoji: '🧤', winners: 1, fromPositions: ['goleiro'],  field: [{ top: 86, left: 50 }] },
  { slot: 'zagueiro',         title: 'Zagueiro',         short: 'ZAG', emoji: '🛡️', winners: 1, fromPositions: ['zagueiro'], field: [{ top: 67, left: 50 }] },
  { slot: 'lateral_direito',  title: 'Lateral Direito',  short: 'LD',  emoji: '➡️', winners: 1, fromPositions: ['lateral'],  field: [{ top: 60, left: 84 }] },
  { slot: 'lateral_esquerdo', title: 'Lateral Esquerdo', short: 'LE',  emoji: '⬅️', winners: 1, fromPositions: ['lateral'],  field: [{ top: 60, left: 16 }] },
  { slot: 'volante',          title: 'Volante',          short: 'VOL', emoji: '⚙️', winners: 1, fromPositions: ['volante'],  field: [{ top: 48, left: 50 }] },
  { slot: 'meio_campo',       title: 'Meio-campo',       short: 'MEI', emoji: '🎯', winners: 2, fromPositions: ['meia'],     field: [{ top: 30, left: 27 }, { top: 30, left: 73 }] },
  { slot: 'atacante',         title: 'Atacante',         short: 'ATA', emoji: '⚡', winners: 1, fromPositions: ['atacante'], field: [{ top: 12, left: 50 }] },
]
export const SLOT_INFO = Object.fromEntries(SLOTS.map(s => [s.slot, s])) as Record<Slot, SlotInfo>

export const PREMIOS_SUGERIDOS = [
  { title: 'Craque da Temporada', emoji: '👑' },
  { title: 'Bola Murcha',         emoji: '🎈' },
  { title: 'Revelação',           emoji: '🌱' },
  { title: 'Mais Raçudo',         emoji: '💪' },
  { title: 'Fair Play',           emoji: '🤝' },
  { title: 'Resenha do Ano',      emoji: '🍻' },
]
export const EMOJIS_PREMIO = ['🏆', '👑', '⭐', '🎈', '🌱', '💪', '🤝', '🍻', '🔥', '🧱', '🎯', '😂', '🐐', '🥇', '💎', '🚀']

export interface Membro {
  user_id: string
  full_name: string
  photo_url: string | null
  position_1: string | null
}

export interface Award {
  id: string
  group_id: string
  season_id: string
  title: string
  status: 'draft' | 'open'
  closes_at: string
  opened_at: string | null
  /** null = resultado visível só para admins */
  results_released_at: string | null
  created_at: string
}

export interface Categoria {
  id: string
  award_id: string
  kind: 'position' | 'custom'
  slot: Slot | null
  title: string
  emoji: string | null
  winners_count: number
  sort_order: number
  candidatos: string[] // user_ids
}

export type FaseAward = 'rascunho' | 'aberta' | 'encerrada'

export function faseDaPremiacao(a: Pick<Award, 'status' | 'closes_at'>, agora = new Date()): FaseAward {
  if (a.status === 'draft') return 'rascunho'
  return new Date(a.closes_at) > agora ? 'aberta' : 'encerrada'
}

export function iniciais(nome: string) {
  return nome.split(' ').filter(Boolean).map(n => n[0]).slice(0, 2).join('').toUpperCase()
}

export function primeiroNome(nome: string) {
  return nome.split(' ')[0] ?? nome
}

/** Nome curto e reconhecível: "João S." */
export function nomeCurto(nome: string) {
  const p = nome.split(' ').filter(Boolean)
  if (p.length <= 1) return p[0] ?? nome
  return `${p[0]} ${p[p.length - 1][0]}.`
}

export function tempoRestante(closesAt: string, agora = new Date()) {
  const diff = new Date(closesAt).getTime() - agora.getTime()
  if (diff <= 0) return 'Encerrada'
  const min = Math.floor(diff / 60000)
  const h = Math.floor(min / 60)
  const d = Math.floor(h / 24)
  if (d >= 1) return `${d}d ${h % 24}h restantes`
  if (h >= 1) return `${h}h ${min % 60}min restantes`
  return `${Math.max(1, min)}min restantes`
}

export function formatarDataHora(iso: string) {
  return new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
}

export async function buscarMembros(supabase: SupabaseClient, groupId: string): Promise<Membro[]> {
  const { data } = await supabase
    .from('group_members')
    .select('user_id, profile:profiles(full_name, photo_url, position_1)')
    .eq('group_id', groupId).eq('is_active', true)
  return (data ?? [])
    .map((m: any) => ({
      user_id: m.user_id,
      full_name: m.profile?.full_name ?? 'Jogador',
      photo_url: m.profile?.photo_url ?? null,
      position_1: m.profile?.position_1 ?? null,
    }))
    .sort((a, b) => a.full_name.localeCompare(b.full_name, 'pt-BR'))
}

/** Perfis de candidatos que podem não ser mais membros ativos (ex.: saíram do grupo) */
export async function buscarPerfis(supabase: SupabaseClient, ids: string[]): Promise<Record<string, Membro>> {
  if (ids.length === 0) return {}
  const { data } = await supabase.from('profiles').select('id, full_name, photo_url, position_1').in('id', ids)
  return Object.fromEntries((data ?? []).map((p: any) => [p.id, {
    user_id: p.id, full_name: p.full_name ?? 'Jogador', photo_url: p.photo_url ?? null, position_1: p.position_1 ?? null,
  }]))
}

/** Premiação mais recente visível ao usuário (membros não enxergam rascunho — RLS) */
export async function buscarPremiacao(supabase: SupabaseClient, groupId: string, seasonId?: string) {
  let q = supabase.from('season_awards').select('*').eq('group_id', groupId)
  if (seasonId) q = q.eq('season_id', seasonId)
  const { data: award, error } = await q.order('created_at', { ascending: false }).limit(1).maybeSingle()
  if (error || !award) return { award: null as Award | null, categorias: [] as Categoria[], error }

  const { data: cats } = await supabase
    .from('award_categories')
    .select('*, award_candidates(user_id)')
    .eq('award_id', award.id)
    .order('sort_order', { ascending: true })

  const categorias: Categoria[] = (cats ?? []).map((c: any) => ({
    id: c.id, award_id: c.award_id, kind: c.kind, slot: c.slot, title: c.title, emoji: c.emoji,
    winners_count: c.winners_count, sort_order: c.sort_order,
    candidatos: (c.award_candidates ?? []).map((x: any) => x.user_id),
  }))
  return { award: award as Award, categorias, error: null }
}

export async function buscarParticipacao(supabase: SupabaseClient, awardId: string) {
  const { data } = await supabase.rpc('award_participation', { p_award_id: awardId })
  return Object.fromEntries((data ?? []).map((r: any) => [r.category_id, r.voters as number])) as Record<string, number>
}

export async function buscarMeusVotos(supabase: SupabaseClient, awardId: string) {
  const { data } = await supabase.rpc('my_award_votes', { p_award_id: awardId })
  const m: Record<string, string[]> = {}
  for (const r of (data ?? []) as any[]) (m[r.category_id] ??= []).push(r.candidate_id)
  return m
}

/** Vencedores por categoria, já em ordem de colocação */
export async function buscarResultado(supabase: SupabaseClient, awardId: string) {
  const { data } = await supabase.rpc('award_results', { p_award_id: awardId })
  const m: Record<string, string[]> = {}
  for (const r of ((data ?? []) as any[]).sort((a, b) => a.place - b.place)) (m[r.category_id] ??= []).push(r.candidate_id)
  return m
}

/** Mensagem amigável a partir de um erro do Supabase / das funções */
export function mensagemErro(e: any, padrao = 'Algo deu errado. Tente novamente.') {
  const msg: string = e?.message ?? ''
  if (!msg) return padrao
  if (msg.includes('Failed to fetch')) return 'Sem conexão. Verifique sua internet.'
  return msg
}
