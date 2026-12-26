'use strict';

// Sunucunun av hesabında kullandığı derinlik tablosunu üretir: hücre başına bir bayt, kulaç; kara 0.
// Harita, resifler veya derinlik hesabı değişince yeniden çalıştırılır.
const { writeFileSync } = require('node:fs');
const { join } = require('node:path');
const { loadGameMap } = require('./shore-distance.cjs');
const { CELL, COLUMNS, ROWS } = require('../server/depth-grid.cjs');

async function buildDepthGrid() {
    const { getDepthAtY } = await loadGameMap();
    const grid = Buffer.alloc(COLUMNS * ROWS);
    for (let row = 0; row < ROWS; row++) {
        for (let column = 0; column < COLUMNS; column++) {
            grid[row * COLUMNS + column] = getDepthAtY((row + 0.5) * CELL, (column + 0.5) * CELL);
        }
    }
    return grid;
}

module.exports = { buildDepthGrid };

if (require.main === module) {
    buildDepthGrid().then(grid => {
        writeFileSync(join(__dirname, '../shared/depth-grid.bin'), grid);
        process.exit(0);
    });
}
