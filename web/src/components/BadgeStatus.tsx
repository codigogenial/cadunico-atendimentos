import { ROTULO_STATUS } from '../lib/correcoes';
import type { StatusCorrecao } from '../lib/types';

export default function BadgeStatus({ status }: { status: StatusCorrecao }) {
  return <span className={`badge badge-${status}`}>{ROTULO_STATUS[status] ?? status}</span>;
}
