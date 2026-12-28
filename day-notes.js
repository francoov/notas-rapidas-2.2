// Notas "del día": las que tienen por título la fecha en formato DD-MM-AAAA.

function toDateTitle(d) {
    const day = String(d.getDate()).padStart(2, '0');
    const month = String(d.getMonth() + 1).padStart(2, '0');
    return `${day}-${month}-${d.getFullYear()}`;
}

function parseDayTitle(title) {
    const match = /^(\d{2})-(\d{2})-(\d{4})$/.exec((title || '').trim());
    if (!match) return null;
    const [day, month, year] = match.slice(1).map(Number);
    const date = new Date(year, month - 1, day);
    return date.getMonth() === month - 1 && date.getDate() === day ? date : null;
}

// Buscar la nota de un día por su título; se prefiere una nota activa si hay más de una
function findNoteForTitle(notes, title) {
    const matches = notes.filter(n => (n.title || '').trim() === title);
    if (matches.length === 0) return null;
    return matches.find(n => !(n.status === 'closed' || n.isClosed)) || matches[0];
}

// Crear una nota vacía y agregarla a `notes`. Guardarla queda a cargo de quien la llama.
function addNoteWithTitle(notes, title) {
    const now = new Date().toISOString();
    const note = {
        id: Date.now().toString(),
        title,
        blocks: [],
        createdAt: now,
        updatedAt: now,
        status: 'active',
        isClosed: false
    };
    notes.push(note);
    return note;
}

module.exports = { toDateTitle, parseDayTitle, findNoteForTitle, addNoteWithTitle };
