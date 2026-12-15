# ADR 002 — ws: única dependencia prevista, sin instalar hoy

Contexto: no hay red todavía; el hot reload usa SSE con `node:http`, y el multijugador es un paso futuro (M7).

Decisión: `ws` será la única dependencia permitida, prevista desde M7. Hoy NO está instalada y no se menciona en el código.

Alternativas descartadas: otras librerías de red; instalar `ws` antes de tiempo.

Estado: pendiente (M7).
