#!/usr/bin/env bash
# Backup completo do banco Supabase, cifrado com GPG (AES-256) antes de sair do runner.
#
# Entrada (variáveis de ambiente):
#   SUPABASE_DB_URL    connection string do Session pooler (secret do environment 'backup')
#   BACKUP_PASSPHRASE  senha do backup, >= 32 caracteres (secret do environment 'backup')
#   SAIDA              pasta onde ficam o .tar.gpg e o .sha256 (padrão: ./saida-backup)
#   RUN_ID             id da execução (opcional; vai no manifesto)
# Saída: $SAIDA/backup-AAAA-MM-DD.tar.gpg, $SAIDA/backup-AAAA-MM-DD.tar.gpg.sha256 e
#        $SAIDA/resumo.json (só números: tamanhos, sha256, contagens) para registros_operacao.
# Nada de dados pessoais ou segredos é impresso. Arquivos em claro são apagados (shred).
#
# Conteúdo do .tar (dentro da cifra):
#   roles.sql, schema.sql, data.sql (inclui auth.users e metadados do Storage),
#   auth_storage.sql (triggers em auth.* e políticas do Storage), manifest.json.
DIR_SCRIPTS="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=lib.sh
source "$DIR_SCRIPTS/lib.sh"

SAIDA="${SAIDA:-$PWD/saida-backup}"
DATA="$(TZ=America/Fortaleza date +%F)"
NOME="backup-$DATA"
BASE_TMP="${RUNNER_TEMP:-${TMPDIR:-/tmp}}"
TRAB="$(mktemp -d "$BASE_TMP/bkp.XXXXXXXX")"
PASTA="$TRAB/$NOME"
LOG_CLI="$TRAB/cli.log"
mkdir -p "$PASTA" "$SAIDA"

limpar() {
  apagar_seguro "$TRAB"
}
trap limpar EXIT

exigir_passphrase
carregar_pg_env
garantir_psql

# Mostra o fim do log do CLI em caso de falha, removendo qualquer URL de conexão
# (a senha também está mascarada pelo GitHub). pg_dump não imprime linhas de dados.
falha_cli() {
  erro "$1"
  if [[ -s "$LOG_CLI" ]]; then
    sed -E 's#postgres(ql)?://[^[:space:]]+#postgresql://***#g' "$LOG_CLI" | tail -n 15
  fi
  exit 1
}

# 1. Informações do servidor (versão e tamanho) — só números.
info "Conectando ao banco (Session pooler)..."
if ! INFO="$(psql_q -F ' ' -c "select current_setting('server_version_num'), pg_database_size(current_database())" 2>"$LOG_CLI")"; then
  falha_cli "Não foi possível conectar ao banco. Confira o secret SUPABASE_DB_URL (Session pooler, senha URL-encoded)."
fi
read -r VERSAO_NUM BANCO_BYTES <<<"$INFO"
MAJOR=$(( VERSAO_NUM / 10000 ))
info "Postgres $MAJOR; tamanho do banco: $(( BANCO_BYTES / 1048576 )) MB de 500 MB."
if (( BANCO_BYTES > 400 * 1048576 )); then
  aviso "Banco acima de 400 MB (limite do plano Free: 500 MB)."
fi

# 2. Dump oficial (Supabase CLI). O CLI escolhe a imagem do pg_dump pelo
#    major_version do config.toml: usamos um projeto vazio com a versão do servidor.
CLI_DIR="$TRAB/cli"
mkdir -p "$CLI_DIR"
(
  cd "$CLI_DIR"
  supabase init </dev/null >>"$LOG_CLI" 2>&1
  sed -i -E "s/^major_version = .*/major_version = ${MAJOR}/" supabase/config.toml
) || falha_cli "Falha ao preparar o Supabase CLI."

# Tabelas de sessão/tokens/log de auditoria do Auth ficam fora (LGPD: minimização;
# tokens de sessão não devem circular em backups; após restaurar, todos entram de novo).
EXCLUIR_DADOS="auth.sessions,auth.refresh_tokens,auth.mfa_amr_claims,auth.flow_state,auth.one_time_tokens,auth.audit_log_entries"

dump() {
  local descricao="$1"; shift
  info "Exportando $descricao..."
  if ! (cd "$CLI_DIR" && supabase db dump --db-url "$SUPABASE_DB_URL" "$@" >>"$LOG_CLI" 2>&1); then
    falha_cli "Falha ao exportar $descricao (supabase db dump)."
  fi
}
dump "papéis"  -f "$PASTA/roles.sql"  --role-only
dump "schema"  -f "$PASTA/schema.sql"
dump "dados"   -f "$PASTA/data.sql"   --data-only --use-copy -x "$EXCLUIR_DADOS"

for f in roles.sql schema.sql data.sql; do
  [[ -s "$PASTA/$f" ]] || falha_cli "Arquivo $f vazio ou ausente após o dump."
done

# 3. Objetos em auth/storage que o dump de schema não leva.
info "Exportando triggers de auth e políticas do Storage..."
if ! psql_q -f "$DIR_SCRIPTS/extras_auth_storage.sql" >"$PASTA/auth_storage.sql" 2>"$LOG_CLI"; then
  falha_cli "Falha ao exportar triggers/políticas de auth/storage."
fi
N_TRIGGERS=$(grep -c '^CREATE .*TRIGGER ' "$PASTA/auth_storage.sql" || true)
N_POLITICAS=$(grep -c '^create policy ' "$PASTA/auth_storage.sql" || true)

# 4. Assinatura dos privilégios de anon/authenticated (comparada no teste de restauração).
if ! ACL="$(psql_q -f "$DIR_SCRIPTS/assinatura_acl.sql" 2>"$LOG_CLI" | tail -n 1)"; then
  falha_cli "Falha ao calcular a assinatura de privilégios."
fi

# 5. Manifesto (sem dados pessoais): contagens tiradas do próprio data.sql.
if ! CONTAGENS="$(contar_copy "$PASTA/data.sql")"; then
  falha_cli "data.sql malformado (bloco COPY sem terminador)."
fi
echo "$CONTAGENS" | jq -e 'type == "object" and (keys | map(startswith("public.")) | any)' >/dev/null \
  || falha_cli "data.sql sem tabelas do schema public (dump incompleto?)."

jq -n \
  --arg data "$DATA" \
  --arg gerado_em "$(date -u +%FT%TZ)" \
  --arg run_id "${RUN_ID:-}" \
  --argjson versao_num "$VERSAO_NUM" \
  --argjson major "$MAJOR" \
  --argjson banco_bytes "$BANCO_BYTES" \
  --argjson contagens "$CONTAGENS" \
  --arg acl "$ACL" \
  --argjson triggers "$N_TRIGGERS" \
  --argjson politicas "$N_POLITICAS" \
  --arg cli "$(supabase --version 2>/dev/null | head -n 1)" \
  '{formato: 1, data: $data, gerado_em: $gerado_em, run_id: $run_id,
    postgres: {versao_num: $versao_num, major: $major}, banco_bytes: $banco_bytes,
    contagens: $contagens, assinatura_acl: $acl,
    auth_storage: {triggers: $triggers, politicas: $politicas},
    supabase_cli: $cli,
    arquivos: ["roles.sql", "schema.sql", "data.sql", "auth_storage.sql"]}' >"$PASTA/manifest.json"

# 6. Empacota, cifra e calcula o hash.
info "Compactando e cifrando (AES-256)..."
tar -C "$TRAB" -czf "$TRAB/$NOME.tar.gz" "$NOME"
cifrar "$TRAB/$NOME.tar.gz" "$SAIDA/$NOME.tar.gpg"
apagar_seguro "$TRAB/$NOME.tar.gz" "$PASTA"

# Confere que o arquivo cifrado abre com a senha (sem gravar em claro no disco).
printf '%s' "$BACKUP_PASSPHRASE" | gpg --batch --quiet --no-tty --pinentry-mode loopback \
  --passphrase-fd 0 --decrypt "$SAIDA/$NOME.tar.gpg" 2>/dev/null | tar -tzf - >/dev/null \
  || { erro "O arquivo cifrado não pôde ser conferido."; exit 1; }

( cd "$SAIDA" && sha256sum "$NOME.tar.gpg" >"$NOME.tar.gpg.sha256" )
SHA="$(cut -d' ' -f1 "$SAIDA/$NOME.tar.gpg.sha256")"
BYTES="$(stat -c %s "$SAIDA/$NOME.tar.gpg")"

jq -n --arg run_id "${RUN_ID:-}" --arg sha "$SHA" --arg nome "$NOME.tar.gpg" \
  --argjson arquivo_bytes "$BYTES" --argjson banco_bytes "$BANCO_BYTES" \
  --argjson contagens "$CONTAGENS" --argjson major "$MAJOR" \
  '{run_id: $run_id, arquivo: $nome, arquivo_bytes: $arquivo_bytes, sha256: $sha,
    banco_bytes: $banco_bytes, postgres_major: $major, contagens: $contagens}' >"$SAIDA/resumo.json"

info "Backup pronto: $NOME.tar.gpg ($(( BYTES / 1024 )) KB), sha256 $SHA"
info "Tabelas: $(echo "$CONTAGENS" | jq -r 'to_entries | map("\(.key)=\(.value)") | join(", ")')"
if [[ -n "${GITHUB_OUTPUT:-}" ]]; then
  { echo "nome=$NOME"; echo "sha256=$SHA"; } >>"$GITHUB_OUTPUT"
fi
