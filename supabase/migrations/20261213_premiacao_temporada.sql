-- =====================================================================
-- MeuBaba — Premiação "Melhores da Temporada" (2026-12-13)
--
-- Votação anual independente do encerramento da temporada.
--  * season_awards     : 1 premiação por temporada (rascunho → aberta → encerrada pela data)
--  * award_categories  : posições do campo + categorias livres (Bola Murcha, Craque…)
--  * award_candidates  : quem concorre em cada categoria (admin gerencia)
--  * award_votes       : votos. SEM acesso direto por ninguém (nem admin):
--                        só via funções abaixo → anonimato garantido no banco.
--
-- Regras garantidas no servidor:
--  - só membros ativos votam; ninguém vota em si mesmo; 1 voto por categoria (definitivo)
--  - meio-campo: escolhe 2 nomes; os 2 mais votados vencem
--  - resultado só sai depois do encerramento e mostra apenas vencedores (sem contagem)
--  - empate: vence quem recebeu o primeiro voto
--  - admin configura a qualquer momento, mas não consegue apagar/alterar votos:
--    categoria ou candidato com votos não pode ser removido
--
-- Pode rodar mais de uma vez (idempotente).
-- =====================================================================

-- ---------- Tabelas ----------
create table if not exists public.season_awards (
  id          uuid primary key default gen_random_uuid(),
  group_id    uuid not null references public.groups(id)  on delete cascade,
  season_id   uuid not null references public.seasons(id) on delete cascade,
  title       text not null default 'Melhores da Temporada',
  status      text not null default 'draft' check (status in ('draft', 'open')),
  closes_at   timestamptz not null,
  opened_at   timestamptz,
  created_by  uuid references public.profiles(id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (season_id)
);
create index if not exists season_awards_group_idx on public.season_awards (group_id);

create table if not exists public.award_categories (
  id            uuid primary key default gen_random_uuid(),
  award_id      uuid not null references public.season_awards(id) on delete cascade,
  kind          text not null check (kind in ('position', 'custom')),
  slot          text check (slot in ('goleiro','zagueiro','lateral_direito','lateral_esquerdo','volante','meio_campo','atacante')),
  title         text not null check (char_length(title) between 1 and 60),
  emoji         text,
  winners_count smallint not null default 1 check (winners_count between 1 and 2),
  sort_order    int not null default 0,
  created_at    timestamptz not null default now(),
  constraint award_categories_slot_kind check ((kind = 'position') = (slot is not null)),
  unique (award_id, slot)
);
create index if not exists award_categories_award_idx on public.award_categories (award_id);

create table if not exists public.award_candidates (
  category_id uuid not null references public.award_categories(id) on delete cascade,
  user_id     uuid not null references public.profiles(id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (category_id, user_id)
);

create table if not exists public.award_votes (
  id           uuid primary key default gen_random_uuid(),
  category_id  uuid not null references public.award_categories(id) on delete cascade,
  voter_id     uuid not null references public.profiles(id) on delete cascade,
  candidate_id uuid not null references public.profiles(id) on delete cascade,
  created_at   timestamptz not null default now(),
  unique (category_id, voter_id, candidate_id)
);
create index if not exists award_votes_category_idx on public.award_votes (category_id);

-- ---------- Proteção dos votos (admin não altera votos) ----------
-- pg_trigger_depth() = 1  → exclusão feita diretamente pelo app.
-- Exclusões em cascata (ex.: excluir o grupo inteiro) continuam funcionando.
create or replace function public.award_guard_delete()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if pg_trigger_depth() > 1 then
    return old;
  end if;

  if tg_table_name = 'season_awards' then
    if exists (select 1 from award_votes v join award_categories c on c.id = v.category_id where c.award_id = old.id) then
      raise exception 'Esta premiação já recebeu votos e não pode ser excluída.';
    end if;
  elsif tg_table_name = 'award_categories' then
    if exists (select 1 from award_votes where category_id = old.id) then
      raise exception 'Esta categoria já recebeu votos e não pode ser removida.';
    end if;
  elsif tg_table_name = 'award_candidates' then
    if exists (select 1 from award_votes where category_id = old.category_id) then
      raise exception 'Esta categoria já recebeu votos: não é possível remover candidatos, apenas adicionar.';
    end if;
  end if;
  return old;
end $$;

drop trigger if exists award_guard_delete on public.season_awards;
create trigger award_guard_delete before delete on public.season_awards
  for each row execute function public.award_guard_delete();
drop trigger if exists award_guard_delete on public.award_categories;
create trigger award_guard_delete before delete on public.award_categories
  for each row execute function public.award_guard_delete();
drop trigger if exists award_guard_delete on public.award_candidates;
create trigger award_guard_delete before delete on public.award_candidates
  for each row execute function public.award_guard_delete();

-- Categoria com votos: não muda regra de contagem (kind/slot/winners_count)
create or replace function public.award_guard_category_update()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if (new.kind, new.slot, new.winners_count, new.award_id) is distinct from (old.kind, old.slot, old.winners_count, old.award_id)
     and exists (select 1 from award_votes where category_id = old.id) then
    raise exception 'Esta categoria já recebeu votos: só o nome e o ícone podem ser alterados.';
  end if;
  return new;
end $$;

drop trigger if exists award_guard_category_update on public.award_categories;
create trigger award_guard_category_update before update on public.award_categories
  for each row execute function public.award_guard_category_update();

-- Premiação aberta não volta para rascunho
create or replace function public.award_guard_award_update()
returns trigger language plpgsql as $$
begin
  if old.status = 'open' and new.status = 'draft' then
    raise exception 'Uma votação já liberada não pode voltar para rascunho.';
  end if;
  if new.group_id <> old.group_id or new.season_id <> old.season_id then
    raise exception 'Não é possível mover a premiação para outro grupo/temporada.';
  end if;
  if new.status = 'open' and old.status = 'draft' then
    new.opened_at := now();
  end if;
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists award_guard_award_update on public.season_awards;
create trigger award_guard_award_update before update on public.season_awards
  for each row execute function public.award_guard_award_update();

-- ---------- RLS ----------
alter table public.season_awards    enable row level security;
alter table public.award_categories enable row level security;
alter table public.award_candidates enable row level security;
alter table public.award_votes      enable row level security;  -- sem policies: ninguém lê/escreve direto

-- season_awards: membros veem a premiação liberada; admin vê também o rascunho e gerencia
drop policy if exists season_awards_select on public.season_awards;
create policy season_awards_select on public.season_awards for select
  using (public.is_group_member(group_id) and (status = 'open' or public.is_group_admin(group_id)));
drop policy if exists season_awards_insert on public.season_awards;
create policy season_awards_insert on public.season_awards for insert
  with check (public.is_group_admin(group_id));
drop policy if exists season_awards_update on public.season_awards;
create policy season_awards_update on public.season_awards for update
  using (public.is_group_admin(group_id)) with check (public.is_group_admin(group_id));
drop policy if exists season_awards_delete on public.season_awards;
create policy season_awards_delete on public.season_awards for delete
  using (public.is_group_admin(group_id));

-- award_categories
drop policy if exists award_categories_select on public.award_categories;
create policy award_categories_select on public.award_categories for select
  using (exists (select 1 from public.season_awards a where a.id = award_id));  -- herda a visibilidade da premiação
drop policy if exists award_categories_write on public.award_categories;
create policy award_categories_write on public.award_categories for all
  using (exists (select 1 from public.season_awards a where a.id = award_id and public.is_group_admin(a.group_id)))
  with check (exists (select 1 from public.season_awards a where a.id = award_id and public.is_group_admin(a.group_id)));

-- award_candidates
drop policy if exists award_candidates_select on public.award_candidates;
create policy award_candidates_select on public.award_candidates for select
  using (exists (select 1 from public.award_categories c where c.id = category_id));
drop policy if exists award_candidates_write on public.award_candidates;
create policy award_candidates_write on public.award_candidates for all
  using (exists (select 1 from public.award_categories c join public.season_awards a on a.id = c.award_id
                 where c.id = category_id and public.is_group_admin(a.group_id)))
  with check (exists (select 1 from public.award_categories c join public.season_awards a on a.id = c.award_id
                      where c.id = category_id and public.is_group_admin(a.group_id)));

-- ---------- Funções (única porta de acesso aos votos) ----------

-- Votar numa categoria (definitivo)
create or replace function public.cast_award_vote(p_category_id uuid, p_candidate_ids uuid[])
returns void language plpgsql security definer set search_path = public as $$
declare
  v_uid   uuid := auth.uid();
  v_cat   award_categories%rowtype;
  v_award season_awards%rowtype;
  v_ids   uuid[];
  v_n     int;
  v_pool  int;
begin
  if v_uid is null then raise exception 'Faça login para votar.'; end if;

  select * into v_cat from award_categories where id = p_category_id;
  if not found then raise exception 'Categoria não encontrada.'; end if;
  select * into v_award from season_awards where id = v_cat.award_id;

  if v_award.status <> 'open' then raise exception 'A votação ainda não foi liberada.'; end if;
  if now() >= v_award.closes_at then raise exception 'A votação já foi encerrada.'; end if;

  if not exists (select 1 from group_members where group_id = v_award.group_id and user_id = v_uid and is_active) then
    raise exception 'Apenas membros ativos do grupo podem votar.';
  end if;

  if exists (select 1 from award_votes where category_id = p_category_id and voter_id = v_uid) then
    raise exception 'Você já votou nesta categoria.';
  end if;

  select array_agg(distinct x) into v_ids from unnest(p_candidate_ids) as x where x is not null;
  v_n := coalesce(array_length(v_ids, 1), 0);

  if v_uid = any (v_ids) then raise exception 'Você não pode votar em si mesmo.'; end if;

  -- quantos candidatos votáveis existem (exclui o próprio eleitor)
  select count(*) into v_pool from award_candidates where category_id = p_category_id and user_id <> v_uid;
  if v_n = 0 then raise exception 'Escolha um jogador.'; end if;
  if v_n > v_cat.winners_count then raise exception 'Escolha no máximo % jogador(es).', v_cat.winners_count; end if;
  if v_n < least(v_cat.winners_count, v_pool) then
    raise exception 'Escolha % jogadores nesta categoria.', least(v_cat.winners_count, v_pool);
  end if;

  if exists (select 1 from unnest(v_ids) as x
             where not exists (select 1 from award_candidates where category_id = p_category_id and user_id = x)) then
    raise exception 'Jogador escolhido não concorre nesta categoria.';
  end if;

  insert into award_votes (category_id, voter_id, candidate_id)
  select p_category_id, v_uid, x from unnest(v_ids) as x;
end $$;

-- Meus próprios votos (para mostrar "você votou em…")
create or replace function public.my_award_votes(p_award_id uuid)
returns table (category_id uuid, candidate_id uuid)
language sql stable security definer set search_path = public as $$
  select v.category_id, v.candidate_id
  from award_votes v join award_categories c on c.id = v.category_id
  where c.award_id = p_award_id and v.voter_id = auth.uid();
$$;

-- Participação: quantas pessoas já votaram em cada categoria (sem identificar ninguém)
create or replace function public.award_participation(p_award_id uuid)
returns table (category_id uuid, voters int)
language sql stable security definer set search_path = public as $$
  select c.id, count(distinct v.voter_id)::int
  from award_categories c
  join season_awards a on a.id = c.award_id
  left join award_votes v on v.category_id = c.id
  where c.award_id = p_award_id and public.is_group_member(a.group_id)
  group by c.id;
$$;

-- Resultado: só depois do encerramento; só vencedores; empate → primeiro voto recebido
create or replace function public.award_results(p_award_id uuid)
returns table (category_id uuid, candidate_id uuid, place int)
language sql stable security definer set search_path = public as $$
  with a as (
    select * from season_awards
    where id = p_award_id and status = 'open' and closes_at <= now() and public.is_group_member(group_id)
  ),
  tally as (
    select v.category_id, v.candidate_id, count(*) as votos, min(v.created_at) as primeiro
    from award_votes v
    join award_categories c on c.id = v.category_id
    join a on a.id = c.award_id
    join award_candidates ac on ac.category_id = v.category_id and ac.user_id = v.candidate_id
    group by v.category_id, v.candidate_id
  ),
  ranked as (
    select t.category_id, t.candidate_id,
           row_number() over (partition by t.category_id order by t.votos desc, t.primeiro asc) as place
    from tally t
  )
  select r.category_id, r.candidate_id, r.place::int
  from ranked r join award_categories c on c.id = r.category_id
  where r.place <= c.winners_count;
$$;

revoke all on function public.cast_award_vote(uuid, uuid[]) from public, anon;
revoke all on function public.my_award_votes(uuid)          from public, anon;
revoke all on function public.award_participation(uuid)     from public, anon;
revoke all on function public.award_results(uuid)           from public, anon;
grant execute on function public.cast_award_vote(uuid, uuid[]) to authenticated;
grant execute on function public.my_award_votes(uuid)          to authenticated;
grant execute on function public.award_participation(uuid)     to authenticated;
grant execute on function public.award_results(uuid)           to authenticated;

revoke all on public.award_votes from anon, authenticated;
