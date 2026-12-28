# Notas Rápidas

App de escritorio (Electron, JavaScript sin framework) para notas diarias y tareas. La interfaz y las respuestas van en español.

- Backlog: en Linear, equipo `FRA` (https://linear.app/franco-ovalle). `docs/BACKLOG.md` es la copia inicial.
- Detalle técnico: `DOCUMENTACION_TECNICA.md` (parte es anterior a SQLite y a la vista semanal; ante la duda manda el código)

## Comandos

- `npm start`: abrir en desarrollo. Hay una sola instancia permitida: si queda una ventana abierta, los cambios no se ven.
- `npm run rebuild:sqlite`: preparar SQLite para Electron. Hace falta después de `npm install`; sin esto la app no puede leer la base de datos.
- `npm run build:win`: compilar el `.exe` en `dist/`. Sube la versión en `package.json`.

## Mapa

- `main.js`: ventanas y mensajes entre ellas. Al iniciar abre la vista semanal; el listado se crea solo al pedirlo.
- `weekly-*`: vista semanal. Cada día incrusta `note.html?embedded=1` en un iframe.
- `note-*`: editor de una nota. `main-renderer.js` + `index.html`: listado. `kanban-*`, `settings-*`, `closed-notes-*`: sus ventanas.
- `block-ids.js`: identificador (`id`) de cada bloque; buscar los bloques por él y no por su posición.
- `day-notes.js`: título, búsqueda y creación de las notas del día.
- `block-dates.js`: fechas de última modificación y de término de un bloque; usarlo al cambiar un estado.
- `data-store.js`: redirige `localStorage` a SQLite para `notes`, `persons` y `tags`. `db/`: SQLite.

## Reglas importantes

- **Nunca probar con las notas reales** (`%APPDATA%\notas-rapidas`). Usar una carpeta aparte: `npx electron . --user-data-dir="<carpeta temporal>"`.
- Todas las notas se guardan juntas como un solo JSON. Leer justo antes de escribir para no pisar cambios de otra ventana.
- Una nota es "del día" solo si su título es `DD-MM-AAAA` (ver FRA-4 en el backlog).
- Un bloque con `type: 'divider'` es una línea separadora: no tiene texto ni estados.
- `setupBlockHandles()` vuelve a agregar listeners a los bloques; las teclas nuevas del editor van en el listener de captura del documento, al final de `note-renderer.js`.
- `lucide.createIcons()` recorre todo el documento: llamarlo una vez después de dibujar, nunca dentro de un ciclo.
- Los cambios del editor se prueban en la nota normal y en la vista semanal.
- El bloqueo de Microsoft Defender a los `.exe` nuevos es política de la empresa: no desactivarlo ni esquivarlo.
- Trabajar en la rama `dev`. Hacer commit o push solo cuando se pida.
