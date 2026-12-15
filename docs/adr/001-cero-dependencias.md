# ADR 001 — Cero dependencias npm

Contexto: el juego corre con Node (módulos nativos) y APIs del navegador, sin bundler ni compilación.

Decisión: cero paquetes npm — sin `dependencies` ni `devDependencies`, sin `node_modules` ni lockfile.

Alternativas descartadas: frameworks y librerías de render, audio y testing; toolchain con bundler o TypeScript.

Estado: vigente.
