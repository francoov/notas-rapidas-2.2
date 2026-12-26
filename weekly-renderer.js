const { ipcRenderer } = require('electron');
require('./data-store');

// Vista semanal: muestra lado a lado las notas del día (título DD-MM-AAAA) de lunes a viernes.
// Cada columna incrusta el mismo editor de nota (note.html), así que se escribe igual que siempre.

const DAY_NAMES = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes'];
const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

let weekOffset = 0; // 0 = semana actual, -1 = anterior, etc.
let renderedNoteIds = []; // id de nota mostrado en cada columna (o null)

function readNotes() {
    try {
        const saved = localStorage.getItem('notes');
        return saved ? JSON.parse(saved) : [];
    } catch (_) {
        return [];
    }
}

// Mismo formato que usa la lista para la "nota del día"
function toDateTitle(d) {
    const day = String(d.getDate()).padStart(2, '0');
    const month = String(d.getMonth() + 1).padStart(2, '0');
    return `${day}-${month}-${d.getFullYear()}`;
}

function getWeekDays(offset) {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const dow = today.getDay(); // 0 = domingo
    const monday = new Date(today);
    monday.setDate(today.getDate() - ((dow + 6) % 7) + offset * 7);
    return DAY_NAMES.map((name, i) => {
        const d = new Date(monday);
        d.setDate(monday.getDate() + i);
        return { name, date: d, title: toDateTitle(d) };
    });
}

// Buscar la nota de un día por su título; se prefiere una nota activa si hay más de una
function findNoteForTitle(notes, title) {
    const matches = notes.filter(n => (n.title || '').trim() === title);
    if (matches.length === 0) return null;
    return matches.find(n => !(n.status === 'closed' || n.isClosed)) || matches[0];
}

function createNoteForTitle(title) {
    const notes = readNotes();
    const existing = findNoteForTitle(notes, title);
    if (existing) return existing.id;
    const now = new Date().toISOString();
    const newNote = {
        id: Date.now().toString(),
        title,
        blocks: [],
        createdAt: now,
        updatedAt: now,
        status: 'active',
        isClosed: false
    };
    notes.push(newNote);
    localStorage.setItem('notes', JSON.stringify(notes));
    ipcRenderer.send('note-updated', newNote);
    return newNote.id;
}

function noteFrameSrc(noteId) {
    return `note.html?id=${encodeURIComponent(noteId)}&embedded=1`;
}

// Abrir la nota de un día en su propia ventana
function openDayNote(body, noteId) {
    // Guardar antes lo último que se haya escrito en la columna, para que la ventana lo muestre
    try {
        const frame = body.querySelector('iframe');
        if (frame && frame.contentWindow.saveNote) frame.contentWindow.saveNote();
    } catch (_) {}
    ipcRenderer.send('open-note', noteId);
}

function renderDayBody(body, day, note) {
    body.innerHTML = '';
    const openBtn = body.parentElement.querySelector('.open-day-btn');
    openBtn.hidden = !note;
    openBtn.onclick = note ? () => openDayNote(body, note.id) : null;
    if (note) {
        const iframe = document.createElement('iframe');
        iframe.src = noteFrameSrc(note.id);
        iframe.dataset.noteId = note.id;
        body.appendChild(iframe);
    } else {
        const empty = document.createElement('div');
        empty.className = 'day-empty';
        const btn = document.createElement('button');
        btn.className = 'create-day-btn';
        btn.textContent = `+ Crear nota del ${day.title}`;
        btn.addEventListener('click', () => {
            createNoteForTitle(day.title);
            refreshChangedColumns();
        });
        empty.appendChild(btn);
        body.appendChild(empty);
    }
}

// ——— Ancho de los días: se ajusta arrastrando el borde entre columnas ———
const COLUMN_WEIGHTS_KEY = 'weeklyColumnWeights';
const MIN_COLUMN_WIDTH = 140;
const EQUAL_WEIGHTS = DAY_NAMES.map(() => 1);

function loadColumnWeights() {
    try {
        const saved = JSON.parse(localStorage.getItem(COLUMN_WEIGHTS_KEY));
        if (Array.isArray(saved) && saved.length === DAY_NAMES.length &&
            saved.every(w => Number.isFinite(w) && w > 0)) {
            return saved;
        }
    } catch (_) {}
    return [...EQUAL_WEIGHTS];
}

let columnWeights = loadColumnWeights();

// Los anchos son proporciones (fr), así se conservan al cambiar el tamaño de la ventana
function applyColumnWeights() {
    document.getElementById('weeklyGrid').style.gridTemplateColumns =
        columnWeights.map(w => `minmax(0, ${w}fr)`).join(' ');
}

function saveColumnWeights() {
    try {
        localStorage.setItem(COLUMN_WEIGHTS_KEY, JSON.stringify(columnWeights));
    } catch (_) {}
}

// Mover el borde derecho de la columna `index`: los días de la derecha se reparten lo que queda
function resizeColumns(startWidths, index, delta) {
    const total = startWidths.reduce((a, b) => a + b, 0);
    const min = Math.min(MIN_COLUMN_WIDTH, total / startWidths.length);
    const right = startWidths.slice(index + 1);
    const available = startWidths[index] + right.reduce((a, b) => a + b, 0);
    const width = Math.max(min, Math.min(startWidths[index] + delta, available - min * right.length));

    const extraToShare = available - width - min * right.length;
    const extras = right.map(w => Math.max(0, w - min));
    const extrasTotal = extras.reduce((a, b) => a + b, 0);
    const newRight = extras.map(x =>
        min + extraToShare * (extrasTotal > 0 ? x / extrasTotal : 1 / right.length));
    return [...startWidths.slice(0, index), width, ...newRight];
}

function createColumnResizer(index) {
    const resizer = document.createElement('div');
    resizer.className = 'column-resizer';
    resizer.title = 'Arrastra para cambiar el ancho (doble clic para igualar los días)';

    resizer.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        const startX = e.clientX;
        const startWidths = [...document.querySelectorAll('.day-column')].map(c => c.getBoundingClientRect().width);
        let moved = false;
        resizer.setPointerCapture(e.pointerId);
        document.body.classList.add('is-resizing');
        resizer.classList.add('active');

        const onMove = (ev) => {
            if (ev.clientX === startX && !moved) return;
            moved = true;
            columnWeights = resizeColumns(startWidths, index, ev.clientX - startX);
            applyColumnWeights();
        };
        const onEnd = () => {
            resizer.removeEventListener('pointermove', onMove);
            resizer.removeEventListener('lostpointercapture', onEnd);
            document.body.classList.remove('is-resizing');
            resizer.classList.remove('active');
            if (moved) saveColumnWeights();
        };
        resizer.addEventListener('pointermove', onMove);
        // Se dispara al soltar el botón y también si el arrastre se cancela
        resizer.addEventListener('lostpointercapture', onEnd);
    });

    resizer.addEventListener('dblclick', () => {
        columnWeights = [...EQUAL_WEIGHTS];
        applyColumnWeights();
        saveColumnWeights();
    });
    return resizer;
}

function renderWeek() {
    const days = getWeekDays(weekOffset);
    const notes = readNotes();
    const todayTitle = toDateTitle(new Date());
    const grid = document.getElementById('weeklyGrid');
    grid.innerHTML = '';
    renderedNoteIds = [];

    const first = days[0].date;
    const last = days[4].date;
    document.getElementById('weekLabel').textContent =
        `Semana del ${first.getDate()} ${MONTHS[first.getMonth()]} al ${last.getDate()} ${MONTHS[last.getMonth()]} ${last.getFullYear()}`;

    days.forEach((day, index) => {
        const note = findNoteForTitle(notes, day.title);
        renderedNoteIds.push(note ? note.id : null);

        const col = document.createElement('div');
        col.className = 'day-column' + (day.title === todayTitle ? ' is-today' : '');
        col.innerHTML = `
            <div class="day-header">
                <span class="day-name">${day.name}</span>
                <span class="day-date">${day.title}</span>
                <button class="open-day-btn" title="Abrir en su propia ventana" aria-label="Abrir la nota del ${day.title} en su propia ventana">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/></svg>
                </button>
            </div>
            <div class="day-body"></div>
        `;
        renderDayBody(col.querySelector('.day-body'), day, note);
        if (index < days.length - 1) col.appendChild(createColumnResizer(index));
        grid.appendChild(col);
    });
}

// Solo re-renderizar las columnas cuya nota apareció, desapareció o cambió de id
// (así no se recarga la nota en la que estás escribiendo)
function refreshChangedColumns() {
    const days = getWeekDays(weekOffset);
    const notes = readNotes();
    const columns = document.querySelectorAll('.day-column');
    const todayTitle = toDateTitle(new Date());
    days.forEach((day, i) => {
        // Si la app quedó abierta de un día para otro, mover la marca de "HOY"
        if (columns[i]) columns[i].classList.toggle('is-today', day.title === todayTitle);
        const note = findNoteForTitle(notes, day.title);
        const id = note ? note.id : null;
        if (id !== renderedNoteIds[i] && columns[i]) {
            renderedNoteIds[i] = id;
            renderDayBody(columns[i].querySelector('.day-body'), day, note);
        }
    });
}

// Si una nota se editó en su propia ventana, recargarla aquí al volver a esta ventana
function reloadStaleFrames() {
    const notes = readNotes();
    document.querySelectorAll('.day-body iframe').forEach(iframe => {
        const note = notes.find(n => n.id === iframe.dataset.noteId);
        if (!note) return;
        let shownUpdatedAt = null;
        try {
            const fn = iframe.contentWindow && iframe.contentWindow.__getNoteUpdatedAt;
            shownUpdatedAt = fn ? fn() : null;
        } catch (_) {}
        if (shownUpdatedAt && note.updatedAt &&
            new Date(note.updatedAt).getTime() > new Date(shownUpdatedAt).getTime()) {
            iframe.src = noteFrameSrc(note.id);
        }
    });
}

document.getElementById('prevWeekBtn').addEventListener('click', () => { weekOffset--; renderWeek(); });
document.getElementById('nextWeekBtn').addEventListener('click', () => { weekOffset++; renderWeek(); });
document.getElementById('todayBtn').addEventListener('click', () => { weekOffset = 0; renderWeek(); });
document.getElementById('notesListBtn').addEventListener('click', () => ipcRenderer.send('focus-main-window'));
document.getElementById('kanbanBtn').addEventListener('click', () => ipcRenderer.send('open-kanban'));

ipcRenderer.on('notes-updated', () => refreshChangedColumns());
ipcRenderer.on('data-imported', () => renderWeek());
window.addEventListener('focus', () => {
    refreshChangedColumns();
    reloadStaleFrames();
});

applyColumnWeights();
renderWeek();
if (typeof lucide !== 'undefined') {
    lucide.createIcons();
}
