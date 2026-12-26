'use strict';

// Koruma alanlarının ava kapalı hücrelerini shared/fishing-reserves.json dosyasına yazar.
// Alanların adı ve sınırı aynı dosyada elle düzenlenir; rows derinlikten hesaplanır.
const fs = require('node:fs');
const path = require('node:path');
const { loadGameMap } = require('./shore-distance.cjs');
const createReserveRules = require('../shared/reserves.js');
const reefRules = require('../shared/reefs.js');
const areas = require('../shared/fishing-reserves.json');

const RESERVE_DEPTH = 10;
const { CELL } = createReserveRules({ reefRules, areas });

// Derinliği en çok 10 kulaç olan hücreler, satır satır: [y, sol, sağ].
function reserveRows([left, top, right, bottom], getDepthAtY) {
    const rows = [];
    for (let y = top; y < bottom; y += CELL) {
        let start = null;
        for (let x = left; x <= right; x += CELL) {
            const depth = x < right ? getDepthAtY(y + CELL / 2, x + CELL / 2) : 0;
            const inside = depth > 0 && depth <= RESERVE_DEPTH;
            if (inside && start === null) start = x;
            if (!inside && start !== null) {
                rows.push([y, start, x]);
                start = null;
            }
        }
    }
    return rows;
}

async function main() {
    const { getDepthAtY } = await loadGameMap();
    const lines = areas.map(area => {
        const rows = reserveRows(area.bounds, getDepthAtY);
        console.log(`${area.id}: ${rows.length} satır`);
        return '  ' + JSON.stringify({ ...area, rows });
    });
    fs.writeFileSync(path.join(__dirname, '../shared/fishing-reserves.json'), `[\n${lines.join(',\n')}\n]\n`);
}

module.exports = { reserveRows };

if (require.main === module) {
    main().then(() => process.exit(0), error => {
        console.error(error);
        process.exit(1);
    });
}
