'use strict';

// Sürülerin rastgele yerleşebileceği noktaları shared/shoal-spots.json dosyasına yazar.
// Her nokta: [x, y, dolaşma yarıçapı]. Aynı harita için sonuç hep aynıdır.
const fs = require('node:fs');
const path = require('node:path');
const { loadGameMap } = require('./shore-distance.cjs');
const reefRules = require('../shared/reefs.js');
const roomRules = require('../shared/room-rules.js');

const SPOTS_PER_SPECIES = 100;
const SPACING = 1000;
const MIN_ROAM = 450;
// Türlerin yaşadığı bölge (haritaya oranla), derinlik aralığı ve en geniş sürü yarıçapı.
const HABITATS = {
    palamut: { x: [0.06, 0.94], y: [0.06, 0.65], depth: [2, 30], spread: 175 },
    lufer: { x: [0.06, 0.94], y: [0.06, 0.65], depth: [1, 30], spread: 85 },
    torik: { x: [0.64, 0.96], y: [0.14, 0.72], depth: [4, 30], spread: 69 },
    sardalya: { x: [0.06, 0.94], y: [0.68, 0.96], depth: [1, 18], spread: 95 },
    hamsi: { x: [0.06, 0.94], y: [0.68, 0.96], depth: [1, 18], spread: 115 }
};

function createRandom(seed) {
    return () => {
        seed = (seed * 48271 + 1) % 2147483647;
        return seed / 2147483647;
    };
}

async function main() {
    const { width, height, roamRadius, getDepthAtY, reserves } = await loadGameMap();
    const harbor = roomRules.predatorFreeZone;
    const random = createRandom(20261224);
    const between = ([min, max], size) => Math.round((min + random() * (max - min)) * size);
    const isRestricted = (x, y) => reefRules.at(x, y) || Math.hypot(x - harbor.x, y - harbor.y) <= harbor.radius
        || reserves.some(({ bounds: [left, top, right, bottom] }) => x >= left && x <= right && y >= top && y <= bottom);

    const result = {};
    for (const [species, habitat] of Object.entries(HABITATS)) {
        const spots = result[species] = [];
        for (let attempt = 0; attempt < 30_000 && spots.length < SPOTS_PER_SPECIES; attempt++) {
            const x = between(habitat.x, width), y = between(habitat.y, height);
            if (isRestricted(x, y) || spots.some(spot => Math.hypot(spot[0] - x, spot[1] - y) < SPACING)) continue;
            const depth = getDepthAtY(y, x);
            if (depth < habitat.depth[0] || depth > habitat.depth[1]) continue;
            const roam = Math.min(1500, roamRadius(x, y, habitat.spread));
            if (roam >= MIN_ROAM) spots.push([x, y, roam]);
        }
        console.log(`${species}: ${spots.length} nokta`);
    }
    const lines = Object.entries(result).map(([species, spots]) =>
        `  "${species}": [\n${spots.map(spot => '    ' + JSON.stringify(spot)).join(',\n')}\n  ]`);
    fs.writeFileSync(path.join(__dirname, '../shared/shoal-spots.json'), `{\n${lines.join(',\n')}\n}\n`);
}

main().then(() => process.exit(0), error => {
    console.error(error);
    process.exit(1);
});
