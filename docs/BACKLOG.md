# Backlog de Notas Rápidas

Copia de lo cargado en Linear (https://linear.app/franco-ovalle) el 25-12-2026. **El estado al día está en Linear**; este archivo no se actualiza solo.
Cada `##` es un proyecto y cada `###` una tarea.
Prioridad según Linear: Urgente, Alta, Media, Baja. Tamaño: S (un rato), M (una sesión), L (varias sesiones).

Orden sugerido: **1 → 2 → 3 → 4 → 5**. El calendario y el Kanban nuevo dependen del proyecto 2.

## 1. Cerrar lo que está en curso

### FRA-2 · Guardar en git los cambios acumulados
Alta · S · `mantenimiento`
Hay 10 archivos modificados sin commit desde la vista semanal (líneas separadoras, unir y dividir bloques, ancho de los días, inicio en la semana, velocidad del listado).
**Listo cuando:** todo está en commits con mensajes claros en `dev`.

### FRA-3 · Compilar y publicar la versión 0.5.6
Media · S · `release`
El `.exe` 0.5.5 no incluye casi nada de lo último. Microsoft Defender suele bloquear los ejecutables recién compilados por un tiempo.
**Listo cuando:** el `.exe` abre y muestra la vista semanal al iniciar. **Depende de:** FRA-2.

## 2. Base de datos y notas del día

### FRA-4 · Identificar la nota de un día con un atributo propio
Alta · M · `datos`
Hoy una nota es "del día" solo porque su título es `DD-MM-AAAA`. Si se renombra, desaparece de la vista semanal.
Agregar `dayDate: "AAAA-MM-DD"` a la nota, independiente del título, y usarlo en la vista semanal, el listado (recomendación de hoy) y al crear.
Migración: asignarlo a las notas cuyo título ya es una fecha (146 al 25-12-2026).
**Listo cuando:** renombrar una nota del día no la saca de su día, y los respaldos exportados e importados conservan el atributo.

### FRA-5 · Resolver los días con más de una nota
Media · S · `datos`
Hay 4 notas cuyo título de fecha se repite. La vista semanal muestra solo una por día.
**Listo cuando:** está decidido qué hacer (unirlas o elegir la principal) y cada día tiene una sola nota. **Depende de:** FRA-4.

### FRA-6 · Guardar cada nota por separado en SQLite
Alta · L · `datos` `rendimiento`
Hoy todas las notas son un solo texto JSON: cada guardado reescribe el conjunto completo, y dos ventanas podrían pisarse los cambios.
Crear una tabla de notas (una fila por nota) y guardar solo la que cambió.
**Listo cuando:** guardar una nota no toca las demás, y la migración hace un respaldo antes de empezar.

### FRA-7 · Dar un identificador propio a cada bloque
Alta · M · `datos` `kanban`
El Kanban ubica cada tarjeta por su posición en la nota. Si se agregan, unen o borran bloques con el tablero abierto, un cambio puede caer en el bloque equivocado.
**Listo cuando:** mover, editar y borrar desde el Kanban usa el identificador del bloque.

### FRA-8 · Respaldo automático
Media · S · `datos`
Hoy solo existe la exportación manual.
**Listo cuando:** se guarda una copia diaria y se conservan las últimas 7. Conviene hacerlo antes de FRA-4 y FRA-6.

## 3. Kanban

### FRA-9 · Definir cómo debería ser el Kanban
Alta · S · `kanban` `diseño`
Falta anotar qué es lo que no gusta. Preguntas para decidirlo:
- ¿Qué se quiere ver al abrirlo: lo de hoy, lo de la semana o todo?
- ¿Qué molesta: el aspecto, la cantidad de tarjetas, los filtros o la forma de editar?
- ¿Bastan los estados Pendiente, En progreso y Hecho?
- ¿Se necesita crear tareas directamente desde el tablero?

**Listo cuando:** hay un boceto aprobado. Las tareas FRA-11 a FRA-13 son ideas y se ajustan con esta decisión.

### FRA-10 · Quitar el congelamiento al abrir el Kanban
Alta · S · `kanban` `rendimiento`
Se redibujan todos los íconos una vez por cada tarjeta, el mismo problema que tenía el listado. Con 300 tarjetas ficticias la ventana se congela unos 2,5 segundos; hoy hay 273 reales.
**Listo cuando:** abre sin congelarse con 300 tarjetas.

### FRA-11 · No mostrar todo lo terminado
Alta · S · `kanban`
200 de las 273 tarjetas están en "Hecho".
**Listo cuando:** por defecto se ven solo las terminadas recientemente, con opción de ver el resto. **Depende de:** FRA-9.

### FRA-12 · Crear y editar tarjetas desde el tablero
Media · M · `kanban`
Hoy hay que abrir la nota para agregar una tarea o cambiar su texto.
**Depende de:** FRA-7 y FRA-9.

### FRA-13 · Rediseñar las tarjetas y los filtros
Media · M · `kanban` `diseño`
**Depende de:** FRA-9.

## 4. Calendario

### FRA-14 · Mostrar el fin de semana en la vista semanal
Media · S · `calendario`
Opción para ver 5 o 7 días, que se recuerde al reabrir. Hoy los anchos de columna guardados asumen 5 días.

### FRA-15 · Vista mensual
Media · L · `calendario`
Calendario del mes con un resumen de cada día; al hacer clic se abre la nota o la semana.
**Depende de:** FRA-4.

### FRA-16 · Pasar pendientes a otro día
Baja · M · `calendario`
Idea: mover a hoy las tareas sin terminar de días anteriores.

## 5. Calidad y apariencia

### FRA-17 · Decidir qué hacer con los resúmenes automáticos
Media · S · `listado` `privacidad`
El listado y las notas cerradas pueden enviar el texto de cada nota (hasta 500 caracteres) a OpenAI para resumirlo. Desde el 25-12-2026 no se envía nada si no hay una clave configurada, y hoy no la hay.
**Listo cuando:** se elimina la función, o queda como opción que se activa a propósito.

### FRA-18 · Ajustar los colores
Baja · S · `diseño`
Juntar los colores en un solo lugar (variables CSS) para poder cambiarlos sin revisar cada pantalla.

### FRA-19 · Incluir los íconos en la app
Media · S · `mantenimiento`
Los íconos se descargan de internet (`unpkg.com/lucide@latest`) en cada ventana. Sin conexión pueden no aparecer, y una versión nueva podría romperlos.
**Listo cuando:** los íconos se ven sin internet.

### FRA-20 · Mostrar títulos y resúmenes como texto
Media · S · `seguridad`
El listado inserta el título y el resumen como HTML. Un texto con `<` puede verse mal o, en el peor caso, ejecutar código.

### FRA-21 · Pruebas automáticas
Media · M · `mantenimiento`
Dejar en el proyecto las pruebas de unir y dividir bloques, viñetas, líneas separadoras y vista semanal, usando siempre datos ficticios.
**Listo cuando:** un solo comando las ejecuta.

### FRA-22 · Actualizar Electron
Media · M · `mantenimiento`
El proyecto usa Electron 28, una versión antigua. Hay que recompilar `better-sqlite3` al cambiarla.
