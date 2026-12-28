-- =============================================================================
-- Carga opcional da v5: notas das versões v1 a v4 na página "Novidades".
-- Rode DEPOIS da migration 20261228050000_v5.sql, no SQL Editor.
-- Idempotente: on conflict (numero) do nothing — pode rodar mais de uma vez e
-- nunca sobrescreve um texto já corrigido pelo administrador na tela "Versões".
-- Publicadas com a data de 28/12/2026; os usuários veem o aviso uma única vez
-- (marcam como lida ao abrir ou dispensar).
-- =============================================================================

insert into public.versoes (numero, titulo, resumo, mudancas, publicada, publicada_em)
values
(
  'v1',
  'Registro de atendimentos',
  'Primeira versão do sistema, que substitui o formulário do Access. Cada servidor registra os atendimentos '
  || 'do dia com os tipos de atendimento do CadÚnico, e a coordenação acompanha os números do CRAS.',
  '{
    "funcionario": [
      "Novo atendimento com os mesmos campos do formulário antigo: data, NIS, código familiar, nome do responsável familiar, tipos de atendimento, endereço, referência, contato, observações e ações realizadas.",
      "Vários tipos de atendimento no mesmo registro, agrupados e com busca.",
      "Tela Meus atendimentos com os registros do dia e o total."
    ],
    "coordenador": [
      "Painel com totais por tipo e por servidor do seu CRAS, filtros por período e exportação em planilha (CSV)."
    ],
    "gestao": [
      "Administração de CRAS, tipos de atendimento e usuários (papel, CRAS e situação)."
    ],
    "atencao": [
      "Cada pessoa vê somente o que o seu papel permite: o servidor vê os próprios registros; a coordenação, o seu CRAS."
    ]
  }'::jsonb,
  true,
  '2026-12-28 12:00:00-03'
),
(
  'v2',
  'Correções pelo administrador e cronômetro',
  'Atendimentos já salvos passam a ser alterados ou excluídos somente pelo administrador, a partir de um '
  || 'pedido de correção. O formulário ganhou um cronômetro para medir o tempo de cada atendimento.',
  '{
    "funcionario": [
      "Botão Solicitar correção em Meus atendimentos: informe o motivo e o que precisa mudar, ou peça a exclusão.",
      "Cronômetro no novo atendimento: inicie ao começar a atender; o tempo é salvo junto com o registro.",
      "Tema claro ou escuro e datas sempre no formato dd/mm/aaaa."
    ],
    "coordenador": [
      "Acompanhe as solicitações de correção do seu CRAS.",
      "Tempo total e tempo médio por atendimento no Painel."
    ],
    "gestao": [
      "Tela Correções para o administrador aprovar ou rejeitar os pedidos, com justificativa."
    ],
    "atencao": [
      "Servidores e coordenadores não editam mais registros salvos: usem Solicitar correção."
    ]
  }'::jsonb,
  true,
  '2026-12-28 12:00:00-03'
),
(
  'v3',
  'Campos obrigatórios e perfil do usuário',
  'NIS, endereço e ações realizadas passam a ser obrigatórios nos novos atendimentos. O cronômetro pausa '
  || 'sozinho no almoço e no fim do expediente, e cada pessoa pode completar o próprio perfil.',
  '{
    "funcionario": [
      "NIS (11 dígitos), endereço e ações realizadas agora são obrigatórios no novo atendimento.",
      "O cronômetro pausa automaticamente às 11:30 e às 17:00; retome quando voltar a atender.",
      "Tela Meu perfil: nome, nome de usuário, telefone e foto."
    ],
    "coordenador": [
      "Fotos e dados de contato da equipe do seu CRAS na lista de usuários."
    ],
    "gestao": [],
    "atencao": [
      "Registros antigos não foram alterados; só precisam ser completados se o administrador editá-los."
    ]
  }'::jsonb,
  true,
  '2026-12-28 12:00:00-03'
),
(
  'v4',
  'Gestão: metas e desempenho',
  'Nova página Gestão para administradores e coordenadores, com metas mensais por servidor, gráficos de '
  || 'desempenho e relatório para impressão. O servidor acompanha a própria meta na tela inicial.',
  '{
    "funcionario": [
      "Cartão Minha meta na tela inicial, com o progresso do mês e a meta do dia."
    ],
    "coordenador": [
      "Página Gestão: atendimentos por dia, por servidor e por tipo, mapa de horários e percentual da meta.",
      "Metas mensais para a equipe do seu CRAS, com cópia do mês anterior."
    ],
    "gestao": [
      "Exportação em planilha (CSV) e relatório para impressão ou PDF."
    ],
    "atencao": [
      "O coordenador não define a própria meta: ela é definida pelo administrador."
    ]
  }'::jsonb,
  true,
  '2026-12-28 12:00:00-03'
)
on conflict (numero) do nothing;
