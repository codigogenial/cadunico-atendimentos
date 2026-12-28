import { useEffect, useState } from 'react';
import { listarAuditoria, mensagemErroGestao } from '../../lib/dadosGestao';
import { formatarDataHora } from '../../lib/datas';
import { ROTULO_INDICADOR, formatarDecimal, mesCurto, nomeMes, numero, rotuloAlvoMeta, type Indicador } from '../../lib/gestao';
import type { RegistroAuditoria } from '../../lib/types';

interface Props {
  /** Histórico de uma meta (registro_id) ou de todas as metas de um mês (mes_ref). */
  registroId?: string;
  mes?: string;
  nomes: Map<string, string>;
  nomesTipos: Map<number, string>;
  titulo: string;
  onFechar: () => void;
}

const OPERACAO: Record<RegistroAuditoria['operacao'], string> = { insert: 'Criada', update: 'Alterada', desativar: 'Excluída' };

function valorCampo(campo: string, v: unknown, nomesTipos: Map<number, string>): string {
  if (v === null || v === undefined || v === '') return '—';
  if (campo === 'alvo') return formatarDecimal(numero(v as number), 2);
  if (campo === 'indicador') return ROTULO_INDICADOR[v as Indicador] ?? String(v);
  if (campo === 'mes') return mesCurto(String(v).slice(0, 10));
  if (campo === 'tipo_id') return rotuloAlvoMeta({ tipo_id: v as number }, nomesTipos);
  if (campo === 'ativo') return v ? 'ativa' : 'excluída';
  return String(v);
}

const CAMPOS: { chave: string; rotulo: string }[] = [
  { chave: 'alvo', rotulo: 'Alvo' },
  { chave: 'indicador', rotulo: 'Indicador' },
  { chave: 'tipo_id', rotulo: 'Tipo' },
  { chave: 'grupo', rotulo: 'Grupo' },
  { chave: 'mes', rotulo: 'Mês' },
  { chave: 'observacao', rotulo: 'Observação' },
];

/** O que mudou entre antes e depois (só os campos de negócio da meta). Exportado para testes. */
export function mudancasMeta(r: Pick<RegistroAuditoria, 'antes' | 'depois' | 'operacao'>, nomesTipos: Map<number, string>): string[] {
  const antes = r.antes ?? {};
  const depois = r.depois ?? {};
  if (r.operacao === 'insert') {
    const d = depois as Record<string, unknown>;
    return [
      `${valorCampo('indicador', d.indicador, nomesTipos)} — ${rotuloAlvoMeta({ tipo_id: d.tipo_id as number | null, grupo: d.grupo as string | null }, nomesTipos)}: alvo ${valorCampo('alvo', d.alvo, nomesTipos)}`,
    ];
  }
  const saida: string[] = [];
  for (const c of CAMPOS) {
    const a = (antes as Record<string, unknown>)[c.chave];
    const b = (depois as Record<string, unknown>)[c.chave];
    if (JSON.stringify(a ?? null) !== JSON.stringify(b ?? null)) {
      saida.push(`${c.rotulo}: ${valorCampo(c.chave, a, nomesTipos)} → ${valorCampo(c.chave, b, nomesTipos)}`);
    }
  }
  return saida;
}

/** Histórico imutável das metas (auditoria_gestao): quem, quando, valor antigo e novo, motivo (G-E6). */
export default function HistoricoMeta({ registroId, mes, nomes, nomesTipos, titulo, onFechar }: Props) {
  const [linhas, setLinhas] = useState<RegistroAuditoria[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    let vivo = true;
    setLinhas(null);
    listarAuditoria({ tabela: 'metas', registroId, mes })
      .then((l) => vivo && setLinhas(l))
      .catch((e) => vivo && setErro(`Não foi possível carregar o histórico. ${mensagemErroGestao(e)}`));
    return () => {
      vivo = false;
    };
  }, [registroId, mes]);

  return (
    <section className="historico" aria-labelledby="titulo-historico">
      <div className="titulo-com-acao">
        <h3 id="titulo-historico">{titulo}</h3>
        <button type="button" className="botao botao-pequeno" onClick={onFechar}>Fechar histórico</button>
      </div>
      {erro ? (
        <p className="erro-campo" role="alert">{erro}</p>
      ) : linhas === null ? (
        <p className="texto-suave">Carregando histórico…</p>
      ) : linhas.length === 0 ? (
        <p className="vazio">Nenhuma alteração registrada{mes ? ` em ${nomeMes(mes)}` : ''}.</p>
      ) : (
        <ol className="historico-lista">
          {linhas.map((r) => {
            const func = String((r.depois ?? r.antes ?? {})['funcionario_id'] ?? '');
            const autor = r.autor_id ? nomes.get(r.autor_id) ?? 'Usuário do sistema' : 'Banco de dados (SQL Editor)';
            const mudancas = mudancasMeta(r, nomesTipos);
            return (
              <li key={r.id} className="historico-item">
                <p className="historico-cabecalho">
                  <strong>{OPERACAO[r.operacao]}</strong>
                  {!registroId && func && <> — {nomes.get(func) ?? 'Funcionário'}</>}
                  <span className="texto-suave"> · {formatarDataHora(r.created_at)} · por {autor}</span>
                  {r.encerrado && <span className="badge badge-pendente">Mês encerrado</span>}
                </p>
                {mudancas.length > 0 && (
                  <ul className="historico-mudancas">
                    {mudancas.map((m) => <li key={m}>{m}</li>)}
                  </ul>
                )}
                {r.motivo && <p className="historico-motivo">Motivo: {r.motivo}</p>}
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
