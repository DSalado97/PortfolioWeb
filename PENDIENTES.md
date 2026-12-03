# PENDIENTES

Tareas que requieren datos personales o decisiones tuyas.

## Contenido

1. **Fechas de experiencia y formación** (`periodo`): están a `null` en MongoDB. Al rellenarlas (p. ej. `"2023 - 2024"`) aparecen en la web y en el CV.
2. **Descripciones de habilidades**: Claude, Codex, OpenCode, n8n y Google Apps Script solo muestran el nombre.
3. **Descripción del perfil**: es genérica; conviene sustituirla por logros concretos y el rol de ciberseguridad.
4. **Proyecto de ciberseguridad** (CTF, write-ups, laboratorio) que respalde el nuevo perfil.
5. **Textos de detalle de proyecto**: `portfolio-details-*.html` lleva su propio texto; no se genera desde MongoDB.
6. **Tarjetas de Dots, Billar y RPG**: la portada aún dice «Juego móvil inspirado en Agar.io» y «Juego móvil sencillo de billar», y el resto de campos describe las versiones Android. Los del RPG (`descripcion_*`, `mecanicas`, `tecnologias`) siguen describiendo la versión Ionic del TFG y no la versión web jugable. Actualizar `descripcion_corta`, `descripcion_larga`, `mecanicas`, `tecnicas_programacion` y `tecnologias` en MongoDB y ejecutar `npm run snapshot`.
7. **Vídeos antiguos de Dots, Billar y RPG**: ya no se usan en sus páginas, pero `video` en MongoDB los sigue citando (`dots.webm/mp4`, `billar.webm/mp4`, `rpg.webm/mp4` y sus pósteres). Quitar el campo antes de borrar los archivos; liberaría unos 6 MB de `assets/img`, que ahora ocupa 9,28 MB de 10.

## Cuentas externas

- Suspender o borrar el servicio de Render: cada push sigue lanzando un despliegue.
- Comprobar si el clúster de Atlas sigue existiendo (pausado) antes de darlo por perdido.

## Mejoras opcionales

- Etiquetas de tecnologías en las tarjetas, timeline con fechas y revisión de contraste.
- Pasar Lighthouse y los validadores de schema.org y W3C.
- Alojar las tipografías en `assets/fonts/` para no depender de Google Fonts.
