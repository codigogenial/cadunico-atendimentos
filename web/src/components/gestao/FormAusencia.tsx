import { useState, type FormEvent } from 'react';
import CampoData from '../CampoData';
import { mensagemErroGestao, salvarAusencia, type DadosAusencia } from '../../lib/dadosGestao';
import { ROTULO_CATEGORIA, diasNoPeriodo, periodoEncerrado } from '../../lib/gestao';
import type { Ausencia, CategoriaAusencia, Perfil } from '../../lib/types';

interface Props {
  perfil: Perfil;
  /** Quem pode receber a ausência (admin: todos com CRAS; coordenador: o seu CRAS, exceto ele mesmo). */
  elegiveis: Perfil[];
  /** Ausência em edição (null = nova). */
  inicial: Ausencia | null;
  hoje: string;
  nomeCras?: (id: string | null) => string;
  onSalvo: (texto: string) => void;
  onCancelar: () => void;
}

const CATEGORIAS = Object.keys(ROTULO_CATEGORIA) as CategoriaAusencia[];
/** Mesmo padrão do servidor (salvar_ausencia): código de CID ou a palavra "CID". */
const PADRAO_CID = /(^|[^A-Za-z0-9])[A-Za-z][0-9]{2}(\.[0-9])?($|[^A-Za-z0-9])|\bcid\b/i;

export interface RascunhoAusencia extends DadosAusencia {
  motivo: string;
}

/** Validação no cliente (espelha a RPC; o servidor continua decidindo). null = válido. */
export function validarAusencia(d: RascunhoAusencia, pedeMotivo: boolean): string | null {
  if (!d.funcionario_id) return 'Escolha o servidor.';
  if (!d.inicio || !d.fim) return 'Informe o início e o fim da ausência (dd/mm/aaaa).';
  if (d.fim < d.inicio) return 'A data final não pode ser anterior à data inicial.';
  if (diasNoPeriodo(d.inicio, d.fim) > 367) return 'O período máximo é de 366 dias.';
  if (d.meio_periodo && d.inicio !== d.fim) return 'Meio período só vale para um único dia.';
  const obs = (d.observacao ?? '').trim();
  if (obs && d.categoria === 'saude') return 'Não informe diagnóstico ou CID: para atestado, deixe a observação em branco.';
  if (obs && PADRAO_CID.test(obs)) return 'Não informe diagnóstico ou CID: para atestado, deixe a observação em branco.';
  if (obs.length > 200) return 'A observação deve ter no máximo 200 caracteres.';
  if (pedeMotivo) {
    const m = d.motivo.trim();
    if (m.length < 10 || m.length > 500) return 'Mês encerrado: informe o motivo da alteração (10 a 500 caracteres).';
  }
  return null;
}

/** Formulário de ausência (G-E1). Nunca CID/diagnóstico; atestado (saúde) sem observação. */
export default function FormAusencia({ perfil, elegiveis, inicial, hoje, nomeCras, onSalvo, onCancelar }: Props) {
  const admin = perfil.papel === 'admin';
  const [d, setD] = useState<RascunhoAusencia>(() => ({
    funcionario_id: inicial?.funcionario_id ?? '',
    inicio: inicial?.inicio ?? '',
    fim: inicial?.fim ?? '',
    categoria: inicial?.categoria ?? 'ferias',
    meio_periodo: inicial?.meio_periodo ?? false,
    observacao: inicial?.observacao ?? '',
    motivo: '',
  }));
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);

  const datas = [d.inicio, inicial?.inicio].filter((x): x is string => !!x).sort();
  const tocaEncerrado = datas.length > 0 && periodoEncerrado('ausencia', datas[0], hoje);
  const pedeMotivo = admin && tocaEncerrado;
  const umDia = !!d.inicio && d.inicio === d.fim;

  async function salvar(e: FormEvent) {
    e.preventDefault();
    setErro(null);
    const invalido = validarAusencia(d, pedeMotivo);
    if (invalido) return setErro(invalido);
    setSalvando(true);
    try {
      await salvarAusencia(inicial?.id ?? null, d, pedeMotivo ? d.motivo : null);
      onSalvo(inicial ? 'Ausência atualizada.' : 'Ausência registrada. A meta ajustada foi recalculada.');
    } catch (err) {
      setErro(mensagemErroGestao(err));
    } finally {
      setSalvando(false);
    }
  }

  const opcoes = inicial && !elegiveis.some((p) => p.id === inicial.funcionario_id) ? [] : elegiveis;

  return (
    <form className="form-meta" onSubmit={(e) => void salvar(e)} aria-labelledby="titulo-form-ausencia" noValidate>
      <h3 id="titulo-form-ausencia">{inicial ? 'Editar ausência' : 'Registrar ausência'}</h3>
      <p className="aviso-lgpd">
        <strong>LGPD:</strong> nunca informe CID, diagnóstico ou documento médico. Para atestado, escolha “{ROTULO_CATEGORIA.saude}” e deixe a observação em branco.
      </p>
      <div className="grade-form-meta">
        <div className="campo">
          <label htmlFor="aus-func">Servidor <span className="obrigatorio">*</span></label>
          <select id="aus-func" value={d.funcionario_id} disabled={!!inicial} onChange={(e) => setD({ ...d, funcionario_id: e.target.value })}>
            <option value="">Selecione…</option>
            {inicial && opcoes.length === 0 && <option value={inicial.funcionario_id}>Servidor atual</option>}
            {opcoes.map((p) => (
              <option key={p.id} value={p.id}>
                {p.nome}
                {admin && nomeCras && p.cras_id ? ` — ${nomeCras(p.cras_id)}` : ''}
              </option>
            ))}
          </select>
        </div>
        <div className="campo">
          <label htmlFor="aus-cat">Categoria <span className="obrigatorio">*</span></label>
          <select
            id="aus-cat"
            value={d.categoria}
            onChange={(e) => {
              const categoria = e.target.value as CategoriaAusencia;
              setD({ ...d, categoria, observacao: categoria === 'saude' ? '' : d.observacao });
            }}
          >
            {CATEGORIAS.map((c) => (
              <option key={c} value={c}>{ROTULO_CATEGORIA[c]}</option>
            ))}
          </select>
        </div>
        <CampoData id="aus-inicio" rotulo={<>Início <span className="obrigatorio">*</span></>} valor={d.inicio} onChange={(v) => setD((x) => ({ ...x, inicio: v, fim: x.fim || v }))} />
        <CampoData id="aus-fim" rotulo={<>Fim <span className="obrigatorio">*</span></>} valor={d.fim} min={d.inicio || undefined} onChange={(v) => setD((x) => ({ ...x, fim: v }))} />
      </div>
      <label className="check-inline">
        <input type="checkbox" checked={d.meio_periodo && umDia} disabled={!umDia} onChange={(e) => setD({ ...d, meio_periodo: e.target.checked })} />
        <span>Meio período (conta 0,5 dia){!umDia && ' — só para um único dia'}</span>
      </label>
      {d.categoria !== 'saude' && (
        <div className="campo">
          <label htmlFor="aus-obs">Observação (opcional)</label>
          <input
            id="aus-obs"
            type="text"
            maxLength={200}
            value={d.observacao ?? ''}
            aria-describedby="dica-aus-obs"
            onChange={(e) => setD({ ...d, observacao: e.target.value })}
          />
          <span id="dica-aus-obs" className="texto-suave texto-pequeno">Até 200 caracteres, ex.: “capacitação do Cadastro Único em Fortaleza”.</span>
        </div>
      )}
      {pedeMotivo && (
        <div className="campo">
          <label htmlFor="aus-motivo">Motivo (mês encerrado) <span className="obrigatorio">*</span></label>
          <textarea id="aus-motivo" rows={2} maxLength={500} value={d.motivo} onChange={(e) => setD({ ...d, motivo: e.target.value })} />
          <span className="texto-suave texto-pequeno">O período toca um mês encerrado (após o dia 5 do mês seguinte). A alteração fica no histórico com o motivo.</span>
        </div>
      )}
      {!admin && tocaEncerrado && (
        <p className="texto-suave texto-pequeno">
          Atenção: dias de mês encerrado (após o dia 5 do mês seguinte) só podem ser alterados pelo administrador.
        </p>
      )}
      {erro && <p className="erro-campo" role="alert">{erro}</p>}
      <div className="acoes">
        <button type="submit" className="botao botao-primario" disabled={salvando}>{salvando ? 'Salvando…' : 'Salvar ausência'}</button>
        <button type="button" className="botao" onClick={onCancelar}>Cancelar</button>
      </div>
    </form>
  );
}
