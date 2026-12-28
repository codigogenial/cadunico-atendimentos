import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import Mensagem, { type MensagemEstado } from './Mensagem';
import Carregando from './Carregando';
import Cronometro from './Cronometro';
import CamposAtendimento, {
  contatoTextoLivre,
  idDoErro,
  paraCampos,
  validarEdicao,
  validarFormulario,
  valoresIniciais,
  type Erros,
  type Valores,
} from './CamposAtendimento';
import { useCronometro } from '../hooks/useCronometro';
import { listarTipos, salvarAtendimento } from '../lib/dados';
import { mensagemErro } from '../lib/supabase';
import { avisarAtendimentoSalvo } from '../lib/resumoHoje';
import type { AtendimentoDetalhado, DadosAtendimento, TipoAtendimento } from '../lib/types';

export { validarFormulario };

interface Props {
  /** Atendimento existente (modo edição — somente admin) ou null (novo). */
  inicial: AtendimentoDetalhado | null;
  /** Chamado após salvar. `novo` = true quando o usuário clicou "Salvar e novo". */
  onSalvo: (id: string, novo: boolean) => void;
  onCancelar?: () => void;
  /** Id do perfil logado: chave do cronômetro no localStorage (só no novo atendimento). */
  usuarioId?: string | null;
}

export default function FormAtendimento({ inicial, onSalvo, onCancelar, usuarioId }: Props) {
  const edicao = inicial !== null;
  const cronometro = useCronometro(edicao ? null : usuarioId ?? 'anonimo');
  const [tipos, setTipos] = useState<TipoAtendimento[] | null>(null);
  const originais = useMemo(() => valoresIniciais(inicial), [inicial]);
  const [valores, setValores] = useState<Valores>(originais);
  const tiposIniciais = useMemo(() => (inicial?.atendimento_tipos ?? []).map((t) => t.tipo_id), [inicial]);
  const [selecionados, setSelecionados] = useState<number[]>(tiposIniciais);
  const [tiposSalvos, setTiposSalvos] = useState<number[]>(tiposIniciais);
  const [idSalvo, setIdSalvo] = useState<string | null>(inicial?.id ?? null);
  const [erros, setErros] = useState<Erros>({});
  const [msg, setMsg] = useState<MensagemEstado | null>(null);
  const [salvando, setSalvando] = useState(false);
  // Falha ao carregar os tipos fica em estado próprio: antes ia para `msg` e, ao fechar a
  // mensagem, o formulário voltava a "Carregando…" para sempre (sem como selecionar tipos).
  const [erroTipos, setErroTipos] = useState<string | null>(null);
  const [tentativaTipos, setTentativaTipos] = useState(0);
  const primeiroCampo = useRef<HTMLInputElement>(null);
  const acaoRef = useRef<'salvar' | 'novo'>('salvar');

  useEffect(() => {
    let ativo = true;
    listarTipos()
      .then((lista) => {
        if (!ativo) return;
        // Em edição, mantém visíveis tipos já vinculados que foram desativados depois.
        const extras: TipoAtendimento[] = (inicial?.atendimento_tipos ?? [])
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
      .catch((e) => ativo && setErroTipos(`Não foi possível carregar os tipos de atendimento. ${mensagemErro(e)}`));
    return () => {
      ativo = false;
    };
  }, [inicial, tentativaTipos]);

  // Ao iniciar o cronômetro, some o aviso de "inicie o cronômetro".
  useEffect(() => {
    if (cronometro.estado.inicioEm && erros.tempo) setErros((e) => ({ ...e, tempo: undefined }));
  }, [cronometro.estado.inicioEm, erros.tempo]);

  function alterar<K extends keyof Valores>(campo: K, valor: Valores[K]) {
    setValores((v) => ({ ...v, [campo]: valor }));
    if (erros[campo]) setErros((e) => ({ ...e, [campo]: undefined }));
  }

  async function enviar(e: FormEvent) {
    e.preventDefault();
    const acao = acaoRef.current;
    setMsg(null);
    // Edição (admin): formato novo só nos campos alterados, como no banco (registros antigos).
    const novosErros = edicao ? validarEdicao(originais, valores, selecionados) : validarFormulario(valores, selecionados);
    // O tempo só é exigido na criação e só enquanto não houver registro parcial já gravado.
    const exigeTempo = !edicao && idSalvo === null;
    const erroTempo = exigeTempo ? cronometro.validar() : null;
    if (erroTempo) novosErros.tempo = erroTempo;
    setErros(novosErros);
    if (Object.values(novosErros).some(Boolean)) {
      setMsg({
        tipo: 'erro',
        texto: Object.keys(novosErros).length === 1 && erroTempo ? erroTempo : 'Corrija os campos destacados antes de salvar.',
      });
      document.getElementById(idDoErro(Object.keys(novosErros)[0]))?.focus();
      return;
    }
    const campos: DadosAtendimento = paraCampos(valores);
    // Edição: contato não alterado não é enviado — preserva o texto livre de registros antigos
    // (o formulário só mostra os dígitos; reenviá-los apagaria/truncaria o contato original).
    if (edicao && valores.contato === originais.contato) delete (campos as Partial<DadosAtendimento>).contato;
    if (exigeTempo) Object.assign(campos, cronometro.dados());
    setSalvando(true);
    try {
      const id = await salvarAtendimento(campos, selecionados, idSalvo, tiposSalvos);
      if (!edicao) cronometro.zerar();
      avisarAtendimentoSalvo();
      if (acao === 'novo' && !edicao) {
        setValores(valoresIniciais(null, valores.data));
        setSelecionados([]);
        setTiposSalvos([]);
        setIdSalvo(null);
        setErros({});
        setMsg({ tipo: 'sucesso', texto: 'Atendimento salvo! Cronômetro zerado: aperte ▶ Iniciar no próximo atendimento.' });
        primeiroCampo.current?.focus();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
      onSalvo(id, acao === 'novo');
    } catch (err) {
      const idParcial = (err as { atendimentoId?: string }).atendimentoId;
      if (idParcial) {
        // O atendimento foi gravado mas os tipos não: o próximo "Salvar" atualiza o mesmo registro.
        setIdSalvo(idParcial);
        setMsg({
          tipo: 'erro',
          texto: `O atendimento foi gravado, mas houve erro ao gravar os tipos. Clique em Salvar novamente. (${mensagemErro(err)})`,
        });
      } else {
        setMsg({ tipo: 'erro', texto: `Não foi possível salvar. ${mensagemErro(err)}` });
      }
    } finally {
      setSalvando(false);
    }
  }

  if (!tipos) {
    if (!erroTipos) return <Carregando texto="Carregando tipos de atendimento…" />;
    return (
      <div>
        <Mensagem msg={{ tipo: 'erro', texto: erroTipos }} />
        <button
          type="button"
          className="botao botao-primario"
          onClick={() => {
            setErroTipos(null);
            setTentativaTipos((n) => n + 1);
          }}
        >
          Tentar novamente
        </button>
      </div>
    );
  }

  return (
    <form className="form-atendimento" onSubmit={enviar} noValidate>
      <Mensagem msg={msg} onFechar={() => setMsg(null)} />

      {!edicao && <Cronometro cronometro={cronometro} erro={erros.tempo} desabilitado={salvando} />}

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
        primeiroCampoRef={primeiroCampo}
        contatoAntigo={edicao ? contatoTextoLivre(inicial?.contato) : null}
      />

      <div className="acoes acoes-form">
        <button type="submit" className="botao botao-primario" disabled={salvando} onClick={() => (acaoRef.current = 'salvar')}>
          {salvando && acaoRef.current === 'salvar' ? 'Salvando…' : 'Salvar'}
        </button>
        {!edicao && (
          <button type="submit" className="botao botao-secundario" disabled={salvando} onClick={() => (acaoRef.current = 'novo')}>
            {salvando && acaoRef.current === 'novo' ? 'Salvando…' : 'Salvar e novo'}
          </button>
        )}
        {onCancelar && (
          <button type="button" className="botao" onClick={onCancelar} disabled={salvando}>
            Cancelar
          </button>
        )}
      </div>
    </form>
  );
}
