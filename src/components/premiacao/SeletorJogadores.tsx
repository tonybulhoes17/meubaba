'use client'

import { useMemo, useState } from 'react'
import { Check, Lock, Search, X } from 'lucide-react'
import type { Membro } from '@/lib/premiacao'
import { Avatar } from './CardsPremiacao'

const POS_LABEL: Record<string, string> = {
  goleiro: 'Goleiro', zagueiro: 'Zagueiro', lateral: 'Lateral', volante: 'Volante', meia: 'Meia', atacante: 'Atacante',
}

/** Folha inferior para escolher quem concorre numa categoria */
export default function SeletorJogadores({ aberto, titulo, subtitulo, membros, selecionados, sugeridos, bloqueados = [], onConfirmar, onFechar }: {
  aberto: boolean
  titulo: string
  subtitulo?: string
  membros: Membro[]
  selecionados: string[]
  /** ids sugeridos pela posição (ativa a aba "Da posição") */
  sugeridos?: string[]
  /** ids que não podem ser desmarcados (categoria já recebeu votos) */
  bloqueados?: string[]
  onConfirmar: (ids: string[]) => void
  onFechar: () => void
}) {
  // O componente é montado a cada abertura (key no pai), então o estado já nasce certo
  const [sel, setSel] = useState<Set<string>>(() => new Set(selecionados))
  const [busca, setBusca] = useState('')
  const [aba, setAba] = useState<'todos' | 'posicao'>('todos')

  const travados = useMemo(() => new Set(bloqueados), [bloqueados])
  const sugeridosSet = useMemo(() => new Set(sugeridos ?? []), [sugeridos])

  const lista = useMemo(() => {
    const termo = busca.trim().toLowerCase()
    return membros.filter(m =>
      (aba === 'todos' || sugeridosSet.has(m.user_id)) &&
      (termo === '' || m.full_name.toLowerCase().includes(termo))
    )
  }, [membros, busca, aba, sugeridosSet])

  if (!aberto) return null

  const todosVisiveisMarcados = lista.length > 0 && lista.every(m => sel.has(m.user_id))

  function alternar(id: string) {
    if (travados.has(id)) return
    setSel(prev => {
      const n = new Set(prev)
      if (n.has(id)) n.delete(id); else n.add(id)
      return n
    })
  }

  function alternarTodos() {
    setSel(prev => {
      const n = new Set(prev)
      if (todosVisiveisMarcados) lista.forEach(m => { if (!travados.has(m.user_id)) n.delete(m.user_id) })
      else lista.forEach(m => n.add(m.user_id))
      return n
    })
  }

  return (
    <div onClick={onFechar} style={{ position: 'fixed', inset: 0, zIndex: 100, backgroundColor: 'rgba(2,6,23,0.55)', display: 'flex', alignItems: 'flex-end', justifyContent: 'center' }}>
      <div onClick={e => e.stopPropagation()}
        style={{ width: '100%', maxWidth: 560, maxHeight: '88vh', backgroundColor: 'white', borderRadius: '20px 20px 0 0', display: 'flex', flexDirection: 'column', boxShadow: '0 -10px 40px rgba(0,0,0,0.25)' }}>

        {/* Cabeçalho */}
        <div style={{ padding: '10px 16px 12px', borderBottom: '1px solid #f1f5f9' }}>
          <div style={{ width: 40, height: 4, borderRadius: 9999, backgroundColor: '#e2e8f0', margin: '0 auto 12px' }} />
          <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 }}>
            <div style={{ minWidth: 0 }}>
              <p style={{ fontSize: 16, fontWeight: 800, color: '#0f172a', margin: 0 }}>{titulo}</p>
              <p style={{ fontSize: 12, color: '#64748b', margin: '2px 0 0' }}>{subtitulo ?? 'Escolha quem concorre nesta categoria'}</p>
            </div>
            <button onClick={onFechar} aria-label="Fechar" style={{ background: '#f1f5f9', border: 'none', borderRadius: 9999, width: 32, height: 32, display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', flexShrink: 0 }}>
              <X size={16} color="#475569" />
            </button>
          </div>

          {sugeridos && (
            <div style={{ display: 'flex', gap: 6, marginTop: 12, backgroundColor: '#f1f5f9', borderRadius: 12, padding: 4 }}>
              {([['todos', `Todos (${membros.length})`], ['posicao', `Da posição (${sugeridosSet.size})`]] as const).map(([k, label]) => (
                <button key={k} onClick={() => setAba(k)}
                  style={{ flex: 1, padding: '7px 0', borderRadius: 9, border: 'none', cursor: 'pointer', fontSize: 12, fontWeight: 700, backgroundColor: aba === k ? 'white' : 'transparent', color: aba === k ? '#0f172a' : '#64748b', boxShadow: aba === k ? '0 1px 3px rgba(0,0,0,0.08)' : 'none' }}>
                  {label}
                </button>
              ))}
            </div>
          )}

          <div style={{ position: 'relative', marginTop: 10 }}>
            <Search size={15} color="#94a3b8" style={{ position: 'absolute', left: 12, top: '50%', transform: 'translateY(-50%)' }} />
            <input value={busca} onChange={e => setBusca(e.target.value)} placeholder="Buscar jogador..."
              style={{ width: '100%', padding: '10px 34px 10px 34px', border: '1.5px solid #e2e8f0', borderRadius: 12, fontSize: 14, outline: 'none', boxSizing: 'border-box', backgroundColor: '#f8fafc' }} />
            {busca && (
              <button onClick={() => setBusca('')} aria-label="Limpar busca" style={{ position: 'absolute', right: 8, top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', cursor: 'pointer', padding: 4 }}>
                <X size={14} color="#94a3b8" />
              </button>
            )}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 10 }}>
            <span style={{ fontSize: 12, color: '#475569', fontWeight: 700 }}>{sel.size} selecionado{sel.size !== 1 ? 's' : ''}</span>
            <button onClick={alternarTodos} disabled={lista.length === 0}
              style={{ background: 'none', border: 'none', color: '#16a34a', fontSize: 12, fontWeight: 800, cursor: 'pointer', padding: 0 }}>
              {todosVisiveisMarcados ? 'Desmarcar todos' : busca || aba === 'posicao' ? 'Marcar todos da lista' : 'Marcar todos'}
            </button>
          </div>
          {travados.size > 0 && (
            <p style={{ fontSize: 11, color: '#92400e', backgroundColor: '#fffbeb', borderRadius: 8, padding: '6px 8px', margin: '8px 0 0', display: 'flex', gap: 6, alignItems: 'center' }}>
              <Lock size={12} /> Esta categoria já recebeu votos: dá para adicionar, mas não remover.
            </p>
          )}
        </div>

        {/* Lista */}
        <div style={{ overflowY: 'auto', flex: 1, padding: '4px 0' }}>
          {lista.length === 0 && (
            <p style={{ textAlign: 'center', color: '#94a3b8', fontSize: 13, padding: '28px 16px' }}>Nenhum jogador encontrado.</p>
          )}
          {lista.map(m => {
            const marcado = sel.has(m.user_id)
            const travado = travados.has(m.user_id)
            return (
              <button key={m.user_id} onClick={() => alternar(m.user_id)}
                style={{ width: '100%', display: 'flex', alignItems: 'center', gap: 12, padding: '9px 16px', background: marcado ? '#f0fdf4' : 'white', border: 'none', cursor: travado ? 'default' : 'pointer', textAlign: 'left' }}>
                <Avatar membro={m} size={38} ring={marcado ? '#16a34a' : '#e2e8f0'} fundo="#f1f5f9" texto="#64748b" />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <p style={{ fontSize: 14, fontWeight: 700, color: '#0f172a', margin: 0, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{m.full_name}</p>
                  <p style={{ fontSize: 11, color: '#94a3b8', margin: 0 }}>
                    {m.position_1 ? POS_LABEL[m.position_1] ?? m.position_1 : 'Sem posição'}
                    {sugeridosSet.has(m.user_id) && aba === 'todos' && <span style={{ color: '#16a34a', fontWeight: 700 }}> · da posição</span>}
                  </p>
                </div>
                <div style={{ width: 24, height: 24, borderRadius: 8, flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', backgroundColor: marcado ? '#16a34a' : 'white', border: marcado ? 'none' : '2px solid #cbd5e1' }}>
                  {travado ? <Lock size={12} color="white" /> : marcado && <Check size={15} color="white" strokeWidth={3} />}
                </div>
              </button>
            )
          })}
        </div>

        {/* Rodapé */}
        <div style={{ padding: '12px 16px calc(12px + env(safe-area-inset-bottom))', borderTop: '1px solid #f1f5f9' }}>
          <button onClick={() => onConfirmar(Array.from(sel))}
            style={{ width: '100%', padding: 14, borderRadius: 14, border: 'none', backgroundColor: '#0f172a', color: 'white', fontSize: 15, fontWeight: 800, cursor: 'pointer' }}>
            Concluir · {sel.size} jogador{sel.size !== 1 ? 'es' : ''}
          </button>
        </div>
      </div>
    </div>
  )
}
