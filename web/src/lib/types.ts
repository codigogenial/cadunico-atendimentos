// Tipos espelhando o contrato em ARQUITETURA.md (seção 4).

export type Papel = 'funcionario' | 'coordenador' | 'admin';

export interface Cras {
  id: string;
  nome: string;
  ativo: boolean;
  created_at: string;
}

export interface Perfil {
  id: string;
  nome: string;
  email: string | null;
  cras_id: string | null;
  papel: Papel;
  ativo: boolean;
  created_at: string;
  /** v3: só dígitos, 10 ou 11 (DDD + número). */
  telefone?: string | null;
  /** v3: nome de usuário único, minúsculo (^[a-z0-9._]{3,30}$). */
  usuario?: string | null;
  /** v3: caminho no Storage (bucket privado "avatares"): "<uid>/avatar.jpg". */
  avatar_path?: string | null;
  /** v5.1: true = senha provisória; o app exige "Defina sua nova senha" antes de qualquer rota. */
  trocar_senha?: boolean;
}

export interface TipoAtendimento {
  id: number;
  grupo: string;
  descricao: string;
  ordem: number;
  ativo: boolean;
}

export interface Atendimento {
  id: string;
  data: string; // AAAA-MM-DD
  funcionario_id: string;
  cras_id: string;
  nis: string | null;
  codigo_familiar: string | null;
  nome_rf: string;
  endereco: string | null;
  referencia: string | null;
  contato: string | null;
  observacoes: string | null;
  acoes_realizadas: string | null;
  /** v2: primeiro ▶ do cronômetro. */
  inicio_em: string | null;
  /** v2: momento em que foi salvo (definido pelo servidor). */
  fim_em: string | null;
  /** v2: tempo ATIVO em segundos (1..43200). */
  duracao_segundos: number | null;
  created_at: string;
  updated_at: string;
}

export interface AtendimentoTipo {
  atendimento_id: string;
  tipo_id: number;
}

/** Campos que o cliente envia; funcionario_id e cras_id são preenchidos por trigger. */
export type AtendimentoInsert = Pick<
  Atendimento,
  | 'data'
  | 'nis'
  | 'codigo_familiar'
  | 'nome_rf'
  | 'endereco'
  | 'referencia'
  | 'contato'
  | 'observacoes'
  | 'acoes_realizadas'
>;

/** p_dados de salvar_atendimento: campos do formulário + tempo do cronômetro (somente na criação). */
export type DadosAtendimento = AtendimentoInsert & {
  inicio_em?: string;
  duracao_segundos?: number;
};

export type CampoCorrigivel = keyof AtendimentoInsert;

export type StatusCorrecao = 'pendente' | 'aprovada' | 'rejeitada' | 'cancelada';
export type TipoCorrecao = 'alteracao' | 'exclusao';

/** public.solicitacoes_correcao (ARQUITETURA.md 8.1). */
export interface SolicitacaoCorrecao {
  id: string;
  atendimento_id: string | null;
  solicitante_id: string;
  tipo: TipoCorrecao;
  motivo: string;
  dados_propostos: Partial<Record<string, unknown>> | null;
  tipos_propostos: number[] | null;
  status: StatusCorrecao;
  revisor_id: string | null;
  resposta: string | null;
  revisado_em: string | null;
  created_at: string;
  /** CRAS do atendimento no momento do pedido (backend v2). */
  cras_id?: string | null;
  /** Opcional (o backend pode guardar uma cópia do atendimento no momento do pedido). */
  snapshot?: Record<string, unknown> | null;
}

/** Linha retornada por public.relatorio_atendimentos. */
export interface LinhaRelatorio {
  tipo_id: number;
  grupo: string;
  descricao: string;
  cras_id: string;
  cras_nome: string;
  funcionario_id: string;
  funcionario_nome: string;
  total: number | string; // bigint pode chegar como string
  /** v2: soma das durações (um atendimento com vários tipos conta em cada tipo). */
  tempo_total_segundos?: number | string | null;
}

/** Atendimento com relações embutidas (select com joins do PostgREST). */
export interface AtendimentoDetalhado extends Atendimento {
  atendimento_tipos: { tipo_id: number; tipos_atendimento: Pick<TipoAtendimento, 'descricao' | 'grupo'> | null }[];
  perfis?: { nome: string } | null;
  cras?: { nome: string } | null;
}

// ---------------------------------------------------------------------------
// v5 (ARQUITETURA.md seção 11) — ausências, feriados, auditoria, relatório mensal,
// alertas, melhorias, novidades e registros de operação.
// ---------------------------------------------------------------------------

/** Tipo de atendimento com os marcadores da v5 (ex.: {BPC,TSEE}). */
export interface TipoAtendimentoV5 extends TipoAtendimento {
  marcadores?: string[] | null;
}

export type AbrangenciaFeriado = 'nacional' | 'estadual' | 'municipal' | 'ponto_facultativo';

/** public.feriados (11.2). */
export interface Feriado {
  id: number;
  data: string;
  descricao: string;
  abrangencia: AbrangenciaFeriado;
  /** null = todos os CRAS. */
  cras_id: string | null;
  meio_periodo: boolean;
  recorrente: boolean;
  ativo: boolean;
  criado_por?: string | null;
  created_at?: string;
  updated_at?: string;
}

export type CategoriaAusencia = 'ferias' | 'saude' | 'licenca' | 'capacitacao' | 'servico_externo' | 'outro';

/** public.ausencias (11.2). Nunca CID/diagnóstico. */
export interface Ausencia {
  id: string;
  funcionario_id: string;
  inicio: string;
  fim: string;
  categoria: CategoriaAusencia;
  meio_periodo: boolean;
  observacao: string | null;
  ativo: boolean;
  criado_por?: string | null;
  created_at?: string;
  updated_at?: string;
}

/** public.auditoria_gestao (11.3) — imutável. */
export interface RegistroAuditoria {
  id: number;
  tabela: 'metas' | 'ausencias' | 'feriados';
  registro_id: string;
  operacao: 'insert' | 'update' | 'desativar';
  cras_id: string | null;
  mes_ref: string;
  encerrado: boolean;
  antes: Record<string, unknown> | null;
  depois: Record<string, unknown> | null;
  motivo: string | null;
  autor_id: string | null;
  created_at: string;
}

/** Linha de public.dias_disponiveis (11.2) + coluna extra `base` (dia útil descontado só o feriado). */
export interface LinhaDiaDisponivel {
  dia: string;
  funcionario_id: string;
  util: boolean;
  feriado: string | null;
  ausencia: CategoriaAusencia | null;
  disponivel: number | string;
  base?: number | string | null;
}

export type StatusServidor = 'atingida' | 'no_ritmo' | 'em_risco' | 'atencao' | 'abaixo' | 'sem_dias';

/** Linha de public.desempenho_metas (11.2) + coluna extra `dias_uteis_mes` (dias úteis do mês sem feriados). */
export interface LinhaDesempenhoMeta {
  meta_id: string;
  funcionario_id: string;
  funcionario_nome: string;
  cras_id: string | null;
  cras_nome: string | null;
  mes: string;
  indicador: 'atendimentos' | 'horas';
  tipo_id: number | null;
  grupo: string | null;
  alvo: number | string;
  dias_disponiveis_mes: number | string;
  dias_disponiveis_periodo: number | string;
  dias_ausencia_periodo: number | string;
  ausencias_resumo: string | null;
  alvo_ajustado: number | string;
  realizado: number | string;
  percentual: number | string | null;
  projecao: number | string | null;
  status: StatusServidor;
  dias_uteis_mes?: number | string | null;
}

export type TipoAlerta = 'meta_em_risco' | 'dias_sem_registro' | 'queda_producao' | 'correcoes_paradas' | 'sem_meta';

/** Linha de public.alertas_gestao (11.5). */
export interface AlertaGestao {
  tipo: TipoAlerta;
  funcionario_id: string | null;
  funcionario_nome: string | null;
  cras_id: string | null;
  cras_nome: string | null;
  valor: number | string | null;
  referencia: number | string | null;
  detalhe: Record<string, unknown> | null;
}

export type NivelResumo = 'total' | 'cras' | 'grupo' | 'tipo' | 'marcador';

/** Linha de public.resumo_mensal (11.4). Só agregados — nenhum dado pessoal de família. */
export interface LinhaResumoMensal {
  mes: string;
  nivel: NivelResumo;
  cras_id: string | null;
  cras_nome: string | null;
  grupo: string | null;
  tipo_id: number | null;
  descricao: string | null;
  marcador: string | null;
  atendimentos: number | string;
  familias: number | string;
  sem_identificacao: number | string;
  segundos: number | string;
  com_tempo: number | string;
}

/** Linha de public.resumo_mensal_equipe (11.4). */
export interface LinhaResumoEquipe {
  cras_id: string;
  cras_nome: string;
  servidores: number | string;
  dias_disponiveis: number | string;
  dias_ausencia: number | string;
  ausencias_por_categoria: Record<string, number | string> | null;
  meta_ajustada: number | string;
  realizado_meta: number | string;
  atendimentos_por_servidor_dia: number | string | null;
  correcoes_aprovadas: number | string;
  correcoes_pendentes: number | string;
}

export type EstadoMelhoria =
  | 'recebida'
  | 'aguardando_informacao'
  | 'em_analise'
  | 'planejada'
  | 'em_desenvolvimento'
  | 'em_testes'
  | 'entregue'
  | 'recusada'
  | 'duplicada';
export type TipoMelhoria = 'problema' | 'melhoria' | 'nova_funcao' | 'relatorio' | 'duvida';
export type AreaMelhoria =
  | 'novo_atendimento'
  | 'meus_atendimentos'
  | 'correcoes'
  | 'painel'
  | 'gestao'
  | 'administracao'
  | 'perfil'
  | 'melhorias'
  | 'outra';
export type AlcanceMelhoria = 'so_eu' | 'meu_cras' | 'todos';
export type Prioridade = 'baixa' | 'media' | 'alta' | 'urgente';

/** public.melhorias (11.6). */
export interface Melhoria {
  id: string;
  numero: number;
  solicitante_id: string;
  solicitante_nome: string;
  cras_id: string | null;
  titulo: string;
  tipo: TipoMelhoria;
  area: AreaMelhoria;
  descricao: string;
  beneficio: string;
  alcance: AlcanceMelhoria;
  prioridade_sugerida: Prioridade;
  justificativa_urgencia: string | null;
  prazo_desejado: string | null;
  motivo_prazo: string | null;
  estado: EstadoMelhoria;
  prioridade_final: Prioridade | null;
  previsao: string | null;
  como_testar: string | null;
  versao_id: number | null;
  duplicada_de: string | null;
  ordem: number;
  entregue_em: string | null;
  created_at: string;
  updated_at: string;
}

export type TipoEventoMelhoria = 'criacao' | 'estado' | 'comentario' | 'triagem' | 'redacao' | 'validacao';

/** public.melhoria_eventos (11.6) — linha do tempo imutável. */
export interface EventoMelhoria {
  id: number;
  melhoria_id: string;
  autor_id: string | null;
  autor_nome: string;
  tipo: TipoEventoMelhoria;
  estado_de: EstadoMelhoria | null;
  estado_para: EstadoMelhoria | null;
  texto: string | null;
  editado_em: string | null;
  oculto: boolean;
  oculto_motivo: string | null;
  oculto_por?: string | null;
  oculto_em?: string | null;
  created_at: string;
}

export interface MudancasVersao {
  funcionario?: string[];
  coordenador?: string[];
  gestao?: string[];
  atencao?: string[];
}

/** public.versoes (11.6). */
export interface Versao {
  id: number;
  numero: string;
  titulo: string;
  resumo: string;
  mudancas: MudancasVersao | null;
  publicada: boolean;
  publicada_em: string | null;
  created_at?: string;
  updated_at?: string;
}

/** Linha de public.novidades_pendentes(). */
export interface NovidadePendente {
  id: number;
  numero: string;
  titulo: string;
  publicada_em: string | null;
  nao_lidas: number;
}

/** public.registros_operacao (11.7) — só números. */
export interface RegistroOperacao {
  id: number;
  tipo: 'backup';
  status: 'ok' | 'falha';
  detalhes: {
    run_id?: number | string;
    arquivo_bytes?: number | string;
    sha256?: string;
    banco_bytes?: number | string;
    contagens?: Record<string, number>;
  } | null;
  created_at: string;
}
