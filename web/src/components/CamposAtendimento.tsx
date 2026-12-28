import type { Ref } from 'react';
import SeletorTipos from './SeletorTipos';
import CampoData from './CampoData';
import { hojeISO, isoValida } from '../lib/datas';
import { somenteDigitos, validarCodigoFamiliar, validarContato, validarNIS, validarNomeRF } from '../lib/validacao';
import { mascararTelefone } from '../lib/perfil';
import { vazioParaNull } from '../lib/texto';
import type { AtendimentoDetalhado, AtendimentoInsert, TipoAtendimento } from '../lib/types';

export interface Valores {
  data: string;
  nis: string;
  codigo_familiar: string;
  nome_rf: string;
  endereco: string;
  referencia: string;
  contato: string;
  observacoes: string;
  acoes_realizadas: string;
}

export type Erros = Partial<Record<keyof Valores | 'tipos' | 'tempo', string>>;

export function valoresIniciais(a: AtendimentoDetalhado | null, data?: string): Valores {
  return {
    data: a?.data ?? data ?? hojeISO(),
    nis: a?.nis ?? '',
    codigo_familiar: a?.codigo_familiar ?? '',
    nome_rf: a?.nome_rf ?? '',
    endereco: a?.endereco ?? '',
    referencia: a?.referencia ?? '',
    // Só dígitos (registros antigos com texto livre ficam só com os números).
    contato: somenteDigitos(a?.contato).slice(0, 11),
    observacoes: a?.observacoes ?? '',
    acoes_realizadas: a?.acoes_realizadas ?? '',
  };
}

/** Validação pura do formulário (exportada para testes). */
export function validarFormulario(v: Valores, tipos: number[], hoje = hojeISO()): Erros {
  const erros: Erros = {};
  if (!v.data) erros.data = 'Informe a data do atendimento (dd/mm/aaaa).';
  else if (!isoValida(v.data)) erros.data = 'Data inválida. Use o formato dd/mm/aaaa.';
  else if (v.data > hoje) erros.data = 'A data não pode ser futura.';
  if (!v.nis.trim()) erros.nis = 'Informe o NIS (11 dígitos).';
  else if (!validarNIS(v.nis)) erros.nis = 'NIS inválido: deve ter 11 dígitos e dígito verificador correto.';
  if (v.codigo_familiar && !validarCodigoFamiliar(v.codigo_familiar))
    erros.codigo_familiar = 'O código familiar deve ter somente números (até 11 dígitos).';
  if (!v.nome_rf.trim()) erros.nome_rf = 'Informe o nome do responsável familiar.';
  else if (v.nome_rf.trim().length > 200) erros.nome_rf = 'Nome muito longo (máximo 200 caracteres).';
  else {
    const e = validarNomeRF(v.nome_rf);
    if (e) erros.nome_rf = e;
  }
  if (tipos.length === 0) erros.tipos = 'Selecione pelo menos um tipo de atendimento.';
  if (!v.endereco.trim()) erros.endereco = 'Informe o endereço.';
  const eContato = validarContato(somenteDigitos(v.contato));
  if (eContato) erros.contato = eContato;
  if (!v.acoes_realizadas.trim()) erros.acoes_realizadas = 'Descreva as ações realizadas.';
  return erros;
}

/**
 * Edição direta do admin: como no banco (v3), as regras de FORMATO novas — nome do RF sem números,
 * contato só dígitos e dígito verificador do NIS — só valem para o campo alterado; um registro
 * antigo fora do padrão não bloqueia a edição de outro campo. Obrigatórios continuam exigidos.
 */
export function validarEdicao(original: Valores, proposto: Valores, tipos: number[], hoje = hojeISO()): Erros {
  const erros = validarFormulario(proposto, tipos, hoje);
  const igual = (c: keyof Valores) => original[c].trim() === proposto[c].trim();
  if (erros.nome_rf && igual('nome_rf') && proposto.nome_rf.trim()) delete erros.nome_rf;
  if (erros.contato && igual('contato')) delete erros.contato;
  if (erros.nis && igual('nis') && /^\d{11}$/.test(proposto.nis)) delete erros.nis;
  return erros;
}

/**
 * Contato antigo gravado como texto livre (antes da v3), ex.: "fala com Maria". O formulário mostra
 * só os dígitos; este texto é exibido como dica para não se perder. null quando já está no formato novo.
 */
export function contatoTextoLivre(contato: string | null | undefined): string | null {
  const t = (contato ?? '').trim();
  return t && !/^\d{10,11}$/.test(t) ? t : null;
}

function mesmoConjunto(a: number[], b: number[]): boolean {
  const x = [...new Set(a)].sort((m, n) => m - n);
  const y = [...new Set(b)].sort((m, n) => m - n);
  return x.length === y.length && x.every((v, i) => v === y[i]);
}

/**
 * Validação do pedido de correção: valida só os campos ALTERADOS. Um valor antigo inválido ou
 * ausente (gravado antes das regras atuais) não bloqueia um pedido que muda outro campo; já
 * esvaziar um campo obrigatório continua proibido, porque o campo alterado é validado.
 */
export function validarAlteracoes(
  original: Valores,
  proposto: Valores,
  tiposOriginais: number[],
  tiposPropostos: number[],
  hoje = hojeISO(),
): Erros {
  const todos = validarFormulario(proposto, tiposPropostos, hoje);
  const saida: Erros = {};
  for (const [campo, msg] of Object.entries(todos) as [keyof Erros, string][]) {
    if (campo === 'tipos') {
      if (!mesmoConjunto(tiposOriginais, tiposPropostos)) saida.tipos = msg;
    } else if (campo !== 'tempo' && original[campo].trim() !== proposto[campo].trim()) {
      saida[campo] = msg;
    }
  }
  return saida;
}

/** Valores do formulário → campos normalizados de p_dados (trim, vazio → null). */
export function paraCampos(v: Valores): AtendimentoInsert {
  return {
    data: v.data,
    nis: vazioParaNull(v.nis),
    codigo_familiar: vazioParaNull(v.codigo_familiar),
    nome_rf: v.nome_rf.trim(),
    endereco: vazioParaNull(v.endereco),
    referencia: vazioParaNull(v.referencia),
    contato: vazioParaNull(somenteDigitos(v.contato)),
    observacoes: vazioParaNull(v.observacoes),
    acoes_realizadas: vazioParaNull(v.acoes_realizadas),
  };
}

/** Id do elemento a focar para o primeiro erro. */
export function idDoErro(campo: string): string {
  if (campo === 'tipos') return 'busca-tipos';
  if (campo === 'tempo') return 'cronometro-acao';
  return `campo-${campo}`;
}

interface Props {
  valores: Valores;
  erros: Erros;
  alterar: <K extends keyof Valores>(campo: K, valor: Valores[K]) => void;
  tipos: TipoAtendimento[];
  selecionados: number[];
  onTipos: (ids: number[]) => void;
  primeiroCampoRef?: Ref<HTMLInputElement>;
  /** Contato antigo em texto livre (edição/correção de registro anterior à v3). */
  contatoAntigo?: string | null;
}

/** Campos do atendimento (reaproveitados no novo, na edição do admin e na solicitação de correção). */
export default function CamposAtendimento({ valores, erros, alterar, tipos, selecionados, onTipos, primeiroCampoRef, contatoAntigo }: Props) {
  const props = (campo: keyof Valores) => ({
    id: `campo-${campo}`,
    'aria-invalid': erros[campo] ? true : undefined,
    'aria-describedby': erros[campo] ? `erro-${campo}` : undefined,
  });
  const erroDe = (campo: keyof Valores) =>
    erros[campo] ? <p id={`erro-${campo}`} className="erro-campo">{erros[campo]}</p> : null;

  return (
    <>
      <div className="grade grade-3">
        <CampoData
          id="campo-data"
          rotulo={<>Data <span className="obrigatorio" aria-hidden="true">*</span></>}
          inputRef={primeiroCampoRef}
          obrigatorio
          max={hojeISO()}
          valor={valores.data}
          onChange={(iso) => alterar('data', iso)}
          erro={erros.data}
        />
        <div className="campo">
          <label htmlFor="campo-nis">NIS <span className="obrigatorio" aria-hidden="true">*</span></label>
          <input
            {...props('nis')}
            required
            type="text"
            inputMode="numeric"
            autoComplete="off"
            maxLength={11}
            placeholder="11 dígitos"
            value={valores.nis}
            onChange={(e) => alterar('nis', somenteDigitos(e.target.value).slice(0, 11))}
          />
          {erroDe('nis')}
        </div>
        <div className="campo">
          <label htmlFor="campo-codigo_familiar">Código familiar</label>
          <input
            {...props('codigo_familiar')}
            type="text"
            inputMode="numeric"
            autoComplete="off"
            maxLength={11}
            value={valores.codigo_familiar}
            onChange={(e) => alterar('codigo_familiar', somenteDigitos(e.target.value).slice(0, 11))}
          />
          {erroDe('codigo_familiar')}
        </div>
      </div>

      <div className="campo">
        <label htmlFor="campo-nome_rf">Nome do responsável familiar (RF) <span className="obrigatorio" aria-hidden="true">*</span></label>
        <input {...props('nome_rf')} type="text" autoComplete="off" required maxLength={200} value={valores.nome_rf} onChange={(e) => alterar('nome_rf', e.target.value)} />
        {erroDe('nome_rf')}
      </div>

      <SeletorTipos tipos={tipos} selecionados={selecionados} onChange={onTipos} erro={erros.tipos} />

      <div className="grade grade-2">
        <div className="campo">
          <label htmlFor="campo-endereco">Endereço <span className="obrigatorio" aria-hidden="true">*</span></label>
          <input {...props('endereco')} type="text" autoComplete="off" required maxLength={300} value={valores.endereco} onChange={(e) => alterar('endereco', e.target.value)} />
          {erroDe('endereco')}
        </div>
        <div className="campo">
          <label htmlFor="campo-referencia">Referência para localização</label>
          <input {...props('referencia')} type="text" autoComplete="off" maxLength={300} value={valores.referencia} onChange={(e) => alterar('referencia', e.target.value)} />
        </div>
      </div>

      <div className="campo campo-medio">
        <label htmlFor="campo-contato">Contato</label>
        <input
          {...props('contato')}
          aria-describedby={[erros.contato ? 'erro-contato' : null, contatoAntigo ? 'dica-contato-antigo' : null].filter(Boolean).join(' ') || undefined}
          type="tel"
          inputMode="numeric"
          autoComplete="off"
          maxLength={15}
          placeholder="(88) 99999-9999"
          value={mascararTelefone(valores.contato)}
          onChange={(e) => alterar('contato', somenteDigitos(e.target.value).slice(0, 11))}
        />
        {contatoAntigo && (
          <p id="dica-contato-antigo" className="texto-suave texto-pequeno">
            Registrado antes como: “{contatoAntigo}” (texto livre). Se você não mexer neste campo, o registro antigo é mantido;
            para corrigir, digite o número com DDD.
          </p>
        )}
        {erroDe('contato')}
      </div>

      <div className="grade grade-2">
        <div className="campo">
          <label htmlFor="campo-observacoes">Observações</label>
          <textarea {...props('observacoes')} rows={4} maxLength={2000} value={valores.observacoes} onChange={(e) => alterar('observacoes', e.target.value)} />
        </div>
        <div className="campo">
          <label htmlFor="campo-acoes_realizadas">Ações realizadas <span className="obrigatorio" aria-hidden="true">*</span></label>
          <textarea {...props('acoes_realizadas')} rows={4} required maxLength={2000} value={valores.acoes_realizadas} onChange={(e) => alterar('acoes_realizadas', e.target.value)} />
          {erroDe('acoes_realizadas')}
        </div>
      </div>
    </>
  );
}
