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
