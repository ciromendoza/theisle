# ADR 005 — Simulación sin gráficos con servidor autoritativo

Contexto: se busca determinismo y, a futuro, multijugador.

Decisión: la simulación es headless (`packages/sim`, sin DOM ni relojes), pensada para correr en un servidor autoritativo; el cliente solo presenta y manda intención.

Alternativas descartadas: simulación acoplada al render; cliente autoritativo.

Estado: sim headless implementada; servidor pendiente.
