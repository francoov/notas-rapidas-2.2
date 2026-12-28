const { ipcRenderer } = require('electron');
require('./data-store');
const { ensureBlockIds, ensureNotesHaveBlockIds } = require('./block-ids');
const { toDateTitle, parseDayTitle, findNoteForTitle, addNoteWithTitle } = require('./day-notes');
const { touchBlock, setBlockStatus } = require('./block-dates');

// Tablero Kanban: muestra como tarjetas los bloques con estado de todas las notas.
// Se redibuja solo cuando cambian los datos (evento notes-updated); no usar setInterval.

const COLUMNS = [
    { status: 'pendiente', name: 'Pendiente', canAdd: true },
    { status: 'en-progreso', name: 'En progreso', canAdd: true },
    { status: 'en-espera', name: 'En espera' },
    { status: 'hecho', name: 'Hecho' }
];
const PRIORITIES = ['p1', 'p2', 'p3', 'p4', 'p5'];
const DAYS = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

let tasks = [];
let persons = [];
let tags = [];
let lastSignature = null;

let period = 'semana'; // 'hoy', 'semana' o 'todo'
const filters = { text: '', person: '', tag: '', priority: '' };
const showOlder = {}; // estado -> true si la columna muestra también las anteriores
let editing = null; // { id, html, form, priority, person, tag } de la tarjeta abierta para editar
let draggedTask = null;

// ——— Fechas ———

function startOfDay(date) {
    return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function addDays(date, days) {
    return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
}

function getMonday(today) {
    return addDays(today, -((today.getDay() + 6) % 7));
}

function getPeriodBounds(today) {
    if (period === 'hoy') return { start: today, end: addDays(today, 1) };
    if (period === 'semana') return { start: getMonday(today), end: addDays(getMonday(today), 7) };
    return { start: -Infinity, end: Infinity };
}

function getPeriodLabel(today) {
    const dayAndMonth = (d) => `${d.getDate()} de ${MONTHS[d.getMonth()]}`;
    if (period === 'hoy') return `${DAYS[today.getDay()]} ${dayAndMonth(today)}`;
    if (period === 'todo') return 'Todas las notas';
    // De lunes a viernes, igual que la vista semanal
    const monday = getMonday(today);
    const friday = addDays(monday, 4);
    const from = monday.getMonth() === friday.getMonth() ? monday.getDate() : dayAndMonth(monday);
    return `${from} al ${dayAndMonth(friday)}`;
}

// Nombre corto de la nota de origen: "Hoy, vie 25", "Mié 23", "Jue 10 dic" o el título
function getOriginLabel(task, today) {
    const date = parseDayTitle(task.noteTitle);
    if (!date) return task.noteTitle;
    const day = `${DAYS[date.getDay()].slice(0, 3)} ${date.getDate()}`;
    if (date.getTime() === today.getTime()) return `Hoy, ${day.toLowerCase()}`;
    const monday = getMonday(today);
    if (date >= monday && date < addDays(monday, 7)) return day;
    const year = date.getFullYear() === today.getFullYear() ? '' : ` ${date.getFullYear()}`;
    return `${day} ${MONTHS[date.getMonth()].slice(0, 3)}${year}`;
}

// ——— Datos ———

function readList(key) {
    try {
        return JSON.parse(localStorage.getItem(key)) || [];
    } catch (_) {
        return [];
    }
}

function htmlToText(html) {
    const template = document.createElement('template');
    template.innerHTML = (html || '').replace(/<(br|\/div|\/p|\/li)\b[^>]*>/gi, ' $&');
    return template.content.textContent.replace(/\s+/g, ' ').trim();
}

function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
}

// Fecha que decide si la tarjeta entra en el período: las terminadas, cuándo se terminaron;
// el resto, el día de su nota o, si la nota no es de un día, cuándo se creó la tarea
function getTaskDate(note, block) {
    if (block.status === 'hecho') {
        return new Date(block.completedAt || block.blockUpdatedAt || block.createdAt || note.updatedAt || 0);
    }
    return parseDayTitle(note.title) || new Date(block.createdAt || note.createdAt || 0);
}

function loadTasks() {
    const newTasks = [];
    const notes = readList('notes');
    if (ensureNotesHaveBlockIds(notes)) localStorage.setItem('notes', JSON.stringify(notes));
    notes.forEach((note) => {
        (note.blocks || []).forEach((block) => {
            if (block.type === 'divider' || !COLUMNS.some((c) => c.status === block.status)) return;
            newTasks.push({
                id: block.id,
                noteId: note.id,
                noteTitle: note.title || 'Sin título',
                html: block.content || '',
                text: htmlToText(block.content),
                status: block.status,
                priority: block.priority || '',
                person: block.assignedPerson || null,
                tag: block.tag || null,
                time: getTaskDate(note, block).getTime()
            });
        });
    });
    tasks = newTasks;
    persons = readList('persons');
    tags = readList('tags');

    // Nada cambió (por ejemplo, el aviso de un cambio hecho aquí mismo): no redibujar
    const signature = JSON.stringify([startOfDay(new Date()), tasks, persons, tags]);
    if (signature === lastSignature) return;
    lastSignature = signature;

    if (editing && !tasks.some((t) => t.id === editing.id)) editing = null;
    renderFilterOptions();
    render();
}

// Leer las notas justo antes de escribir y buscar el bloque por su identificador
function changeBlock(task, change) {
    const notes = readList('notes');
    const note = notes.find((n) => n.id === task.noteId);
    const block = note && (note.blocks || []).find((b) => b.id === task.id);
    if (!block) {
        loadTasks();
        showMessage('La tarea ya no está en la nota.');
        return false;
    }
    change(block, note);
    saveNotes(notes, note);
    return true;
}

function saveNotes(notes, changedNote) {
    localStorage.setItem('notes', JSON.stringify(notes));
    ipcRenderer.send('note-updated', changedNote);
    loadTasks();
}

// Solo al cambiar el texto: mover una tarjeta no cuenta como modificar la nota
function touchNoteContent(note) {
    note.updatedAt = new Date().toISOString();
    // El listado vuelve a generar el resumen
    delete note.summary;
    delete note.contentHash;
}

// Agregar una tarea al final de la nota de hoy. Si la nota no existe, se crea.
function addTask(text, status) {
    const notes = readList('notes');
    const title = toDateTitle(new Date());
    const note = findNoteForTitle(notes, title) || addNoteWithTitle(notes, title);
    const now = new Date().toISOString();
    const block = {
        content: escapeHtml(text),
        status,
        priority: '',
        assignedPerson: null,
        tag: null,
        blockUpdatedAt: now,
        createdAt: now
    };
    note.blocks = note.blocks || [];
    // Si la nota termina en un bloque vacío (donde se sigue escribiendo), la tarea va antes
    const last = note.blocks[note.blocks.length - 1];
    const endsEmpty = last && last.type !== 'divider' && !last.status && !htmlToText(last.content);
    note.blocks.splice(note.blocks.length - (endsEmpty ? 1 : 0), 0, block);
    ensureBlockIds(note.blocks);
    touchNoteContent(note);
    saveNotes(notes, note);

    const task = tasks.find((t) => t.id === block.id);
    showMessage('Tarea agregada a la nota de hoy.' +
        (task && !matchesFilters(task) ? ' No se ve por los filtros activos.' : ''));
}

function moveTask(task, status) {
    if (task.status === status) return false;
    return changeBlock(task, (block) => setBlockStatus(block, status));
}

function startEditing(task) {
    editing = {
        id: task.id,
        html: task.html,
        priority: task.priority,
        person: task.person ? task.person.id : '',
        tag: task.tag ? task.tag.id : ''
    };
    editing.form = createEditForm(task);
    render();
    const text = editing.form.querySelector('.card-form-text');
    text.focus();
    window.getSelection().selectAllChildren(text);
    window.getSelection().collapseToEnd();
}

function stopEditing() {
    editing = null;
    render();
}

function saveEditing(task) {
    const values = editing;
    const textEl = values.form.querySelector('.card-form-text');
    const textChanged = textEl.innerHTML !== values.shownHtml;
    const current = tasks.find((t) => t.id === task.id) || task;
    if (textChanged && !htmlToText(textEl.innerHTML)) {
        showMessage('Escribe un texto o usa Eliminar para quitar la tarea.');
        return;
    }
    if (textChanged && current.html !== values.html) {
        values.html = current.html;
        showMessage('El texto también cambió en la nota. Guarda de nuevo para reemplazarlo.');
        return;
    }

    const personChanged = values.person !== (task.person ? task.person.id : '');
    const tagChanged = values.tag !== (task.tag ? task.tag.id : '');
    const priorityChanged = values.priority !== task.priority;
    editing = null;
    if (!textChanged && !personChanged && !tagChanged && !priorityChanged) {
        render();
        return;
    }
    // Escribir solo lo que se cambió aquí, para no pisar lo que haya cambiado en la nota
    const saved = changeBlock(task, (block, note) => {
        if (priorityChanged) block.priority = values.priority;
        if (personChanged) {
            const person = persons.find((p) => p.id === values.person);
            block.assignedPerson = person
                ? { id: person.id, firstName: person.firstName, lastName: person.lastName || '' }
                : null;
        }
        if (tagChanged) {
            const tag = tags.find((t) => t.id === values.tag);
            block.tag = tag ? { id: tag.id, name: tag.name } : null;
        }
        if (textChanged) {
            block.content = textEl.innerHTML;
            touchNoteContent(note);
        }
        touchBlock(block);
    });
    if (saved) showMessage('Cambios guardados en la nota.');
    else render();
}

function confirmDelete(task) {
    const dialog = document.getElementById('deleteDialog');
    document.getElementById('deleteDialogText').textContent = task.text || 'Sin contenido';
    dialog.returnValue = 'cancel';
    dialog.onclose = () => {
        if (dialog.returnValue !== 'delete') return;
        editing = null;
        const deleted = changeBlock(task, (block, note) => {
            note.blocks.splice(note.blocks.indexOf(block), 1);
            touchNoteContent(note);
        });
        if (deleted) showMessage('Tarea eliminada.');
        else render();
    };
    dialog.showModal();
}

// ——— Dibujo ———

function el(tagName, className, text) {
    const node = document.createElement(tagName);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
}

function button(className, text, onClick) {
    const node = el('button', className, text);
    node.type = 'button';
    node.addEventListener('click', onClick);
    return node;
}

function showMessage(text) {
    document.getElementById('kanbanMessage').textContent = text;
}

function personName(person) {
    return [person.firstName, person.lastName].filter(Boolean).join(' ');
}

function tagName(tag) {
    return tag.name || '';
}

// Nombre actual de la persona o etiqueta, con "(Eliminado)" si se quitó de la configuración
function currentName(item, list, getName) {
    const current = list.find((x) => x.id === item.id);
    if (!current) return getName(item);
    return getName(current) + (current.deleted ? ' (Eliminado)' : '');
}

// `selected` puede estar eliminado: se agrega igual para no perderlo al guardar
function fillSelect(select, emptyLabel, list, getName, selected) {
    select.innerHTML = '';
    select.add(new Option(emptyLabel, ''));
    list.filter((x) => !x.deleted).forEach((x) => select.add(new Option(getName(x), x.id)));
    if (selected && ![...select.options].some((o) => o.value === selected.id)) {
        select.add(new Option(currentName(selected, list, getName), selected.id));
    }
    select.value = selected ? selected.id : '';
}

function renderFilterOptions() {
    const fill = (id, key, label, list, getName) => {
        const selected = list.find((x) => x.id === filters[key] && !x.deleted);
        if (!selected) filters[key] = '';
        fillSelect(document.getElementById(id), label, list, getName, selected);
    };
    fill('filterPerson', 'person', 'Todas las personas', persons, personName);
    fill('filterTag', 'tag', 'Todas las etiquetas', tags, tagName);
}

// Buscar sin distinguir mayúsculas ni tildes
function normalize(text) {
    return text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

function matchesFilters(task) {
    return (!filters.text || normalize(task.text).includes(normalize(filters.text.trim()))) &&
        (!filters.person || (task.person && task.person.id === filters.person)) &&
        (!filters.tag || (task.tag && task.tag.id === filters.tag)) &&
        (!filters.priority || task.priority === filters.priority);
}

function createEditForm(task) {
    const form = el('div', 'card-form');
    // Se edita el contenido con su formato (negritas, viñetas), igual que en la nota
    const text = el('div', 'card-form-text');
    text.contentEditable = 'true';
    text.setAttribute('role', 'textbox');
    text.setAttribute('aria-multiline', 'true');
    text.setAttribute('aria-label', 'Texto de la tarea');
    text.innerHTML = task.html;
    editing.shownHtml = text.innerHTML;
    text.addEventListener('paste', (e) => {
        e.preventDefault();
        document.execCommand('insertText', false, e.clipboardData.getData('text/plain'));
    });
    text.addEventListener('keydown', (e) => {
        // Enter guarda; Mayús+Enter agrega una línea
        if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
            e.preventDefault();
            saveEditing(task);
        }
    });
    form.appendChild(text);

    const fields = el('div', 'card-form-fields');
    const addSelect = (label, key, fill) => {
        const select = el('select', 'field');
        select.setAttribute('aria-label', label);
        fill(select);
        select.value = editing[key];
        select.addEventListener('change', () => { editing[key] = select.value; });
        fields.appendChild(select);
    };
    addSelect('Prioridad', 'priority', (select) => {
        select.add(new Option('Prioridad', ''));
        PRIORITIES.forEach((p) => select.add(new Option(p.toUpperCase(), p)));
        if (task.priority && !PRIORITIES.includes(task.priority)) {
            select.add(new Option(task.priority, task.priority));
        }
    });
    addSelect('Persona', 'person', (select) => fillSelect(select, 'Persona', persons, personName, task.person));
    addSelect('Etiqueta', 'tag', (select) => fillSelect(select, 'Etiqueta', tags, tagName, task.tag));
    form.appendChild(fields);

    const actions = el('div', 'card-form-actions');
    actions.append(
        button('btn-primary', 'Guardar', () => saveEditing(task)),
        button('btn-text', 'Cancelar', stopEditing),
        button('btn-text card-delete-btn', 'Eliminar', () => confirmDelete(task))
    );
    form.appendChild(actions);
    form.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') stopEditing();
    });
    return form;
}

function createCard(task, today) {
    const done = task.status === 'hecho';
    const card = el('article', 'kanban-card' + (done ? ' is-done' : ''));
    if (editing && editing.id === task.id) {
        card.appendChild(editing.form);
        return card;
    }

    card.draggable = true;
    card.addEventListener('dragstart', (e) => {
        draggedTask = task;
        card.classList.add('dragging');
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', task.text);
    });
    card.addEventListener('dragend', () => {
        draggedTask = null;
        card.classList.remove('dragging');
        document.querySelectorAll('.kanban-column.drag-over').forEach((c) => c.classList.remove('drag-over'));
    });
    const openNote = () => ipcRenderer.send('open-note-from-kanban', task.noteId, task.id);

    const main = el('div', 'card-main');
    const toggle = button('card-toggle', '', () => {
        if (moveTask(task, done ? 'pendiente' : 'hecho')) {
            showMessage(done ? 'Tarea devuelta a Pendiente.' : 'Tarea marcada como hecha.');
        }
    });
    toggle.title = done ? 'Volver a Pendiente' : 'Marcar como hecha';
    toggle.setAttribute('aria-label', toggle.title);
    toggle.innerHTML = '<svg aria-hidden="true" width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2.5 6.2 5 8.7 9.5 3.6"/></svg>';
    const text = button('card-text', task.text || 'Sin contenido', () => startEditing(task));
    text.title = 'Editar tarea';
    main.append(toggle, text);
    if (task.priority) {
        main.appendChild(el('span', `card-priority priority-${task.priority}`, task.priority.toUpperCase()));
    }

    const meta = el('div', 'card-meta');
    const origin = button('card-origin', getOriginLabel(task, today), openNote);
    origin.title = 'Abrir la nota';
    meta.appendChild(origin);
    if (task.tag) meta.appendChild(el('span', '', currentName(task.tag, tags, tagName)));
    if (task.person) meta.appendChild(el('span', '', currentName(task.person, persons, personName)));

    card.append(main, meta);
    return card;
}

function getOlderLabel(status, count) {
    if (showOlder[status]) return 'Ocultar anteriores';
    if (status === 'hecho') return `Ver ${count} ${count === 1 ? 'terminada anterior' : 'terminadas anteriores'}`;
    return `Ver ${count} ${count === 1 ? 'anterior' : 'anteriores'} sin terminar`;
}

function renderColumn(column, visibleTasks, today, bounds) {
    const { status } = column;
    const inColumn = visibleTasks.filter((t) => t.status === status);
    const current = inColumn.filter((t) => t.time >= bounds.start && t.time < bounds.end);
    const older = inColumn.filter((t) => t.time < bounds.start);
    // Lo más reciente primero. Lo que no está hecho se ordena por día y conserva el orden de la nota.
    const sortKey = (t) => (status === 'hecho' ? t.time : startOfDay(new Date(t.time)).getTime());
    [current, older].forEach((list) => list.sort((a, b) => sortKey(b) - sortKey(a)));
    const shown = showOlder[status] ? current.concat(older) : current;

    document.getElementById(`count-${status}`).textContent = current.length;
    const content = document.getElementById(`column-${status}`);
    const scrollTop = content.scrollTop;
    const nodes = shown.map((t) => createCard(t, today));
    if (shown.length === 0) nodes.push(el('p', 'column-empty', 'No hay tareas en este período.'));
    if (older.length > 0) {
        const toggle = button('older-btn', getOlderLabel(status, older.length), () => {
            showOlder[status] = !showOlder[status];
            render();
        });
        toggle.setAttribute('aria-expanded', String(!!showOlder[status]));
        nodes.push(toggle);
    }
    content.replaceChildren(...nodes);
    content.scrollTop = scrollTop;
}

function render() {
    const today = startOfDay(new Date());
    const bounds = getPeriodBounds(today);
    document.getElementById('periodRange').textContent = getPeriodLabel(today);
    document.querySelectorAll('[data-period]').forEach((btn) => {
        btn.setAttribute('aria-pressed', String(btn.dataset.period === period));
    });
    document.getElementById('clearFiltersBtn').hidden = !Object.values(filters).some(Boolean);

    // La tarjeta en edición no se oculta aunque deje de cumplir los filtros
    const visibleTasks = tasks.filter((t) => matchesFilters(t) || (editing && editing.id === t.id));
    // Al redibujar se vuelve a insertar el formulario abierto: conservar el cursor
    const active = document.activeElement;
    const inForm = editing && editing.form.contains(active);
    const selection = window.getSelection();
    const range = inForm && selection.rangeCount ? selection.getRangeAt(0) : null;
    const caret = range && [range.startContainer, range.startOffset, range.endContainer, range.endOffset];
    COLUMNS.forEach((column) => renderColumn(column, visibleTasks, today, bounds));
    if (inForm && editing.form.isConnected) {
        active.focus();
        if (caret && active.isContentEditable) selection.setBaseAndExtent(...caret);
    }
}

// ——— Inicio: los listeners de columnas y filtros se agregan una sola vez ———

// Queda fuera del contenido que se redibuja, para no perder lo que se está escribiendo
function createAddArea(status) {
    const area = el('div', 'add-area');
    const openBtn = button('add-btn', '+ Agregar tarea a la nota de hoy', () => toggle(true));
    const form = el('form', 'add-form');
    const input = el('input', 'field');
    input.placeholder = 'Escribe la tarea';
    input.setAttribute('aria-label', 'Nueva tarea');
    const submit = el('button', 'btn-primary', 'Agregar');
    form.append(input, submit);

    const toggle = (open) => {
        openBtn.hidden = open;
        form.hidden = !open;
        input.value = '';
        (open ? input : openBtn).focus();
    };
    form.addEventListener('submit', (e) => {
        e.preventDefault();
        const text = input.value.trim();
        if (!text) {
            toggle(false);
            return;
        }
        addTask(text, status);
        input.value = '';
        input.focus();
    });
    form.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') toggle(false);
    });
    form.hidden = true;
    area.append(openBtn, form);
    return area;
}

function setupColumns() {
    const board = document.getElementById('kanbanBoard');
    COLUMNS.forEach(({ status, name, canAdd }) => {
        const section = el('section', 'kanban-column');
        section.dataset.status = status;
        section.setAttribute('aria-label', name);
        const header = el('div', 'column-header');
        const count = el('span', 'column-count', '0');
        count.id = `count-${status}`;
        header.append(el('h2', '', name), count);
        const content = el('div', 'column-content');
        content.id = `column-${status}`;
        section.append(header, ...(canAdd ? [createAddArea(status)] : []), content);

        section.addEventListener('dragover', (e) => {
            if (!draggedTask) return;
            e.preventDefault();
            e.dataTransfer.dropEffect = 'move';
            section.classList.add('drag-over');
        });
        section.addEventListener('dragleave', (e) => {
            if (!section.contains(e.relatedTarget)) section.classList.remove('drag-over');
        });
        section.addEventListener('drop', (e) => {
            e.preventDefault();
            section.classList.remove('drag-over');
            const task = draggedTask;
            draggedTask = null;
            if (task && moveTask(task, status)) showMessage(`Tarea movida a ${name}.`);
        });
        board.appendChild(section);
    });
}

function setupFilters() {
    const inputs = {
        filterText: 'text',
        filterPerson: 'person',
        filterTag: 'tag',
        filterPriority: 'priority'
    };
    Object.entries(inputs).forEach(([id, key]) => {
        document.getElementById(id).addEventListener('input', (e) => {
            filters[key] = e.target.value;
            render();
        });
    });
    document.getElementById('clearFiltersBtn').addEventListener('click', () => {
        Object.entries(inputs).forEach(([id, key]) => {
            filters[key] = '';
            document.getElementById(id).value = '';
        });
        render();
        document.getElementById('filterText').focus();
    });
    document.querySelectorAll('[data-period]').forEach((btn) => {
        btn.addEventListener('click', () => {
            period = btn.dataset.period;
            render();
        });
    });
}

setupColumns();
setupFilters();
loadTasks();

ipcRenderer.on('notes-updated', loadTasks);
ipcRenderer.on('data-imported', loadTasks);
// Al volver a la ventana puede haber cambiado el día, las personas o las etiquetas
window.addEventListener('focus', loadTasks);
