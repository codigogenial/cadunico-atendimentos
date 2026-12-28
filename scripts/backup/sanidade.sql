-- Verificação de sanidade de um banco RESTAURADO a partir do backup.
-- Uso (psql): -v contagens='<json do manifest>' -v triggers_esperados=N -v politicas_esperadas=N
-- Imprime só "FALHOU: <motivo>" por problema (nomes de tabela e números — nunca dados)
-- e termina com erro se houver qualquer falha; senão imprime "OK".
\set ON_ERROR_STOP on
\pset tuples_only on
\pset format unaligned
\pset footer off
set search_path to pg_catalog;

create temp table _falhas (ordem serial, item text not null);

-- 1. Contagem de linhas = manifesto (public.*, auth.users, storage.buckets/objects).
create temp table _esperado as
select key as tabela, value::bigint as n
  from jsonb_each_text(:'contagens'::jsonb);

insert into _falhas (item)
select 'manifesto sem contagens de tabelas do schema public'
 where not exists (select 1 from _esperado where tabela like 'public.%');

insert into _falhas (item)
select format('contagem %s: esperado %s, restaurado %s', e.tabela, e.n, coalesce(r.n::text, 'tabela ausente'))
  from _esperado e
 cross join lateral (
   select case
            when to_regclass(format('%I.%I', split_part(e.tabela, '.', 1), split_part(e.tabela, '.', 2))) is null then null
            else (xpath('/row/c/text()',
                        query_to_xml(format('select count(*) as c from %I.%I',
                                            split_part(e.tabela, '.', 1), split_part(e.tabela, '.', 2)),
                                     false, true, '')))[1]::text::bigint
          end as n
 ) r
 where r.n is distinct from e.n
 order by e.tabela;

-- 2. RLS ligada em todas as tabelas do schema public.
insert into _falhas (item)
select format('RLS desligada em %s', c.oid::regclass)
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
 where n.nspname = 'public' and c.relkind in ('r', 'p') and not c.relrowsecurity
 order by 1;

-- 3. Funções-chave existem.
insert into _falhas (item)
select format('função ausente: public.%s', f)
  from unnest(array['hoje', 'meu_papel', 'meu_cras', 'salvar_atendimento', 'excluir_atendimento',
                    'solicitar_correcao', 'revisar_correcao', 'relatorio_atendimentos',
                    'handle_new_user', 'perfis_protege_campos']) as f
 where not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                    where n.nspname = 'public' and p.proname = f);

-- 4. anon sem nenhum privilégio em tabelas/sequências/funções do public
--    (detecta "default privileges" do Supabase aplicados na restauração).
insert into _falhas (item)
select format('anon tem privilégio em %s', c.oid::regclass)
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
 where n.nspname = 'public' and c.relkind in ('r', 'p', 'v', 'm', 'S', 'f')
   and exists (select 1 from aclexplode(c.relacl) a
                where a.grantee = (select oid from pg_roles where rolname = 'anon'))
 order by 1;

insert into _falhas (item)
select format('anon/PUBLIC executa %s', p.oid::regprocedure)
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public'
   and not exists (select 1 from pg_depend d where d.classid = 'pg_proc'::regclass and d.objid = p.oid and d.deptype = 'e')
   and exists (select 1 from aclexplode(coalesce(p.proacl, acldefault('f'::"char", p.proowner))) a
                where a.grantee = 0 or a.grantee = (select oid from pg_roles where rolname = 'anon'))
 order by 1;

-- 5. Funções internas não executáveis por authenticated.
insert into _falhas (item)
select format('authenticated executa função interna %s', p.oid::regprocedure)
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public'
   and (p.proname in ('atendimento_gravar_interno', 'handle_new_user', 'handle_user_email_change',
                      'perfis_protege_campos', 'perfis_normaliza', 'atendimentos_antes_gravar',
                      'perfis_protege_ultimo_admin', 'atendimentos_minimiza_historico',
                      -- v4
                      'metas_antes_gravar',
                      -- v5 (internas e de trigger; ausentes num backup anterior à v5 = ignoradas)
                      '_sql_editor', '_gestao_papel', '_gestao_contexto', '_gestao_exige_aberto',
                      '_ausencia_min_alterado', '_ausencia_autoriza', '_meta_autoriza', '_meta_gravar',
                      '_melhoria_visivel', '_meu_nome', '_mudancas_validas',
                      'v5_antes_gravar', 'v5_antes_gravar_autor', 'historico_sem_truncate',
                      'tipos_normaliza_marcadores', 'auditoria_gestao_registrar',
                      'auditoria_gestao_imutavel', 'melhoria_eventos_imutavel',
                      -- v5.1 (internas e só-service_role; ausentes num backup anterior à v5.1 = ignoradas)
                      '_marca_senha', '_senha_provisoria_vigente', '_admin_usuario_exige_autor',
                      'admin_usuario_concluir_cadastro', 'admin_usuario_concluir_redefinicao',
                      'auditoria_usuarios_imutavel')
        -- qualquer função de trigger do public também não deve ser executável pela API
        or p.prorettype = 'trigger'::regtype)
   and exists (select 1 from pg_roles where rolname = 'authenticated')
   and has_function_privilege('authenticated', p.oid, 'execute')
 order by 1;

-- 5b. v5: históricos imutáveis e escrita só por RPC (só quando a v5 já estava aplicada no backup).
insert into _falhas (item)
select format('trigger ausente: %s em %s', x.tg, x.tb)
  from (values ('auditoria_gestao_imutavel', 'auditoria_gestao'), ('auditoria_gestao_sem_truncate', 'auditoria_gestao'),
               ('melhoria_eventos_imutavel', 'melhoria_eventos'), ('melhoria_eventos_sem_truncate', 'melhoria_eventos'),
               ('metas_auditoria', 'metas'), ('ausencias_auditoria', 'ausencias'), ('feriados_auditoria', 'feriados')) as x(tg, tb)
 where to_regclass('public.' || x.tb) is not null
   and to_regclass('public.auditoria_gestao') is not null
   and not exists (select 1 from pg_trigger t where t.tgrelid = to_regclass('public.' || x.tb) and t.tgname = x.tg and not t.tgisinternal);

insert into _falhas (item)
select format('authenticated tem %s em %s', pr.priv, c.oid::regclass)
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
 cross join (values ('INSERT'), ('UPDATE'), ('DELETE'), ('TRUNCATE')) as pr(priv)
 where n.nspname = 'public'
   and c.relname in ('feriados', 'ausencias', 'auditoria_gestao', 'versoes', 'melhorias', 'melhoria_eventos',
                     'melhoria_leituras', 'versao_leituras', 'registros_operacao')
   and c.relkind = 'r'
   and exists (select 1 from pg_roles where rolname = 'authenticated')
   and has_table_privilege('authenticated', c.oid, pr.priv)
 order by 1;

insert into _falhas (item)
select format('authenticated tem %s em public.metas (escrita só por RPC desde a v5)', pr.priv)
  from (values ('INSERT'), ('UPDATE'), ('DELETE')) as pr(priv)
 where to_regclass('public.auditoria_gestao') is not null
   and exists (select 1 from pg_roles where rolname = 'authenticated')
   and to_regclass('public.metas') is not null
   and has_table_privilege('authenticated', to_regclass('public.metas'), pr.priv);

-- 5c. v5.1: auditoria de usuários imutável e marcas de senha provisória sem acesso pela API
--     (só quando a v5.1 já estava aplicada no backup).
insert into _falhas (item)
select format('trigger ausente: %s em auditoria_usuarios', x.tg)
  from (values ('auditoria_usuarios_imutavel'), ('auditoria_usuarios_sem_truncate')) as x(tg)
 where to_regclass('public.auditoria_usuarios') is not null
   and not exists (select 1 from pg_trigger t where t.tgrelid = to_regclass('public.auditoria_usuarios')
                      and t.tgname = x.tg and not t.tgisinternal);

insert into _falhas (item)
select format('authenticated tem %s em %s', pr.priv, pr.tb)
  from (values ('public.auditoria_usuarios', 'INSERT'), ('public.auditoria_usuarios', 'UPDATE'),
               ('public.auditoria_usuarios', 'DELETE'), ('public.auditoria_usuarios', 'TRUNCATE'),
               ('public.senhas_provisorias', 'SELECT'), ('public.senhas_provisorias', 'INSERT'),
               ('public.senhas_provisorias', 'UPDATE'), ('public.senhas_provisorias', 'DELETE')) as pr(tb, priv)
 where to_regclass(pr.tb) is not null
   and exists (select 1 from pg_roles where rolname = 'authenticated')
   and has_table_privilege('authenticated', to_regclass(pr.tb), pr.priv)
 order by 1;

-- 6. Triggers em auth/storage e políticas do Storage recriados (auth_storage.sql).
insert into _falhas (item)
select format('triggers em auth/storage: esperado %s, restaurado %s', :'triggers_esperados', x.n)
  from (select count(*) as n
          from pg_trigger t
          join pg_class c      on c.oid  = t.tgrelid
          join pg_namespace n  on n.oid  = c.relnamespace
          join pg_proc p       on p.oid  = t.tgfoid
          join pg_namespace pn on pn.oid = p.pronamespace
         where n.nspname in ('auth', 'storage') and not t.tgisinternal and pn.nspname = 'public') x
 where x.n <> (:'triggers_esperados')::bigint;

insert into _falhas (item)
select format('políticas em auth/storage: esperado %s, restaurado %s', :'politicas_esperadas', x.n)
  from (select count(*) as n
          from pg_policy pol
          join pg_class c     on c.oid = pol.polrelid
          join pg_namespace n on n.oid = c.relnamespace
         where n.nspname in ('auth', 'storage')) x
 where x.n <> (:'politicas_esperadas')::bigint;

-- Resultado
select 'FALHOU: ' || item from _falhas order by ordem;
select 'OK' where not exists (select 1 from _falhas);

do $$
declare
  v_n int;
begin
  select count(*) into v_n from pg_temp._falhas;
  if v_n > 0 then
    raise exception 'Sanidade: % falha(s).', v_n;
  end if;
end;
$$;
