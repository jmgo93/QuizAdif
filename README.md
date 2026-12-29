# QuizMaster

PWA para preparar exámenes tipo test de **cualquier disciplina**: práctica, simulacros, repetición espaciada y estadísticas. Sin backend, funciona offline y es instalable en móvil y escritorio.

Cada disciplina es un **paquete cifrado** con su contraseña (o varias), sus subtemas, sus simulacros y su progreso independiente. El primero es ADIF. En la app, una disciplina se llama **tema** y sus secciones, **subtemas** (`topic` en los datos).

> Es una herramienta independiente de ayuda al estudio: no sustituye la documentación oficial ni las bases de una convocatoria.

## Para quien estudia

- **Examen rápido.** Tres preguntas (qué, cuántas y cómo) y empieza.
- **Examen a medida.** Subtemas, reparto entre ellos, tipo y estado de las preguntas, penalización, nota de corte, límite de tiempo y si se puede volver atrás. Se puede guardar para repetirlo.
- **Recordatorios.** La app pide permiso y avisa a la hora y los días elegidos, solo si ese día aún no se ha practicado («Llevas 3 días sin practicar»). Ver [Límites de los recordatorios](#límites-de-los-recordatorios).
- **Perfiles.** Cada persona tiene su progreso, sus estadísticas y sus temas desbloqueados. Se guardan solo en ese dispositivo y no llevan contraseña: separan datos, no los protegen.
- **Progreso en vivo.** Notas de los simulacros, actividad diaria, rendimiento por subtema y recomendaciones sobre qué trabajar. Se actualiza al responder, también si el panel está abierto en otra pestaña.
- **Revisión de exámenes.** Cada simulacro queda guardado y se puede abrir para ver qué se respondió.
- **Por qué y dónde.** Cada corrección cita lo que dice el documento, con su apartado y su página, y **Ver en el documento** abre el PDF por ese punto con el pasaje resaltado. En **Estudiar → Documentos** está el temario completo, con buscador. Los PDF se cargan una vez desde un archivo `.bin` que se entrega aparte y funcionan sin conexión.
- **Entender los errores con IA.** En **IA → Entender preguntas** se eligen las preguntas (fallos, un examen, un subtema…) y la app prepara un texto para pegarlo en ChatGPT, Claude, Gemini o NotebookLM junto con la teoría. Hay tres modos: explicar el porqué, hacer de tutor o comprobar las respuestas. En el último, la IA devuelve un JSON que se pega en la app para guardar las explicaciones junto a cada pregunta.

La app no envía nada a ninguna IA: es el usuario quien copia el texto. La IA puede equivocarse, así que sus explicaciones deben contrastarse con la teoría.

### Límites de los recordatorios

La app no tiene servidor, así que no son notificaciones *push* enviadas desde fuera:

| Situación | Aviso |
|---|---|
| App abierta o minimizada | A la hora elegida |
| App cerrada, instalada con Chrome o Edge (Android, ordenador) | Cuando el navegador despierta a la app (*Periodic Background Sync*); puede retrasarse horas o no llegar |
| App cerrada en iPhone, Safari o Firefox | No llega |

Para una hora fija en cualquier dispositivo está **Ajustes → Añadir a mi calendario**, que crea una cita repetida con alarma. Los avisos puntuales con la app cerrada exigirían un servidor de *Web Push*.

### Instalar

Botón **Instalar** (arriba o en Ajustes). Crea el icono en el móvil o un acceso directo en el ordenador y funciona sin conexión. En iPhone: Safari → Compartir → Añadir a pantalla de inicio.

## Añadir una disciplina

Requiere Node 20 o superior. No hay dependencias que instalar.

```bash
npm run nueva    -- derecho-civil "Derecho Civil"      # crea fuentes/derecho-civil/
npm run importar -- derecho-civil "carpeta con .docx"  # o copia tus .json en fuentes/derecho-civil/preguntas/
npm run referencias -- derecho-civil                   # opcional: cita y página de cada respuesta (ver abajo)
npm run clave    -- derecho-civil "una contraseña larga"
npm run packs                                          # valida, cifra y actualiza el catálogo
npm run check                                          # validación y pruebas
```

Después publica `packs/` con git. La app muestra la disciplina nueva sin tocar código.

### Formato de los Word

Una línea con el enunciado, una por opción y un `*` delante de la correcta. Se aceptan numeración (`12.`) y letras (`a)`).

```
¿Cuál es la capital de Francia?
Lyon
*París
Marsella
Niza
```

Para corregir una pregunta importada sin tocar el Word, usa `fuentes/<id>/correcciones.json`: `{ "id": { "replace": { "opción": "opción nueva" }, "answer": "texto de la correcta" } }` (`replace` es opcional). Se conserva al repetir la importación.

Lo ambiguo (dos respuestas marcadas, correcta repetida…) **no se importa**: queda en `fuentes/<id>/importacion-pendiente.md` para que lo corrijas en Word y repitas la importación. Repetirla no duplica preguntas ni hace perder progreso.

### `fuentes/<id>/pack.json`

| Campo | Uso |
|---|---|
| `name`, `icon`, `description`, `disclaimer` | Ficha **pública**: se ve sin contraseña |
| `blocks` | Bloques del temario (`id`, `name`, `icon`). Con uno solo, la app oculta el selector |
| `exams` | Simulacros. `parts` (`{"general": 10}`) o `size` (total); `penalty`: fallos que restan 1 punto, `0` para no restar |
| `topics` | Icono, fondo y borde de cada subtema (opcional) |
| `collections` | Grupos de preguntas (opcional). Con `"optional": true`, el usuario decide si los incorpora; en ADIF, el «Banco anterior» |
| `references` | Bibliografía |
| `documents` | PDF del temario: `id` (el `documentId` de las preguntas), `title`, `file` y, opcional, `publish` (ver [Cómo llegan los PDF](#cómo-llegan-los-pdf-a-los-usuarios)) |
| `importar` | Por cada Word: `topic`, `scope` (bloque), `category` y `documentId` |
| `reglas` | Exigencias de calidad para las preguntas no importadas (opcional) |

### Documentos y referencias

Para que cada respuesta explique de dónde sale:

1. Copia los PDF en `fuentes/<id>/documentos/`.
2. Decláralos en `pack.json`: `"documents": [{ "id": "VIA-22", "title": "Obras de tierra", "file": "via-22.pdf" }]`. El `id` debe coincidir con el `documentId` de las preguntas (el que pones en `importar`).
3. Ejecuta `npm run referencias -- <id>`. Busca cada respuesta en su PDF y guarda la cita, el apartado, la página y la posición en `referencias.json`. Si una pregunta trae `section`, busca dentro de ese apartado.
4. Revisa `referencias-por-revisar.md`: son los casos dudosos. Se resuelven en `referencias-revisadas.json`, que siempre manda:

```json
{
  "id-1": { "ok": true },
  "id-2": { "page": 7, "text": "principio del pasaje…final del pasaje" },
  "id-3": { "page": 9, "rows": ["Anchura mínima", "Anchura máxima"] },
  "id-4": { "none": true },
  "id-5": { "ok": true, "warn": "El documento dice otra cosa" }
}
```

5. Repite el paso 3 y publica con `npm run packs`.

El PDF debe tener texto seleccionable: de uno escaneado solo se puede indicar la página a mano (`{ "page": 7 }`). La búsqueda es automática y puede equivocarse: la app marca como «sin confirmar» lo que no ve claro.

#### Cómo llegan los PDF a los usuarios

`npm run packs` **no sube los PDF a GitHub**. Los reúne cifrados, junto con las citas, en `fuentes/<id>/<id>-documentos.bin`, fuera de git, y tú entregas ese archivo por el medio que prefieras. El usuario lo carga una vez en **Estudiar → Documentos** (o al pulsar **Ver en el documento**) y todo queda enlazado: la app ya sabe qué PDF, página y pasaje corresponde a cada pregunta.

- Solo se abre en la app, con el tema desbloqueado. Sin la contraseña es ilegible.
- La app solo acepta exactamente esos PDF. Si cambias alguno o **retiras una contraseña**, `npm run packs` genera otro `.bin` y hay que volver a entregarlo.
- Las **citas** literales de esos PDF viajan también en el `.bin`. En el paquete publicado solo van el apartado, la página y la posición. Si cambian las citas hay que entregar un `.bin` nuevo; mientras tanto, la app conserva las que ya tenía.

| `publish` en cada documento | Efecto |
|---|---|
| sin indicar | En el `.bin`, que se entrega aparte |
| `true` | Se publica cifrado en `packs/<id>/` y se descarga solo. Úsalo únicamente con documentos de libre distribución |
| `false` | La cita va en el `.bin`, pero el PDF no se incluye en ningún sitio |

Cualquiera con la contraseña y el `.bin` puede ver los documentos: comprueba que puedes facilitárselos.

## Contraseñas

```bash
npm run clave -- adif                               # añade una aleatoria
npm run clave -- adif "grupo-tarde-2027"            # añade esa
npm run clave -- adif --quitar "grupo-tarde-2027"   # la retira
npm run packs                                       # aplica los cambios
```

- Añadir una contraseña no afecta a nadie. **Quitarla cambia la clave de cifrado**: todos tendrán que introducir una vigente. El progreso se conserva.
- Las contraseñas están en `fuentes/claves.json`.

**Qué protege y qué no.** Los paquetes se cifran con AES-256-GCM y claves derivadas con PBKDF2, así que descargar el archivo no sirve sin contraseña. Pero es público y se puede atacar probando contraseñas: usa claves largas. Quien tenga una contraseña válida puede ver y copiar las preguntas y los documentos (la exportación para IA las saca en claro), y retirarla no borra lo que ya guardase.

## Qué se publica

| Carpeta | Contenido | En git |
|---|---|---|
| `packs/` | Paquetes y documentos cifrados, y catálogo | Sí |
| `fuentes/` | Preguntas y PDF en claro, contraseñas y claves | **No** |
| `A Incluir/`, `Recursos/` | Documentos originales | **No** |

`fuentes/` solo existe en tu equipo: **haz copia de seguridad**. Sin `claves.json` no se pueden actualizar los paquetes sin que todos vuelvan a introducir la contraseña.

## Estructura

```
index.html, sw.js, manifest.webmanifest   Shell y PWA
css/m3.css           Sistema visual basado en Material 3 (colores claro/oscuro, formas y componentes)
js/packs.js          Catálogo, desbloqueo, actualización y disciplina activa
js/pack-crypto.js    Cifrado (compartido por la app y los scripts)
js/db.js             IndexedDB
js/docs.js           Documentos del tema: descarga, copia cifrada y descifrado
js/views-docs.js     Citas, visor de PDF y lista de documentos
js/model.js          Preguntas, repetición espaciada (SM-2 simplificado) y métricas
js/profiles.js       Perfiles locales
js/exam-config.js    Exámenes configurables: filtros, reparto y reglas
js/reminders.js, reminder-core.js   Recordatorios (el segundo lo comparte el service worker)
js/install.js        Instalación como app
js/icons.js          Iconos Material Symbols
js/quiz.js           Sesiones y simulacros
js/analytics.js      Estadísticas y recomendaciones
js/charts.js         Gráficos
js/ai-study.js       Textos para la IA y lectura de sus explicaciones
js/transfer.js       Importar y exportar progreso y preguntas propias
js/views*.js, ui.js, visuals.js, app.js   Interfaz y rutas
scripts/             Herramientas para crear y publicar disciplinas
tests/               Pruebas
```

## Preguntas propias

En **Mis preguntas**, o dentro de cualquier tema, el usuario puede crear preguntas o importar JSON:

```json
{ "questions": [ { "enunciado": "¿Capital de Francia?", "options": ["Lyon", "París"], "correctIndex": 1, "feedback": "…", "topic": "Europa", "category": "Capitales" } ] }
```

Obligatorios: `enunciado`, `options` (≥2) y `correctIndex` (base 0). `"fixedOrder": true` evita barajar las opciones cuando se citan entre sí («A y B son correctas»).

Para pasar el progreso a otro dispositivo: **Banco → Exportar → Copia de progreso** e importarla allí con el mismo tema abierto.

## Desplegar

GitHub Pages desde `main` / `(root)`. Si cambias archivos de la app (no de `packs/`), sube la versión de `CACHE` en `sw.js`.

## Licencia

MIT. Incluye la fuente Roboto Flex (SIL OFL 1.1, `vendor/roboto-flex.LICENSE.txt`) y Material Symbols (Apache 2.0) y PDF.js de Mozilla (Apache 2.0, `vendor/pdfjs/LICENSE.txt`).
