import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { listarCras, listarPerfis, listarTipos } from '../lib/dados';
import { isoValida, hojeISO } from '../lib/datas';
import { periodoDoPreset } from '../lib/gestao';
import type { FiltroDesempenho } from '../lib/dadosGestao';
import type { Cras, Perfil, TipoAtendimento } from '../lib/types';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ID_SIMPLES = /^[\w-]{1,64}$/;

/** Lê e valida os filtros da query string (?inicio=&fim=&cras=&func=). Valores inválidos voltam ao padrão. */
export function lerFiltroDaUrl(params: URLSearchParams, hoje = hojeISO()): { inicio: string; fim: string; cras: string; func: string } {
  const padrao = periodoDoPreset('este_mes', hoje);
  const inicio = params.get('inicio') ?? '';
  const fim = params.get('fim') ?? '';
  const id = (v: string | null) => (v && (UUID.test(v) || ID_SIMPLES.test(v)) ? v : '');
  return {
    inicio: isoValida(inicio) ? inicio : padrao.inicio,
    fim: isoValida(fim) ? fim : padrao.fim,
    cras: id(params.get('cras')),
    func: id(params.get('func')),
  };
}

export function queryDoFiltro(f: { inicio: string; fim: string; cras: string; func: string }): string {
  const p = new URLSearchParams({ inicio: f.inicio, fim: f.fim });
  if (f.cras) p.set('cras', f.cras);
  if (f.func) p.set('func', f.func);
  return p.toString();
}

/** Filtros da Gestão guardados na URL (o relatório de impressão usa os mesmos) + listas auxiliares. */
export function useFiltroGestao(perfil: Perfil | null) {
  const [params, setParams] = useSearchParams();
  const admin = perfil?.papel === 'admin';
  const f = lerFiltroDaUrl(params);
  const [crasLista, setCrasLista] = useState<Cras[]>([]);
  const [perfis, setPerfis] = useState<Perfil[]>([]);
  const [tipos, setTipos] = useState<TipoAtendimento[]>([]);
  const [versaoPerfis, setVersaoPerfis] = useState(0);

  useEffect(() => {
    listarCras(true).then(setCrasLista).catch(() => setCrasLista([]));
    listarTipos(true).then(setTipos).catch(() => setTipos([]));
  }, []);

  useEffect(() => {
    // Admin: todos os perfis; coordenador: o RLS devolve só os do seu CRAS.
    listarPerfis(admin ? null : perfil?.cras_id ?? null)
      .then(setPerfis)
      .catch(() => setPerfis([]));
  }, [admin, perfil?.cras_id, versaoPerfis]);

  function atualizar(mudancas: Partial<typeof f>) {
    const novo = { ...f, ...mudancas };
    if (mudancas.cras !== undefined && mudancas.cras !== f.cras && mudancas.func === undefined) novo.func = '';
    setParams(queryDoFiltro(novo), { replace: true });
  }

  const crasEfetivo = admin ? f.cras || null : perfil?.cras_id ?? null;
  const filtro: FiltroDesempenho = useMemo(
    () => ({ inicio: f.inicio, fim: f.fim, cras: crasEfetivo, funcionario: f.func || null }),
    [f.inicio, f.fim, crasEfetivo, f.func],
  );

  return { f, filtro, atualizar, crasLista, perfis, tipos, admin, recarregarPerfis: () => setVersaoPerfis((v) => v + 1) };
}
