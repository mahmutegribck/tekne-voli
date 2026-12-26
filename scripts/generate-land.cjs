'use strict';

// Karadaki deniz fenerlerini, köyleri, yolları, tarlaları ve ağaçları shared/land.json dosyasına yazar.
// Aynı harita için sonuç hep aynıdır. Harita, limanlar veya bitki örtüsü değişince yeniden çalıştırılır.
const fs = require('node:fs');
const path = require('node:path');
const { loadGameMap } = require('./shore-distance.cjs');
const { ports } = require('../shared/game-config.json');

// Köyün aranacağı yer, kıyı boyunca yarı uzunluğu ve ışığının denizde balığı kaçırdığı uzaklık. Adı olanlar
// haritada yazan yerleşimlerdir. Işık, köyün açığındaki sürülere yetişecek kadar geniştir. Limanım'ın çevresinde köy
// yoktur ve ona en yakın Doğu kıyısının ışığı dar tutulur; yeni oyuncunun balığı kaçmaz.
const TOWNS = [
    { near: [23450, 29050], half: 900, light: 2600 }, // Paşalimanı
    { near: [36700, 26200], half: 750, light: 2000 }, // Poyrazlı
    { near: [20750, 37500], half: 700, light: 2500 }, // Harmanlı
    { near: [32650, 47200], half: 700, light: 2100 }, // Balıklı
    { near: [12600, 19000], half: 450, light: 1900 }, // Koyun Adası
    { near: [11200, 42500], half: 500, light: 2100 }, // Kooperatif
    { near: [54000, 51500], half: 850, light: 1250 } // Doğu kıyısı
];
const LIGHTHOUSES = 13;
const GRID = 200;
// Yumuşatılan yolun, ızgaradaki kavşağından en çok uzaklaşabileceği yer.
const JUNCTION_REACH = 300;

function createRandom(seed) {
    return () => {
        seed = (seed * 48271 + 1) % 2147483647;
        return seed / 2147483647;
    };
}

const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

async function main() {
    const { width, height } = await loadGameMap();
    const { isInsideLand } = await import('../client/src/game/geo.js');
    const { inlandRockPatches, meadowPatches, vectorLandEntries, woodlandPatches } = await import('../client/src/game/coastline.js');
    const { COOP_PORT, HARBOR_PORT, SERVICE_PORTS, VECTOR_SCALE } = await import('../client/src/game/world.js');
    const random = createRandom(20261226);
    const between = (min, max) => min + random() * (max - min);
    const round = values => values.map(Math.round);
    const portDistance = point => Math.min(...ports.map(port => distance(point, [port.x, port.y])));
    // Noktanın çevresinde de kara var mı; hiçbir yapı suya taşmasın.
    const isClear = ([x, y], margin) => isInsideLand(x, y) && Array.from({ length: 12 }, (_, i) => i * Math.PI / 6)
        .every(angle => isInsideLand(x + Math.cos(angle) * margin, y + Math.sin(angle) * margin));
    const inPatches = (patches, [x, y], size = 1) => patches.some(([cx, cy, rx, ry, rotation]) => {
        const dx = x / VECTOR_SCALE - cx, dy = y / VECTOR_SCALE - cy, cos = Math.cos(rotation), sin = Math.sin(rotation);
        return ((dx * cos + dy * sin) / rx) ** 2 + ((dy * cos - dx * sin) / ry) ** 2 < size * size;
    });

    // Kıyılar eşit aralıklı noktalara bölünür; açıktaki küçük kayalıklar atlanır.
    const STEP = 40;
    const coasts = vectorLandEntries.filter(({ pts }) => pts.length > 50).map(({ pts }) => {
        const result = [];
        let left = 0;
        for (const [i, a] of pts.entries()) {
            const b = pts[(i + 1) % pts.length], length = distance(a, b);
            for (; left < length; left += STEP) result.push([a[0] + (b[0] - a[0]) * left / length, a[1] + (b[1] - a[1]) * left / length]);
            left -= length;
        }
        return result.filter(([x, y]) => x > 300 && y > 300 && x < width - 300 && y < height - 300);
    });
    const at = (coast, index) => coast[(index % coast.length + coast.length) % coast.length];
    // Kıyıdan içeriye bakan birim yön; küçük girintiler yönü bozmasın diye geniş aralıktan bulunur.
    function inward(coast, index, reach = 6) {
        const a = at(coast, index - reach), b = at(coast, index + reach), length = distance(a, b) || 1;
        const nx = -(b[1] - a[1]) / length, ny = (b[0] - a[0]) / length, [x, y] = at(coast, index);
        return isInsideLand(x + nx * 60, y + ny * 60) ? [nx, ny] : [-nx, -ny];
    }

    const obstacles = []; // [x, y, yarıçap]
    const isFree = ([x, y], radius) => obstacles.every(([ox, oy, r]) => Math.hypot(ox - x, oy - y) >= r + radius);

    const towns = TOWNS.map(({ near, half, light }) => {
        let coast = null, index = 0;
        for (const candidate of coasts) for (const [i, point] of candidate.entries()) {
            if (!coast || distance(point, near) < distance(at(coast, index), near)) [coast, index] = [candidate, i];
        }
        const inland = (along, depth) => {
            const i = index + Math.round(along / STEP), [x, y] = at(coast, i), [nx, ny] = inward(coast, i, 10);
            return [x + nx * depth, y + ny * depth, Math.atan2(nx, -ny)];
        };
        const houses = [], lamps = [], streets = [];
        for (const depth of [165, 385]) {
            const street = [], reach = half * (depth < 200 ? 1 : 0.7);
            for (let along = -reach; along <= reach; along += 80) {
                const [x, y] = inland(along, depth);
                if (isClear([x, y], 60)) street.push(round([x, y]));
            }
            if (street.length > 2) streets.push(street);
        }
        for (const along of [-0.42, 0, 0.42].map(part => part * half)) {
            const lane = [165, 275, 385, 500].map(depth => inland(along, depth)).filter(point => isClear(point, 40)).map(([x, y]) => round([x, y]));
            if (lane.length > 1) streets.push(lane);
        }
        const nearStreet = point => streets.some(street => street.some((a, i) => i && segmentDistance(point, street[i - 1], a) < 52));
        // Meydandaki cami köyün en büyük yapısıdır.
        const [mosqueX, mosqueY, mosqueAngle] = inland(half * 0.2, 280);
        houses.push([...round([mosqueX, mosqueY]), +mosqueAngle.toFixed(2), 0]);
        obstacles.push([mosqueX, mosqueY, 70]);
        for (const depth of [250, 310, 465, 560, 660]) {
            const reach = half * (1.05 - depth / 1100);
            for (let along = -reach; along < reach; along += between(82, 118)) {
                const [x, y, angle] = inland(along, depth + between(-12, 12));
                if (random() < 0.12 + 0.3 * Math.abs(along) / half || !isClear([x, y], 70) || nearStreet([x, y]) || !isFree([x, y], 40)) continue;
                houses.push([...round([x, y]), +(angle + between(-0.12, 0.12)).toFixed(2), 1 + Math.floor(random() * 4)]);
                obstacles.push([x, y, 40]);
            }
        }
        // Sahil lambaları: denize vuran ışık bunlardan yayılır.
        for (let along = -half; along <= half; along += 130) {
            const [x, y, angle] = inland(along, 105);
            if (isInsideLand(x, y)) lamps.push([...round([x, y]), +angle.toFixed(2)]);
        }
        const center = at(coast, index);
        return { half, light: [...round(center), light], houses, lamps, streets, gate: inland(0, 500).slice(0, 2) };
    });

    // Fenerler denize en çok uzanan burunlara konur: çevresinde en az kara olan kıyılar.
    const lighthouses = [];
    const headlands = coasts.flatMap(coast => coast.flatMap((point, i) => {
        if (i % 3) return [];
        let land = 0;
        for (let ring = 1; ring <= 4; ring++) for (let k = 0; k < 24; k++) {
            const angle = k * Math.PI / 12;
            if (isInsideLand(point[0] + Math.cos(angle) * ring * 330, point[1] + Math.sin(angle) * ring * 330)) land++;
        }
        const [nx, ny] = inward(coast, i, 8);
        return [{ land, spot: [point[0] + nx * 105, point[1] + ny * 105] }];
    })).sort((a, b) => a.land - b.land);
    for (const { spot } of headlands) {
        if (lighthouses.length === LIGHTHOUSES) break;
        if (!isClear(spot, 55) || portDistance(spot) < 1100 || towns.some(({ half, light }) => distance(light, spot) < half + 1000)) continue;
        if (distance(spot, [HARBOR_PORT.x, HARBOR_PORT.y]) < 2500 || lighthouses.some(other => distance(other, spot) < 6500)) continue;
        lighthouses.push(round(spot));
        obstacles.push([...spot, 130]);
    }

    // Yollar kara ızgarasında aranır; var olan yol ucuzdur, böylece yollar birleşir.
    const columns = Math.ceil(width / GRID), rows = Math.ceil(height / GRID);
    const land = Uint8Array.from({ length: columns * rows }, (_, i) => isClear([(i % columns + 0.5) * GRID, (Math.floor(i / columns) + 0.5) * GRID], 190) ? 1 : 0);
    const roughness = Float32Array.from({ length: columns * rows }, () => 1 + random() * 1.3);
    const used = new Uint8Array(columns * rows);
    const point = i => [(i % columns + 0.5) * GRID, (Math.floor(i / columns) + 0.5) * GRID];
    const isTown = Float32Array.from({ length: columns * rows }, (_, i) => land[i] && !isFree(point(i), 60) ? 12 : 0);
    function nearestCell(from) {
        let best = -1;
        for (let i = 0; i < land.length; i++) if (land[i] && !isTown[i] && (best < 0 || distance(point(i), from) < distance(point(best), from))) best = i;
        return best;
    }
    // Başlangıçtan en yakın yol hücresine (ya da hedefe) giden en ucuz yol.
    function findRoad(start, isGoal) {
        const cost = new Float64Array(land.length).fill(Infinity), previous = new Int32Array(land.length).fill(-1);
        const open = [[0, start]];
        cost[start] = 0;
        while (open.length) {
            const [value, cell] = heapPop(open);
            if (value > cost[cell]) continue;
            if (isGoal(cell)) {
                const cells = [];
                for (let i = cell; i >= 0; i = previous[i]) cells.push(i);
                return cells.reverse();
            }
            const x = cell % columns, y = Math.floor(cell / columns);
            for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
                const nx = x + dx, ny = y + dy, next = ny * columns + nx;
                if ((!dx && !dy) || nx < 0 || ny < 0 || nx >= columns || ny >= rows || !land[next]) continue;
                const total = value + Math.hypot(dx, dy) * (used[next] ? 0.4 : roughness[next] + isTown[next]);
                if (total < cost[next]) {
                    cost[next] = total;
                    previous[next] = cell;
                    heapPush(open, [total, next]);
                }
            }
        }
        return null;
    }
    const roads = [];
    const coastPorts = SERVICE_PORTS.filter(port => port !== COOP_PORT && port !== HARBOR_PORT && (port.shoreX !== port.x || port.shoreY !== port.y));
    // Limanım'ın rıhtımı geniştir; yolu arkasındaki karaya bağlanır.
    const sites = [
        ...towns.map(({ gate }) => ({ from: gate, minor: 0 })),
        ...coastPorts.map(port => ({ from: [port.shoreX, port.shoreY], minor: 0 })),
        { from: [HARBOR_PORT.shoreX, HARBOR_PORT.shoreY], minor: 0 },
        ...lighthouses.map(from => ({ from, minor: 1 }))
    ];
    const connected = [];
    for (const { from, minor } of sites) {
        const start = nearestCell(from);
        // Hedef, bağlanmış yerlerden herhangi biri ya da bir yoldur; başka adadaysa yol bulunmaz.
        const cells = connected.length ? findRoad(start, cell => cell !== start && (used[cell] || connected.includes(cell))) : null;
        connected.push(start);
        const approach = distance(from, point(start)) < 900 ? [from] : [];
        const line = [...approach, ...(cells ?? [start]).map(point)];
        for (const cell of cells ?? []) used[cell] = 1;
        if (line.length < 2) continue;
        roads.push([minor, ...smooth(line).map(round)]);
    }
    const roadPoints = [...roads.flatMap(([, ...points]) => points), ...towns.flatMap(({ streets }) => streets.flat())];
    const roadCells = new Map();
    for (const [x, y] of roadPoints) {
        const key = `${Math.floor(x / 500)} ${Math.floor(y / 500)}`;
        if (!roadCells.has(key)) roadCells.set(key, []);
        roadCells.get(key).push([x, y]);
    }
    const awayFromRoads = ([x, y], reach) => {
        const cx = Math.floor(x / 500), cy = Math.floor(y / 500);
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
            for (const other of roadCells.get(`${cx + dx} ${cy + dy}`) ?? []) if (distance([x, y], other) < reach) return false;
        }
        return true;
    };
    const harborClear = point => distance(point, [HARBOR_PORT.shoreX, HARBOR_PORT.shoreY]) > 900;

    // Tarlalar yan yana parseller hâlinde, ormanın dışındadır; bazılarının başında çiftlik evi bulunur.
    const fields = [], farms = [];
    for (let attempt = 0; attempt < 9000 && fields.length < 330; attempt++) {
        const x = between(0, width), y = between(0, height), angle = between(0, Math.PI), cos = Math.cos(angle), sin = Math.sin(angle);
        const w = between(230, 380), h = between(200, 300), across = 1 + Math.floor(random() * 3), down = 1 + Math.floor(random() * 2);
        const plots = [];
        for (let i = 0; i < across; i++) for (let j = 0; j < down; j++) {
            const dx = (i - (across - 1) / 2) * (w + 14), dy = (j - (down - 1) / 2) * (h + 14);
            plots.push([x + dx * cos - dy * sin, y + dx * sin + dy * cos]);
        }
        const reach = Math.hypot(w, h) / 2;
        if (!plots.every(plot => isClear(plot, reach + 190) && !inPatches(woodlandPatches, plot, 1.12) && !inPatches(inlandRockPatches, plot, 1.3) && isFree(plot, reach) && awayFromRoads(plot, reach + 35) && harborClear(plot))) continue;
        for (const plot of plots) {
            fields.push([...round(plot), +angle.toFixed(2), ...round([w, h]), Math.floor(random() * 4)]);
            obstacles.push([...plot, reach]);
        }
        const corner = (across * (w + 14)) / 2 + 75, farm = [x + corner * cos, y + corner * sin];
        if (random() < 0.45 && isClear(farm, 150) && isFree(farm, 20) && awayFromRoads(farm, 70)) {
            farms.push([...round(farm), +angle.toFixed(2), 1 + Math.floor(random() * 4)]);
            obstacles.push([...farm, 60]);
        }
    }

    // Ağaç kümeleri: [x, y, tür]. Ormanın kenarında sık, çayırda ve kırda seyrektir.
    const trees = [], treeCells = new Map(), SPACING = 260;
    for (let attempt = 0; attempt < 60_000 && trees.length < 3200; attempt++) {
        const spot = round([between(0, width), between(0, height)]);
        const wood = inPatches(woodlandPatches, spot, 1.1), inner = inPatches(woodlandPatches, spot, 0.8);
        if (inPatches(inlandRockPatches, spot) || random() > (inner ? 0.35 : wood ? 1 : inPatches(meadowPatches, spot) ? 0.4 : 0.3)) continue;
        const cx = Math.floor(spot[0] / SPACING), cy = Math.floor(spot[1] / SPACING);
        let crowded = false;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
            if ((treeCells.get(`${cx + dx} ${cy + dy}`) ?? []).some(other => distance(other, spot) < SPACING)) crowded = true;
        }
        if (crowded || !isClear(spot, 150) || !isFree(spot, 95) || !awayFromRoads(spot, 125) || !harborClear(spot)) continue;
        const key = `${cx} ${cy}`;
        if (!treeCells.has(key)) treeCells.set(key, []);
        treeCells.get(key).push(spot);
        // 0-4 orman kümesi, 5-7 tek tük ağaç
        trees.push([...spot, wood ? Math.floor(random() * 5) : 3 + Math.floor(random() * 5)]);
    }

    // Yumuşatma kavşakları da kaydırır; başka yola bağlanan uç, o yolun yeni yerine taşınır.
    for (const [i, road] of roads.entries()) {
        const end = road.at(-1);
        let best = null, gap = JUNCTION_REACH;
        for (const [, ...points] of roads.slice(0, i)) for (let k = 1; k < points.length; k++) {
            const spot = nearestOnSegment(end, points[k - 1], points[k]), away = distance(end, spot);
            if (away < gap) [best, gap] = [spot, away];
        }
        if (best) road[road.length - 1] = round(best);
    }

    const list = rows => `[\n${rows.map(row => '    ' + JSON.stringify(row)).join(',\n')}\n  ]`;
    const packed = rows => `[\n    ${rows.map(row => JSON.stringify(row)).join(',').replace(/(.{150}[^\]]*\],)/g, '$1\n    ')}\n  ]`;
    fs.writeFileSync(path.join(__dirname, '../shared/land.json'), `{\n${[
        `  "lighthouses": ${list(lighthouses)}`,
        `  "towns": ${list(towns.map(({ light, houses, lamps, streets }) => ({ light, houses, lamps, streets })))}`,
        `  "farms": ${packed(farms)}`, `  "roads": ${list(roads)}`, `  "fields": ${packed(fields)}`, `  "trees": ${packed(trees)}`
    ].join(',\n')}\n}\n`);
    console.log(`${lighthouses.length} fener, ${towns.map(({ houses }) => houses.length).join('+')} ev, ${roads.length} yol, ${fields.length} tarla, ${farms.length} çiftlik, ${trees.length} ağaç kümesi`);
}

function nearestOnSegment([x, y], a, b) {
    const dx = b[0] - a[0], dy = b[1] - a[1], length = dx * dx + dy * dy;
    const t = length ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / length)) : 0;
    return [a[0] + t * dx, a[1] + t * dy];
}
const segmentDistance = (point, a, b) => distance(point, nearestOnSegment(point, a, b));

// Izgara basamaklarını yumuşak bir çizgiye çevirir; uçlar yerinde kalır.
function smooth(line) {
    let points = line;
    for (let pass = 0; pass < 4; pass++) {
        points = points.map((p, i) => i && i < points.length - 1
            ? [0, 1].map(axis => (points[i - 1][axis] + 2 * p[axis] + points[i + 1][axis]) / 4) : p);
    }
    return points;
}

function heapPush(heap, item) {
    let i = heap.push(item) - 1;
    while (i > 0) {
        const parent = (i - 1) >> 1;
        if (heap[parent][0] <= heap[i][0]) break;
        [heap[parent], heap[i]] = [heap[i], heap[parent]];
        i = parent;
    }
}

function heapPop(heap) {
    const top = heap[0], last = heap.pop();
    if (!heap.length) return top;
    heap[0] = last;
    for (let i = 0; ;) {
        const left = 2 * i + 1, right = left + 1;
        let smallest = i;
        if (left < heap.length && heap[left][0] < heap[smallest][0]) smallest = left;
        if (right < heap.length && heap[right][0] < heap[smallest][0]) smallest = right;
        if (smallest === i) return top;
        [heap[smallest], heap[i]] = [heap[i], heap[smallest]];
        i = smallest;
    }
}

main().then(() => process.exit(0), error => {
    console.error(error);
    process.exit(1);
});
