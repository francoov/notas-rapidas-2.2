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

function renderDayBody(body, day, note) {
    body.innerHTML = '';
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

    days.forEach(day => {
        const note = findNoteForTitle(notes, day.title);
        renderedNoteIds.push(note ? note.id : null);

        const col = document.createElement('div');
        col.className = 'day-column' + (day.title === todayTitle ? ' is-today' : '');
        col.innerHTML = `
            <div class="day-header">
                <span class="day-name">${day.name}</span>
                <span class="day-date">${day.title}</span>
            </div>
            <div class="day-body"></div>
        `;
        renderDayBody(col.querySelector('.day-body'), day, note);
        grid.appendChild(col);
    });
}

// Solo re-renderizar las columnas cuya nota apareció, desapareció o cambió de id
// (así no se recarga la nota en la que estás escribiendo)
function refreshChangedColumns() {
    const days = getWeekDays(weekOffset);
    const notes = readNotes();
    const columns = document.querySelectorAll('.day-column');
    days.forEach((day, i) => {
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

ipcRenderer.on('notes-updated', () => refreshChangedColumns());
ipcRenderer.on('data-imported', () => renderWeek());
window.addEventListener('focus', () => {
    refreshChangedColumns();
    reloadStaleFrames();
});

renderWeek();
if (typeof lucide !== 'undefined') {
    lucide.createIcons();
}
