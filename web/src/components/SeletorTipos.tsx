import { useMemo, useState } from 'react';
import type { TipoAtendimento } from '../lib/types';
import { normalizar } from '../lib/texto';

interface Props {
  tipos: TipoAtendimento[];
  selecionados: number[];
  onChange: (ids: number[]) => void;
  erro?: string | null;
}

export default function SeletorTipos({ tipos, selecionados, onChange, erro }: Props) {
  const [busca, setBusca] = useState('');

  const grupos = useMemo(() => {
    const termo = normalizar(busca);
    const filtrados = termo
      ? tipos.filter((t) => normalizar(t.descricao).includes(termo) || normalizar(t.grupo).includes(termo))
      : tipos;
    const mapa = new Map<string, TipoAtendimento[]>();
    for (const t of filtrados) {
      const lista = mapa.get(t.grupo) ?? [];
      lista.push(t);
      mapa.set(t.grupo, lista);
    }
    return [...mapa.entries()];
  }, [tipos, busca]);

  const porId = useMemo(() => new Map(tipos.map((t) => [t.id, t])), [tipos]);

  function alternar(id: number) {
    onChange(selecionados.includes(id) ? selecionados.filter((s) => s !== id) : [...selecionados, id]);
  }

  return (
    <fieldset className={erro ? 'seletor-tipos com-erro' : 'seletor-tipos'} aria-describedby={erro ? 'erro-tipos' : undefined}>
      <legend>
        Tipo(s) de atendimento <span className="obrigatorio" aria-hidden="true">*</span>
        <span className="sr-only"> (obrigatório, selecione pelo menos um)</span>
      </legend>

      <div className="chips" aria-live="polite">
        {selecionados.length === 0 ? (
          <span className="texto-suave">Nenhum tipo selecionado.</span>
        ) : (
          selecionados.map((id) => (
            <span key={id} className="chip">
              {porId.get(id)?.descricao ?? `Tipo ${id}`}
              <button type="button" onClick={() => alternar(id)} aria-label={`Remover ${porId.get(id)?.descricao ?? 'tipo'}`}>
                ×
              </button>
            </span>
          ))
        )}
      </div>

      <div className="campo campo-busca">
        <label htmlFor="busca-tipos">Buscar tipo</label>
        <input
          id="busca-tipos"
          type="search"
          placeholder="Digite parte do nome (ex.: inclusão, visita)"
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault(); }}
        />
      </div>

      <div className="lista-tipos">
        {grupos.length === 0 && <p className="texto-suave">Nenhum tipo encontrado para “{busca}”.</p>}
        {grupos.map(([grupo, itens]) => (
          <div key={grupo} className="grupo-tipos" role="group" aria-labelledby={`grupo-${normalizar(grupo).replace(/\W+/g, '-')}`}>
            <h3 id={`grupo-${normalizar(grupo).replace(/\W+/g, '-')}`} className="grupo-titulo">{grupo}</h3>
            {itens.map((t) => (
              <label key={t.id} className="opcao-tipo">
                <input type="checkbox" checked={selecionados.includes(t.id)} onChange={() => alternar(t.id)} />
                <span>{t.descricao}</span>
              </label>
            ))}
          </div>
        ))}
      </div>
      {erro && <p id="erro-tipos" className="erro-campo">{erro}</p>}
    </fieldset>
  );
}
