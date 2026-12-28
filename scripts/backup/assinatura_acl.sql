-- Assinatura dos privilégios (GRANTs) de anon / authenticated / PUBLIC no schema public.
-- Saída: uma linha "<md5> <quantidade de itens>". Não contém dados pessoais.
--
-- Usada pelo backup (banco real -> manifest.json) e pelo teste de restauração
-- (banco restaurado). Se a assinatura diferir, a restauração deu a anon/authenticated
-- privilégios diferentes dos de produção — por exemplo, porque o banco de destino
-- aplicou os "default privileges" do Supabase (GRANT ALL a anon) ao recriar as
-- tabelas/funções. Ver scripts/backup/pre_restauracao.sql.
set search_path to pg_catalog;

with objetos as (
  select 'tabela' as tipo,
         c.oid::regclass::text as nome,
         coalesce(c.relacl, acldefault(case when c.relkind = 'S' then 's'::"char" else 'r'::"char" end, c.relowner)) as acl
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public'
     and c.relkind in ('r', 'p', 'v', 'm', 'S', 'f')
     and not exists (select 1 from pg_depend d where d.classid = 'pg_class'::regclass and d.objid = c.oid and d.deptype = 'e')
  union all
  select 'funcao',
         p.oid::regprocedure::text,
         coalesce(p.proacl, acldefault('f'::"char", p.proowner))
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public'
     and not exists (select 1 from pg_depend d where d.classid = 'pg_proc'::regclass and d.objid = p.oid and d.deptype = 'e')
),
itens as (
  select o.tipo, o.nome,
         case when a.grantee = 0 then 'PUBLIC' else pg_get_userbyid(a.grantee) end as quem,
         a.privilege_type as priv
    from objetos o
   cross join lateral aclexplode(o.acl) a
)
select md5(coalesce(string_agg(format('%s %s %s %s', tipo, nome, quem, priv), E'\n'
                               order by tipo, nome, quem, priv), ''))
       || ' ' || count(*)
  from itens
 where quem in ('PUBLIC', 'anon', 'authenticated');
