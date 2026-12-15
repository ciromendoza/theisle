# ADR 002 — `ws`: única dependencia npm, solo para el servidor

Contexto: el multijugador (M7b) necesita un servidor WebSocket en Node. El
hot reload sigue con SSE (`node:http`) y el cliente usa el WebSocket NATIVO
del navegador (no `ws`).

Decisión: `ws` es la ÚNICA dependencia npm del proyecto, con versión EXACTA
(sin `^` ni `~`) en `dependencies` y nada en `devDependencies`. Instalada como
`ws@8.23.1` (publicada el 2026-11-27; `ws` no tiene dependencias propias).
`package-lock.json` se commitea y `npm ci` es requisito previo de `npm test`
(documentado en el README). El servidor la usa con `perMessageDeflate: false`.
Actualizar la versión exige una publicación estable con al menos dos semanas de
antigüedad y revisión manual (el ADR 001 sobre cero dependencias queda
acotado por esta excepción).

Alternativas descartadas: otras librerías de red (más peso y más superficie);
usar solo el WebSocket de Node 22 en el servidor (menos control de
`bufferedAmount` y del backpressure por cliente); mantener el veto de "cero
paquetes" (revertido por el usuario en M7b).

Estado: aceptado (M7b).
