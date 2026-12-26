'use strict';

// Kel taşları ve resiflerdeki mercan başlarını shared/rocks.json dosyasına yazar. Taşların kendisi [x, y, yarıçap].
// Kel taşların çevresindeki lüfer sürülerini shared/room-shoals.json sonuna, imdat çağrılarının yerlerini
// shared/game-config.json içindeki distress.spots alanına koyar.
// Aynı harita için sonuç hep aynıdır. Harita, limanlar veya resifler değişince yeniden çalıştırılır.
const fs = require('node:fs');
const path = require('node:path');
const { loadGameMap } = require('./shore-distance.cjs');
const reefRules = require('../shared/reefs.js');
const { ports } = require('../shared/game-config.json');

const NAMES = ['Kel Taş', 'Karabatak Taşı', 'Martı Taşları', 'Çifte Taşlar', 'Fok Taşı', 'Yengeç Taşları', 'Midye Kayası', 'Kırlangıç Taşı',
    'Sivri Taş', 'Pamuk Taşları', 'Kaptan Taşı', 'Lodos Taşları', 'Tuzlu Kaya', 'Poyraz Taşı', 'Ahtapot Kayası', 'Dümen Kıran',
    'Yosunlu Taş', 'Kör Kaya', 'Beyaz Taşlar', 'Deve Taşı', 'Gelin Kayası', 'Kızıl Taş'];
const GROUP_SPACING = 4200;
const PORT_DISTANCE = 1700;
// Limandan yeni çıkan oyuncunun önünde tek küme bulunur.
const REEF_GROUPS = { liman: 1, bati: 2 };

function createRandom(seed) {
    return () => {
        seed = (seed * 48271 + 1) % 2147483647;
        return seed / 2147483647;
    };
}

async function main() {
    const { width, height, shoreDistance, roamRadius, getDepthAtY, reserves } = await loadGameMap();
    const random = createRandom(20261225);
    const between = (min, max) => min + random() * (max - min);
    const portDistance = (x, y) => Math.min(...ports.map(port => Math.hypot(port.x - x, port.y - y)));
    const groups = [];

    // Taşlar bir sırt boyunca dizilir: ortada büyükler, uçlarda küçükler. Çevresi açıktır.
    function ridge(x, y, count, largest, allowed) {
        const angle = random() * Math.PI, rocks = [];
        for (let attempt = 0; attempt < 60 && rocks.length < count; attempt++) {
            const along = between(-1, 1) * count * 34, across = between(-1, 1) * 46;
            const radius = Math.round(largest * (1 - 0.55 * Math.abs(along) / (count * 34)) * between(0.7, 1));
            const rockX = Math.round(x + Math.cos(angle) * along - Math.sin(angle) * across);
            const rockY = Math.round(y + Math.sin(angle) * along + Math.cos(angle) * across);
            if (!allowed(rockX, rockY) || rocks.some(([a, b, r]) => Math.hypot(a - rockX, b - rockY) < (r + radius) * 0.95)) continue;
            rocks.push([rockX, rockY, radius]);
        }
        return rocks;
    }

    for (let attempt = 0; attempt < 40_000 && groups.length < NAMES.length; attempt++) {
        const x = Math.round(between(0.04, 0.96) * width), y = Math.round(between(0.04, 0.96) * height);
        if (groups.some(group => Math.hypot(group.x - x, group.y - y) < GROUP_SPACING) || portDistance(x, y) < PORT_DISTANCE) continue;
        if (reefRules.reefs.some(reef => Math.hypot(reef.x - x, reef.y - y) < Math.max(reef.rx, reef.ry) + 900)) continue;
        const depth = getDepthAtY(y, x);
        if (depth < 3 || depth > 20) continue;
        const shore = shoreDistance(x, y);
        if (shore < 650 || shore > 3200) continue;
        const rocks = ridge(x, y, 3 + Math.floor(random() * 5), between(46, 70), () => true);
        groups.push({ name: NAMES[groups.length], kind: 'rock', x, y, rocks });
    }

    for (const reef of reefRules.reefs) {
        const placed = [];
        const wanted = REEF_GROUPS[reef.id] ?? 3;
        for (let attempt = 0; attempt < 5000 && placed.length < wanted; attempt++) {
            const x = Math.round(reef.x + between(-1, 1) * reef.rx), y = Math.round(reef.y + between(-1, 1) * reef.ry);
            const dense = (px, py) => reefRules.coral(reef, px, py) > 0.5;
            if (!dense(x, y) || portDistance(x, y) < PORT_DISTANCE || shoreDistance(x, y) < 500) continue;
            if (placed.some(group => Math.hypot(group.x - x, group.y - y) < Math.min(reef.rx, reef.ry) * 0.8)) continue;
            const rocks = ridge(x, y, 4 + Math.floor(random() * 3), between(36, 50), dense);
            if (rocks.length >= 3) placed.push({ name: `${reef.name} mercan başları`, kind: 'coral', reef: reef.id, x, y, rocks });
        }
        groups.push(...placed);
    }

    writeShoals(groups.filter(({ kind }) => kind === 'rock'), { roamRadius, reserves });
    writeDistressSpots();

    // İmdat noktaları: açıkta, limanlardan uzak ve taşlardan ayrı.
    function writeDistressSpots() {
        const spots = [];
        for (let attempt = 0; attempt < 40_000 && spots.length < 24; attempt++) {
            const x = Math.round(between(0.05, 0.95) * width), y = Math.round(between(0.05, 0.95) * height);
            if (portDistance(x, y) < 4000 || shoreDistance(x, y) < 900 || spots.some(spot => Math.hypot(spot[0] - x, spot[1] - y) < 6000)) continue;
            if (groups.some(group => Math.hypot(group.x - x, group.y - y) < 900)) continue;
            spots.push([x, y]);
        }
        const file = path.join(__dirname, '../shared/game-config.json'), text = fs.readFileSync(file, 'utf8');
        fs.writeFileSync(file, text.replace(/"spots":\[.*\]\}/, () => `"spots":${JSON.stringify(spots)}}`));
        console.log(`${spots.length} imdat noktası`);
    }

    console.log(`${groups.length} küme, ${groups.reduce((sum, { rocks }) => sum + rocks.length, 0)} taş`);
    fs.writeFileSync(path.join(__dirname, '../shared/rocks.json'), `[\n${groups.map(group => '  ' + JSON.stringify(group)).join(',\n')}\n]\n`);
}

// Her kel taşın çevresinde bir lüfer sürüsü gezer ("tas"): merkezi taşların biraz açığındadır, sürü aralarına da girer.
// Yeri sabittir, resif sürüleri gibi her ay toparlanır. Yasak alana denk gelen taşlar atlanır.
function writeShoals(groups, { roamRadius, reserves }) {
    const file = path.join(__dirname, '../shared/room-shoals.json'), spread = 60;
    const rows = JSON.parse(fs.readFileSync(file, 'utf8')).filter(row => row[7] !== 'tas');
    for (const { x, y } of groups) {
        const places = Array.from({ length: 16 }, (_, i) => [Math.round(x + Math.cos(i * Math.PI / 8) * 300), Math.round(y + Math.sin(i * Math.PI / 8) * 300)]);
        const [bestX, bestY] = places.sort((a, b) => roamRadius(...b, spread) - roamRadius(...a, spread))[0];
        if (reserves.some(({ bounds: [left, top, right, bottom] }) => bestX > left - 500 && bestX < right + 500 && bestY > top - 500 && bestY < bottom + 500)) continue;
        const roam = Math.min(280, roamRadius(bestX, bestY, spread));
        if (roam >= 150) rows.push(['lufer', bestX, bestY, 100, spread, roam, false, 'tas']);
    }
    console.log(`${rows.filter(row => row[7] === 'tas').length} taş sürüsü`);
    fs.writeFileSync(file, '[\n' + rows.map(row => '  ' + JSON.stringify(row)).join(',\n') + '\n]\n');
}

main().then(() => process.exit(0), error => {
    console.error(error);
    process.exit(1);
});
