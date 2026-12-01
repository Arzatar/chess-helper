# Chess Helper

App de escritorio (Electron + Stockfish) para analizar partidas de ajedrez. Ver README.md para el uso, el desarrollo y cómo publicar versiones.

## Diseño

Esta app sigue el estándar de diseño general de **guia-diseno-apps** (repositorio privado https://github.com/Arzatar/guia-diseno-apps, clonado en el Escritorio junto a esta carpeta):

- Reglas, valores y patrones: ../guia-diseno-apps/GUIA.md (resumen de reglas en ../guia-diseno-apps/README.md)
- Revisión antes de publicar un cambio de interfaz: ../guia-diseno-apps/LISTA-DE-VERIFICACION.md
- Valores base en CSS: ../guia-diseno-apps/tokens.css

Lo general se corrige en esa guía, no aquí. Lo propio de esta app (colores, términos de ajedrez, pantallas) va en docs/diseno.md cuando exista.

La persona que usa la app no es programadora: todo tiene que verse y entenderse sin explicaciones (nada de modos ocultos, ni prompt() en Electron).
