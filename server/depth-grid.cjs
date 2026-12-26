'use strict';

// shared/depth-grid.bin okuyucusu.
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

const CELL = 100, COLUMNS = 600, ROWS = 619;

function loadDepthGrid(file = join(__dirname, '../shared/depth-grid.bin')) {
    const grid = readFileSync(file);
    // Kulaç cinsinden derinlik; karada ve harita dışında 0.
    return (x, y) => {
        const column = Math.floor(x / CELL), row = Math.floor(y / CELL);
        return column >= 0 && column < COLUMNS && row >= 0 && row < ROWS ? grid[row * COLUMNS + column] : 0;
    };
}

module.exports = { CELL, COLUMNS, ROWS, loadDepthGrid };
