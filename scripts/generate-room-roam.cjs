'use strict';

// Sürü merkezlerinin dolaşma yarıçapını oyundaki kıyılardan ve kayalıklardan hesaplar.
const fs = require('node:fs');
const path = require('node:path');
const { loadGameMap } = require('./shore-distance.cjs');

const file = path.join(__dirname, '../shared/room-shoals.json');

async function main() {
    const { roamRadius } = await loadGameMap();
    const shoals = JSON.parse(fs.readFileSync(file, 'utf8'));
    for (const shoal of shoals) {
        const [, x, y, , spread] = shoal;
        // Resif sürüleri (yedinci alan) kendi resifinden uzaklaşmaz.
        shoal[5] = Math.max(30, Math.min(shoal[7] === 'tas' ? 280 : shoal[7] ? 700 : 1500, roamRadius(x, y, spread)));
    }
    fs.writeFileSync(file, '[\n' + shoals.map(row => '  ' + JSON.stringify(row)).join(',\n') + '\n]\n');
}

main().then(() => process.exit(0), error => {
    console.error(error);
    process.exit(1);
});
