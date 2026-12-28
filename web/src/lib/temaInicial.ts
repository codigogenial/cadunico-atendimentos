// Importado no topo de main.tsx: aplica o tema antes do primeiro render (a CSP proíbe
// script inline no index.html, então este é o ponto mais cedo possível).
import { aplicarTema, temaInicial } from './tema';

aplicarTema(temaInicial());
