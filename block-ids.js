// Identificador propio de cada bloque (`id`). El Kanban lo usa para encontrar el bloque de
// una tarjeta aunque la nota haya cambiado de orden.

const { randomUUID } = require('crypto');

// Completa los que faltan (o están repetidos). Devuelve true si cambió algo.
function ensureBlockIds(blocks) {
    const seen = new Set();
    let changed = false;
    (blocks || []).forEach((block) => {
        if (!block) return;
        if (!block.id || seen.has(block.id)) {
            block.id = randomUUID();
            changed = true;
        }
        seen.add(block.id);
    });
    return changed;
}

function ensureNotesHaveBlockIds(notes) {
    return notes.map((note) => ensureBlockIds(note.blocks)).some(Boolean);
}

module.exports = { ensureBlockIds, ensureNotesHaveBlockIds };
