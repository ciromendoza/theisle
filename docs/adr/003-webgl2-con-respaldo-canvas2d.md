# ADR 003 — Render WebGL2 propio con respaldo Canvas 2D

Contexto: hay que dibujar sprites, rectángulos y círculos por lotes sin dependencias.

Decisión: renderer WebGL2 propio con instancing por lote; si WebGL2 no está disponible o falla, respaldo Canvas 2D (elegido en `renderer-factory.js`).

Alternativas descartadas: Canvas 2D solo (sin lotes para muchos sprites); librerías de render de terceros (violan ADR 001).

Estado: implementado.
