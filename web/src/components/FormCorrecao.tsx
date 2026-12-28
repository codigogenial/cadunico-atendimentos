import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import Mensagem, { type MensagemEstado } from './Mensagem';
import Carregando from './Carregando';
import CamposAtendimento, { contatoTextoLivre, idDoErro, paraCampos, validarAlteracoes, valoresIniciais, type Erros, type Valores } from './CamposAtendimento';
import { avisarCorrecoesAlteradas, listarTipos, solicitarCorrecao } from '../lib/dados';
import { camposAlterados, tiposAlterados, validarMotivo } from '../lib/correcoes';
import { formatarData } from '../lib/datas';
import { mensagemErro } from '../lib/supabase';
import type { AtendimentoDetalhado, TipoAtendimento, TipoCorrecao } from '../lib/types';

interface Props {
  atendimento: AtendimentoDetalhado;
  onEnviado: () => void;
  onCancelar: () => void;
}

/**
 * Pedido de correção de um atendimento já salvo (funcionário/coordenador não editam direto).
 * "Alterar dados" envia em p_dados só as chaves que mudaram; tipos só se o conjunto mudou.
 */
export default function FormCorrecao({ atendimento, onEnviado, onCancelar }: Props) {
  const [tipo, setTipo] = useState<TipoCorrecao>('alteracao');
  const [motivo, setMotivo] = useState('');
  const [erroMotivo, setErroMotivo] = useState<string | null>(null);
  const originais = useMemo(() => valoresIniciais(atendimento), [atendimento]);
  const [valores, setValores] = useState<Valores>(originais);
  const tiposAtuais = useMemo(() => (atendimento.atendimento_tipos ?? []).map((t) => t.tipo_id), [atendimento]);
  const [selecionados, setSelecionados] = useState<number[]>(tiposAtuais);
  const [tipos, setTipos] = useState<TipoAtendimento[] | null>(null);
  const [erros, setErros] = useState<Erros>({});
  const [msg, setMsg] = useState<MensagemEstado | null>(null);
  const [enviando, setEnviando] = useState(false);
  const titulo = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    titulo.current?.focus();
  }, []);

  useEffect(() => {
    let ativo = true;
    listarTipos()
      .then((lista) => {
        if (!ativo) return;
        const extras: TipoAtendimento[] = (atendimento.atendimento_tipos ?? [])
          .filter((t) => !lista.some((l) => l.id === t.tipo_id))
          .map((t) => ({
            id: t.tipo_id,
            grupo: t.tipos_atendimento?.grupo ?? 'OUTROS',
            descricao: t.tipos_atendimento?.descricao ?? `Tipo ${t.tipo_id}`,
            ordem: 9999,
            ativo: false,
          }));
        setTipos([...lista, ...extras]);
      })
      .catch((e) => ativo && setMsg({ tipo: 'erro', texto: `Não foi possível carregar os tipos de atendimento. ${mensagemErro(e)}` }));
    return () => {
      ativo = false;
    };
  }, [atendimento]);

  function alterar<K extends keyof Valores>(campo: K, valor: Valores[K]) {
    setValores((v) => ({ ...v, [campo]: valor }));
    if (erros[campo]) setErros((e) => ({ ...e, [campo]: undefined }));
  }

  async function enviar(e: FormEvent) {
    e.preventDefault();
    setMsg(null);
    const eMotivo = validarMotivo(motivo);
    setErroMotivo(eMotivo);

    let dados: ReturnType<typeof camposAlterados> | null = null;
    let tiposProp: number[] | null = null;
    if (tipo === 'alteracao') {
      // Só os campos alterados são validados (P10): um NIS antigo inválido não bloqueia outra correção.
      const novosErros = validarAlteracoes(originais, valores, tiposAtuais, selecionados);
      setErros(novosErros);
      if (Object.values(novosErros).some(Boolean)) {
        setMsg({ tipo: 'erro', texto: 'Corrija os campos destacados antes de enviar.' });
        document.getElementById(idDoErro(Object.keys(novosErros)[0]))?.focus();
        return;
      }
      // Compara com os valores normalizados do formulário (ex.: contato antigo só com dígitos).
      dados = camposAlterados(paraCampos(originais), paraCampos(valores));
      tiposProp = tiposAlterados(tiposAtuais, selecionados);
      if (Object.keys(dados).length === 0 && !tiposProp) {
        setMsg({ tipo: 'erro', texto: 'Nenhum dado foi alterado. Mude os campos que precisam de correção ou escolha "Excluir registro".' });
        return;
      }
    }
    if (eMotivo) {
      document.getElementById('correcao-motivo')?.focus();
      return;
    }
    setEnviando(true);
    try {
      await solicitarCorrecao({
        atendimentoId: atendimento.id,
        tipo,
        motivo: motivo.trim(),
        dados: tipo === 'alteracao' && dados && Object.keys(dados).length > 0 ? dados : null,
        tipos: tipo === 'alteracao' ? tiposProp : null,
      });
      avisarCorrecoesAlteradas();
      onEnviado();
    } catch (err) {
      setMsg({ tipo: 'erro', texto: `Não foi possível enviar a solicitação. ${mensagemErro(err)}` });
    } finally {
      setEnviando(false);
    }
  }

  return (
    <form className="form-correcao" onSubmit={enviar} noValidate aria-labelledby="titulo-correcao">
      <h3 id="titulo-correcao" ref={titulo} tabIndex={-1}>
        Solicitar correção — {atendimento.nome_rf} ({formatarData(atendimento.data)})
      </h3>
      <p className="texto-suave texto-pequeno">
        A correção só é aplicada depois que um(a) administrador(a) aprovar.
      </p>
      <Mensagem msg={msg} onFechar={() => setMsg(null)} />

      <fieldset className="opcoes-correcao">
        <legend>O que precisa ser feito?</legend>
        <label className="check-inline">
          <input type="radio" name="tipo-correcao" value="alteracao" checked={tipo === 'alteracao'} onChange={() => setTipo('alteracao')} />
          Alterar dados
        </label>
        <label className="check-inline">
          <input type="radio" name="tipo-correcao" value="exclusao" checked={tipo === 'exclusao'} onChange={() => setTipo('exclusao')} />
          Excluir registro
        </label>
      </fieldset>

      {tipo === 'alteracao' &&
        (tipos ? (
          <CamposAtendimento
            valores={valores}
            erros={erros}
            alterar={alterar}
            tipos={tipos}
            selecionados={selecionados}
            onTipos={(ids) => {
              setSelecionados(ids);
              if (erros.tipos) setErros((er) => ({ ...er, tipos: undefined }));
            }}
            contatoAntigo={contatoTextoLivre(atendimento.contato)}
          />
        ) : (
          !msg && <Carregando texto="Carregando tipos de atendimento…" />
        ))}

      <div className="campo">
        <label htmlFor="correcao-motivo">
          Motivo da solicitação <span className="obrigatorio" aria-hidden="true">*</span>
        </label>
        <textarea
          id="correcao-motivo"
          rows={3}
          maxLength={1000}
          required
          value={motivo}
          aria-invalid={erroMotivo ? true : undefined}
          aria-describedby={erroMotivo ? 'erro-correcao-motivo' : 'dica-correcao-motivo'}
          onChange={(e) => {
            setMotivo(e.target.value);
            if (erroMotivo) setErroMotivo(null);
          }}
        />
        <span id="dica-correcao-motivo" className="texto-suave texto-pequeno">
          Entre 5 e 1000 caracteres ({motivo.trim().length}/1000).
        </span>
        {erroMotivo && <p id="erro-correcao-motivo" className="erro-campo">{erroMotivo}</p>}
      </div>

      <div className="acoes">
        <button type="submit" className="botao botao-primario" disabled={enviando || (tipo === 'alteracao' && !tipos)}>
          {enviando ? 'Enviando…' : 'Enviar solicitação'}
        </button>
        <button type="button" className="botao" onClick={onCancelar} disabled={enviando}>
          Cancelar
        </button>
      </div>
    </form>
  );
}
