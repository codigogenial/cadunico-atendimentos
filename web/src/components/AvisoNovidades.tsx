import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { marcarVersaoLida, novidadesPendentes } from '../lib/novidades';
import type { NovidadePendente } from '../lib/types';

/**
 * Aviso único após o login: "Novidades da versão X — ver / dispensar" (11.6).
 * Consulta novidades_pendentes UMA vez por sessão do Layout (sem polling). Falhas deixam o aviso oculto.
 */
export default function AvisoNovidades({ usuarioId }: { usuarioId: string | null | undefined }) {
  const [pendente, setPendente] = useState<NovidadePendente | null>(null);
  const [fechado, setFechado] = useState(false);
  const { pathname } = useLocation();

  useEffect(() => {
    if (!usuarioId) return;
    let vivo = true;
    (async () => {
      try {
        const p = await novidadesPendentes();
        if (vivo) setPendente(p);
      } catch {
        /* banco sem v5 ou sem rede: sem aviso */
      }
    })();
    return () => {
      vivo = false;
    };
  }, [usuarioId]);

  if (!pendente || fechado || pathname.startsWith('/novidades')) return null;

  async function dispensar() {
    if (!pendente) return;
    setFechado(true);
    try {
      await marcarVersaoLida(pendente.id);
    } catch {
      /* volta a aparecer no próximo login */
    }
  }

  const outras = pendente.nao_lidas - 1;
  return (
    <div className="aviso-novidades" role="status">
      <p>
        <strong>Novidades da versão {pendente.numero}</strong> — {pendente.titulo}
        {outras > 0 ? ` (e mais ${outras} ${outras === 1 ? 'versão' : 'versões'} não lida${outras === 1 ? '' : 's'})` : ''}
      </p>
      <div className="aviso-novidades-acoes">
        <Link className="botao botao-pequeno botao-primario" to={`/novidades/${pendente.numero}`} onClick={() => setFechado(true)}>
          Ver novidades
        </Link>
        <button type="button" className="botao botao-pequeno" onClick={() => void dispensar()}>
          Dispensar
        </button>
      </div>
    </div>
  );
}
