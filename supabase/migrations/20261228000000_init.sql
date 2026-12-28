-- =============================================================================
-- Apontamento de Atendimentos — CadÚnico / CRAS (Carnaubal-CE)
-- Migration inicial: esquema, funções, triggers, RLS, grants e RPC de relatório.
-- Contrato: /ARQUITETURA.md (seção 4). Rode de uma vez no SQL Editor do Supabase.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 0. Data "hoje" no fuso do Ceará (o banco do Supabase roda em UTC; sem isso,
--    atendimentos registrados após 21h seriam gravados no dia seguinte).
-- -----------------------------------------------------------------------------
create or replace function public.hoje()
returns date
language sql
stable
set search_path = ''
as $$
  select (now() at time zone 'America/Fortaleza')::date;
$$;

-- -----------------------------------------------------------------------------
-- 1. Tabelas
-- -----------------------------------------------------------------------------
create table public.cras (
  id         uuid primary key default gen_random_uuid(),
  nome       text not null unique check (char_length(trim(nome)) between 1 and 120),
  ativo      boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.perfis (
  id         uuid primary key references auth.users(id) on delete cascade,
  nome       text not null check (char_length(trim(nome)) between 1 and 120),
  email      text,
  cras_id    uuid references public.cras(id),
  papel      text not null default 'funcionario'
             check (papel in ('funcionario', 'coordenador', 'admin')),
  ativo      boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.tipos_atendimento (
  id        bigint generated always as identity primary key,
  grupo     text not null check (char_length(trim(grupo)) between 1 and 120),
  descricao text not null unique check (char_length(trim(descricao)) between 1 and 300),
  ordem     int not null default 0,
  ativo     boolean not null default true
);

create table public.atendimentos (
  id               uuid primary key default gen_random_uuid(),
  data             date not null default public.hoje(),
  funcionario_id   uuid not null default auth.uid() references public.perfis(id),
  cras_id          uuid not null references public.cras(id),
  nis              text check (nis is null or nis ~ '^[0-9]{11}$'),
  codigo_familiar  text check (codigo_familiar is null or codigo_familiar ~ '^[0-9]{1,11}$'),
  nome_rf          text not null check (char_length(nome_rf) between 1 and 200),
  endereco         text check (endereco is null or char_length(endereco) <= 300),
  referencia       text check (referencia is null or char_length(referencia) <= 300),
  contato          text check (contato is null or char_length(contato) <= 100),
  observacoes      text check (observacoes is null or char_length(observacoes) <= 4000),
  acoes_realizadas text check (acoes_realizadas is null or char_length(acoes_realizadas) <= 4000),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

create table public.atendimento_tipos (
  atendimento_id uuid not null references public.atendimentos(id) on delete cascade,
  tipo_id        bigint not null references public.tipos_atendimento(id),
  primary key (atendimento_id, tipo_id)
);

-- -----------------------------------------------------------------------------
-- 2. Índices
-- -----------------------------------------------------------------------------
create index atendimentos_data_idx             on public.atendimentos (data);
create index atendimentos_cras_data_idx        on public.atendimentos (cras_id, data);
create index atendimentos_funcionario_data_idx on public.atendimentos (funcionario_id, data);
create index atendimento_tipos_tipo_idx        on public.atendimento_tipos (tipo_id);
create index perfis_cras_idx                   on public.perfis (cras_id);

-- -----------------------------------------------------------------------------
-- 3. Funções auxiliares (security definer: leem perfis sem passar pela RLS,
--    evitando recursão nas políticas). Perfil inativo => null (perde acesso).
-- -----------------------------------------------------------------------------
create or replace function public.meu_papel()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select p.papel
    from public.perfis p
   where p.id = (select auth.uid())
     and p.ativo;
$$;

create or replace function public.meu_cras()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select p.cras_id
    from public.perfis p
   where p.id = (select auth.uid())
     and p.ativo;
$$;

-- -----------------------------------------------------------------------------
-- 4. Triggers
-- -----------------------------------------------------------------------------

-- 4.1 Novo usuário em auth.users => cria perfil (funcionario, sem CRAS, ativo).
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.perfis (id, nome, email)
  values (
    new.id,
    left(coalesce(
      nullif(trim(new.raw_user_meta_data ->> 'nome'), ''),
      nullif(split_part(coalesce(new.email, ''), '@', 1), ''),
      'Usuário'
    ), 120),
    new.email
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- 4.2 E-mail alterado em auth.users => mantém a cópia em perfis.
create or replace function public.handle_user_email_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.perfis set email = new.email where id = new.id;
  return new;
end;
$$;

create trigger on_auth_user_email_changed
  after update of email on auth.users
  for each row
  when (old.email is distinct from new.email)
  execute function public.handle_user_email_change();

-- 4.3 Perfis: não-admin não altera papel, cras_id, ativo, email, id, created_at.
--     Chamadas sem auth.uid() (SQL Editor / service_role) não são bloqueadas.
create or replace function public.perfis_protege_campos()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is not null
     and coalesce(public.meu_papel(), '') <> 'admin' then
    if new.id         is distinct from old.id
    or new.papel      is distinct from old.papel
    or new.cras_id    is distinct from old.cras_id
    or new.ativo      is distinct from old.ativo
    or new.email      is distinct from old.email
    or new.created_at is distinct from old.created_at then
      raise exception 'Somente administradores podem alterar papel, CRAS, situação ou e-mail do perfil.'
        using errcode = '42501';
    end if;
  end if;
  new.nome := trim(new.nome);
  return new;
end;
$$;

create trigger perfis_protege_campos
  before update on public.perfis
  for each row execute function public.perfis_protege_campos();

-- 4.4 Atendimentos: força dono/CRAS, normaliza campos, mantém updated_at.
create or replace function public.atendimentos_antes_gravar()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := (select auth.uid());
  v_papel text;
  v_cras  uuid;
  v_ativo boolean;
begin
  -- Normalização: string vazia vira null; NIS/código ficam só com dígitos.
  new.nis              := nullif(regexp_replace(coalesce(new.nis, ''), '[^0-9]', '', 'g'), '');
  new.codigo_familiar  := nullif(regexp_replace(coalesce(new.codigo_familiar, ''), '[^0-9]', '', 'g'), '');
  new.nome_rf          := trim(new.nome_rf);
  new.endereco         := nullif(trim(new.endereco), '');
  new.referencia       := nullif(trim(new.referencia), '');
  new.contato          := nullif(trim(new.contato), '');
  new.observacoes      := nullif(trim(new.observacoes), '');
  new.acoes_realizadas := nullif(trim(new.acoes_realizadas), '');

  if v_uid is not null then
    select p.papel, p.cras_id, p.ativo
      into v_papel, v_cras, v_ativo
      from public.perfis p
     where p.id = v_uid;

    if v_papel is null or not v_ativo then
      raise exception 'Perfil inexistente ou inativo.' using errcode = '42501';
    end if;
  end if;

  if tg_op = 'INSERT' then
    if v_uid is not null and v_papel <> 'admin' then
      if v_cras is null then
        raise exception 'Seu usuário ainda não tem CRAS atribuído (aguardando liberação).'
          using errcode = '42501';
      end if;
      if not exists (select 1 from public.cras c where c.id = v_cras and c.ativo) then
        raise exception 'Seu CRAS está inativo.' using errcode = '42501';
      end if;
      if new.data > public.hoje() then
        raise exception 'Não é permitido registrar atendimento com data futura.'
          using errcode = '22023';
      end if;
      new.funcionario_id := v_uid;
      new.cras_id        := v_cras;
    else
      -- admin (ou SQL Editor): pode informar outro funcionário/CRAS.
      new.funcionario_id := coalesce(new.funcionario_id, v_uid);
      if new.cras_id is null then
        select p.cras_id into new.cras_id
          from public.perfis p where p.id = new.funcionario_id;
      end if;
      if new.cras_id is null then
        raise exception 'Informe o CRAS do atendimento (funcionário sem CRAS).'
          using errcode = '23502';
      end if;
    end if;
    new.created_at := now();
    new.updated_at := now();
  else -- UPDATE
    if v_uid is not null and v_papel <> 'admin' then
      new.funcionario_id := old.funcionario_id;
      new.cras_id        := old.cras_id;
      if new.data > public.hoje() then
        raise exception 'Não é permitido registrar atendimento com data futura.'
          using errcode = '22023';
      end if;
    end if;
    new.created_at := old.created_at;
    new.updated_at := now();
  end if;

  return new;
end;
$$;

create trigger atendimentos_antes_gravar
  before insert or update on public.atendimentos
  for each row execute function public.atendimentos_antes_gravar();

-- -----------------------------------------------------------------------------
-- 5. Row Level Security
--    Regra "editável" para não-admin: dono E (data = hoje OU criado hoje).
--    "criado hoje" permite lançar um atendimento esquecido de ontem e ainda
--    marcar os tipos logo em seguida.
-- -----------------------------------------------------------------------------
alter table public.cras              enable row level security;
alter table public.perfis            enable row level security;
alter table public.tipos_atendimento enable row level security;
alter table public.atendimentos      enable row level security;
alter table public.atendimento_tipos enable row level security;

-- 5.1 cras
create policy cras_select on public.cras
  for select to authenticated
  using (true);
create policy cras_insert on public.cras
  for insert to authenticated
  with check ((select public.meu_papel()) = 'admin');
create policy cras_update on public.cras
  for update to authenticated
  using ((select public.meu_papel()) = 'admin')
  with check ((select public.meu_papel()) = 'admin');
create policy cras_delete on public.cras
  for delete to authenticated
  using ((select public.meu_papel()) = 'admin');

-- 5.2 tipos_atendimento
create policy tipos_select on public.tipos_atendimento
  for select to authenticated
  using (true);
create policy tipos_insert on public.tipos_atendimento
  for insert to authenticated
  with check ((select public.meu_papel()) = 'admin');
create policy tipos_update on public.tipos_atendimento
  for update to authenticated
  using ((select public.meu_papel()) = 'admin')
  with check ((select public.meu_papel()) = 'admin');
create policy tipos_delete on public.tipos_atendimento
  for delete to authenticated
  using ((select public.meu_papel()) = 'admin');

-- 5.3 perfis (inserção só pelo trigger handle_new_user; sem policy de insert)
create policy perfis_select on public.perfis
  for select to authenticated
  using (
    id = (select auth.uid())
    or (select public.meu_papel()) = 'admin'
    or ((select public.meu_papel()) = 'coordenador' and cras_id = (select public.meu_cras()))
  );
create policy perfis_update on public.perfis
  for update to authenticated
  using (id = (select auth.uid()) or (select public.meu_papel()) = 'admin')
  with check (id = (select auth.uid()) or (select public.meu_papel()) = 'admin');
create policy perfis_delete on public.perfis
  for delete to authenticated
  using ((select public.meu_papel()) = 'admin');

-- 5.4 atendimentos
create policy atendimentos_select on public.atendimentos
  for select to authenticated
  using (
    (select public.meu_papel()) = 'admin'
    or (funcionario_id = (select auth.uid()) and (select public.meu_papel()) is not null)
    or ((select public.meu_papel()) = 'coordenador' and cras_id = (select public.meu_cras()))
  );
create policy atendimentos_insert on public.atendimentos
  for insert to authenticated
  with check (
    (select public.meu_papel()) = 'admin'
    or (
      (select public.meu_papel()) is not null
      and funcionario_id = (select auth.uid())
      and cras_id = (select public.meu_cras())
      and data <= (select public.hoje())
    )
  );
create policy atendimentos_update on public.atendimentos
  for update to authenticated
  using (
    (select public.meu_papel()) = 'admin'
    or (
      (select public.meu_papel()) is not null
      and funcionario_id = (select auth.uid())
      and (data = (select public.hoje())
           or (created_at at time zone 'America/Fortaleza')::date = (select public.hoje()))
    )
  )
  with check (
    (select public.meu_papel()) = 'admin'
    or (
      (select public.meu_papel()) is not null
      and funcionario_id = (select auth.uid())
      and data <= (select public.hoje())
      and (data = (select public.hoje())
           or (created_at at time zone 'America/Fortaleza')::date = (select public.hoje()))
    )
  );
create policy atendimentos_delete on public.atendimentos
  for delete to authenticated
  using ((select public.meu_papel()) = 'admin');

-- 5.5 atendimento_tipos (segue o atendimento pai)
-- select: visível se o atendimento pai for visível (a RLS de atendimentos se aplica à subconsulta).
create policy atendimento_tipos_select on public.atendimento_tipos
  for select to authenticated
  using (exists (select 1 from public.atendimentos a where a.id = atendimento_id));
-- insert/delete: se o atendimento pai for editável pelo usuário.
create policy atendimento_tipos_insert on public.atendimento_tipos
  for insert to authenticated
  with check (exists (
    select 1 from public.atendimentos a
     where a.id = atendimento_id
       and (
         (select public.meu_papel()) = 'admin'
         or (
           (select public.meu_papel()) is not null
           and a.funcionario_id = (select auth.uid())
           and (a.data = (select public.hoje())
                or (a.created_at at time zone 'America/Fortaleza')::date = (select public.hoje()))
         )
       )
  ));
create policy atendimento_tipos_delete on public.atendimento_tipos
  for delete to authenticated
  using (exists (
    select 1 from public.atendimentos a
     where a.id = atendimento_id
       and (
         (select public.meu_papel()) = 'admin'
         or (
           (select public.meu_papel()) is not null
           and a.funcionario_id = (select auth.uid())
           and (a.data = (select public.hoje())
                or (a.created_at at time zone 'America/Fortaleza')::date = (select public.hoje()))
         )
       )
  ));
create policy atendimento_tipos_update on public.atendimento_tipos
  for update to authenticated
  using ((select public.meu_papel()) = 'admin')
  with check ((select public.meu_papel()) = 'admin');

-- -----------------------------------------------------------------------------
-- 6. RPC de relatório (security invoker => a RLS limita o escopo pelo papel)
-- -----------------------------------------------------------------------------
create or replace function public.relatorio_atendimentos(
  p_inicio      date,
  p_fim         date,
  p_cras        uuid default null,
  p_funcionario uuid default null
)
returns table (
  tipo_id          bigint,
  grupo            text,
  descricao        text,
  cras_id          uuid,
  cras_nome        text,
  funcionario_id   uuid,
  funcionario_nome text,
  total            bigint
)
language sql
stable
security invoker
set search_path = ''
as $$
  select t.id,
         t.grupo,
         t.descricao,
         a.cras_id,
         c.nome,
         a.funcionario_id,
         coalesce(p.nome, '(funcionário de outro CRAS)'),
         count(*)::bigint
    from public.atendimentos a
    join public.atendimento_tipos at2 on at2.atendimento_id = a.id
    join public.tipos_atendimento t   on t.id = at2.tipo_id
    join public.cras c                on c.id = a.cras_id
    left join public.perfis p         on p.id = a.funcionario_id
   where a.data between p_inicio and p_fim
     and (p_cras is null or a.cras_id = p_cras)
     and (p_funcionario is null or a.funcionario_id = p_funcionario)
   group by t.id, a.cras_id, c.id, a.funcionario_id, p.nome
   order by c.nome, coalesce(p.nome, ''), t.ordem, t.descricao;
$$;

-- -----------------------------------------------------------------------------
-- 7. Grants — nada para anon; authenticated só via RLS.
-- -----------------------------------------------------------------------------
revoke all on table public.cras, public.perfis, public.tipos_atendimento,
                    public.atendimentos, public.atendimento_tipos
  from anon, public;

grant select, insert, update, delete on table
  public.cras, public.perfis, public.tipos_atendimento,
  public.atendimentos, public.atendimento_tipos
  to authenticated;

revoke all on all sequences in schema public from anon, public;

revoke execute on all functions in schema public from anon, public;
revoke execute on function public.handle_new_user()           from authenticated;
revoke execute on function public.handle_user_email_change()  from authenticated;
revoke execute on function public.perfis_protege_campos()     from authenticated;
revoke execute on function public.atendimentos_antes_gravar() from authenticated;

grant execute on function public.hoje()      to authenticated;
grant execute on function public.meu_papel() to authenticated;
grant execute on function public.meu_cras()  to authenticated;
grant execute on function public.relatorio_atendimentos(date, date, uuid, uuid) to authenticated;

-- Objetos criados no futuro por este papel também não vão para anon.
alter default privileges in schema public revoke all on tables    from anon;
alter default privileges in schema public revoke all on sequences from anon;
alter default privileges in schema public revoke execute on functions from anon, public;

-- -----------------------------------------------------------------------------
-- 8. Backfill: usuários que já existiam antes desta migration ganham perfil.
-- -----------------------------------------------------------------------------
insert into public.perfis (id, nome, email)
select u.id,
       left(coalesce(nullif(trim(u.raw_user_meta_data ->> 'nome'), ''),
                     nullif(split_part(coalesce(u.email, ''), '@', 1), ''),
                     'Usuário'), 120),
       u.email
  from auth.users u
on conflict (id) do nothing;
