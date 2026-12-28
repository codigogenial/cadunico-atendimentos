#!/usr/bin/env bash
# Teste de restauração: baixa o backup mais recente (artifact do workflow Backup),
# confere o sha256, decifra, sobe um Supabase LOCAL descartável no runner, restaura
# e roda scripts/backup/sanidade.sql. Não usa nem conhece a credencial do banco real.
#
# Entrada: BACKUP_PASSPHRASE; GH_TOKEN + GITHUB_REPOSITORY (para baixar o artifact)
#          ou ARQUIVO=/caminho/backup-AAAA-MM-DD.tar.gpg (teste com arquivo já baixado).
# Saída no log: só datas, tamanhos, contagens e "OK"/"FALHOU: ...".
DIR_SCRIPTS="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=lib.sh
source "$DIR_SCRIPTS/lib.sh"

BASE_TMP="${RUNNER_TEMP:-${TMPDIR:-/tmp}}"
TRAB="$(mktemp -d "$BASE_TMP/rst.XXXXXXXX")"
PROJETO="restauracao"
CONTAINER="supabase_db_${PROJETO}"

limpar() {
  if [[ -f "$TRAB/cli/supabase/config.toml" ]]; then
    (cd "$TRAB/cli" && supabase stop --no-backup >/dev/null 2>&1) || true
  fi
  apagar_seguro "$TRAB"
}
trap limpar EXIT

exigir_passphrase

# 1. Localiza e baixa o artifact do último backup bem-sucedido (branch main).
if [[ -z "${ARQUIVO:-}" ]]; then
  : "${GITHUB_REPOSITORY:?GITHUB_REPOSITORY ausente}"
  RUN="$(gh run list -R "$GITHUB_REPOSITORY" --workflow backup.yml --branch main --status success \
           --limit 1 --json databaseId,createdAt -q '.[0] | "\(.databaseId) \(.createdAt)"')"
  if [[ -z "$RUN" ]]; then
    erro "Nenhuma execução bem-sucedida do workflow Backup encontrada."
    exit 1
  fi
  read -r RUN_ID CRIADO <<<"$RUN"
  info "Backup escolhido: execução $RUN_ID de $CRIADO"
  if ! gh run download "$RUN_ID" -R "$GITHUB_REPOSITORY" -D "$TRAB/artifact" >/dev/null 2>&1; then
    erro "Não foi possível baixar o artifact da execução $RUN_ID (expirado após 90 dias?)."
    exit 1
  fi
  ARQUIVO="$(find "$TRAB/artifact" -type f -name 'backup-*.tar.gpg' | sort | tail -n 1)"
  [[ -n "$ARQUIVO" ]] || { erro "Artifact sem arquivo backup-*.tar.gpg."; exit 1; }
  IDADE=$(( ( $(date +%s) - $(date -d "$CRIADO" +%s) ) / 86400 ))
  if (( IDADE > 8 )); then
    aviso "O backup mais recente tem $IDADE dias (esperado: semanal). Verifique o workflow Backup."
  fi
fi

# 2. Integridade (sha256) e decifragem.
if [[ -f "$ARQUIVO.sha256" ]]; then
  ( cd "$(dirname "$ARQUIVO")" && sha256sum --quiet -c "$(basename "$ARQUIVO").sha256" ) \
    || { erro "sha256 não confere: arquivo corrompido ou adulterado."; exit 1; }
  info "sha256 conferido."
else
  aviso "Arquivo .sha256 não encontrado ao lado do backup; integridade garantida só pela cifra (MDC)."
fi

if ! decifrar "$ARQUIVO" "$TRAB/backup.tar.gz" 2>/dev/null; then
  erro "Não foi possível decifrar: BACKUP_PASSPHRASE diferente da usada no backup, ou arquivo danificado."
  exit 1
fi
mkdir -p "$TRAB/x"
tar -C "$TRAB/x" --no-same-owner --no-same-permissions -xzf "$TRAB/backup.tar.gz"
apagar_seguro "$TRAB/backup.tar.gz"
PASTA="$(find "$TRAB/x" -mindepth 1 -maxdepth 1 -type d -name 'backup-*' | head -n 1)"
for f in manifest.json roles.sql schema.sql data.sql auth_storage.sql; do
  [[ -f "$PASTA/$f" ]] || { erro "Backup incompleto: falta $f."; exit 1; }
done
MANIFESTO="$PASTA/manifest.json"
MAJOR="$(jq -r '.postgres.major' "$MANIFESTO")"
info "Backup de $(jq -r '.data' "$MANIFESTO"); Postgres $MAJOR; banco $(( $(jq -r '.banco_bytes' "$MANIFESTO") / 1048576 )) MB."

# As contagens do manifesto devem bater com o data.sql (detecta manifesto trocado).
if [[ "$(contar_copy "$PASTA/data.sql" | jq -S -c .)" != "$(jq -S -c '.contagens' "$MANIFESTO")" ]]; then
  erro "Contagens do manifesto não batem com o data.sql do próprio backup."
  exit 1
fi

case "$MAJOR" in
  15|17) ;;
  *) erro "Postgres $MAJOR não suportado pelo Supabase local (15 ou 17)."; exit 1 ;;
esac

# 3. Supabase local descartável (só banco + Auth + Storage, que criam os schemas auth/storage).
mkdir -p "$TRAB/cli"
cd "$TRAB/cli"
supabase init </dev/null >/dev/null 2>&1
sed -i -E "s/^project_id = .*/project_id = \"${PROJETO}\"/; s/^major_version = .*/major_version = ${MAJOR}/" supabase/config.toml
info "Iniciando Supabase local (Postgres $MAJOR)..."
if ! supabase start -x realtime,imgproxy,mailpit,postgres-meta,studio,edge-runtime,logflare,vector,supavisor \
      >"$TRAB/start.log" 2>&1; then
  erro "Falha ao iniciar o Supabase local."
  tail -n 20 "$TRAB/start.log"
  exit 1
fi

# psql dentro do container do banco (cliente com a mesma versão do servidor).
psql_local() {
  docker exec -i -e PGPASSWORD=postgres "$CONTAINER" \
    psql -X -q -A -t -v ON_ERROR_STOP=1 -h 127.0.0.1 -p 5432 -U postgres -d postgres "$@"
}

# 4. Restauração (procedimento oficial + pré e pós do projeto), numa única transação.
# roles.sql do Supabase hospedado traz "ALTER ROLE ... SET <parâmetro>" (ex.: log_min_messages,
# statement_timeout) que só superusuário pode definir; o role postgres do Supabase não é
# superusuário, então essas linhas abortariam a restauração. São configurações de sessão
# por papel, sem dados nem privilégios: ficam de fora (os papéis padrão já vêm configurados
# pelo próprio Supabase). Mostramos só os nomes dos parâmetros ignorados.
grep -Eiv '^[[:space:]]*ALTER ROLE .* SET ' "$PASTA/roles.sql" >"$PASTA/roles_filtrado.sql" || true
ignoradas="$(grep -Eic '^[[:space:]]*ALTER ROLE .* SET ' "$PASTA/roles.sql" || true)"
if [[ "${ignoradas:-0}" -gt 0 ]]; then
  params="$(grep -Eio '^[[:space:]]*ALTER ROLE .* SET "?[a-z_.]+' "$PASTA/roles.sql" \
            | grep -Eio '[a-z_.]+$' | sort -u | tr '\n' ' ')"
  aviso "Ignoradas $ignoradas configuração(ões) de papel que exigem superusuário: $params"
fi
info "Restaurando..."
if ! cat "$DIR_SCRIPTS/pre_restauracao.sql" \
         "$PASTA/roles_filtrado.sql" \
         "$PASTA/schema.sql" \
         <(printf '\nSET session_replication_role = replica;\n') \
         "$PASTA/data.sql" \
         <(printf '\nSET session_replication_role = DEFAULT;\n') \
         "$PASTA/auth_storage.sql" \
     | psql_local --single-transaction >"$TRAB/restore.log" 2>&1; then
  erro "A restauração falhou. Mensagem do Postgres (sem dados):"
  # Mostra só linhas de ERRO/CONTEXTO, cortadas (COPY com erro poderia citar uma linha de dados).
  grep -E '^(psql:|ERROR|ERRO)' "$TRAB/restore.log" | cut -c1-160 | head -n 5
  exit 1
fi
info "Restauração concluída."

# 5. Sanidade: contagens, RLS, funções, grants de anon/authenticated, triggers e políticas.
info "Verificando sanidade..."
rc=0
psql_local \
  -v contagens="$(jq -c '.contagens' "$MANIFESTO")" \
  -v triggers_esperados="$(jq -r '.auth_storage.triggers' "$MANIFESTO")" \
  -v politicas_esperadas="$(jq -r '.auth_storage.politicas' "$MANIFESTO")" \
  <"$DIR_SCRIPTS/sanidade.sql" >"$TRAB/sanidade.log" 2>&1 || rc=$?
grep -E '^(OK|FALHOU)' "$TRAB/sanidade.log" | cut -c1-200 || true
if (( rc != 0 )); then
  grep -E '^(psql:|ERROR|ERRO)' "$TRAB/sanidade.log" | grep -v 'Sanidade:' | cut -c1-160 | head -n 3 || true
  erro "FALHOU: a verificação de sanidade encontrou problemas."
  exit 1
fi

ACL_ESPERADA="$(jq -r '.assinatura_acl' "$MANIFESTO")"
ACL_RESTAURADA="$(psql_local <"$DIR_SCRIPTS/assinatura_acl.sql" | tail -n 1)"
if [[ "$ACL_ESPERADA" != "$ACL_RESTAURADA" ]]; then
  erro "FALHOU: privilégios de anon/authenticated diferentes dos de produção (esperado $ACL_ESPERADA, restaurado $ACL_RESTAURADA)."
  exit 1
fi
info "Privilégios de anon/authenticated idênticos aos de produção."
info "RESTAURAÇÃO TESTADA: OK"
