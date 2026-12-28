const { ipcRenderer } = require('electron');
require('./data-store');
const { touchBlock, setBlockStatus } = require('./block-dates');

// Tablero Kanban: muestra como tarjetas los bloques con estado de todas las notas.
// Se redibuja solo cuando cambian los datos (evento notes-updated); no usar setInterval.

const COLUMNS = [
    { status: 'pendiente', name: 'Pendiente' },
    { status: 'en-progreso', name: 'En progreso' },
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
let editing = null; // { key, html, priority, person, tag } de la tarjeta abierta para editar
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

// Una nota es "del día" solo si su título es DD-MM-AAAA
function parseDayTitle(title) {
    const match = /^(\d{2})-(\d{2})-(\d{4})$/.exec((title || '').trim());
    if (!match) return null;
    const [day, month, year] = match.slice(1).map(Number);
    const date = new Date(year, month - 1, day);
    return date.getMonth() === month - 1 && date.getDate() === day ? date : null;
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
    readList('notes').forEach((note) => {
        (note.blocks || []).forEach((block, blockIndex) => {
            if (block.type === 'divider' || !COLUMNS.some((c) => c.status === block.status)) return;
            newTasks.push({
                key: `${note.id}-${blockIndex}`,
                noteId: note.id,
                noteTitle: note.title || 'Sin título',
                blockIndex,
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

    if (editing && !tasks.some((t) => t.key === editing.key && t.html === editing.html)) editing = null;
    renderFilterOptions();
    render();
}

// Leer las notas justo antes de escribir. Si el bloque ya no es el de la tarjeta, no tocar nada.
function changeBlock(task, change) {
    const notes = readList('notes');
    const note = notes.find((n) => n.id === task.noteId);
    const block = note && note.blocks && note.blocks[task.blockIndex];
    if (!block || (block.content || '') !== task.html || block.status !== task.status) {
        loadTasks();
        showMessage('La nota cambió mientras tanto. Inténtalo de nuevo.');
        return false;
    }
    change(block, note);
    localStorage.setItem('notes', JSON.stringify(notes));
    ipcRenderer.send('note-updated', note);
    loadTasks();
    return true;
}

function moveTask(task, status) {
    if (task.status === status) return false;
    return changeBlock(task, (block) => setBlockStatus(block, status));
}

function saveEditing(task) {
    const values = editing;
    editing = null;
    const samePerson = values.person === (task.person ? task.person.id : '');
    const sameTag = values.tag === (task.tag ? task.tag.id : '');
    if (values.priority === task.priority && samePerson && sameTag) {
        render();
        return;
    }
    const saved = changeBlock(task, (block) => {
        block.priority = values.priority;
        if (!samePerson) {
            const person = persons.find((p) => p.id === values.person);
            block.assignedPerson = person
                ? { id: person.id, firstName: person.firstName, lastName: person.lastName || '' }
                : null;
        }
        if (!sameTag) {
            const tag = tags.find((t) => t.id === values.tag);
            block.tag = tag ? { id: tag.id, name: tag.name } : null;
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
        const deleted = changeBlock(task, (block, note) => note.blocks.splice(task.blockIndex, 1));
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
    form.appendChild(el('div', 'card-form-text', task.text || 'Sin contenido'));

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
        button('btn-text', 'Cancelar', () => { editing = null; render(); }),
        button('btn-text card-delete-btn', 'Eliminar', () => confirmDelete(task))
    );
    form.appendChild(actions);
    form.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') { editing = null; render(); }
    });
    return form;
}

function createCard(task, today) {
    const done = task.status === 'hecho';
    const card = el('article', 'kanban-card' + (done ? ' is-done' : ''));
    if (editing && editing.key === task.key) {
        card.appendChild(createEditForm(task));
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
    card.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        editing = {
            key: task.key,
            html: task.html,
            priority: task.priority,
            person: task.person ? task.person.id : '',
            tag: task.tag ? task.tag.id : ''
        };
        render();
        document.querySelector('.card-form select').focus();
    });

    const openNote = () => ipcRenderer.send('open-note-from-kanban', task.noteId, task.blockIndex);

    const main = el('div', 'card-main');
    const toggle = button('card-toggle', '', () => {
        if (moveTask(task, done ? 'pendiente' : 'hecho')) {
            showMessage(done ? 'Tarea devuelta a Pendiente.' : 'Tarea marcada como hecha.');
        }
    });
    toggle.title = done ? 'Volver a Pendiente' : 'Marcar como hecha';
    toggle.setAttribute('aria-label', toggle.title);
    toggle.innerHTML = '<svg aria-hidden="true" width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2.5 6.2 5 8.7 9.5 3.6"/></svg>';
    const text = button('card-text', task.text || 'Sin contenido', openNote);
    text.title = 'Abrir en la nota (clic derecho para cambiar prioridad, persona o etiqueta)';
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
    if (status === 'hecho') {
        [current, older].forEach((list) => list.sort((a, b) => b.time - a.time));
    }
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

    const visibleTasks = tasks.filter(matchesFilters);
    COLUMNS.forEach((column) => renderColumn(column, visibleTasks, today, bounds));
}

// ——— Inicio: los listeners de columnas y filtros se agregan una sola vez ———

function setupColumns() {
    const board = document.getElementById('kanbanBoard');
    COLUMNS.forEach(({ status, name }) => {
        const section = el('section', 'kanban-column');
        section.dataset.status = status;
        section.setAttribute('aria-label', name);
        const header = el('div', 'column-header');
        const count = el('span', 'column-count', '0');
        count.id = `count-${status}`;
        header.append(el('h2', '', name), count);
        const content = el('div', 'column-content');
        content.id = `column-${status}`;
        section.append(header, content);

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
