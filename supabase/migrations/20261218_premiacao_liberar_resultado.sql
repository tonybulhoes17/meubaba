-- =====================================================================
-- MeuBaba — Premiação: resultado só para admins até ser liberado (2026-12-18)
--
--  * season_awards.results_released_at : quando o admin liberou o resultado (null = só admins veem)
--  * award_results : membros comuns só recebem o resultado depois da liberação
--  * só dá para liberar depois que a votação encerrou; se o admin reabrir
--    (data de fim no futuro), a liberação é desfeita automaticamente
--
-- Pode rodar mais de uma vez.
-- =====================================================================

alter table public.season_awards add column if not exists results_released_at timestamptz;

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

  -- liberação do resultado
  if new.results_released_at is not null and old.results_released_at is null then
    if new.status <> 'open' or new.closes_at > now() then
      raise exception 'O resultado só pode ser liberado depois que a votação encerrar.';
    end if;
    new.results_released_at := now();
  end if;
  -- votação reaberta → resultado volta a ficar oculto
  if new.closes_at > now() then
    new.results_released_at := null;
  end if;

  new.updated_at := now();
  return new;
end $$;

-- Resultado: admins veem assim que encerra; membros só depois da liberação
create or replace function public.award_results(p_award_id uuid)
returns table (category_id uuid, candidate_id uuid, place int)
language sql stable security definer set search_path = public as $$
  with a as (
    select * from season_awards
    where id = p_award_id and status = 'open' and closes_at <= now()
      and public.is_group_member(group_id)
      and (results_released_at is not null or public.is_group_admin(group_id))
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

revoke all on function public.award_results(uuid) from public, anon;
grant execute on function public.award_results(uuid) to authenticated;
