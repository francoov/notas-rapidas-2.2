// Fechas de un bloque. Las usan el editor de la nota y el Kanban para que ambos guarden lo mismo.
// - blockUpdatedAt: última modificación, de cualquier tipo.
// - completedAt: cuándo se terminó la tarea. Solo existe mientras el estado es 'hecho'.

function touchBlock(block) {
    // Tareas terminadas antes de que existiera completedAt: la última modificación
    // es la fecha aproximada, y se conserva antes de reemplazarla
    if (block.status === 'hecho' && !block.completedAt) {
        block.completedAt = block.blockUpdatedAt || block.createdAt;
    }
    block.blockUpdatedAt = new Date().toISOString();
}

function setBlockStatus(block, status) {
    if ((block.status || '') === status) return;
    block.status = status;
    if (status === 'hecho') block.completedAt = new Date().toISOString();
    else delete block.completedAt;
    touchBlock(block);
}

module.exports = { touchBlock, setBlockStatus };
