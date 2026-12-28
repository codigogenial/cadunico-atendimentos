# Requisitos de Gestão — visão da coordenação do CadÚnico / CRAS (Carnaubal-CE)

> Escrito do ponto de vista da gestora/gestor municipal. Documento vivo: **atualize os itens, não duplique**.
> Base: ARQUITETURA.md (seções 8–10, v4 em construção), docs/QA.md, telas em `web/src/pages` e `supabase/seed.sql`.
> Última revisão: 28/12/2026.

## Resumo executivo

1. A v4 (metas + gráficos + PDF) vai na direção certa, mas **ainda não serve para avaliar ninguém com justiça**: a meta proporcional ignora férias, atestados, capacitações e feriados.
2. Sem cadastro de **ausências e feriados**, o "% da meta" penaliza quem esteve afastado — isso precisa entrar **já no contrato v4**.
3. Falta o principal produto do fechamento mensal: o **Relatório Mensal para a Secretaria**, agregado por CRAS e por grupo (inclusões, revisões cadastrais, BPC, TSEE, visitas, declarações), com famílias distintas e comparativo com o mês anterior.
4. Falta uma visão de **"O que precisa de atenção"**: metas em risco (pelo ritmo, não só pelo realizado), dias úteis sem registro, correções paradas.
5. Faltam **comparativos** (mês × mês anterior, CRAS × CRAS por funcionário ativo) e **tendência de 12 meses** — sem eles não decido distribuição de equipe.
6. O indicador "horas" como meta e "atendimentos por hora trabalhada" podem **incentivar o comportamento errado**; o tempo do cronômetro é tempo de atendimento, não jornada. Renomear e não somar ao "% geral".
7. Meta só por "todos os tipos" ou "um tipo" é pouco: preciso de **meta por grupo** (ex.: revisão cadastral em época de convocação).
8. **Preservação de dados**: metas não podem sumir em cascata nem ser reescritas depois do mês fechado.
9. Nova área **"Melhorias e Novidades"**: qualquer servidor pede melhoria; o admin faz a triagem; todos veem o roteiro (planejado → em desenvolvimento → em testes → entregue) e as notas de cada versão, com aviso dentro do app.
10. Tudo continua custo zero (Supabase Free + GitHub Pages), sem dado pessoal de família em relatório gerencial nem em pedido de melhoria.

---

## Como ler

- **Essencial**: sem isso a área de Gestão não sustenta uma decisão real ou cria injustiça/risco.
- **Importante**: melhora muito a rotina; pode vir na versão seguinte.
- **Desejável**: bom ter.
- Cada item: **Decisão que apoia · Quem usa · Onde aparece · Critério de aceite** (verificável por QA).
- Papéis: **A** = admin (gestão municipal), **C** = coordenador de CRAS, **F** = funcionário (entrevistador/técnico).

## Avaliação da v4 como está (seção 10 da ARQUITETURA)

| Elemento da v4 | Parecer | Ação |
|---|---|---|
| Metas mensais por funcionário (atendimentos / horas, tipo opcional) | Bom ponto de partida | Acrescentar meta por **grupo**; "horas" só como informativa (G-E3) |
| Meta proporcional por dias úteis seg–sex, **sem feriados** | **Injusto** — penaliza férias, atestado, feriado municipal | Ausências + feriados (G-E1, G-E2) |
| Cartão "% da meta (geral)" | Ambíguo se misturar indicadores | Só indicador "atendimentos, todos os tipos" (G-E3) |
| "Atendimentos por hora trabalhada" | Enganoso: cronômetro mede tempo ativo de atendimento, não jornada | Renomear "por hora cronometrada" + nota (G-E3) |
| Status ≥100 / 80–99 / <80 | Só olha o passado; no dia 10 todo mundo está "abaixo" | Acrescentar **projeção** e "Em risco" no mês corrente (G-E5) |
| Evolução diária × meta diária | Útil na reunião semanal | Manter; marcar feriados/ausências no eixo |
| Barras/bullet por funcionário, % por funcionário | Útil | Manter; **não** mostrar a F a produção de colegas |
| Distribuição por tipo | Útil | Acrescentar agrupamento por **grupo** (padrão) com detalhe por tipo |
| Mapa de calor dia × hora | Útil para escala e horário de atendimento ao público | Manter como secundário (fim da página) |
| Copiar metas do mês anterior / aplicar a todos do CRAS | Muito bom | Manter; aplicar já considerando ausências conhecidas |
| CSV por tabela + página de impressão | Bom | Acrescentar o **Relatório Mensal para a Secretaria** (G-E4) |
| Cartão "Minha meta" do funcionário | Bom, motiva | Mostrar meta já descontando as ausências dele |
| `metas.funcionario_id ... on delete cascade` | Risco à preservação de dados | Trocar por `restrict` (G-E6) |

O que **sobra / pode esperar**: mapa de calor e "atendimentos por hora" não decidem nada no dia a dia; ficam no fim da página e fora do PDF padrão (podem ser incluídos por opção).

---

## Parte 1 — Gestão, desempenho e relatórios

### ESSENCIAL

#### G-E1. Ausências da equipe (férias, atestado, licença, capacitação, serviço externo)
- **Decisão que apoia:** avaliar desempenho com justiça; saber quem estará disponível ao distribuir a equipe entre CRAS; explicar quedas de produção.
- **Quem usa:** A e C cadastram/consultam; F vê as próprias.
- **Onde aparece:** Gestão → aba "Equipe e ausências"; descontado automaticamente em toda meta proporcional, no "Minha meta" e no relatório; dias de ausência marcados no gráfico diário.
- **Regras:** período (início–fim, dd/mm/aaaa), categoria fechada (Férias, Atestado/licença saúde, Licença outras, Capacitação/reunião externa, Serviço externo/mutirão, Outro) e observação curta. **Nunca** CID, diagnóstico ou documento médico (LGPD: dado sensível). C só cadastra para pessoas do seu CRAS; F não cadastra. Meio período: opção "meio dia" (conta 0,5).
- **Critério de aceite:** funcionário com meta de 200 no mês de 22 dias úteis e 5 dias de férias tem meta ajustada de 200 × 17/22 = **154,5** na tabela, no cartão "Minha meta" e no CSV; a tabela mostra a coluna "Dias disponíveis = 17" e a observação "5 dias de ausência (Férias)". F2 não vê ausências de F1. Coordenador do CRAS I não grava ausência de alguém do CRAS II (teste RLS).

#### G-E2. Calendário de feriados e pontos facultativos
- **Decisão que apoia:** meta proporcional correta para todos; não marcar "dia sem registro" em feriado.
- **Quem usa:** A cadastra; todos são afetados.
- **Onde aparece:** Administração → "Feriados"; usado nos cálculos e marcado nos gráficos.
- **Regras:** data + descrição + abrangência (nacional, estadual, municipal, ponto facultativo). Botão "copiar feriados nacionais fixos do ano anterior" (sem API externa). Ponto facultativo pode valer só para alguns CRAS (opcional).
- **Critério de aceite:** cadastrando 20/01 (feriado municipal) num mês de 22 dias úteis, a meta diária passa a usar 21; o dia não aparece como "sem registro"; a limitação "feriados não descontados" some da documentação.

#### G-E3. Indicadores corretos e sem incentivo errado
- **Decisão que apoia:** conversar sobre produção sem estimular "esticar" atendimento ou registrar em excesso.
- **Quem usa:** A, C.
- **Onde aparece:** cartões e tabela da Gestão; PDF.
- **Regras:**
  - "% da meta (geral)" = soma realizada ÷ soma das metas ajustadas **apenas** do indicador *atendimentos, todos os tipos*. Metas por grupo/tipo aparecem em linhas próprias.
  - Meta de **horas** passa a ser **informativa** ("tempo cronometrado"), não entra no status geral. Recomendo nem oferecer como padrão.
  - "Atendimentos por hora trabalhada" → **"Atendimentos por hora cronometrada"**, com nota: "considera só o tempo do cronômetro; não é a jornada".
  - Metas também por **grupo** (ex.: "ALTERAÇÃO / REVISÃO CADASTRAL"), além de "todos" e "um tipo".
  - Cobertura do cronômetro: "% de atendimentos com tempo registrado" (registros antigos não têm).
- **Critério de aceite:** funcionário com meta de atendimentos 100% e meta de horas 50% aparece com status pela meta de atendimentos; o cartão nunca soma horas com atendimentos; é possível criar meta "Revisão cadastral (grupo) = 80" e ela conta todos os tipos do grupo.

#### G-E4. Relatório Mensal para a Secretaria (prestação de contas)
- **Decisão que apoia:** fechamento mensal; prestação de contas à Secretaria de Assistência Social, ao Conselho e a auditorias; planejamento do mês seguinte.
- **Quem usa:** A (todos os CRAS / município); C (só o seu CRAS).
- **Onde aparece:** Gestão → botão "Relatório mensal" (escolhe mês e CRAS/município) → página de impressão (PDF pelo navegador) + CSV com os mesmos números.
- **Conteúdo (só agregados, sem nome/NIS de família):**
  1. Cabeçalho: Município, Secretaria, CRAS (ou "Todos"), mês de referência, data/hora de emissão, quem emitiu.
  2. Quadro-resumo: total de atendimentos; **famílias distintas atendidas** (contagem distinta por código familiar, senão NIS); tempo médio; nº de servidores ativos e dias de ausência no mês.
  3. Por **grupo**, com destaque das linhas que a Secretaria pergunta: Inclusões (total e baixa renda), **Revisões/atualizações cadastrais** (total e com troca de RF, com inclusão/exclusão de pessoa), **BPC** (inclusão + declaração), **TSEE** (inclusão + declaração), Declarações/comprovantes emitidos, Exclusões e desligamentos voluntários, **Visitas realizadas** (e agendadas), Ligações, Encaminhamentos, Cartão Mais Infância.
  4. Comparativo: mês atual × mês anterior × mesmo mês do ano anterior (quando houver), com variação %.
  5. Por CRAS (no relatório municipal): atendimentos, famílias distintas, servidores, atendimentos por servidor-dia disponível.
  6. Metas da equipe: soma das metas ajustadas × realizado (agregado; detalhe por funcionário só se marcado "incluir anexo de desempenho").
  7. Qualidade: correções aprovadas no mês, pendentes na data de emissão.
  8. Campo livre "Observações da gestão" (ex.: "mutirão de revisão cadastral em 15/03"), digitado na hora da emissão.
  9. Rodapé: "Dados sujeitos a correções posteriores aprovadas"; linhas para assinatura (coordenação / gestão).
- **Critério de aceite:** relatório de um mês com 2 CRAS cabe em até 2 páginas A4 sem cortes nos dois temas de impressão; nenhum nome de família, NIS ou endereço aparece; o total do PDF bate com o CSV e com o Painel para o mesmo filtro; "famílias distintas" ≤ "atendimentos"; comparativo mostra "—" quando o mês anterior não tem dados.

#### G-E5. "Precisa de atenção" — alertas na abertura da Gestão
- **Decisão que apoia:** pauta da reunião semanal; agir antes do fim do mês.
- **Quem usa:** A, C.
- **Onde aparece:** topo da página Gestão (antes dos gráficos), em lista curta com ícone + texto (nunca só cor), cada alerta com link para o detalhe.
- **Alertas:**
  - **Meta em risco (projeção):** projetado = realizado ÷ dias disponíveis decorridos × dias disponíveis do mês; alerta se projetado < 90% da meta ajustada. Mostrar "faltam N atendimentos em M dias úteis → K por dia".
  - **Dias úteis sem registro:** servidor ativo sem nenhum atendimento em dia útil disponível (não feriado, não ausência) — 2 ou mais dias seguidos.
  - **Queda de produção:** CRAS ou servidor com queda > 25% em relação à média das 4 semanas anteriores (dias disponíveis equivalentes).
  - **Fila de correções:** pedidos pendentes há mais de 2 dias úteis (só A revisa; C vê a fila do seu CRAS para cobrar o admin/orientar a equipe).
  - **Sem meta definida** para o mês corrente (servidor ativo com CRAS).
- **Critério de aceite:** no dia 10 de um mês de 20 dias disponíveis, servidor com 40 de 100 aparece "Em risco (projeção 80)"; servidor em férias nos dias 5–9 não aparece em "dias sem registro"; quando não há alertas, aparece "Nada exige atenção agora." Status na tabela ganha o valor "Em risco" no mês corrente; meses fechados usam o realizado.

#### G-E6. Preservação e rastreabilidade das metas e dados de gestão
- **Decisão que apoia:** confiança nos números em auditoria; evitar mudar meta depois do resultado.
- **Quem usa:** A, órgãos de controle.
- **Onde aparece:** regras do banco; histórico na aba Metas.
- **Regras:** `metas.funcionario_id` sem `on delete cascade` (usar `restrict`; servidor que sai é **desativado**, nunca apagado). Metas de meses já encerrados: C não altera nem exclui; A altera informando motivo, e fica registrado quem/quando/valor anterior. Exclusão de meta do mês corrente também registra. O mesmo vale para ausências de meses fechados.
- **Critério de aceite:** tentativa de apagar um perfil com metas falha; coordenador recebe erro ao alterar meta de novembro em dezembro; admin altera com motivo e o histórico mostra valor antigo e novo.

#### G-E7. Privacidade na Gestão (LGPD)
- **Decisão que apoia:** usar dados sem expor famílias nem servidores.
- **Quem usa:** todos.
- **Onde aparece:** toda a área de Gestão e exportações.
- **Regras:** Gestão e Relatório Mensal só com agregados; a lista nominal de atendimentos continua no Painel (já existente) para quem precisa. F nunca vê números de colegas nem ranking. Sem "ranking público" ou "funcionário do mês" automático.
- **Critério de aceite:** nenhum CSV/PDF da Gestão contém NIS, nome do RF, endereço ou contato; F que acessa `#/gestao` é redirecionado.

### IMPORTANTE

#### G-I1. Comparativos mês a mês e entre CRAS
- **Decisão que apoia:** distribuição/remanejamento da equipe entre CRAS; reforço em época de pico (revisão cadastral, averiguação).
- **Quem usa:** A (C vê só o seu CRAS no tempo).
- **Onde aparece:** Gestão → aba "Comparativos".
- **Conteúdo:** cada cartão com variação vs período anterior equivalente (▲/▼ + %); tabela CRAS × mês (últimos 6 meses) com atendimentos, famílias distintas, servidores ativos, **atendimentos por servidor-dia disponível** (justo entre CRAS de tamanhos diferentes) e tempo médio por grupo.
- **Critério de aceite:** com CRAS I (3 servidores) e CRAS II (1 servidor), a coluna por servidor-dia permite comparar; filtro "mês passado" mostra variação contra o mês retrasado.

#### G-I2. Tendência de 12 meses
- **Decisão que apoia:** planejar metas do ano, prever picos sazonais, justificar pedido de mais servidores.
- **Quem usa:** A, C.
- **Onde aparece:** Gestão → "Comparativos" (linha mensal por grupo, com tabela equivalente acessível); entra no PDF anual.
- **Critério de aceite:** preset "últimos 12 meses" funciona dentro do limite de 366 dias; mês sem dado aparece como zero explícito; CSV mensal disponível.

#### G-I3. Qualidade do registro
- **Decisão que apoia:** orientar a equipe (capacitação) e não só cobrar quantidade.
- **Quem usa:** A, C.
- **Onde aparece:** tabela de desempenho (colunas extras ocultáveis) e Relatório Mensal (agregado).
- **Indicadores:** taxa de correções aprovadas por 100 atendimentos (por servidor e CRAS); % com tempo registrado; % com código familiar informado; tempo médio por **grupo** comparado à média do município (atendimento muito curto em revisão cadastral pode indicar registro sem trabalho efetivo; muito longo, dificuldade).
- **Critério de aceite:** a coluna "correções/100" bate com a contagem da tela Correções para o mesmo período e servidor; aparece nota "indicador para orientar, não para punir".

#### G-I4. Marcadores de programa nos tipos (BPC, TSEE, Bolsa Família, Revisão cadastral, Visita)
- **Decisão que apoia:** responder rápido "quantos atendimentos de BPC/TSEE tivemos?", que atravessam grupos (inclusão + declaração).
- **Quem usa:** A configura; todos os relatórios usam.
- **Onde aparece:** Administração → Tipos (campo "marcadores"); Relatório Mensal e filtros da Gestão.
- **Critério de aceite:** marcar "BPC" em "INCLUSÃO - BPC" e "DECLARAÇÃO BPC" faz a linha "BPC" do relatório somar os dois (atendimento com os dois tipos conta uma vez).
- **Observação de configuração (sem código):** recomendo o admin cadastrar tipos que hoje faltam e são cobrados: "AVERIGUAÇÃO CADASTRAL", "REVISÃO CADASTRAL - CONVOCAÇÃO MDS" (público de revisão), "ENTREVISTA DOMICILIAR" e "ATUALIZAÇÃO - FAMÍLIA UNIPESSOAL".

#### G-I5. Metas de pico / campanha
- **Decisão que apoia:** organizar mutirões de revisão cadastral ou averiguação com prazo do MDS.
- **Quem usa:** A, C.
- **Onde aparece:** aba Metas — meta por grupo para um intervalo (ex.: 10/02–31/03) além da mensal.
- **Critério de aceite:** campanha "Revisão cadastral 300 até 31/03" aparece com barra de progresso própria e entra nos alertas de risco.

#### G-I6. Visão do coordenador para a reunião semanal
- **Decisão que apoia:** pauta da reunião de segunda-feira.
- **Quem usa:** C (e A por CRAS).
- **Onde aparece:** preset "Semana passada" + botão "Resumo da semana (imprimir)": produção por servidor vs meta semanal ajustada, alertas, correções pendentes, ausências previstas para a semana que começa.
- **Critério de aceite:** cabe em 1 página A4; ausências da próxima semana listadas.

#### G-I7. Exportação em Excel utilizável
- **Decisão que apoia:** a Secretaria pede planilha, não CSV quebrado.
- **Quem usa:** A, C.
- **Onde aparece:** todos os botões de exportação.
- **Critério de aceite:** CSV abre no Excel pt-BR com acentos, colunas separadas, números como número (vírgula decimal) e datas dd/mm/aaaa; percentuais com 1 casa; nomes de arquivo com período e CRAS (`relatorio_mensal_2026-12_CRAS-I.csv`). (Gerar .xlsx só se houver biblioteca gratuita leve; CSV bem feito já atende.)

### DESEJÁVEL

- **G-D1. Mapa de calor dia × hora** — *decisão:* horário de atendimento ao público e escala de almoço · *quem:* A, C · *onde:* fim da página Gestão · *aceite:* respeita horário de Fortaleza e exclui feriados.
- **G-D2. Peso por complexidade do tipo** (ex.: revisão com troca de RF vale 2, declaração vale 0,5) — *decisão:* comparar servidores com perfis de trabalho diferentes · *quem:* A · *onde:* Administração → Tipos (peso) e coluna "produção ponderada" · *aceite:* coluna ponderada ao lado da simples, nunca substituindo; peso padrão 1.
- **G-D3. Relatório anual consolidado** (12 meses, por CRAS e grupo) para o Relatório de Gestão / Plano Municipal · *quem:* A · *aceite:* PDF ≤ 4 páginas.
- **G-D4. Autoavaliação do funcionário** — F vê sua evolução mês a mês (só dele) e a meta diária restante · *aceite:* nunca mostra média ou nome de colegas.
- **G-D5. Agendar visitas** — lista de visitas agendadas × realizadas por CRAS · *decisão:* uso do carro/rota · *aceite:* só contagem e bairro, sem endereço no relatório gerencial.

---

## Parte 2 — Área "Melhorias e Novidades" (acompanhar o planejamento e solicitar desenvolvimento)

Objetivo da gestão: ter **um único lugar** para pedir mudanças no sistema, saber o que foi aceito, quando vem, testar antes de liberar e ver o que mudou em cada versão — sem WhatsApp, sem e-mail perdido, sem custo.

### ESSENCIAL

#### M-E1. Enviar uma solicitação
- **Decisão que apoia:** registrar necessidades da operação com justificativa, para priorizar com critério.
- **Quem usa:** **todos** os perfis ativos podem enviar (quem está no balcão vê os problemas primeiro). A e C são os principais.
- **Onde aparece:** menu "Melhorias" → botão "Nova solicitação".
- **Campos:**
  - Título (5–120 caracteres) *
  - Tipo *: Problema/erro · Melhoria em algo que existe · Nova função · Relatório/indicador · Dúvida de uso
  - Tela/área *: Novo atendimento, Meus atendimentos, Correções, Painel, Gestão, Administração, Perfil, Outra
  - O que acontece hoje / o que você precisa * (até 2.000)
  - Problema que resolve ou benefício * (ex.: "evita 30 retrabalhos por mês", "exigido pela Secretaria") (até 1.000)
  - Quantas pessoas são afetadas: só eu · meu CRAS · todos
  - Prioridade sugerida *: Baixa · Média · Alta · **Urgente** (só para "impede o trabalho" ou prazo legal; pede justificativa)
  - Prazo desejado (opcional, dd/mm/aaaa) + motivo do prazo (ex.: "início da revisão cadastral em 01/03")
  - **Sem anexos** nesta fase (ver M-D1). Aviso fixo no formulário: "Não escreva nome, NIS, CPF ou endereço de famílias."
- **Critério de aceite:** título com 4 caracteres é recusado; "Urgente" sem justificativa é recusado; o pedido aparece em "Minhas solicitações de melhoria" com estado **Recebida**, número sequencial (#12) e data; anon não envia (RLS).

#### M-E2. Estados e regras de transição
- **Decisão que apoia:** transparência sobre o que vai ser feito e por quê.
- **Quem usa:** A muda os estados (A = gestão + ponte com o desenvolvimento, Código Genial); todos veem.
- **Estados:**
  | Estado | Significado | Exige |
  |---|---|---|
  | Recebida | entrou, ninguém analisou | — |
  | Aguardando informação | o admin fez uma pergunta ao solicitante | comentário com a pergunta |
  | Em análise | avaliando custo/benefício e viabilidade (custo zero, LGPD) | — |
  | Planejada | aceita; tem **versão ou mês previsto** e prioridade final | versão/mês previsto |
  | Em desenvolvimento | sendo construída | — |
  | Em testes | disponível para validação do solicitante/gestão | instruções de como testar |
  | Entregue | publicada | versão em que saiu |
  | Recusada | não será feita | **justificativa obrigatória** |
  | Duplicada | igual a outra | número da solicitação original |
- Volta permitida: Entregue → Em análise ("não atendeu", com comentário do solicitante, até 30 dias). Recusada pode ser reaberta pelo admin.
- Prioridade final (definida pelo A) fica separada da prioridade sugerida, ambas visíveis.
- **Critério de aceite:** recusar sem justificativa dá erro; marcar Planejada sem versão/mês dá erro; toda mudança de estado gera linha no histórico (quem, quando, de → para, comentário) que **ninguém** edita nem apaga.

#### M-E3. Comentários e histórico
- **Decisão que apoia:** esclarecer o pedido sem reunião; memória de por que algo foi feito/recusado.
- **Quem usa:** solicitante, A, C (nos pedidos do seu CRAS e nos públicos).
- **Onde aparece:** página de detalhe da solicitação: linha do tempo com comentários e mudanças de estado.
- **Regras:** comentários de até 2.000 caracteres; autor pode corrigir em até 15 min; depois fica imutável; admin pode **ocultar** (não apagar) comentário com dado pessoal, registrando o motivo.
- **Critério de aceite:** a linha do tempo mostra em ordem cronológica estados e comentários; comentário oculto aparece como "Oculto pelo administrador (dado pessoal)".

#### M-E4. Roteiro (o que está sendo planejado)
- **Decisão que apoia:** a gestão sabe o que vem, quando, e pode repriorizar; a equipe para de perguntar "quando sai?".
- **Quem usa:** todos (leitura); A reordena.
- **Onde aparece:** menu "Melhorias" → aba "Roteiro", em colunas no computador e lista no celular:
  **Em testes (precisa da sua validação)** · **Em desenvolvimento agora** · **Próximas entregas** (agrupadas por versão/mês previsto, em ordem de prioridade) · **Em análise** · **Entregues nos últimos 60 dias**.
- Cada cartão: número, título, tipo, área, prioridade final, versão/mês previsto, quantos "também preciso" (M-I1), solicitante (nome + CRAS).
- **Critério de aceite:** um item Planejado para "v5 – fev/2027" aparece na coluna Próximas, sob "v5"; ao mudar para Em desenvolvimento, move sem recarregar a página ao reabrir a aba; filtros por área, tipo e estado.

#### M-E5. Aviso dentro do app (sem e-mail)
- **Decisão que apoia:** solicitante não perde resposta nem pedido de teste.
- **Quem usa:** todos.
- **Onde aparece:** contador no item de menu "Melhorias" (igual ao de Correções) = atualizações não lidas nas **minhas** solicitações (mudança de estado ou comentário de outra pessoa); para o A, também o número de **Recebidas** sem triagem.
- **Critério de aceite:** quando o admin comenta no pedido de F1, o menu de F1 mostra "1"; ao abrir o detalhe, zera; o contador do admin mostra as Recebidas; nenhuma notificação por e-mail ou serviço externo.

#### M-E6. Novidades / notas de versão
- **Decisão que apoia:** saber o que mudou para orientar a equipe e conferir o que foi pedido.
- **Quem usa:** A escreve; todos leem.
- **Onde aparece:** menu "Novidades" e um aviso único "Novidades da versão X — ver" no topo depois do login, até a pessoa abrir ou dispensar (uma vez por versão por usuário).
- **Conteúdo de cada versão:** número (v4, v5…), data de publicação, resumo em linguagem do serviço (sem jargão técnico), lista "O que mudou para você" separada por perfil (funcionário / coordenador / gestão), lista das solicitações atendidas (com link) e "atenção" (mudança de comportamento, ex.: "NIS passou a ser obrigatório").
- Primeira carga: o admin registra as versões v1–v4 já existentes (texto pode vir das seções da ARQUITETURA, reescrito para usuário).
- **Critério de aceite:** ao publicar a versão v5 com 3 solicitações vinculadas, elas passam a "Entregue (v5)" e aparecem na nota; F1 vê o aviso uma vez; dispensado, não volta; a nota da v3 lista "Descartar este tempo" e "Complete seu perfil".

#### M-E7. Privacidade e escopo
- **Regras:** solicitações ficam **no banco do sistema** (Supabase, RLS), **não** em issues do GitHub — o repositório é público. Exportação para a equipe de desenvolvimento é feita pelo admin (CSV/Markdown) após revisão. Solicitações e histórico nunca são apagados (só estado Recusada/Duplicada); usuário desativado mantém os pedidos.
- **Critério de aceite:** anon não lê nada; nenhuma integração automática com serviço externo; não existe botão "excluir solicitação" para ninguém.

### IMPORTANTE

- **M-I1. "Também preciso" (+1)** — *decisão:* priorizar pelo número de pessoas afetadas · *quem:* todos · *onde:* cartão e detalhe · *aceite:* um voto por usuário, pode retirar; contagem visível; ordenar Roteiro por votos.
- **M-I2. Validação em testes pelo solicitante** — *decisão:* só liberar o que resolve o problema real · *quem:* solicitante e A · *onde:* item "Em testes" mostra "Como testar" e botões "Funcionou" / "Ainda não atende" (com comentário) · *aceite:* resposta entra no histórico; A vê no Roteiro quais itens já foram validados.
- **M-I3. Painel de prioridade para a gestão** — *decisão:* o que entra na próxima versão · *quem:* A · *onde:* aba "Triagem": Recebidas e Em análise, com prioridade sugerida, pessoas afetadas, votos, prazo desejado e idade do pedido · *aceite:* pedido Recebido há mais de 7 dias aparece destacado "sem resposta há 7+ dias".
- **M-I4. Exportar o roteiro** — *decisão:* apresentar planejamento à Secretaria · *quem:* A · *onde:* botão "Imprimir roteiro" (PDF) e CSV · *aceite:* lista por versão/mês, sem nome de solicitante no PDF (só CRAS).
- **M-I5. Visão do coordenador** — C vê e comenta os pedidos do seu CRAS e todos os itens do Roteiro; não muda estado · *aceite:* C do CRAS II não vê pedidos "só meu CRAS" do CRAS I enquanto Recebidos (itens Planejados em diante são visíveis a todos).

### DESEJÁVEL

- **M-D1. Anexo de captura de tela** — bucket privado `melhorias` no Storage (mesmo limite de 1 MB, jpeg/png/webp), visível só ao solicitante e ao admin, com aviso de dado pessoal e possibilidade de o admin remover; usar só se o espaço gratuito de 1 GB continuar sobrando · *aceite:* arquivo > 1 MB recusado; C de outro CRAS não abre.
- **M-D2. Link "Pedir melhoria nesta tela"** no rodapé de cada página, já preenchendo a área.
- **M-D3. Versão atual no rodapé** ("v4 · 28/12/2026") com link para Novidades.

---

## Mudanças sugeridas no contrato v4 (ainda dá tempo)

Em ordem de impacto; todas custo zero e compatíveis com o que já foi feito:

1. **Tabelas `ausencias` e `feriados`** (G-E1, G-E2) e meta proporcional = alvo × dias disponíveis no período ÷ dias disponíveis do mês, onde dias disponíveis = dias úteis seg–sex − feriados − ausências do servidor (meio dia = 0,5). `desempenho_diario` (ou nova RPC) deve devolver também, por servidor e dia, se o dia é feriado/ausência — para os alertas de "dia sem registro" e para marcar o gráfico.
2. **Metas por grupo**: coluna `grupo text` (mutuamente exclusiva com `tipo_id`); índice único passa a `(funcionario_id, mes, indicador, coalesce(tipo_id,0), coalesce(grupo,''))`.
3. **"% geral" só do indicador `atendimentos` sem tipo/grupo**; meta de `horas` informativa; renomear "atendimentos por hora trabalhada" → "por hora cronometrada".
4. **Status "Em risco" por projeção** no mês corrente (meses fechados continuam pelo realizado).
5. **Preservação**: `metas.funcionario_id` com `on delete restrict`; coordenador não altera metas/ausências de mês encerrado; alterações do admin em mês encerrado com motivo e histórico (`metas_historico` ou coluna de auditoria).
6. **RPC agregada para o Relatório Mensal / comparativos**, ex.: `resumo_mensal(p_inicio, p_fim, p_cras)` → mês, cras, grupo, tipo, atendimentos, **famílias distintas**, segundos — agregado no servidor (sem trafegar dado pessoal para montar o PDF) e respeitando RLS.
7. Se couber: coluna `marcadores text[]` em `tipos_atendimento` (G-I4) — barata agora, cara depois.

A área "Melhorias e Novidades" (Parte 2) **não** precisa entrar na v4: recomendo uma v5 com as tabelas `solicitacoes_melhoria`, `melhoria_eventos` (histórico/comentários imutáveis), `melhoria_votos`, `versoes` e `leituras` (controle de não lido), todas com RLS e escrita por RPC, no mesmo padrão de `solicitacoes_correcao`.

---

## As 5 prioridades que eu entregaria primeiro

1. **Ausências + feriados descontados da meta** (G-E1, G-E2) — sem isso, nenhuma avaliação de desempenho é justa nem defensável.
2. **Relatório Mensal para a Secretaria** agregado, com famílias distintas, linhas de CadÚnico (inclusões, revisões, BPC, TSEE, visitas, declarações) e comparativo com o mês anterior (G-E4).
3. **"Precisa de atenção"**: metas em risco pela projeção, dias úteis sem registro, queda de produção e correções paradas (G-E5) — pauta pronta da reunião semanal.
4. **Indicadores corretos e preservação** (G-E3, G-E6): % geral só de atendimentos, meta por grupo, horas informativa, metas não apagadas nem reescritas depois do mês fechado.
5. **Melhorias e Novidades (MVP)** — solicitar, estados com justificativa, roteiro, aviso no menu e notas de versão (M-E1 a M-E7).

Logo em seguida: comparativos entre CRAS por servidor-dia e tendência de 12 meses (G-I1, G-I2).
