-- =============================================================================
-- Testes da versão 5.1 (cadastro de usuários pelo app) — Apontamento CRAS
-- -----------------------------------------------------------------------------
-- COMO USAR: cole TODO este arquivo no SQL Editor do Supabase e clique em Run.
--   * Exige: init + seguranca + v2 + v3 + v4 + v5 + 20261228060000_v5_1.sql.
--   * Tudo roda dentro de BEGIN ... ROLLBACK: nenhum dado de teste fica gravado.
--   * SUCESSO: termina sem erro. No psql/CLI a última mensagem é "OK [fim] ...".
--   * FALHA: erro começando com "FALHA [rótulo]" (SQLSTATE QA001); nada é gravado.
--   * Dados próprios: CRAS "QA V51 ...", usuários qa.v51.*@teste.invalid.
--   * Sessões: o teste cria sessões fictícias em auth.sessions/auth.refresh_tokens
--     (desfeitas no ROLLBACK). Se o banco não permitir, essa parte vira aviso.
--
-- Cobertura: coluna trocar_senha; perfis_protege_campos (lógica da v3 preservada
--   + trocar_senha); senha_trocada (próprio perfil, ativo ou inativo, recusa sem
--   trocar a senha, idempotente); RPCs de service_role (autor admin ativo,
--   validações, atomicidade, auditoria, sessões encerradas, alvo inativo/próprio);
--   auditoria_usuarios imutável e só admin lê; anon sem nada; grants.
-- =============================================================================
begin;
reset role;
set local request.jwt.claims = '';
set local request.jwt.claims = '';

-- -----------------------------------------------------------------------------
-- 0. Pré-requisitos
-- -----------------------------------------------------------------------------
do $$
begin
  if to_regclass('public.auditoria_usuarios') is null or to_regprocedure('public.senha_trocada()') is null then
    raise exception 'FALHA [0] migration v5.1 não aplicada (rode 20261228060000_v5_1.sql antes deste teste)' using errcode = 'QA001';
  end if;
end $$;

create function pg_temp.erro(rot text, cmd text, esperado text) returns void language plpgsql as $$
begin
  begin
    execute cmd;
  exception when others then
    if esperado is not null and position(esperado in sqlerrm) = 0 then
      raise exception 'FALHA [%] erro diferente: % (esperado: %)', rot, sqlerrm, esperado using errcode = 'QA001';
    end if;
    raise notice 'ok [%] recusado: %', rot, sqlerrm;
    return;
  end;
  raise exception 'FALHA [%] deveria ter falhado: %', rot, cmd using errcode = 'QA001';
end $$;
create function pg_temp.cod(rot text, cmd text, estado text, esperado text) returns void language plpgsql as $$
begin
  begin
    execute cmd;
  exception when others then
    if sqlstate <> estado or position(esperado in sqlerrm) = 0 then
      raise exception 'FALHA [%] erro diferente: % / % (esperado: % / %)', rot, sqlstate, sqlerrm, estado, esperado using errcode = 'QA001';
    end if;
    raise notice 'ok [%] % %', rot, sqlstate, sqlerrm;
    return;
  end;
  raise exception 'FALHA [%] deveria ter falhado: %', rot, cmd using errcode = 'QA001';
end $$;
create function pg_temp.n(cmd text) returns bigint language plpgsql as $$
declare n bigint; begin execute 'select count(*) from (' || cmd || ') q' into n; return n; end $$;
create function pg_temp.ok(cond boolean, rot text, info text default '') returns void language plpgsql as $$
begin if cond is not true then raise exception 'FALHA [%] %', rot, info using errcode = 'QA001'; end if; end $$;
grant execute on all functions in schema pg_temp to authenticated, anon, service_role;

-- -----------------------------------------------------------------------------
-- Fixture (SQL Editor)
--   CRAS A ..0a (ativo), CRAS X ..0f (inativo)
--   admin a1 (A), admin inativo a2, func f1 (A), coord c1 (A), func inativo e1 (A),
--   n1 / n2 / n3 = "recém-criados" pelo Auth (como auth.admin.createUser faria).
-- -----------------------------------------------------------------------------
insert into public.cras (id, nome, ativo) values
  ('c5100000-0000-4000-8000-00000000000a', 'QA V51 CRAS A', true),
  ('c5100000-0000-4000-8000-00000000000f', 'QA V51 CRAS X', false);
insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
                        raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values
  ('00000000-0000-0000-0000-000000000000', 'a5100000-0000-4000-8000-0000000000a1', 'authenticated', 'authenticated', 'qa.v51.a1@teste.invalid', '$2a$10$qaV51adminHASH', now(), '{"provider":"email","providers":["email"]}', '{"nome":"QA V51 Admin"}', now(), now()),
  ('00000000-0000-0000-0000-000000000000', 'a5100000-0000-4000-8000-0000000000a2', 'authenticated', 'authenticated', 'qa.v51.a2@teste.invalid', '$2a$10$qaV51admin2HASH', now(), '{"provider":"email","providers":["email"]}', '{"nome":"QA V51 Admin Inativo"}', now(), now()),
  ('00000000-0000-0000-0000-000000000000', 'a5100000-0000-4000-8000-0000000000f1', 'authenticated', 'authenticated', 'qa.v51.f1@teste.invalid', '$2a$10$qaV51f1HASH', now(), '{"provider":"email","providers":["email"]}', '{"nome":"QA V51 Func"}', now(), now()),
  ('00000000-0000-0000-0000-000000000000', 'a5100000-0000-4000-8000-0000000000c1', 'authenticated', 'authenticated', 'qa.v51.c1@teste.invalid', '$2a$10$qaV51c1HASH', now(), '{"provider":"email","providers":["email"]}', '{"nome":"QA V51 Coord"}', now(), now()),
  ('00000000-0000-0000-0000-000000000000', 'a5100000-0000-4000-8000-0000000000e1', 'authenticated', 'authenticated', 'qa.v51.e1@teste.invalid', '$2a$10$qaV51e1HASH', now(), '{"provider":"email","providers":["email"]}', '{"nome":"QA V51 Inativo"}', now(), now()),
  ('00000000-0000-0000-0000-000000000000', 'a5100000-0000-4000-8000-0000000000b1', 'authenticated', 'authenticated', 'qa.v51.n1@teste.invalid', '$2a$10$qaV51provisoriaN1', now(), '{"provider":"email","providers":["email"]}', '{"nome":"QA V51 Novo","usuario":"qa.v51.novo"}', now(), now()),
  ('00000000-0000-0000-0000-000000000000', 'a5100000-0000-4000-8000-0000000000b2', 'authenticated', 'authenticated', 'qa.v51.n2@teste.invalid', '$2a$10$qaV51provisoriaN2', now(), '{"provider":"email","providers":["email"]}', '{"nome":"QA V51 Novo Dois"}', now(), now()),
  ('00000000-0000-0000-0000-000000000000', 'a5100000-0000-4000-8000-0000000000b3', 'authenticated', 'authenticated', 'qa.v51.n3@teste.invalid', '$2a$10$qaV51provisoriaN3', now(), '{"provider":"email","providers":["email"]}', '{"nome":"QA V51 Novo Tres"}', now(), now());
update public.perfis set cras_id = 'c5100000-0000-4000-8000-00000000000a'
 where id in ('a5100000-0000-4000-8000-0000000000a1', 'a5100000-0000-4000-8000-0000000000f1',
              'a5100000-0000-4000-8000-0000000000c1', 'a5100000-0000-4000-8000-0000000000e1');
update public.perfis set papel = 'admin' where id in ('a5100000-0000-4000-8000-0000000000a1', 'a5100000-0000-4000-8000-0000000000a2');
update public.perfis set papel = 'coordenador' where id = 'a5100000-0000-4000-8000-0000000000c1';
update public.perfis set ativo = false where id in ('a5100000-0000-4000-8000-0000000000a2', 'a5100000-0000-4000-8000-0000000000e1');

do $$
begin
  perform pg_temp.ok((select bool_and(not trocar_senha) from public.perfis where email like 'qa.v51.%@teste.invalid'), 'col1', 'trocar_senha deve nascer false');
  perform pg_temp.ok((select is_nullable = 'NO' and column_default = 'false' from information_schema.columns
                       where table_schema = 'public' and table_name = 'perfis' and column_name = 'trocar_senha'), 'col2', 'trocar_senha not null default false');
  raise notice 'OK [col] perfis.trocar_senha boolean not null default false';
end $$;

-- Sessões fictícias (f1: 2 sessões; c1: 1 sessão que NÃO pode ser afetada)
create temporary table qa_sessoes (ok boolean) on commit drop;
grant all on qa_sessoes to service_role, authenticated;
do $$
begin
  begin
    insert into auth.sessions (id, user_id) values
      ('5e510000-0000-4000-8000-000000000001', 'a5100000-0000-4000-8000-0000000000f1'),
      ('5e510000-0000-4000-8000-000000000002', 'a5100000-0000-4000-8000-0000000000f1'),
      ('5e510000-0000-4000-8000-000000000003', 'a5100000-0000-4000-8000-0000000000c1');
    insert into auth.refresh_tokens (token, user_id, session_id, revoked) values
      ('qa-v51-tok-1', 'a5100000-0000-4000-8000-0000000000f1', '5e510000-0000-4000-8000-000000000001', false),
      ('qa-v51-tok-2', 'a5100000-0000-4000-8000-0000000000f1', '5e510000-0000-4000-8000-000000000002', false),
      ('qa-v51-tok-3', 'a5100000-0000-4000-8000-0000000000c1', '5e510000-0000-4000-8000-000000000003', false);
    insert into qa_sessoes values (true);
  exception when others then
    raise notice 'AVISO [sess] não foi possível criar sessões fictícias (%); contagem de sessões não será conferida', sqlerrm;
    insert into qa_sessoes values (false);
  end;
end $$;

-- ============================================================================ anon
set local role anon;
set local request.jwt.claims = '{"role":"anon"}';
do $$
begin
  perform pg_temp.erro('anon1', 'select count(*) from public.auditoria_usuarios', 'permission denied');
  perform pg_temp.erro('anon2', 'select count(*) from public.senhas_provisorias', 'permission denied');
  perform pg_temp.erro('anon3', 'select public.senha_trocada()', 'permission denied');
  perform pg_temp.erro('anon4', $s$select public.admin_usuario_concluir_cadastro('a5100000-0000-4000-8000-0000000000a1', 'a5100000-0000-4000-8000-0000000000b1', 'X Y Z', null, null, 'admin', null)$s$, 'permission denied');
  perform pg_temp.erro('anon5', $s$select public.admin_usuario_concluir_redefinicao('a5100000-0000-4000-8000-0000000000a1', 'a5100000-0000-4000-8000-0000000000f1')$s$, 'permission denied');
  perform pg_temp.erro('anon6', $s$insert into public.auditoria_usuarios (autor_id, alvo_id, acao) values ('a5100000-0000-4000-8000-0000000000a1', 'a5100000-0000-4000-8000-0000000000f1', 'criar')$s$, 'permission denied');
  raise notice 'OK [anon] sem acesso a auditoria, marcas e RPCs da v5.1';
end $$;
reset role;
set local request.jwt.claims = '';

-- ============================================================================ funcionário f1 (ativo)
set local role authenticated;
set local request.jwt.claims = '{"sub":"a5100000-0000-4000-8000-0000000000f1","role":"authenticated"}';
do $$
begin
  -- lógica da v3 preservada
  update public.perfis set nome = '  QA V51 Func Renomeado  ' where id = 'a5100000-0000-4000-8000-0000000000f1';
  perform pg_temp.ok((select nome from public.perfis where id = 'a5100000-0000-4000-8000-0000000000f1') = 'QA V51 Func Renomeado', 'p1', 'nome com trim');
  perform pg_temp.cod('p2', $s$update public.perfis set papel = 'admin' where id = 'a5100000-0000-4000-8000-0000000000f1'$s$, '42501', 'Somente administradores podem alterar papel');
  perform pg_temp.cod('p3', $s$update public.perfis set ativo = false where id = 'a5100000-0000-4000-8000-0000000000f1'$s$, '42501', 'Somente administradores podem alterar papel');
  -- trocar_senha: não liga nem desliga diretamente
  perform pg_temp.cod('p4', $s$update public.perfis set trocar_senha = true where id = 'a5100000-0000-4000-8000-0000000000f1'$s$, '42501', 'exigência de troca de senha');
  -- o marcador de transação sozinho não basta para LIGAR (só true -> false)
  perform set_config('app.senha_trocada', 'on', true);
  perform pg_temp.cod('p5', $s$update public.perfis set trocar_senha = true where id = 'a5100000-0000-4000-8000-0000000000f1'$s$, '42501', 'exigência de troca de senha');
  perform set_config('app.senha_trocada', '', true);
  -- auditoria: lê nada; não grava
  perform pg_temp.ok(pg_temp.n('select 1 from public.auditoria_usuarios') = 0, 'p6', 'não-admin leu auditoria');
  perform pg_temp.erro('p7', $s$insert into public.auditoria_usuarios (autor_id, alvo_id, acao) values ('a5100000-0000-4000-8000-0000000000f1', 'a5100000-0000-4000-8000-0000000000f1', 'criar')$s$, 'permission denied');
  perform pg_temp.erro('p8', 'select count(*) from public.senhas_provisorias', 'permission denied');
  perform pg_temp.erro('p9', $s$select public.admin_usuario_concluir_redefinicao('a5100000-0000-4000-8000-0000000000f1', 'a5100000-0000-4000-8000-0000000000c1')$s$, 'permission denied');
  perform pg_temp.erro('p10', $s$select public._marca_senha('a5100000-0000-4000-8000-0000000000f1')$s$, 'permission denied');
  -- senha_trocada sem exigência pendente: no-op sem erro
  perform public.senha_trocada();
  raise notice 'OK [p] funcionário: v3 preservada, trocar_senha protegido, sem auditoria nem RPCs de service_role';
end $$;
reset role;
set local request.jwt.claims = '';

-- ============================================================================ service_role: cadastro
set local role service_role;
set local request.jwt.claims = '{"role":"service_role"}';
do $$
declare
  a1 constant uuid := 'a5100000-0000-4000-8000-0000000000a1';
  sql text := 'select public.admin_usuario_concluir_cadastro(%L, %L, %L, %L, %L, %L, %L)';
begin
  -- autor não-admin / admin inativo / nulo
  perform pg_temp.cod('c1', format(sql, 'a5100000-0000-4000-8000-0000000000f1', 'a5100000-0000-4000-8000-0000000000b1', 'QA V51 Novo', null, null, 'funcionario', 'c5100000-0000-4000-8000-00000000000a'), '42501', 'Somente administradores ativos');
  perform pg_temp.cod('c2', format(sql, 'a5100000-0000-4000-8000-0000000000a2', 'a5100000-0000-4000-8000-0000000000b1', 'QA V51 Novo', null, null, 'funcionario', 'c5100000-0000-4000-8000-00000000000a'), '42501', 'Somente administradores ativos');
  perform pg_temp.cod('c3', format(sql, null, 'a5100000-0000-4000-8000-0000000000b1', 'QA V51 Novo', null, null, 'funcionario', 'c5100000-0000-4000-8000-00000000000a'), '42501', 'Somente administradores ativos');
  -- validações
  perform pg_temp.cod('c4', format(sql, a1, 'a5100000-0000-4000-8000-0000000000ff', 'QA V51 Novo', null, null, 'funcionario', 'c5100000-0000-4000-8000-00000000000a'), 'P0001', 'Usuário não encontrado');
  perform pg_temp.cod('c5', format(sql, a1, 'a5100000-0000-4000-8000-0000000000b2', ' ab ', null, null, 'funcionario', 'c5100000-0000-4000-8000-00000000000a'), 'P0001', 'de 3 a 120');
  perform pg_temp.cod('c6', format(sql, a1, 'a5100000-0000-4000-8000-0000000000b2', repeat('x', 121), null, null, 'funcionario', 'c5100000-0000-4000-8000-00000000000a'), 'P0001', 'de 3 a 120');
  perform pg_temp.cod('c7', format(sql, a1, 'a5100000-0000-4000-8000-0000000000b2', 'QA V51 Dois', null, null, 'gerente', 'c5100000-0000-4000-8000-00000000000a'), 'P0001', 'Papel inválido');
  perform pg_temp.cod('c8', format(sql, a1, 'a5100000-0000-4000-8000-0000000000b2', 'QA V51 Dois', null, null, 'funcionario', null), 'P0001', 'Informe o CRAS');
  perform pg_temp.cod('c9', format(sql, a1, 'a5100000-0000-4000-8000-0000000000b2', 'QA V51 Dois', null, null, 'coordenador', 'c5100000-0000-4000-8000-00000000000f'), 'P0001', 'CRAS inexistente ou inativo');
  perform pg_temp.cod('c10', format(sql, a1, 'a5100000-0000-4000-8000-0000000000b2', 'QA V51 Dois', null, null, 'funcionario', 'c5100000-0000-4000-8000-0000000000ee'), 'P0001', 'CRAS inexistente ou inativo');
  perform pg_temp.cod('c11', format(sql, a1, 'a5100000-0000-4000-8000-0000000000b2', 'QA V51 Dois', '123', null, 'funcionario', 'c5100000-0000-4000-8000-00000000000a'), 'P0001', 'Telefone inválido');
  perform pg_temp.cod('c12', format(sql, a1, 'a5100000-0000-4000-8000-0000000000b2', 'QA V51 Dois', null, 'Ab', 'funcionario', 'c5100000-0000-4000-8000-00000000000a'), 'P0001', 'Nome de usuário inválido');
  -- usuário já em uso (o de n1, gravado pelo trigger handle_new_user a partir do metadata)
  perform pg_temp.cod('c13', format(sql, a1, 'a5100000-0000-4000-8000-0000000000b2', 'QA V51 Dois', null, 'QA.V51.NOVO', 'funcionario', 'c5100000-0000-4000-8000-00000000000a'), 'P0001', 'já está em uso');
  -- atomicidade: nenhuma falha deixou rastro
  perform pg_temp.ok((select not trocar_senha and papel = 'funcionario' and cras_id is null from public.perfis where id = 'a5100000-0000-4000-8000-0000000000b2'), 'c14', 'falha alterou o perfil');
  perform pg_temp.ok((select count(*) from public.auditoria_usuarios where alvo_id = 'a5100000-0000-4000-8000-0000000000b2') = 0, 'c15', 'falha auditou');

  -- sucesso: n1 funcionário do CRAS A com telefone e usuário
  perform public.admin_usuario_concluir_cadastro(a1, 'a5100000-0000-4000-8000-0000000000b1', '  QA   V51  Novo  ', '(85) 99999-0000', 'qa.v51.novo', 'funcionario', 'c5100000-0000-4000-8000-00000000000a');
  perform pg_temp.ok((select nome = 'QA V51 Novo' and papel = 'funcionario' and cras_id = 'c5100000-0000-4000-8000-00000000000a'
                             and telefone = '85999990000' and usuario = 'qa.v51.novo' and ativo and trocar_senha
                        from public.perfis where id = 'a5100000-0000-4000-8000-0000000000b1'), 'c16', 'perfil não completado');
  perform pg_temp.ok((select count(*) from public.senhas_provisorias where perfil_id = 'a5100000-0000-4000-8000-0000000000b1') = 1, 'c17', 'marca não gravada');
  perform pg_temp.ok((select count(*) from public.auditoria_usuarios
                       where alvo_id = 'a5100000-0000-4000-8000-0000000000b1' and autor_id = a1 and acao = 'criar'
                         and detalhes = jsonb_build_object('papel', 'funcionario', 'cras_id', 'c5100000-0000-4000-8000-00000000000a',
                                                           'com_telefone', true, 'com_usuario', true)) = 1, 'c18', 'auditoria de criar');
  perform pg_temp.ok(not exists (select 1 from public.auditoria_usuarios a where a.detalhes::text ilike '%teste.invalid%' or a.detalhes::text ilike '%qaV51%'), 'c19', 'auditoria com e-mail/hash');
  -- não reaproveita para sobrescrever um cadastro já feito
  perform pg_temp.cod('c20', format(sql, a1, 'a5100000-0000-4000-8000-0000000000b1', 'Outro Nome', null, null, 'admin', null), 'P0001', 'já foi cadastrado');
  -- admin sem CRAS é permitido
  perform public.admin_usuario_concluir_cadastro(a1, 'a5100000-0000-4000-8000-0000000000b3', 'QA V51 Admin Novo', null, null, 'admin', null);
  perform pg_temp.ok((select papel = 'admin' and cras_id is null and trocar_senha from public.perfis where id = 'a5100000-0000-4000-8000-0000000000b3'), 'c21', 'admin sem CRAS');
  -- admin recém-criado (senha provisória conhecida por quem o cadastrou) não gerencia usuários antes da troca
  perform pg_temp.cod('c22', $s$select public.admin_usuario_concluir_redefinicao('a5100000-0000-4000-8000-0000000000b3', 'a5100000-0000-4000-8000-0000000000c1')$s$, '42501', 'Defina sua nova senha');
  perform pg_temp.cod('c23', format(sql, 'a5100000-0000-4000-8000-0000000000b3', 'a5100000-0000-4000-8000-0000000000b2', 'QA V51 Dois', null, null, 'admin', null), '42501', 'Defina sua nova senha');
  raise notice 'OK [c] cadastro: autor admin ativo, validações, atomicidade, perfil completo, marca e auditoria sem dados sensíveis';
end $$;
reset role;
set local request.jwt.claims = '';

-- ============================================================================ novo usuário n1: troca obrigatória
set local role authenticated;
set local request.jwt.claims = '{"sub":"a5100000-0000-4000-8000-0000000000b1","role":"authenticated"}';
do $$
begin
  perform pg_temp.ok((select trocar_senha from public.perfis where id = 'a5100000-0000-4000-8000-0000000000b1'), 's1', 'usuário enxerga trocar_senha = true');
  perform pg_temp.cod('s2', $s$update public.perfis set trocar_senha = false where id = 'a5100000-0000-4000-8000-0000000000b1'$s$, '42501', 'exigência de troca de senha');
  -- marcador forjado (só possível com SQL direto, não pela API): a trigger também exige a troca real
  perform set_config('app.senha_trocada', 'on', true);
  perform pg_temp.cod('s2b', $s$update public.perfis set trocar_senha = false where id = 'a5100000-0000-4000-8000-0000000000b1'$s$, '42501', 'exigência de troca de senha');
  perform set_config('app.senha_trocada', '', true);
  -- senha provisória ainda vigente: recusa
  perform pg_temp.cod('s3', 'select public.senha_trocada()', 'P0001', 'Defina uma nova senha');
  perform pg_temp.ok((select trocar_senha from public.perfis where id = 'a5100000-0000-4000-8000-0000000000b1'), 's4', 'recusa não pode desligar');
  -- não mexe no perfil de outra pessoa
  perform pg_temp.ok((select count(*) from public.perfis where id = 'a5100000-0000-4000-8000-0000000000b3') = 0, 's5', 'funcionário vê perfil de outro CRAS/admin');
end $$;
reset role;
set local request.jwt.claims = '';
-- o Auth troca a senha (auth.updateUser({password}))
update auth.users set encrypted_password = '$2a$10$qaV51senhaNovaDoN1' where id = 'a5100000-0000-4000-8000-0000000000b1';
set local role authenticated;
set local request.jwt.claims = '{"sub":"a5100000-0000-4000-8000-0000000000b1","role":"authenticated"}';
do $$
begin
  perform public.senha_trocada();
  perform pg_temp.ok((select not trocar_senha from public.perfis where id = 'a5100000-0000-4000-8000-0000000000b1'), 's6', 'senha_trocada não desligou');
  perform public.senha_trocada();  -- idempotente
  -- marcador não fica ligado depois da RPC
  perform pg_temp.ok(coalesce(current_setting('app.senha_trocada', true), '') = '', 's7', 'marcador vazou');
  perform pg_temp.cod('s8', $s$update public.perfis set trocar_senha = true where id = 'a5100000-0000-4000-8000-0000000000b1'$s$, '42501', 'exigência de troca de senha');
  raise notice 'OK [s] senha_trocada: recusa sem troca real, desliga só o próprio, idempotente, marcador não vaza';
end $$;
reset role;
set local request.jwt.claims = '';
do $$
begin
  perform pg_temp.ok((select count(*) from public.senhas_provisorias where perfil_id = 'a5100000-0000-4000-8000-0000000000b1') = 0, 's9', 'marca não apagada');
end $$;

-- inativo com exigência ligada pelo SQL Editor (sem marca): consegue concluir
update public.perfis set trocar_senha = true where id = 'a5100000-0000-4000-8000-0000000000e1';
set local role authenticated;
set local request.jwt.claims = '{"sub":"a5100000-0000-4000-8000-0000000000e1","role":"authenticated"}';
do $$
declare n int;
begin
  -- inativo não edita o próprio perfil (RLS: 0 linhas)
  update public.perfis set nome = 'X Inativo' where id = 'a5100000-0000-4000-8000-0000000000e1';
  get diagnostics n = row_count;
  perform pg_temp.ok(n = 0, 'i1', 'inativo editou o perfil');
end $$;
do $$
begin
  perform public.senha_trocada();
  perform pg_temp.ok((select not trocar_senha from public.perfis where id = 'a5100000-0000-4000-8000-0000000000e1'), 'i2', 'inativo não concluiu');
  raise notice 'OK [i] senha_trocada funciona para perfil inativo (só o próprio)';
end $$;
reset role;
set local request.jwt.claims = '';
-- sem sessão
set local role authenticated;
set local request.jwt.claims = '{"role":"authenticated"}';
do $$ begin perform pg_temp.cod('i3', 'select public.senha_trocada()', 'P0001', 'Sessão expirada'); end $$;
reset role;
set local request.jwt.claims = '';

-- ============================================================================ service_role: redefinição
set local role service_role;
set local request.jwt.claims = '{"role":"service_role"}';
do $$
declare
  a1 constant uuid := 'a5100000-0000-4000-8000-0000000000a1';
  v  integer;
  sess boolean := (select ok from qa_sessoes);
begin
  perform pg_temp.cod('r1', $s$select public.admin_usuario_concluir_redefinicao('a5100000-0000-4000-8000-0000000000c1', 'a5100000-0000-4000-8000-0000000000f1')$s$, '42501', 'Somente administradores ativos');
  perform pg_temp.cod('r2', $s$select public.admin_usuario_concluir_redefinicao('a5100000-0000-4000-8000-0000000000a2', 'a5100000-0000-4000-8000-0000000000f1')$s$, '42501', 'Somente administradores ativos');
  perform pg_temp.cod('r3', $s$select public.admin_usuario_concluir_redefinicao('a5100000-0000-4000-8000-0000000000a1', 'a5100000-0000-4000-8000-0000000000e1')$s$, 'P0001', 'usuários ativos');
  perform pg_temp.cod('r4', $s$select public.admin_usuario_concluir_redefinicao('a5100000-0000-4000-8000-0000000000a1', 'a5100000-0000-4000-8000-0000000000a1')$s$, 'P0001', 'si mesmo');
  perform pg_temp.cod('r5', $s$select public.admin_usuario_concluir_redefinicao('a5100000-0000-4000-8000-0000000000a1', 'a5100000-0000-4000-8000-0000000000ff')$s$, 'P0001', 'Usuário não encontrado');
  perform pg_temp.ok((select count(*) from public.auditoria_usuarios where acao = 'redefinir_senha' and autor_id = a1) = 0, 'r6', 'falha auditou');

  v := public.admin_usuario_concluir_redefinicao(a1, 'a5100000-0000-4000-8000-0000000000f1');
  perform pg_temp.ok((select trocar_senha from public.perfis where id = 'a5100000-0000-4000-8000-0000000000f1'), 'r7', 'trocar_senha não ligado');
  perform pg_temp.ok((select count(*) from public.senhas_provisorias where perfil_id = 'a5100000-0000-4000-8000-0000000000f1') = 1, 'r8', 'marca');
  perform pg_temp.ok((select count(*) from public.auditoria_usuarios
                       where acao = 'redefinir_senha' and autor_id = a1 and alvo_id = 'a5100000-0000-4000-8000-0000000000f1'
                         and detalhes ? 'sessoes_encerradas') = 1, 'r9', 'auditoria de redefinir');
  if sess then
    perform pg_temp.ok(v = 2, 'r10', format('esperava 2 sessões encerradas, veio %s', v));
    perform pg_temp.ok((select count(*) from auth.sessions where user_id = 'a5100000-0000-4000-8000-0000000000f1') = 0, 'r11', 'sessões de f1 ficaram');
    perform pg_temp.ok((select count(*) from auth.refresh_tokens where user_id = 'a5100000-0000-4000-8000-0000000000f1') = 0, 'r12', 'refresh tokens de f1 ficaram');
    perform pg_temp.ok((select count(*) from auth.sessions where user_id = 'a5100000-0000-4000-8000-0000000000c1') = 1, 'r13', 'sessão de outro usuário apagada');
    perform pg_temp.ok((select count(*) from auth.refresh_tokens where user_id = 'a5100000-0000-4000-8000-0000000000c1') = 1, 'r14', 'token de outro usuário apagado');
  else
    raise notice 'AVISO [r10-r14] sessões não conferidas (retorno = %)', v;
  end if;
  raise notice 'OK [r] redefinição: autor admin ativo, alvo ativo e diferente do autor, trocar_senha, marca, sessões encerradas, auditoria';
end $$;
reset role;
set local request.jwt.claims = '';

-- f1 (com senha provisória) não conclui sem trocar a senha de fato
set local role authenticated;
set local request.jwt.claims = '{"sub":"a5100000-0000-4000-8000-0000000000f1","role":"authenticated"}';
do $$ begin perform pg_temp.cod('r15', 'select public.senha_trocada()', 'P0001', 'Defina uma nova senha'); end $$;
reset role;
set local request.jwt.claims = '';

-- ============================================================================ admin a1 (app)
set local role authenticated;
set local request.jwt.claims = '{"sub":"a5100000-0000-4000-8000-0000000000a1","role":"authenticated"}';
do $$
begin
  perform pg_temp.ok(pg_temp.n($s$select 1 from public.auditoria_usuarios where autor_id = 'a5100000-0000-4000-8000-0000000000a1'$s$) = 3, 'a1', 'admin deve ler a auditoria (2 criar + 1 redefinir)');
  perform pg_temp.erro('a2', 'update public.auditoria_usuarios set acao = ''criar''', 'permission denied');
  perform pg_temp.erro('a3', 'delete from public.auditoria_usuarios', 'permission denied');
  perform pg_temp.erro('a4', $s$insert into public.auditoria_usuarios (autor_id, alvo_id, acao) values ('a5100000-0000-4000-8000-0000000000a1', 'a5100000-0000-4000-8000-0000000000c1', 'criar')$s$, 'permission denied');
  perform pg_temp.erro('a5', 'select count(*) from public.senhas_provisorias', 'permission denied');
  perform pg_temp.erro('a6', $s$select public.admin_usuario_concluir_redefinicao('a5100000-0000-4000-8000-0000000000a1', 'a5100000-0000-4000-8000-0000000000c1')$s$, 'permission denied');
  -- admin liga/desliga trocar_senha de outro perfil pelo app
  update public.perfis set trocar_senha = true where id = 'a5100000-0000-4000-8000-0000000000c1';
  perform pg_temp.ok((select trocar_senha from public.perfis where id = 'a5100000-0000-4000-8000-0000000000c1'), 'a7', 'admin não ligou trocar_senha');
  update public.perfis set trocar_senha = false where id = 'a5100000-0000-4000-8000-0000000000c1';
  raise notice 'OK [a] admin lê a auditoria, não altera nem grava nela; gerencia trocar_senha';
end $$;
reset role;
set local request.jwt.claims = '';

-- coordenador não lê auditoria
set local role authenticated;
set local request.jwt.claims = '{"sub":"a5100000-0000-4000-8000-0000000000c1","role":"authenticated"}';
do $$
declare n int;
begin
  perform pg_temp.ok(pg_temp.n('select 1 from public.auditoria_usuarios') = 0, 'co1', 'coordenador leu auditoria');
  -- coordenador não edita perfil alheio (RLS: 0 linhas)
  update public.perfis set nome = 'X' where id = 'a5100000-0000-4000-8000-0000000000f1';
  get diagnostics n = row_count;
  perform pg_temp.ok(n = 0, 'co2', 'coordenador alterou perfil alheio');
  raise notice 'OK [co] coordenador não lê auditoria nem altera perfil alheio';
end $$;
reset role;
set local request.jwt.claims = '';

-- ============================================================================ imutabilidade (até pelo SQL Editor e service_role)
do $$
begin
  perform pg_temp.erro('m1', 'update public.auditoria_usuarios set detalhes = null', 'não pode ser alterada nem apagada');
  perform pg_temp.erro('m2', 'delete from public.auditoria_usuarios', 'não pode ser alterada nem apagada');
  perform pg_temp.erro('m3', 'truncate public.auditoria_usuarios', 'não pode ser apagado');
  perform pg_temp.erro('m4', $s$insert into public.auditoria_usuarios (autor_id, alvo_id, acao, detalhes) values ('a5100000-0000-4000-8000-0000000000a1', 'a5100000-0000-4000-8000-0000000000c1', 'criar', '{"senha":"x"}')$s$, 'auditoria_usuarios_detalhes_check');
  perform pg_temp.erro('m5', $s$insert into public.auditoria_usuarios (autor_id, alvo_id, acao, detalhes) values ('a5100000-0000-4000-8000-0000000000a1', 'a5100000-0000-4000-8000-0000000000c1', 'criar', '{"email":"x"}')$s$, 'auditoria_usuarios_detalhes_check');
  perform pg_temp.erro('m6', $s$insert into public.auditoria_usuarios (autor_id, alvo_id, acao) values ('a5100000-0000-4000-8000-0000000000a1', 'a5100000-0000-4000-8000-0000000000c1', 'excluir')$s$, 'auditoria_usuarios_acao_check');
  -- usuário auditado não pode ser apagado (desative em vez de excluir)
  perform pg_temp.erro('m7', $s$delete from auth.users where id = 'a5100000-0000-4000-8000-0000000000b1'$s$, 'auditoria_usuarios');
  raise notice 'OK [m] auditoria imutável (update/delete/truncate), sem senha/e-mail em detalhes, alvo auditado não é apagado';
end $$;
set local role service_role;
set local request.jwt.claims = '{"role":"service_role"}';
do $$
begin
  perform pg_temp.erro('m8', 'delete from public.auditoria_usuarios', null);
  perform pg_temp.erro('m9', 'update public.auditoria_usuarios set detalhes = null', null);
  raise notice 'OK [m] service_role também não altera a auditoria';
end $$;
reset role;
set local request.jwt.claims = '';

-- ============================================================================ grants / estrutura
do $$
declare
  f regprocedure;
begin
  perform pg_temp.ok((select relrowsecurity from pg_class where oid = 'public.auditoria_usuarios'::regclass), 'g1', 'RLS auditoria');
  perform pg_temp.ok((select relrowsecurity from pg_class where oid = 'public.senhas_provisorias'::regclass), 'g2', 'RLS marcas');
  perform pg_temp.ok(not has_table_privilege('anon', 'public.auditoria_usuarios', 'select'), 'g3');
  perform pg_temp.ok(not has_table_privilege('authenticated', 'public.auditoria_usuarios', 'insert,update,delete,truncate'), 'g4');
  perform pg_temp.ok(not has_table_privilege('authenticated', 'public.senhas_provisorias', 'select,insert,update,delete'), 'g5');
  perform pg_temp.ok(has_function_privilege('authenticated', 'public.senha_trocada()', 'execute'), 'g6');
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'public'::regnamespace
            and p.proname in ('senha_trocada', '_marca_senha', '_senha_provisoria_vigente', '_admin_usuario_exige_autor', 'admin_usuario_concluir_cadastro',
                              'admin_usuario_concluir_redefinicao', 'auditoria_usuarios_imutavel', 'perfis_protege_campos') loop
    perform pg_temp.ok(not has_function_privilege('anon', f, 'execute'), 'g-anon', f::text);
    if f::text not like '%senha_trocada%' then
      perform pg_temp.ok(not has_function_privilege('authenticated', f, 'execute'), 'g-auth', f::text);
    end if;
  end loop;
  perform pg_temp.ok(has_function_privilege('service_role', 'public.admin_usuario_concluir_cadastro(uuid,uuid,text,text,text,text,uuid)', 'execute'), 'g7');
  perform pg_temp.ok(has_function_privilege('service_role', 'public.admin_usuario_concluir_redefinicao(uuid,uuid)', 'execute'), 'g8');
  perform pg_temp.ok((select bool_and(p.prosecdef and p.proconfig @> array['search_path=""']) from pg_proc p
                       where p.pronamespace = 'public'::regnamespace
                         and p.proname in ('senha_trocada', '_marca_senha', '_senha_provisoria_vigente', '_admin_usuario_exige_autor', 'admin_usuario_concluir_cadastro', 'admin_usuario_concluir_redefinicao')), 'g9', 'definer + search_path vazio');
  perform pg_temp.ok(not exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and has_function_privilege('anon', p.oid, 'execute')), 'g10', 'alguma função executável por anon');
  raise notice 'OK [g] grants v5.1: nada para anon, authenticated só senha_trocada, service_role só as duas RPCs da função';
end $$;

do $$ begin raise notice 'OK [fim] v5_1_test.sql concluído sem falhas (tudo será desfeito pelo ROLLBACK)'; end $$;

rollback;
