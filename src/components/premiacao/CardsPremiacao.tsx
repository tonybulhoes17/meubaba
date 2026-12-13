'use client'

// Cards visuais da premiação. Todos têm largura máx. de 360px e proporção fixa,
// para que a imagem exportada (1080px de largura) saia sempre igual.
import { forwardRef } from 'react'
import { SLOTS, type Membro, type Slot, iniciais, nomeCurto, primeiroNome } from '@/lib/premiacao'

const OURO = '#fbbf24'
const OURO_ESCURO = '#b45309'

export function Avatar({ membro, size = 40, ring = 'white', fundo = '#15803d', texto = 'white' }: {
  membro: Pick<Membro, 'full_name' | 'photo_url'> | null
  size?: number
  ring?: string
  fundo?: string
  texto?: string
}) {
  return (
    <div style={{
      width: size, height: size, borderRadius: 9999, overflow: 'hidden', flexShrink: 0,
      border: `${Math.max(2, Math.round(size / 22))}px solid ${ring}`, backgroundColor: fundo,
      display: 'flex', alignItems: 'center', justifyContent: 'center',
    }}>
      {membro?.photo_url
        ? <img src={membro.photo_url} alt="" crossOrigin="anonymous" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
        : <span style={{ fontSize: Math.round(size * 0.34), fontWeight: 800, color: texto }}>{membro ? iniciais(membro.full_name) : '?'}</span>}
    </div>
  )
}

function LinhasCampo() {
  const l = 'rgba(255,255,255,0.28)'
  return (
    <svg style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }} viewBox="0 0 100 140" preserveAspectRatio="none">
      {Array.from({ length: 10 }).map((_, i) => (
        <rect key={i} x="3" y={3 + i * 13.4} width="94" height="6.7" fill="rgba(255,255,255,0.035)" />
      ))}
      <rect x="3" y="3" width="94" height="134" fill="none" stroke={l} strokeWidth="0.6" />
      <line x1="3" y1="70" x2="97" y2="70" stroke={l} strokeWidth="0.6" />
      <circle cx="50" cy="70" r="10" fill="none" stroke={l} strokeWidth="0.6" />
      <circle cx="50" cy="70" r="0.9" fill={l} />
      <rect x="24" y="3" width="52" height="18" fill="none" stroke={l} strokeWidth="0.5" />
      <rect x="37" y="3" width="26" height="7" fill="none" stroke={l} strokeWidth="0.5" />
      <rect x="24" y="119" width="52" height="18" fill="none" stroke={l} strokeWidth="0.5" />
      <rect x="37" y="130" width="26" height="7" fill="none" stroke={l} strokeWidth="0.5" />
    </svg>
  )
}

function Marca() {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 5, backgroundColor: 'rgba(255,255,255,0.1)', borderRadius: 9999, padding: '4px 10px' }}>
      <span style={{ fontSize: 11 }}>⚽</span>
      <span style={{ color: 'white', fontSize: 10, fontWeight: 800, letterSpacing: '0.02em' }}>MeuBaba</span>
    </div>
  )
}

/** Campo com a seleção da temporada (formato story 9:16) */
export const CampoMelhores = forwardRef<HTMLDivElement, {
  grupo: string
  temporada: string
  vencedores: Partial<Record<Slot, Membro[]>>
  onSelecionar?: (slot: Slot, membro: Membro) => void
}>(function CampoMelhores({ grupo, temporada, vencedores, onSelecionar }, ref) {
  return (
    <div ref={ref} style={{
      width: '100%', maxWidth: 360, aspectRatio: '9 / 16', margin: '0 auto', position: 'relative', overflow: 'hidden',
      borderRadius: 20, display: 'flex', flexDirection: 'column',
      background: 'linear-gradient(180deg, #020617 0%, #052e16 22%, #14532d 70%, #166534 100%)',
      boxShadow: '0 12px 40px rgba(2,6,23,0.45)', fontFamily: 'Inter, system-ui, sans-serif',
    }}>
      {/* Cabeçalho */}
      <div style={{ padding: '18px 18px 8px', textAlign: 'center' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
          <span style={{ color: 'rgba(255,255,255,0.5)', fontSize: 9, fontWeight: 700, letterSpacing: '0.14em', textTransform: 'uppercase' }}>{temporada}</span>
          <Marca />
        </div>
        <p style={{ color: OURO, fontSize: 10, fontWeight: 800, letterSpacing: '0.28em', margin: 0 }}>★ MELHORES DA TEMPORADA ★</p>
        <p style={{ color: 'white', fontSize: 20, fontWeight: 900, margin: '4px 0 0', lineHeight: 1.1, textTransform: 'uppercase', letterSpacing: '0.01em' }}>{grupo}</p>
      </div>

      {/* Campo */}
      <div style={{ position: 'relative', flex: 1, margin: '6px 14px 14px', borderRadius: 14, overflow: 'hidden', backgroundColor: 'rgba(22,101,52,0.55)', border: '1px solid rgba(255,255,255,0.08)' }}>
        <LinhasCampo />
        {SLOTS.map(s => s.field.map((pos, i) => {
          const m = vencedores[s.slot]?.[i] ?? null
          return (
            <div key={`${s.slot}-${i}`}
              onClick={m && onSelecionar ? () => onSelecionar(s.slot, m) : undefined}
              style={{
                // centralizado por margens fixas (84×80), não por transform: o html2canvas desalinha texto dentro de transform
                position: 'absolute', left: `${pos.left}%`, top: `${pos.top}%`, marginLeft: -42, marginTop: -40, height: 80,
                display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 3, width: 84,
                cursor: m && onSelecionar ? 'pointer' : 'default',
              }}>
              {m ? (
                <Avatar membro={m} size={46} ring={OURO} />
              ) : (
                <div style={{ width: 46, height: 46, borderRadius: 9999, border: '2px dashed rgba(255,255,255,0.35)', display: 'flex', alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.15)' }}>
                  <span style={{ color: 'rgba(255,255,255,0.5)', fontSize: 9, fontWeight: 800 }}>{s.short}</span>
                </div>
              )}
              {/* sem overflow:hidden aqui: o html2canvas desloca o texto alguns px e cortaria o nome na imagem */}
              <div style={{ backgroundColor: 'rgba(2,6,23,0.78)', borderRadius: 6, padding: '0 7px', height: 18, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <span style={{ color: 'white', fontSize: 10, fontWeight: 800, lineHeight: '18px', whiteSpace: 'nowrap' }}>
                  {m ? nomeCurto(m.full_name) : '—'}
                </span>
              </div>
              <span style={{ color: OURO, fontSize: 7.5, fontWeight: 800, letterSpacing: '0.12em', lineHeight: '10px' }}>{s.short}</span>
            </div>
          )
        }))}
      </div>
    </div>
  )
})

/** Card individual (vencedor de posição ou de prêmio especial) — formato 4:5 */
export const CardVencedor = forwardRef<HTMLDivElement, {
  membro: Membro
  titulo: string
  emoji: string
  grupo: string
  temporada: string
  variante?: 'selecao' | 'especial'
}>(function CardVencedor({ membro, titulo, emoji, grupo, temporada, variante = 'selecao' }, ref) {
  const fundo = variante === 'selecao'
    ? 'linear-gradient(160deg, #020617 0%, #052e16 55%, #166534 100%)'
    : 'linear-gradient(160deg, #0f0a1e 0%, #2e1065 55%, #6d28d9 100%)'
  return (
    <div ref={ref} style={{
      width: '100%', maxWidth: 360, aspectRatio: '4 / 5', margin: '0 auto', position: 'relative', overflow: 'hidden',
      borderRadius: 20, background: fundo, fontFamily: 'Inter, system-ui, sans-serif',
      boxShadow: '0 12px 40px rgba(2,6,23,0.45)', display: 'flex', flexDirection: 'column', alignItems: 'center',
    }}>
      {/* brilho */}
      <div style={{ position: 'absolute', top: '-30%', left: '-20%', width: '140%', height: '70%', background: 'radial-gradient(ellipse at center, rgba(251,191,36,0.22) 0%, rgba(251,191,36,0) 65%)' }} />

      <div style={{ width: '100%', display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '16px 18px 0', position: 'relative' }}>
        <span style={{ color: 'rgba(255,255,255,0.55)', fontSize: 9, fontWeight: 700, letterSpacing: '0.14em', textTransform: 'uppercase', maxWidth: '60%', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{grupo}</span>
        <Marca />
      </div>

      <div style={{ position: 'relative', marginTop: 22 }}>
        <div style={{ padding: 5, borderRadius: 9999, background: `linear-gradient(135deg, ${OURO}, ${OURO_ESCURO})`, boxShadow: '0 10px 30px rgba(0,0,0,0.45)' }}>
          <Avatar membro={membro} size={170} ring="#020617" fundo={variante === 'selecao' ? '#14532d' : '#3b0764'} />
        </div>
        <div style={{ position: 'absolute', bottom: -6, right: 4, width: 46, height: 46, borderRadius: 9999, backgroundColor: '#020617', border: `2px solid ${OURO}`, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 22 }}>
          {emoji}
        </div>
      </div>

      <p style={{ color: OURO, fontSize: 10, fontWeight: 800, letterSpacing: '0.26em', margin: '22px 0 0', textTransform: 'uppercase', position: 'relative' }}>
        {variante === 'selecao' ? `Melhor ${titulo}` : titulo}
      </p>
      <p style={{ color: 'white', fontSize: 26, fontWeight: 900, margin: '4px 18px 0', textAlign: 'center', lineHeight: 1.1, position: 'relative' }}>
        {membro.full_name}
      </p>
      <div style={{ flex: 1 }} />
      <p style={{ color: 'rgba(255,255,255,0.5)', fontSize: 10, fontWeight: 600, margin: '0 0 16px', position: 'relative' }}>
        Melhores da Temporada · {temporada}
      </p>
    </div>
  )
})

/** Linha compacta de resultado (lista de vencedores) */
export function LinhaVencedor({ emoji, titulo, membros, onClick }: { emoji: string; titulo: string; membros: Membro[]; onClick?: () => void }) {
  return (
    <button onClick={onClick} disabled={!onClick || membros.length === 0}
      style={{ width: '100%', display: 'flex', alignItems: 'center', gap: 12, padding: '12px 14px', background: 'white', border: 'none', borderBottom: '1px solid #f1f5f9', cursor: onClick && membros.length ? 'pointer' : 'default', textAlign: 'left' }}>
      <span style={{ width: 28, fontSize: 18, textAlign: 'center', flexShrink: 0 }}>{emoji}</span>
      <div style={{ flex: 1, minWidth: 0 }}>
        <p style={{ fontSize: 10, fontWeight: 800, color: '#94a3b8', textTransform: 'uppercase', letterSpacing: '0.06em', margin: 0 }}>{titulo}</p>
        <p style={{ fontSize: 14, fontWeight: 800, color: membros.length ? '#0f172a' : '#cbd5e1', margin: '2px 0 0', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
          {membros.length ? membros.map(m => m.full_name).join(' · ') : 'Sem votos'}
        </p>
      </div>
      <div style={{ display: 'flex' }}>
        {membros.map((m, i) => (
          <div key={m.user_id} style={{ marginLeft: i ? -10 : 0 }}>
            <Avatar membro={m} size={36} ring="white" fundo="#dcfce7" texto="#166534" />
          </div>
        ))}
      </div>
      {onClick && membros.length > 0 && <span style={{ color: '#cbd5e1', fontSize: 20, flexShrink: 0 }}>›</span>}
    </button>
  )
}

/** Exporta um elemento como PNG 1080px e abre o compartilhar do celular (ou baixa) */
export async function compartilharCard(el: HTMLElement, nomeArquivo: string) {
  const html2canvas = (await import('html2canvas')).default
  const largura = el.getBoundingClientRect().width || 360
  const canvas = await html2canvas(el, { scale: 1080 / largura, useCORS: true, backgroundColor: null, logging: false })
  const blob: Blob | null = await new Promise(r => canvas.toBlob(r, 'image/png'))
  if (!blob) throw new Error('Não foi possível gerar a imagem.')
  const arquivo = new File([blob], nomeArquivo, { type: 'image/png' })
  if (typeof navigator !== 'undefined' && navigator.canShare?.({ files: [arquivo] })) {
    try {
      await navigator.share({ files: [arquivo] })
      return
    } catch (e: any) {
      if (e?.name === 'AbortError') return
    }
  }
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = nomeArquivo
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}

export { primeiroNome }
