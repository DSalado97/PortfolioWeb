#!/usr/bin/env node
'use strict';

/**
 * Genera assets/downloads/rpg.html: el RPG en un único archivo que se puede jugar
 * sin conexión. Toma el marcado, los estilos y el JavaScript de las fuentes de la
 * página, así que no hay que editarlo a mano.
 *
 *   npm run empaquetar:rpg
 */

const fs = require('node:fs');
const path = require('node:path');

const rootDir = path.join(__dirname, '..');
const outputFile = path.join(rootDir, 'assets', 'downloads', 'rpg.html');

const read = (...parts) => fs.readFileSync(path.join(rootDir, ...parts), 'utf8').replace(/\r\n/g, '\n');

function extract(text, start, end, name) {
  const from = text.indexOf(start);
  const to = text.indexOf(end);
  if (from === -1 || to === -1 || to < from) {
    throw new Error(`No se encuentran las marcas «${start}» y «${end}» en ${name}`);
  }
  return text.slice(from + start.length, to).trim();
}

function generarDescargable() {
  const markup = extract(read('portfolio-details-rpg.html'), '<!-- rpg:start -->', '<!-- rpg:end -->', 'portfolio-details-rpg.html');
  const styles = extract(read('assets', 'css', 'main.css'), '/* === JUEGO RPG === */', '/* === FIN JUEGO RPG === */', 'main.css');
  const scripts = ['rpg-datos.js', 'rpg-core.js', 'rpg-render.js', 'rpg-audio.js', 'rpg-game.js']
    .map(file => read('assets', 'js', 'rpg', file).trim())
    .join('\n\n');
  if (/<\/script/i.test(scripts)) throw new Error('El JavaScript del juego no puede contener </script');

  return `<!DOCTYPE html>
<html lang="es">

<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex">
  <title>RPG</title>
  <meta name="description" content="RPG, de Daniel Salado. Versión para jugar sin conexión.">
  <style>
*,
*::before,
*::after {
  box-sizing: border-box;
}

html,
body {
  height: 100%;
  margin: 0;
}

body {
  overflow: hidden;
  background-color: #17130f;
  font-family: system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
  line-height: 1.5;
}

${styles}

.rpg-game {
  height: 100vh;
  height: 100svh;
  border-radius: 0;
}

@media (prefers-reduced-motion: reduce) {
  * {
    transition-duration: 0.01ms !important;
  }
}
  </style>
</head>

<body>
  ${markup}

  <script>
${scripts}
  </script>
</body>

</html>
`;
}

module.exports = { generarDescargable, outputFile };

if (require.main === module) {
  const html = generarDescargable();
  fs.mkdirSync(path.dirname(outputFile), { recursive: true });
  fs.writeFileSync(outputFile, html);
  console.log(`Generado ${path.relative(rootDir, outputFile)} (${(Buffer.byteLength(html) / 1024).toFixed(0)} KB)`);
}
