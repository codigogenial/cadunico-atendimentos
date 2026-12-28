-- Gera (como texto SQL) os objetos do projeto que ficam nos schemas auth e storage
-- e que o `supabase db dump` NÃO inclui (ele exclui esses schemas do dump de schema):
--   * triggers em auth.* / storage.* que chamam funções do schema public
--     (ex.: on_auth_user_created -> public.handle_new_user);
--   * políticas RLS em storage.* / auth.* (ex.: avatares_* em storage.objects).
-- Sem esses objetos, um banco restaurado não cria o perfil de usuários novos e o
-- bucket de fotos fica sem regras. O resultado vai para auth_storage.sql dentro do
-- backup e é aplicado depois do data.sql. Não contém dados pessoais.
-- O script gerado é idempotente (drop ... if exists + create).
set search_path to pg_catalog;

select '-- auth_storage.sql: gerado pelo backup em ' || to_char(now(), 'YYYY-MM-DD"T"HH24:MI:SSOF');

select format('drop trigger if exists %I on %I.%I;', t.tgname, n.nspname, c.relname)
       || E'\n' || pg_get_triggerdef(t.oid) || ';'
  from pg_trigger t
  join pg_class c      on c.oid  = t.tgrelid
  join pg_namespace n  on n.oid  = c.relnamespace
  join pg_proc p       on p.oid  = t.tgfoid
  join pg_namespace pn on pn.oid = p.pronamespace
 where n.nspname in ('auth', 'storage')
   and not t.tgisinternal
   and pn.nspname = 'public'
 order by n.nspname, c.relname, t.tgname;

select format('drop policy if exists %I on %I.%I;', pol.polname, n.nspname, c.relname)
       || E'\n'
       || format('create policy %I on %I.%I as %s for %s to %s%s%s;',
                 pol.polname, n.nspname, c.relname,
                 case when pol.polpermissive then 'permissive' else 'restrictive' end,
                 case pol.polcmd when 'r' then 'select' when 'a' then 'insert'
                                 when 'w' then 'update' when 'd' then 'delete' else 'all' end,
                 (select string_agg(case when r = 0 then 'public' else quote_ident(pg_get_userbyid(r)) end, ', ' order by r)
                    from unnest(pol.polroles) as r),
                 case when pol.polqual is not null
                      then ' using (' || pg_get_expr(pol.polqual, pol.polrelid) || ')' else '' end,
                 case when pol.polwithcheck is not null
                      then ' with check (' || pg_get_expr(pol.polwithcheck, pol.polrelid) || ')' else '' end)
  from pg_policy pol
  join pg_class c     on c.oid = pol.polrelid
  join pg_namespace n on n.oid = c.relnamespace
 where n.nspname in ('auth', 'storage')
 order by n.nspname, c.relname, pol.polname;
