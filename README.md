# Chess Helper

Aplicación de escritorio para Windows que analiza tus partidas de ajedrez con **Stockfish 19** en tu propio PC, gratis y sin conexión a servicios de pago. La revisión de partidas imita a la de chess.com: clasifica cada jugada y calcula tu precisión.

## Instalación

1. Ve a la [última versión](https://github.com/Arzatar/chess-helper/releases/latest) y descarga **`ChessHelper-Setup-X.Y.Z.exe`**.
2. Ábrelo y sigue el instalador. Crea accesos directos en el Escritorio y en el menú Inicio.
3. Si Windows muestra **"Windows protegió su PC"**, haz clic en **"Más información" → "Ejecutar de todas formas"**. Aparece porque el instalador no tiene firma digital de pago.

No hace falta instalar nada más: Stockfish viene incluido.

### Actualizaciones

La app **se actualiza sola**, como Discord. Al abrirla (y cada hora si queda abierta) busca una versión nueva y la descarga en segundo plano: suele ser poco, porque solo baja lo que cambió. Cuando está lista aparece una **flecha verde** arriba a la derecha, junto a los botones de minimizar y cerrar. Al pulsarla, la app se cierra, se actualiza y se vuelve a abrir sola. Si no la pulsas, la actualización se instala en silencio cuando cierras la app, y la próxima vez que la abras ya estará al día. Nunca te obliga a reiniciar ni te interrumpe con preguntas. También puedes buscar a mano en **? → Buscar actualizaciones** (junto al nombre de la app).

## Qué hace

- **Partidas**: cada lado lo llevas tú o un bot, en cualquier combinación — juega contra un bot, mueve ambos lados para estudiar o mira jugar a dos bots (con pausa). El bot se puede cambiar a mitad de partida.
- **Arma el tablero que quieras**: en la pestaña **Nueva partida** el tablero se edita directamente. Elige una pieza y haz clic en las casillas para ponerla (todas las que quieras), arrástrala desde la paleta, mueve las que ya están o quítalas con la goma. Empieza desde la posición inicial, desde solo los dos reyes o desde la partida que estás viendo, o pega un FEN. Eliges quién mueve primero (y los enroques, en "Más opciones"). Luego pones a cada lado "Tú" o un bot y pulsas **Empezar partida**.
  - **Límite de Stockfish**: solo acepta posiciones que podrían salir coronando peones. Además de 1 dama, 2 torres, 2 alfiles y 2 caballos, cada bando puede tener hasta 8 piezas más, y cada peón que quede en el tablero resta una (por ejemplo: rey y 9 damas, o 10 caballos). El editor lleva la cuenta y, si una posición no se puede jugar, dice por qué.
- **Historial**: toda partida que juegues, importes o analices se guarda sola (**☰ Historial** o tecla H). Ábrela para seguir jugando o analizando donde la dejaste, o bórrala. Para cambiarle el nombre, haz clic en el título encima de las jugadas (o en ✎ en el historial) y escribe. Cada partida es una sola entrada aunque la analices varias veces o cambies de bot.
- **Analizar sobre la marcha**: juega unas jugadas, pulsa "Analizar", sigue jugando y vuelve a analizar — solo se procesan las jugadas nuevas.
- **Análisis en vivo**: evaluación, varias líneas del motor, flechas y barra de evaluación. Haz clic en cualquier jugada de una línea para explorarla como variante. Contra un bot arranca apagado, para no ver la solución.
- **Importar**: trae tus partidas de chess.com o Lichess con solo tu nombre de usuario, o pega un PGN o un FEN.
- **Muchas partidas de una vez**: en Importar → PGN / FEN, **📂 Abrir archivo .pgn…** carga un archivo con todas las partidas que quieras (por ejemplo, el que descarga chess.com con todo tu archivo). Se guardan todas en el historial, ordenadas por la fecha en que se jugaron y vistas desde tu lado, sin repetir las que ya estaban. Con **Importar y analizarlas** se analizan una tras otra mientras sigues usando la app; una barra abajo a la derecha muestra el avance y **Detener** lo para. Lo que falte se sigue después con **★ Analizar las que faltan** en el historial.
- **Revisar partida**: clasifica cada jugada como chess.com (Brillante, Genial, Mejor, Excelente, Bien, Libro, Imprecisión, Error, Omisión, Error grave), calcula la precisión de cada jugador, reconoce la apertura y dibuja una gráfica de ventaja. "Ver línea" muestra lo que había que jugar.
- **Por qué**: en cada imprecisión, error u omisión explica qué salió mal y qué conseguía la mejor jugada, con la línea concreta: "Dejas el caballo de g5 sin defensa: 4...Ng5 5.Bxg5", "Permite mate en 2", "Permites que el rival corone un peón", "La mejor era R1e7#: da mate en 1". Las explicaciones salen de las líneas que calcula Stockfish; cuando no hay una causa concreta (algo de posición), lo dice con la evaluación.
- **Tiempo**: en las partidas importadas de chess.com o Lichess que se jugaron con reloj, el reloj de cada jugador aparece junto a su nombre y cambia al recorrer las jugadas (en naranja con poco tiempo, en rojo en apuro). La lista de jugadas muestra cuánto tardó cada jugada, con una barra. El comentario de cada jugada dice cuánto tiempo usó y si la jugó con poco tiempo, y el resumen cuenta las jugadas y los errores con poco tiempo de cada jugador. "Poco tiempo" depende del ritmo: con 3 minutos son 18 segundos o menos; con 10 minutos, 1 minuto o menos.
- **Practicar**: la pestaña **Practicar** arma ejercicios con tus propios errores. Salen de tus partidas analizadas, en las posiciones donde había algo concreto (un mate, una pieza para ganar, un ataque doble, una pieza que salvar o un mate que evitar) y se jugó otra cosa. Mueves en el tablero: si encuentras otra jugada igual de buena, Stockfish la acepta; en los mates el rival responde y hay que llegar hasta el final. Hay dos pistas (qué buscar y qué pieza mover), **Ver solución** y **Abrir la partida en esta jugada**. Los que fallas vuelven a salir primero y tu progreso queda guardado. Se puede elegir el tipo: dar mate, ganar material o defenderse.
- **Bots**: desde ~400 de Elo hasta la fuerza máxima de Stockfish, o un Elo exacto. Incluye pistas, deshacer y rendirse.
- **Volver atrás**: en tus partidas, jugar otra cosa desde una posición anterior reemplaza la continuación; en las importadas abre una variante y la partida real no se toca.

Atajos: ← → para moverte por las jugadas, ↑ ↓ para ir al inicio o al final, F para girar el tablero, y la rueda del ratón sobre el tablero.

### Qué tan parecida es a chess.com

chess.com no publica su fórmula de precisión, así que la app la aproxima. Con 150 partidas reales de chess.com (Elo de ~300 a ~3000), la precisión de la app queda en promedio a **~3,5 puntos** de la de chess.com en partidas que no se usaron para ajustarla. En partidas de nivel bajo la diferencia puede ser mayor.

## Uso de recursos

La app no usa una cantidad fija de CPU: se adapta a lo que tu PC tenga libre.

- Stockfish corre con **prioridad baja**: tus juegos y demás programas siempre van primero.
- Mide cada segundo y medio cuánta CPU usan los otros programas y le da a Stockfish solo lo que sobra, **sin pasar nunca del tope** (75 % por defecto; se cambia arriba a la derecha).
- La RAM también se adapta y siempre deja al menos 4 GB libres.

## Si algo falla

En **? → Abrir carpeta de registros** (junto al nombre de la app, arriba a la izquierda) está el archivo `chess-helper.log` con todo lo que pasó en la última sesión (y `chess-helper.old.log` con la anterior). Si la app no abre, el registro está en `%APPDATA%\Chess Helper\logs`.

## Desarrollo

Requiere [Node.js](https://nodejs.org/) 20 o superior.

```
npm install
npm run setup     # descarga Stockfish en engine/
npm start         # abre la app de escritorio
npm run web       # o la misma app en el navegador (http://localhost:3777)
```

Otros comandos: `npm test` (pruebas automáticas), `npm run update-engine` (actualiza Stockfish), `npm run build-openings` (regenera la base de aperturas), `npm run icon` (regenera el ícono) y `npm run dist` (arma el instalador en `dist/`).

Las partidas guardadas van en `%APPDATA%\Chess Helper\partidas` en la app instalada, y en `datos/partidas` con `npm run web`.

### Pruebas

`npm test` corre las pruebas con el probador de Node. Cubren la revisión (las partidas de referencia en `test/fixtures` deben dar las mismas categorías y precisión), las explicaciones, el modelo de partida (jugadas, cambios de bot, análisis incremental), el editor de posiciones, los relojes, la importación de varias partidas (sin repetir las que ya estaban), los ejercicios de Practicar y el historial (guardar dos veces no duplica). Se ejecutan en GitHub en cada cambio y antes de publicar una versión: si alguna falla, no se publica. Si un cambio en la revisión es intencional, `node test/actualizar-esperados.mjs` actualiza los valores esperados.

### Publicar una versión

1. Sube `version` en `package.json` y haz commit.
2. Crea y sube la etiqueta correspondiente: `git tag vX.Y.Z` y `git push origin vX.Y.Z`.

El flujo de GitHub Actions (`.github/workflows/release.yml`) arma el instalador con Stockfish incluido y lo publica en GitHub Releases. Las apps ya instaladas lo detectan solas. Sin la etiqueta no se publica nada.

## Licencia y créditos

Chess Helper se distribuye bajo la licencia [GPL-3.0](LICENSE).

- [Stockfish](https://stockfishchess.org/) — motor de ajedrez, GPL-3.0. Su licencia viaja junto al ejecutable.
- [chessground](https://github.com/lichess-org/chessground) (Lichess) — tablero, GPL-3.0.
- [chess.js](https://github.com/jhlywa/chess.js) — reglas de ajedrez, BSD-2-Clause.
- [Base de aperturas de Lichess](https://github.com/lichess-org/chess-openings) — dominio público (CC0).
- [Electron](https://www.electronjs.org/), [electron-updater](https://www.electron.build/), [Express](https://expressjs.com/) y [ws](https://github.com/websockets/ws) — MIT.
