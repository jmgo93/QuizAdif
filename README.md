# QuizMaster

PWA para preparar exámenes tipo test de **cualquier disciplina**: práctica, simulacros, repetición espaciada y estadísticas. Sin backend, funciona offline y es instalable en móvil y escritorio.

Cada disciplina es un **paquete cifrado** con su contraseña (o varias), sus temas, sus simulacros y su progreso independiente. El primero es ADIF.

> Es una herramienta independiente de ayuda al estudio: no sustituye la documentación oficial ni las bases de una convocatoria.

## Añadir una disciplina

Requiere Node 20 o superior. No hay dependencias que instalar.

```bash
npm run nueva    -- derecho-civil "Derecho Civil"      # crea fuentes/derecho-civil/
npm run importar -- derecho-civil "carpeta con .docx"  # o copia tus .json en fuentes/derecho-civil/preguntas/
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

Lo ambiguo (dos respuestas marcadas, correcta repetida…) **no se importa**: queda en `fuentes/<id>/importacion-pendiente.md` para que lo corrijas en Word y repitas la importación. Repetirla no duplica preguntas ni hace perder progreso.

### `fuentes/<id>/pack.json`

| Campo | Uso |
|---|---|
| `name`, `icon`, `description`, `disclaimer` | Ficha **pública**: se ve sin contraseña |
| `blocks` | Bloques del temario (`id`, `name`, `icon`). Con uno solo, la app oculta el selector |
| `exams` | Simulacros. `parts` (`{"general": 10}`) o `size` (total); `penalty`: fallos que restan 1 punto, `0` para no restar |
| `topics` | Icono, fondo y borde de cada tema (opcional) |
| `references` | Bibliografía |
| `importar` | Por cada Word: `topic`, `scope` (bloque), `category` y `documentId` |
| `reglas` | Exigencias de calidad para las preguntas no importadas (opcional) |

## Contraseñas

```bash
npm run clave -- adif                               # añade una aleatoria
npm run clave -- adif "grupo-tarde-2027"            # añade esa
npm run clave -- adif --quitar "grupo-tarde-2027"   # la retira
npm run packs                                       # aplica los cambios
```

- Añadir una contraseña no afecta a nadie. **Quitarla cambia la clave de cifrado**: todos tendrán que introducir una vigente. El progreso se conserva.
- Las contraseñas están en `fuentes/claves.json`.

**Qué protege y qué no.** Los paquetes se cifran con AES-256-GCM y claves derivadas con PBKDF2, así que descargar el archivo no sirve sin contraseña. Pero es público y se puede atacar probando contraseñas: usa claves largas. Quien tenga una contraseña válida puede ver y copiar las preguntas, y retirarla no borra lo que ya guardase.

## Qué se publica

| Carpeta | Contenido | En git |
|---|---|---|
| `packs/` | Paquetes cifrados y catálogo | Sí |
| `fuentes/` | Preguntas en claro, contraseñas y claves | **No** |
| `A Incluir/`, `Recursos/` | Documentos originales | **No** |

`fuentes/` solo existe en tu equipo: **haz copia de seguridad**. Sin `claves.json` no se pueden actualizar los paquetes sin que todos vuelvan a introducir la contraseña.

## Estructura

```
index.html, sw.js, manifest.webmanifest   Shell y PWA
js/packs.js          Catálogo, desbloqueo, actualización y disciplina activa
js/pack-crypto.js    Cifrado (compartido por la app y los scripts)
js/db.js             IndexedDB
js/model.js          Preguntas, repetición espaciada (SM-2 simplificado) y métricas
js/quiz.js           Sesiones y simulacros
js/transfer.js       Importar y exportar progreso y preguntas propias
js/views*.js, ui.js, visuals.js, app.js   Interfaz y rutas
scripts/             Herramientas para crear y publicar disciplinas
tests/               Pruebas
```

## Preguntas propias

En **Mis preguntas**, o dentro de cualquier disciplina, el usuario puede crear preguntas o importar JSON:

```json
{ "questions": [ { "enunciado": "¿Capital de Francia?", "options": ["Lyon", "París"], "correctIndex": 1, "feedback": "…", "topic": "Europa", "category": "Capitales" } ] }
```

Obligatorios: `enunciado`, `options` (≥2) y `correctIndex` (base 0). `"fixedOrder": true` evita barajar las opciones cuando se citan entre sí («A y B son correctas»).

Para pasar el progreso a otro dispositivo: **Banco → Exportar → Copia de progreso** e importarla allí con la misma disciplina abierta.

## Desplegar

GitHub Pages desde `main` / `(root)`. Si cambias archivos de la app (no de `packs/`), sube la versión de `CACHE` en `sw.js`.

## Licencia

MIT
