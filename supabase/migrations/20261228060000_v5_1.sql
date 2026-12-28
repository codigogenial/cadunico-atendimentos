-- =============================================================================
-- Apontamento de Atendimentos — Versão 5.1 (roda DEPOIS de init + seguranca + v2 + v3 + v4 + v5)
-- Contrato: /ARQUITETURA.md, seção 12. Decisão: /docs/DECISOES.md ("Cadastro de usuários pelo app").
-- Idempotente e SÓ ADITIVA: pode ser executada mais de uma vez no SQL Editor sem erro;
-- não apaga nem renomeia tabela/coluna e não altera dados existentes (todos os perfis
-- atuais ficam com trocar_senha = false).
--
-- ANTES DE APLICAR NO BANCO REAL: rode o workflow "Backup" manualmente e confirme o sucesso.
--
-- 1. perfis.trocar_senha (troca obrigatória da senha provisória no primeiro acesso).
-- 2. perfis_protege_campos: mesma lógica da v3 + não-admin não altera trocar_senha
--    (só desliga a própria, e só pela RPC senha_trocada).
-- 3. senhas_provisorias (interna): marca (sha256 do hash da senha provisória) para a RPC
--    senha_trocada recusar quem tenta pular a troca sem trocar a senha de fato.
-- 4. auditoria_usuarios (imutável; só admin lê; ninguém grava pela API).
-- 5. RPC senha_trocada() para o próprio usuário.
-- 6. RPCs SÓ para service_role (usadas pela Edge Function admin-usuarios):
--    admin_usuario_concluir_cadastro e admin_usuario_concluir_redefinicao.
--    O autor precisa ser admin ATIVO e SEM senha provisória pendente (trocar_senha = false).
-- 7. Grants (nada para anon; funções internas e de trigger sem execute).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. perfis.trocar_senha
-- -----------------------------------------------------------------------------
alter table public.perfis add column if not exists trocar_senha boolean not null default false;

comment on column public.perfis.trocar_senha is
  'v5.1: true = o usuário está com senha provisória e o app exige "Defina sua nova senha" antes de qualquer rota. '
  'Só admin (ou a Edge Function admin-usuarios, com service_role) liga; o próprio usuário só desliga pela RPC senha_trocada().';

-- -----------------------------------------------------------------------------
-- 2. Proteção de campos do perfil (preserva a lógica da v3 e acrescenta trocar_senha)
--    O próprio usuário altera nome, telefone, usuario e avatar_path; papel, CRAS,
--    situação, e-mail, id e created_at só admin (ou SQL Editor / service_role, sem
--    auth.uid()). trocar_senha: não-admin só pode passar de true para false no
--    próprio perfil, apenas dentro da RPC senha_trocada (marcador de transação) E
--    só se a senha provisória já tiver sido trocada (_senha_provisoria_vigente).
-- -----------------------------------------------------------------------------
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
    if new.trocar_senha is distinct from old.trocar_senha
       and not (old.trocar_senha
                and not new.trocar_senha
                and new.id = (select auth.uid())
                and coalesce(current_setting('app.senha_trocada', true), '') = 'on'
                -- defesa em profundidade: o marcador é um GUC que qualquer sessão SQL pode
                -- setar; por isso a própria trigger também exige que a senha provisória já
                -- não seja a vigente (mesma regra da RPC senha_trocada).
                and not public._senha_provisoria_vigente(new.id)) then
      raise exception 'Somente administradores podem alterar a exigência de troca de senha.'
        using errcode = '42501';
    end if;
  end if;
  new.nome := trim(new.nome);
  return new;
end;
$$;

drop trigger if exists perfis_protege_campos on public.perfis;
create trigger perfis_protege_campos
  before update on public.perfis
  for each row execute function public.perfis_protege_campos();

-- -----------------------------------------------------------------------------
-- 3. Marca da senha provisória (interna: RLS sem políticas, sem grants)
--    Guarda sha256 do hash bcrypt que o Auth gravou para a senha provisória — nunca
--    a senha. Serve só para saber se a senha já foi trocada.
-- -----------------------------------------------------------------------------
create table if not exists public.senhas_provisorias (
  perfil_id uuid primary key references public.perfis(id) on delete cascade,
  marca     text not null,
  criada_em timestamptz not null default now()
);

comment on table public.senhas_provisorias is
  'v5.1 (interna): sha256 do hash da senha provisória vigente. Nenhum acesso pela API.';

alter table public.senhas_provisorias enable row level security;

-- Marca atual da senha de um usuário (null se não for possível ler auth.users).
create or replace function public._marca_senha(p_user uuid)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_marca text;
begin
  begin
    select encode(sha256(convert_to(u.encrypted_password, 'UTF8')), 'hex')
      into v_marca
      from auth.users u
     where u.id = p_user
       and coalesce(u.encrypted_password, '') <> '';
  exception when insufficient_privilege or undefined_table or undefined_column then
    v_marca := null;
  end;
  return v_marca;
end;
$$;

-- A senha provisória registrada ainda é a senha vigente do usuário?
-- (false se não há marca ou se não é possível ler auth.users — mesma regra da RPC.)
create or replace function public._senha_provisoria_vigente(p_user uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_marca text;
  v_atual text;
begin
  select s.marca into v_marca from public.senhas_provisorias s where s.perfil_id = p_user;
  if v_marca is null then
    return false;
  end if;
  v_atual := public._marca_senha(p_user);
  return v_atual is not null and v_atual = v_marca;
end;
$$;

-- -----------------------------------------------------------------------------
-- 4. Auditoria de usuários (imutável)
-- -----------------------------------------------------------------------------
create table if not exists public.auditoria_usuarios (
  id       bigint generated always as identity primary key,
  em       timestamptz not null default now(),
  autor_id uuid not null references public.perfis(id) on delete restrict,
  alvo_id  uuid not null references public.perfis(id) on delete restrict,
  acao     text not null constraint auditoria_usuarios_acao_check check (acao in ('criar', 'redefinir_senha')),
  detalhes jsonb constraint auditoria_usuarios_detalhes_check check (
    detalhes is null
    or (jsonb_typeof(detalhes) = 'object'
        and not (detalhes ?| array['senha', 'password', 'senha_provisoria', 'email', 'e-mail', 'token']))
  )
);

comment on table public.auditoria_usuarios is
  'v5.1: histórico imutável de cadastros e redefinições de senha feitos pelo app (Edge Function admin-usuarios). '
  'Só admin lê; gravação só pelas RPCs de service_role. Nunca contém senha nem e-mail.';

create index if not exists auditoria_usuarios_alvo_idx  on public.auditoria_usuarios (alvo_id, em);
create index if not exists auditoria_usuarios_autor_idx on public.auditoria_usuarios (autor_id);

alter table public.auditoria_usuarios enable row level security;

drop policy if exists auditoria_usuarios_select on public.auditoria_usuarios;
create policy auditoria_usuarios_select on public.auditoria_usuarios
  for select to authenticated
  using ((select public.meu_papel()) = 'admin');

create or replace function public.auditoria_usuarios_imutavel()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'A auditoria de usuários não pode ser alterada nem apagada.' using errcode = 'P0001';
end;
$$;

drop trigger if exists auditoria_usuarios_imutavel on public.auditoria_usuarios;
create trigger auditoria_usuarios_imutavel
  before update or delete on public.auditoria_usuarios
  for each row execute function public.auditoria_usuarios_imutavel();
drop trigger if exists auditoria_usuarios_sem_truncate on public.auditoria_usuarios;
create trigger auditoria_usuarios_sem_truncate
  before truncate on public.auditoria_usuarios
  for each statement execute function public.historico_sem_truncate();

-- -----------------------------------------------------------------------------
-- 5. RPC do próprio usuário: concluiu a troca obrigatória de senha
--    Qualquer usuário autenticado com perfil (ativo ou não). Idempotente.
--    Se a senha provisória ainda é a vigente (marca igual), recusa.
-- -----------------------------------------------------------------------------
create or replace function public.senha_trocada()
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := (select auth.uid());
begin
  if v_uid is null then
    raise exception 'Sessão expirada. Entre novamente.' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.perfis p where p.id = v_uid) then
    raise exception 'Perfil não encontrado.' using errcode = 'P0001';
  end if;

  if public._senha_provisoria_vigente(v_uid) then
    raise exception 'Defina uma nova senha antes de continuar.' using errcode = 'P0001';
  end if;

  perform set_config('app.senha_trocada', 'on', true);
  update public.perfis set trocar_senha = false where id = v_uid and trocar_senha;
  perform set_config('app.senha_trocada', '', true);
  delete from public.senhas_provisorias where perfil_id = v_uid;
end;
$$;

-- -----------------------------------------------------------------------------
-- 6. RPCs da Edge Function (execute SÓ para service_role)
-- -----------------------------------------------------------------------------

-- Autor precisa ser admin ativo e já ter trocado a senha provisória (a função já confere;
-- aqui é a segunda barreira). Sem a segunda condição, quem cadastrou um admin (e por isso
-- conhece a senha provisória dele) poderia agir em nome dele antes da primeira troca.
create or replace function public._admin_usuario_exige_autor(p_autor uuid)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_autor is null or not exists (
    select 1 from public.perfis p where p.id = p_autor and p.papel = 'admin' and p.ativo
  ) then
    raise exception 'Somente administradores ativos podem gerenciar usuários.' using errcode = '42501';
  end if;
  if exists (select 1 from public.perfis p where p.id = p_autor and p.trocar_senha) then
    raise exception 'Defina sua nova senha antes de gerenciar usuários.' using errcode = '42501';
  end if;
end;
$$;

-- Depois de auth.admin.createUser: completa o perfil criado pelo trigger handle_new_user,
-- liga trocar_senha, guarda a marca da senha provisória e audita. Atômica: se algo falhar,
-- nada é gravado (e a Edge Function apaga o usuário recém-criado).
create or replace function public.admin_usuario_concluir_cadastro(
  p_autor    uuid,
  p_alvo     uuid,
  p_nome     text,
  p_telefone text,
  p_usuario  text,
  p_papel    text,
  p_cras     uuid
)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_nome  text := regexp_replace(trim(coalesce(p_nome, '')), '\s+', ' ', 'g');
  v_marca text;
begin
  perform public._admin_usuario_exige_autor(p_autor);

  if p_alvo is null or not exists (select 1 from public.perfis p where p.id = p_alvo) then
    raise exception 'Usuário não encontrado.' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.auditoria_usuarios a where a.alvo_id = p_alvo and a.acao = 'criar') then
    raise exception 'Este usuário já foi cadastrado.' using errcode = 'P0001';
  end if;
  if char_length(v_nome) < 3 or char_length(v_nome) > 120 then
    raise exception 'O nome deve ter de 3 a 120 caracteres.' using errcode = 'P0001';
  end if;
  if p_papel is null or p_papel not in ('funcionario', 'coordenador', 'admin') then
    raise exception 'Papel inválido.' using errcode = 'P0001';
  end if;
  if p_cras is null and p_papel <> 'admin' then
    raise exception 'Informe o CRAS do usuário.' using errcode = 'P0001';
  end if;
  if p_cras is not null and not exists (select 1 from public.cras c where c.id = p_cras and c.ativo) then
    raise exception 'CRAS inexistente ou inativo.' using errcode = 'P0001';
  end if;

  -- telefone e usuario: normalizados e validados pelo trigger perfis_normaliza (mensagens em português).
  update public.perfis
     set nome         = v_nome,
         papel        = p_papel,
         cras_id      = p_cras,
         telefone     = p_telefone,
         usuario      = p_usuario,
         ativo        = true,
         trocar_senha = true
   where id = p_alvo;

  v_marca := public._marca_senha(p_alvo);
  if v_marca is not null then
    insert into public.senhas_provisorias (perfil_id, marca, criada_em)
    values (p_alvo, v_marca, now())
    on conflict (perfil_id) do update set marca = excluded.marca, criada_em = excluded.criada_em;
  end if;

  insert into public.auditoria_usuarios (autor_id, alvo_id, acao, detalhes)
  values (p_autor, p_alvo, 'criar',
          jsonb_build_object('papel', p_papel, 'cras_id', p_cras,
                             'com_telefone', nullif(trim(coalesce(p_telefone, '')), '') is not null,
                             'com_usuario',  nullif(trim(coalesce(p_usuario, '')), '') is not null));
end;
$$;

-- Depois de auth.admin.updateUserById({password}): liga trocar_senha, guarda a marca,
-- encerra as sessões (apaga sessões e refresh tokens do usuário) e audita.
-- Retorna quantas sessões foram encerradas, ou -1 se não foi possível apagá-las
-- (o Auth já invalida as sessões ao trocar a senha pelo admin; isto é reforço).
create or replace function public.admin_usuario_concluir_redefinicao(p_autor uuid, p_alvo uuid)
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_ativo  boolean;
  v_marca  text;
  v_sessoes integer := 0;
begin
  perform public._admin_usuario_exige_autor(p_autor);

  select p.ativo into v_ativo from public.perfis p where p.id = p_alvo;
  if not found then
    raise exception 'Usuário não encontrado.' using errcode = 'P0001';
  end if;
  if not v_ativo then
    raise exception 'Só é possível gerar senha provisória para usuários ativos.' using errcode = 'P0001';
  end if;
  if p_alvo = p_autor then
    raise exception 'Você não pode gerar senha provisória para si mesmo.' using errcode = 'P0001';
  end if;

  update public.perfis set trocar_senha = true where id = p_alvo;

  v_marca := public._marca_senha(p_alvo);
  if v_marca is not null then
    insert into public.senhas_provisorias (perfil_id, marca, criada_em)
    values (p_alvo, v_marca, now())
    on conflict (perfil_id) do update set marca = excluded.marca, criada_em = excluded.criada_em;
  end if;

  begin
    delete from auth.refresh_tokens where user_id = p_alvo::text;
    delete from auth.sessions where user_id = p_alvo;
    get diagnostics v_sessoes = row_count;
  exception when insufficient_privilege or undefined_table or undefined_column then
    v_sessoes := -1;
  end;

  insert into public.auditoria_usuarios (autor_id, alvo_id, acao, detalhes)
  values (p_autor, p_alvo, 'redefinir_senha', jsonb_build_object('sessoes_encerradas', v_sessoes));

  return v_sessoes;
end;
$$;

-- -----------------------------------------------------------------------------
-- 7. Grants
-- -----------------------------------------------------------------------------
grant usage on schema public to service_role;

revoke all on table public.senhas_provisorias from anon, authenticated, public;

revoke all on table public.auditoria_usuarios from anon, authenticated, public;
grant select on table public.auditoria_usuarios to authenticated;  -- RLS: só admin

do $$
declare
  s text;
begin
  s := pg_get_serial_sequence('public.auditoria_usuarios', 'id');
  if s is not null then
    execute format('revoke all on sequence %s from authenticated, anon, public', s);
  end if;
end $$;

-- Internas e de trigger: ninguém executa via /rest/v1/rpc.
revoke execute on function public._marca_senha(uuid)                    from authenticated, anon, public;
revoke execute on function public._senha_provisoria_vigente(uuid)       from authenticated, anon, public;
revoke execute on function public._admin_usuario_exige_autor(uuid)      from authenticated, anon, public;
revoke execute on function public.auditoria_usuarios_imutavel()         from authenticated, anon, public;
revoke execute on function public.perfis_protege_campos()               from authenticated, anon, public;

-- Só a Edge Function (service_role).
revoke execute on function public.admin_usuario_concluir_cadastro(uuid, uuid, text, text, text, text, uuid) from authenticated, anon, public;
revoke execute on function public.admin_usuario_concluir_redefinicao(uuid, uuid)                            from authenticated, anon, public;
grant  execute on function public.admin_usuario_concluir_cadastro(uuid, uuid, text, text, text, text, uuid) to service_role;
grant  execute on function public.admin_usuario_concluir_redefinicao(uuid, uuid)                            to service_role;

-- RPC do app.
revoke execute on function public.senha_trocada() from anon, public;
grant  execute on function public.senha_trocada() to authenticated;
