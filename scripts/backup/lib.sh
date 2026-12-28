# shellcheck shell=bash
# Funções comuns dos scripts de backup/restauração (carregar com `source`).
#
# Regras (docs/SECURITY.md, ADR-014):
#   - nunca `set -x`; nenhum segredo em argv de comando externo quando houver
#     alternativa (senha do GPG vai por stdin; senha do banco vai por PGPASSWORD);
#   - o log só mostra status, tamanhos e contagens — nunca linhas de dados;
#   - todo arquivo temporário nasce com permissão 600 (umask 077).

set -Eeuo pipefail
set +x
umask 077

# Mensagens para o log do Actions (anotações) ou para o terminal.
info() { printf '%s\n' "$*"; }
erro() {
  if [[ -n "${GITHUB_ACTIONS:-}" ]]; then
    printf '::error::%s\n' "$*"
  else
    printf 'ERRO: %s\n' "$*" >&2
  fi
}
aviso() {
  if [[ -n "${GITHUB_ACTIONS:-}" ]]; then
    printf '::warning::%s\n' "$*"
  else
    printf 'AVISO: %s\n' "$*" >&2
  fi
}

# Pede ao GitHub para esconder um valor em todos os logs seguintes.
mascarar() {
  local valor="${1:-}"
  if [[ -n "${GITHUB_ACTIONS:-}" && -n "$valor" ]]; then
    printf '::add-mask::%s\n' "$valor"
  fi
}

# Confere a senha do backup sem nunca imprimi-la.
exigir_passphrase() {
  if [[ -z "${BACKUP_PASSPHRASE:-}" ]]; then
    erro "Secret BACKUP_PASSPHRASE ausente (environment 'backup')."
    return 1
  fi
  if (( ${#BACKUP_PASSPHRASE} < 32 )); then
    erro "BACKUP_PASSPHRASE muito curta (mínimo 32 caracteres). Gere outra (docs/BACKUP.md)."
    return 1
  fi
  mascarar "$BACKUP_PASSPHRASE"
}

# Lê SUPABASE_DB_URL e exporta PGHOST/PGPORT/PGUSER/PGPASSWORD/PGDATABASE
# (assim o psql não recebe a senha por argv). A senha é decodificada do
# formato URL (%40 -> @ etc.) e mascarada no log.
carregar_pg_env() {
  if [[ -z "${SUPABASE_DB_URL:-}" ]]; then
    erro "Secret SUPABASE_DB_URL ausente (environment 'backup')."
    return 1
  fi
  mascarar "$SUPABASE_DB_URL"
  local exportes
  if ! exportes="$(python3 -I -c '
import os, shlex, sys
from urllib.parse import urlsplit, unquote
try:
    u = urlsplit(os.environ["SUPABASE_DB_URL"].strip())
    porta = u.port or 5432
except Exception:
    sys.exit("SUPABASE_DB_URL em formato inválido (veja docs/BACKUP.md).")
if u.scheme not in ("postgres", "postgresql") or not u.hostname or not u.username or u.password is None:
    sys.exit("SUPABASE_DB_URL em formato inválido: esperado postgresql://USUARIO:SENHA@HOST:5432/postgres")
v = {
    "PGHOST": u.hostname,
    "PGPORT": str(porta),
    "PGUSER": unquote(u.username),
    "PGPASSWORD": unquote(u.password),
    "PGDATABASE": unquote(u.path.lstrip("/")) or "postgres",
}
for k, x in v.items():
    print("export %s=%s" % (k, shlex.quote(x)))
')"; then
    erro "Não foi possível ler SUPABASE_DB_URL (formato). Veja docs/BACKUP.md, seção 'Secrets'."
    return 1
  fi
  eval "$exportes"
  mascarar "$PGPASSWORD"
  export PGSSLMODE=require PGCONNECT_TIMEOUT=20 PGAPPNAME=backup-github
  if [[ "$PGPORT" == "6543" ]]; then
    aviso "SUPABASE_DB_URL usa a porta 6543 (Transaction pooler). Use o Session pooler (porta 5432)."
  fi
  if [[ "$PGHOST" == db.*.supabase.co ]]; then
    aviso "SUPABASE_DB_URL usa a conexão direta (IPv6); o runner do GitHub pode não alcançá-la. Prefira o Session pooler."
  fi
}

# psql sem ler ~/.psqlrc, parando no primeiro erro, saída "crua".
psql_q() { psql -X -q -A -t -v ON_ERROR_STOP=1 "$@"; }

# Garante psql (cliente) no runner.
garantir_psql() {
  if ! command -v psql >/dev/null 2>&1; then
    info "Instalando o cliente psql..."
    sudo apt-get update -qq >/dev/null
    sudo apt-get install -y -qq postgresql-client >/dev/null
  fi
}

# Cifra $1 em $2 com GPG simétrico AES-256 (senha via stdin, nunca em argv).
cifrar() {
  local entrada="$1" saida="$2"
  printf '%s' "$BACKUP_PASSPHRASE" | gpg --batch --yes --quiet --no-tty \
    --pinentry-mode loopback --passphrase-fd 0 \
    --symmetric --cipher-algo AES256 \
    --s2k-mode 3 --s2k-digest-algo SHA512 --s2k-count 65011712 \
    --compress-algo none \
    --output "$saida" "$entrada"
}

# Decifra $1 em $2 (falha se a senha estiver errada ou o arquivo adulterado).
decifrar() {
  local entrada="$1" saida="$2"
  printf '%s' "$BACKUP_PASSPHRASE" | gpg --batch --yes --quiet --no-tty \
    --pinentry-mode loopback --passphrase-fd 0 \
    --decrypt --output "$saida" "$entrada"
}

# Apaga arquivos em claro (shred quando existir).
apagar_seguro() {
  local alvo
  for alvo in "$@"; do
    [[ -e "$alvo" ]] || continue
    if [[ -d "$alvo" ]]; then
      find "$alvo" -type f -exec sh -c 'command -v shred >/dev/null 2>&1 && shred -u -z -n 1 "$1" || rm -f "$1"' _ {} \;
      rm -rf "$alvo"
    else
      if command -v shred >/dev/null 2>&1; then shred -u -z -n 1 "$alvo"; else rm -f "$alvo"; fi
    fi
  done
}

# Conta as linhas de cada bloco COPY de um data.sql (formato texto do pg_dump)
# e imprime JSON {"schema.tabela": n, ...} com public.*, auth.users e storage.*.
# Contar a partir do próprio dump (e não do banco ao vivo) garante que o
# manifesto bate exatamente com o que foi salvo, mesmo com uso durante o dump.
contar_copy() {
  awk '
    BEGIN { dentro = 0; primeiro = 1; printf "{" }
    !dentro && /^COPY "[^"]+"\."[^"]+" .*FROM stdin;$/ {
      nome = $2; gsub(/"/, "", nome); n = 0; dentro = 1; next
    }
    dentro && $0 == "\\." {
      dentro = 0
      if (nome ~ /^public\./ || nome == "auth.users" || nome ~ /^storage\.(buckets|objects)$/) {
        printf "%s\"%s\":%d", (primeiro ? "" : ","), nome, n; primeiro = 0
      }
      next
    }
    dentro { n++ }
    END { printf "}\n"; if (dentro) exit 3 }
  ' "$1"
}
