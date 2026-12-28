# Registro de decisões de arquitetura (ADR)

Formato curto: contexto · decisão · consequências. Decisões não são apagadas; quando mudam, um ADR novo
marca o anterior como "substituído por ADR-NNN". Contrato completo em `ARQUITETURA.md`.

---

## ADR-001 — Migrations só aditivas e idempotentes; exclusão = desativar (permanente)
- **Contexto:** dados de famílias vulneráveis e de produção da equipe; o usuário exige "os dados devem sempre ser preservados"; migrations são rodadas à mão no SQL Editor.
- **Decisão:** regras de ARQUITETURA 11.0: nunca editar migration aplicada; nada de `drop/rename/truncate` de dado; troca de índice único cria o novo antes de remover o antigo; FKs novas `on delete restrict`; cadastros são desativados; histórico imutável; backup manual antes de toda migration.
- **Consequências:** colunas obsoletas permanecem (marcadas por `comment`); consultas precisam filtrar `ativo`; o banco cresce um pouco mais.

## ADR-002 — Disponibilidade por dia (feriados + ausências) calculada no servidor
- **Contexto:** a meta proporcional da v4 (seg–sex) penaliza férias, atestados e feriados (G-E1/G-E2).
- **Decisão:** tabelas `feriados` e `ausencias`; dia disponível = `greatest(0, 1 − F − A)` (meio período 0,5); RPCs novas `dias_disponiveis` e `desempenho_metas` (security invoker) calculam meta ajustada, realizado, projeção e status. `desempenho_diario` da v4 fica intacta.
- **Consequências:** uma única fonte para tabela, "Minha meta", CSV, PDF e alertas; o cálculo em `lib/gestao.ts` deixa de valer para metas. Usa o CRAS atual do servidor (sem histórico de lotação).

## ADR-003 — Quem registra ausências; nunca dado de saúde
- **Contexto:** ausência reduz a meta (benefício a quem é registrado); atestado é dado sensível (LGPD).
- **Decisão:** admin registra para todos; coordenador para o seu CRAS, **exceto para si** (igual às metas). Categoria fechada; `saude` sem observação; observação com padrão de CID é recusada.
- **Consequências:** ausência do coordenador depende do admin. Funcionário só vê as próprias.

## ADR-004 — Fechamento de mês: metas no dia 1, ausências/feriados com carência até o dia 5
- **Contexto:** metas não podem ser reescritas depois do resultado; atestados chegam com atraso.
- **Decisão:** `periodo_encerrado()`; coordenador bloqueado em período encerrado; admin altera com motivo (10–500); toda alteração vai para `auditoria_gestao` (imutável, triggers AFTER).
- **Consequências:** correção tardia exige o admin. Prazo de carência é constante na função (mudar = migration nova). Ver pergunta Q2.

## ADR-005 — Metas: escrita só por RPC, meta por grupo, desativação no lugar de exclusão
- **Contexto:** a v4 grava `metas` direto via RLS, o que não permite exigir motivo nem auditar com contexto; G-E3 pede meta por grupo.
- **Decisão:** `metas.grupo` (exclusivo com `tipo_id`) e `metas.ativo`; novo índice único parcial `metas_unica_v5_idx` (… `coalesce(grupo,'')`) `where ativo` criado antes do `drop index if exists metas_unica_idx`; revogar insert/update/delete diretos; RPCs `salvar_meta`, `excluir_meta`, `salvar_metas_lote`; `metas_antes_gravar` recriada.
- **Consequências:** front v4 de metas para de gravar assim que a v5 é aplicada → publicar o front v5 logo depois (janela curta, sem efeito nos dados).

## ADR-006 — Indicadores sem incentivo errado
- **Decisão:** "% geral" só de metas `atendimentos` sem tipo/grupo; meta de horas informativa; "por hora cronometrada" com nota; cartão de cobertura do cronômetro.
- **Consequências:** mudança apenas de cliente; números da v4 mudam de rótulo, não de dado.

## ADR-007 — Relatório Mensal agregado no servidor
- **Contexto:** prestação de contas exige famílias distintas sem expor dado pessoal; contagem distinta não pode ser somada no cliente.
- **Decisão:** `resumo_mensal` (grouping por total/CRAS/grupo/tipo/marcador, 3 meses: atual, anterior, mesmo mês do ano anterior) e `resumo_mensal_equipe`, ambas security invoker. Família = dígitos do código familiar, senão NIS. `tipos_atendimento.marcadores text[]` para BPC/TSEE. "Observações da gestão" não são gravadas.
- **Consequências:** nenhum NIS/nome sai do banco para montar o PDF; família identificada de formas diferentes conta 2 (documentado).

## ADR-008 — "Precisa de atenção" calculado no servidor
- **Decisão:** `alertas_gestao` devolve alertas prontos (risco por projeção até ontem, dias disponíveis sem registro, queda > 25%, correções > 2 dias úteis, sem meta); o cliente só formata.
- **Consequências:** regras testáveis em SQL (`v5_test.sql`); uma chamada por abertura da Gestão.

## ADR-009 — Melhorias e Novidades no próprio Supabase
- **Contexto:** repositório público; pedidos podem conter dado pessoal por engano.
- **Decisão:** tabelas `melhorias`, `melhoria_eventos` (imutável), `melhoria_leituras`, `versoes`, `versao_leituras`; escrita só por RPC; máquina de estados no servidor; roteiro (planejada+) visível a todos; `solicitante_nome` copiado no envio; ocultar comentário **descarta o texto** e mantém a linha; contador sem polling contínuo.
- **Consequências:** nenhuma integração externa; votos, validação e anexos ficam para depois (M-I*, M-D*).

## ADR-010 — Keepalive autenticado com usuário técnico inativo (sem RPC para anon)
- **Contexto:** o Free pausa após 7 dias sem uso (recesso/férias coletivas); "nada para anon" é regra do projeto.
- **Alternativas:** (1) RPC pública para anon — rejeitada (abre exceção à regra e superfície de abuso); (2) `select 1` com a connection string — rejeitada para isso (aumenta o uso da credencial mais poderosa; incerto se conta como atividade da API); (3) login de usuário técnico + `rpc/hoje`.
- **Decisão:** (3), 2×/semana, perfil `ativo=false` sem CRAS (zero acesso a dados); logout ao final; reativação dos workflows via API do GitHub.
- **Consequências:** mais 2 secrets; se a senha vazar, o máximo exposto é a data de hoje.

## ADR-011 — Backup semanal criptografado como artifact (90 dias) + cópia mensal fora do GitHub
- **Contexto:** Free não oferece backup baixável; repositório público torna artifacts e logs públicos.
- **Decisão:** Supabase CLI `db dump` (roles/schema/data, procedimento oficial) → tar → GPG simétrico AES-256 (senha por stdin) → artifact `retention-days: 90`; manifest com contagens; registro em `registros_operacao`; restauração testada mensalmente em Supabase local descartável no runner.
- **Alternativa:** repositório privado `cadunico-backups` com PAT fine-grained (retenção ilimitada; exige PAT e cresce ~MBs/semana) — decisão do usuário (Q4).
- **Consequências:** perder a senha do backup = perder os backups; a senha fica em 2 lugares fora do GitHub.

## ADR-012 — Avatares fora do backup; nenhuma service_role no GitHub
- **Decisão:** backup cobre o banco (inclui `auth.users` e metadados do Storage), não os arquivos de foto; após restauração, `avatar_path` órfão é zerado e o app mostra iniciais.
- **Consequências:** fotos precisam ser reenviadas em desastre; evita guardar a chave que ignora RLS e Storage.

## ADR-013 — Exclusão de atendimento continua física (pendente de decisão)
- **Contexto:** `excluir_atendimento`/correção de exclusão apagam a linha (com minimização do snapshot, v2). Conflita com "exclusão = desativar", mas protege a família quando o registro é indevido (LGPD).
- **Decisão provisória:** manter na v5; os backups (90 dias) guardam o estado anterior. Proposta de exclusão lógica (`excluido_em`, `excluido_por`, `motivo`, filtros em RLS/relatórios) para a v6, conforme Q1.

## ADR-014 — Workflows com privilégio mínimo
- **Decisão:** `permissions: {}` no topo e só o necessário por job; environments `backup`/`keepalive` restritos à `main`; sem gatilho de PR; actions fixadas por SHA; sem `set -x`; segredos nunca em argv nem em log.
- **Consequências:** manutenção dos SHAs pelo Dependabot já configurado.

## Decisões do usuário (28/12/2026) sobre as perguntas 11.14
- Q1 — Exclusão de atendimento: **arquivar** (exclusão lógica com quem/quando/motivo, fora das telas e relatórios). Entra na v6.
- Q2 — Prazos de fechamento: padrão (metas dia 1; ausências/feriados até dia 5 do mês seguinte).
- Q3 — Ausência do coordenador: **só o admin** registra.
- Q4 — Backup: **artifact criptografado de 90 dias no GitHub + cópia mensal manual** fora do GitHub (sem repositório privado).
- Q5 — Melhorias: cada um vê os próprios; os dos outros ficam visíveis a todos (com nome do solicitante) a partir de "Planejada".
- Repositório: **github.com/codigogenial/cadunico-atendimentos** (público); site em https://codigogenial.github.io/cadunico-atendimentos/.
- Modo offline (28/12/2026): **aprovado para a v6**. PWA instalável; atendimentos salvos sem conexão ficam em fila local
  (IndexedDB) e são enviados automaticamente ao reconectar, com as mesmas validações do servidor; fila vinculada ao usuário
  logado e apagada ao sair (LGPD); relatórios, correções e Gestão continuam exigindo conexão; regras do cronômetro mantidas.
  Escopo v6 = arquivamento de atendimentos excluídos (Q1) + modo offline.
- Cadastro de usuários pelo app (28/12/2026): **aprovado como v5.1** via Edge Function `admin-usuarios` (service_role só no
  servidor do Supabase), senha provisória exibida uma vez, troca obrigatória no primeiro acesso, redefinição pelo admin
  (substitui o "esqueci a senha" por e-mail, que não funciona no plano Free sem SMTP).
