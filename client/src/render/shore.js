// Kıyının sabit zemini: kuru kum, ıslak kum, sığ su ve dipteki çayırlar.
// Renkler kıyıya olan uzaklıktan bir kez hesaplanıp karolara yazılır; her karede yalnızca hazır karolar basılır.
import { camera } from '../core/entities.js';
import { gameState } from '../core/state.js';
import { isInsideLand, smooth01 } from '../game/geo.js';
import { ctx } from '../ui/dom.js';
import { coasts, eachSampleIn, SAMPLE_SPACING, shoreNoise } from './shoreline.js';
import { groundTones } from './terrain.js';

const TILE = 256;
// Deniz dibi yumuşak geçişlerden oluşur; yarı çözünürlük yeter.
const BED_TILE = TILE / 2;
// Karo ölçeği 2'nin kuvvetidir: dünya birimi başına 1/16 ile 2 piksel arası.
const MIN_LEVEL = -4, MAX_LEVEL = 1;
const SEA_REACH = 420, LAND_REACH = 150;
// Üst karo suyun yalnızca bu kadarını örter; kıyının keskin sınırını gizler, tekne izini örtmez.
const EDGE_SEA_REACH = 44;
const BUILD_BUDGET_MS = 2;
const MAX_TILES = 150;

const mix = (a, b, t) => a + (b - a) * t;
const WET_SAND = [150, 116, 76], WET_ROCK = [44, 42, 34], SHALLOW_ROCK = [44, 112, 104];
const MEADOW = [14, 74, 70], FOAM = [240, 252, 246];

// Suyun rengi: ıslak kumdan camgöbeğine, oradan haritanın derinlik rengine. [uzaklık payı, r, g, b, opaklık]
const WATER_STOPS = [
    [0, ...WET_SAND, 1], [0.07, 170, 153, 112, 1], [0.18, 160, 186, 146, 0.96], [0.34, 126, 201, 170, 0.84],
    [0.56, 86, 196, 175, 0.56], [0.8, 60, 180, 165, 0.22], [1, 44, 170, 158, 0]
];
const LUT_SIZE = 256;
const waterLut = new Float32Array((LUT_SIZE + 1) * 4);
for (let i = 0; i <= LUT_SIZE; i++) {
    const t = i / LUT_SIZE, next = Math.max(1, WATER_STOPS.findIndex(stop => stop[0] >= t));
    const from = WATER_STOPS[next - 1], to = WATER_STOPS[next], share = (t - from[0]) / (to[0] - from[0]);
    for (let channel = 0; channel < 4; channel++) waterLut[i * 4 + channel] = mix(from[channel + 1], to[channel + 1], share);
}

// Karonun kaba ızgarasında kıyıya uzaklık (denizde artı), kumsal payı ve iki gürültü. Yakında kıyı yoksa null.
function buildField(left, top, size, step) {
    const n = size / step + 1, reach = SEA_REACH + step * 2;
    const nearest = new Float32Array(n * n).fill(reach * reach), weights = new Float32Array(n * n);
    const field = { n, distance: new Float32Array(n * n).fill(NaN), beach: new Float32Array(n * n), broad: null, fine: null };
    const stride = step >= 32 ? 4 : step >= 16 ? 2 : 1;
    const found = new Set();
    eachSampleIn(left - reach, top - reach, left + size + reach, top + size + reach, (coast, i) => {
        // Uzak görünümde ızgara seyrektir, noktaların hepsine gerek kalmaz.
        if (i % stride) return;
        const j = (i + stride) % coast.count;
        const ax = coast.x[i], ay = coast.y[i], dx = coast.x[j] - ax, dy = coast.y[j] - ay, length = dx * dx + dy * dy;
        if (length > (SAMPLE_SPACING * stride * 2) ** 2) return;
        const firstColumn = Math.max(0, Math.ceil((Math.min(ax, ax + dx) - reach - left) / step));
        const lastColumn = Math.min(n - 1, Math.floor((Math.max(ax, ax + dx) + reach - left) / step));
        const firstRow = Math.max(0, Math.ceil((Math.min(ay, ay + dy) - reach - top) / step));
        const lastRow = Math.min(n - 1, Math.floor((Math.max(ay, ay + dy) + reach - top) / step));
        for (let row = firstRow; row <= lastRow; row++) {
            const py = top + row * step - ay;
            for (let column = firstColumn; column <= lastColumn; column++) {
                const px = left + column * step - ax;
                const t = Math.max(0, Math.min(1, (px * dx + py * dy) / length));
                const qx = px - t * dx, qy = py - t * dy, square = qx * qx + qy * qy, node = row * n + column;
                // Kumsal payı yakındaki bütün kıyıların ortalamasıdır; kayalıkla kumsal arasında çizgi kalmaz.
                const weight = 1e6 / (square + 900) ** 2;
                weights[node] += weight;
                field.beach[node] += coast.beach[i] * weight;
                if (square >= nearest[node]) continue;
                nearest[node] = square;
                const facing = qx * mix(coast.nx[i], coast.nx[j], t) + qy * mix(coast.ny[i], coast.ny[j], t);
                field.distance[node] = facing < 0 ? -Math.sqrt(square) : Math.sqrt(square);
                found.add(coast);
            }
        }
    });
    if (!found.size) return null;
    for (let node = 0; node < n * n; node++) if (weights[node]) field.beach[node] /= weights[node];
    // İç içe geçen kayalıklarda en yakın kıyı ötekinin olabilir; hangi tarafta olduğumuzu haritanın kendisi söyler.
    if (found.size > 1) {
        for (let node = 0; node < n * n; node++) {
            if (field.distance[node] > 0 && isInsideLand(left + node % n * step, top + Math.floor(node / n) * step)) field.distance[node] *= -1;
        }
    }
    field.broad = new Float32Array(n * n);
    field.fine = new Float32Array(n * n);
    for (let row = 0; row < n; row++) {
        for (let column = 0; column < n; column++) {
            const x = left + column * step, y = top + row * step;
            field.broad[row * n + column] = shoreNoise(x / 210, y / 210) * 0.62 + shoreNoise(x / 74 + 31, y / 74) * 0.38;
            field.fine[row * n + column] = shoreNoise(x / 58 + 90, y / 58) * 0.65 + shoreNoise(x / 23, y / 23 + 50) * 0.35;
        }
    }
    return field;
}

// Izgara gözlerini gezer, her pikselin ara değerlerini paint'e verir. Kıyıdan uzak gözler atlanır.
function shadeTile(resolution, field, minDistance, maxDistance, paint) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = resolution;
    const target = canvas.getContext('2d'), image = target.createImageData(resolution, resolution), { data } = image;
    const { n, distance, beach, broad, fine } = field, cell = resolution / (n - 1);
    let painted = false;
    for (let row = 0; row < n - 1; row++) {
        for (let column = 0; column < n - 1; column++) {
            const a = row * n + column, b = a + 1, c = a + n, d = c + 1;
            const low = Math.min(distance[a], distance[b], distance[c], distance[d]);
            const high = Math.max(distance[a], distance[b], distance[c], distance[d]);
            // Kıyıya uzak köşenin değeri NaN'dır; karşılaştırma tutmaz ve göz atlanır.
            if (!(high > minDistance && low < maxDistance)) continue;
            painted = true;
            for (let y = 0; y < cell; y++) {
                const v = (y + 0.5) / cell;
                for (let x = 0; x < cell; x++) {
                    const u = (x + 0.5) / cell, wa = (1 - u) * (1 - v), wb = u * (1 - v), wc = (1 - u) * v, wd = u * v;
                    const px = column * cell + x, py = row * cell + y;
                    paint(data, (py * resolution + px) * 4, px, py,
                        distance[a] * wa + distance[b] * wb + distance[c] * wc + distance[d] * wd,
                        beach[a] * wa + beach[b] * wb + beach[c] * wc + beach[d] * wd,
                        broad[a] * wa + broad[b] * wb + broad[c] * wc + broad[d] * wd,
                        fine[a] * wa + fine[b] * wb + fine[c] * wc + fine[d] * wd);
                }
            }
        }
    }
    if (!painted) return null;
    target.putImageData(image, 0, 0);
    return canvas;
}

// Dokunun ortalamaya göre parlaklığı; ayrıntı uzak görünümde söner, yoksa karıncalanır.
function toneSampler({ size, period, tone }, left, top, unit, amount) {
    const ratio = size / period, mask = size - 1;
    return (px, py) => 1 + (tone[((top + py * unit) * ratio & mask) * size + ((left + px * unit) * ratio & mask)] / 128 - 1) * amount;
}

const shallowWidth = (beach, broad) => 70 + 170 * beach + (broad - 0.5) * 90;

function buildTile(level, column, row) {
    const scale = 2 ** level, size = TILE / scale, left = column * size, top = row * size;
    const stepPixels = scale >= 0.5 ? 8 : 4;
    const field = buildField(left, top, size, stepPixels / scale);
    if (!field) return null;
    const detail = Math.min(1, scale * 1.6);
    const sandAt = toneSampler(groundTones.sand, left, top, 1 / scale, detail);
    const bedSandAt = toneSampler(groundTones.sand, left, top, 2 / scale, detail);
    const rockAt = toneSampler(groundTones.rock, left, top, 2 / scale, detail);
    const [dryR, dryG, dryB] = groundTones.sand.color;

    const bed = shadeTile(BED_TILE, field, -12, SEA_REACH, (data, p, px, py, distance, beach, broad, fine) => {
        const sea = Math.max(0, distance), sandy = smooth01(beach / 0.28);
        const share = Math.min(1, sea / shallowWidth(beach, broad)), entry = Math.round(share * LUT_SIZE) * 4;
        const light = mix(1, bedSandAt(px, py), 1 - share);
        let alpha = waterLut[entry + 3] * mix(0.8, 1, sandy);
        const rocky = (1 - sandy) * (1 - share);
        let r = mix(waterLut[entry], SHALLOW_ROCK[0], rocky) * light;
        let g = mix(waterLut[entry + 1], SHALLOW_ROCK[1], rocky) * light;
        let b = mix(waterLut[entry + 2], SHALLOW_ROCK[2], rocky) * light;
        // Kumun arasındaki kaya ve deniz çayırı kümeleri
        const patch = smooth01((broad * 0.7 + fine * 0.3 - 0.5) / 0.16) * smooth01((sea - 34 - beach * 60) / 80)
            * smooth01((SEA_REACH - 20 - sea) / 190) * 0.46;
        if (patch > 0) {
            const tone = rockAt(px, py), sum = patch + alpha * (1 - patch);
            r = (MEADOW[0] * tone * patch + r * alpha * (1 - patch)) / sum;
            g = (MEADOW[1] * tone * patch + g * alpha * (1 - patch)) / sum;
            b = (MEADOW[2] * tone * patch + b * alpha * (1 - patch)) / sum;
            alpha = sum;
        }
        data[p] = r;
        data[p + 1] = g;
        data[p + 2] = b;
        data[p + 3] = alpha * 255;
    });

    // Çok uzaktan hareketli dalga seçilmez; yerine ince, sabit bir köpük çizgisi görünür.
    const farFoam = smooth01((0.2 - scale) / 0.1), foamHalf = 0.8 / scale;
    const edge = shadeTile(TILE, field, -LAND_REACH, EDGE_SEA_REACH + farFoam * foamHalf, (data, p, px, py, distance, beach, broad, fine) => {
        const sandy = smooth01(beach / 0.28);
        let r, g, b, alpha;
        if (distance >= 0) {
            const share = Math.min(1, distance / shallowWidth(beach, broad)), entry = Math.round(share * LUT_SIZE) * 4, light = sandAt(px, py);
            const rocky = (1 - sandy) * (1 - share);
            r = mix(waterLut[entry], SHALLOW_ROCK[0], rocky) * light;
            g = mix(waterLut[entry + 1], SHALLOW_ROCK[1], rocky) * light;
            b = mix(waterLut[entry + 2], SHALLOW_ROCK[2], rocky) * light;
            alpha = smooth01(1 - distance / EDGE_SEA_REACH) * mix(0.75, 1, sandy);
        } else {
            const land = -distance;
            const sandWidth = 16 + 100 * beach + (broad - 0.5) * 60, wetWidth = 11 + 24 * beach + (fine - 0.5) * 20;
            if (land > sandWidth + 17 && land > wetWidth + 11 && !farFoam) return;
            // Suya yaklaştıkça kum koyulaşır.
            const wet = smooth01((wetWidth + 11 - land) / 22) * (0.72 + 0.28 * smooth01(1 - land / wetWidth)), light = sandAt(px, py);
            const sand = sandy * smooth01((sandWidth - land + (fine - 0.5) * 34) / (14 + sandWidth * 0.4));
            r = mix(dryR, WET_SAND[0], wet) * light;
            g = mix(dryG, WET_SAND[1], wet) * light;
            b = mix(dryB, WET_SAND[2], wet) * light;
            // Kumsuz yerde ıslanan kaya koyulaşır.
            const rock = wet * 0.62 * (1 - sand);
            alpha = sand + rock;
            if (alpha > 0) {
                r = (r * sand + WET_ROCK[0] * rock) / alpha;
                g = (g * sand + WET_ROCK[1] * rock) / alpha;
                b = (b * sand + WET_ROCK[2] * rock) / alpha;
            }
        }
        const foam = farFoam * 0.7 * Math.max(0, 1 - Math.abs(distance - foamHalf * 0.6) / foamHalf) * (0.45 + fine * 0.8);
        if (foam > 0) {
            const sum = foam + alpha * (1 - foam);
            r = (FOAM[0] * foam + r * alpha * (1 - foam)) / sum;
            g = (FOAM[1] * foam + g * alpha * (1 - foam)) / sum;
            b = (FOAM[2] * foam + b * alpha * (1 - foam)) / sum;
            alpha = sum;
        }
        data[p] = r;
        data[p + 1] = g;
        data[p + 2] = b;
        data[p + 3] = alpha * 255;
    });
    return bed || edge ? { bed, edge } : null;
}

// Anahtar -> karo; kıyısız yerler null tutulur. Son kullanılan sona alınır, sınır aşılınca baştaki silinir.
const tiles = new Map();
let tileCount = 0;
const keyOf = (level, column, row) => `${level}:${column}:${row}`;

function readTile(key) {
    const tile = tiles.get(key);
    if (tile) {
        tiles.delete(key);
        tiles.set(key, tile);
    }
    return tile;
}

function dropOldTiles(limit) {
    for (const [key, tile] of tiles) {
        if (tileCount <= limit) return;
        if (!tile) continue;
        tiles.delete(key);
        tileCount--;
    }
}

function tileRange(level, margin) {
    const size = TILE / 2 ** level, { viewW, viewH } = gameState;
    return {
        size,
        firstColumn: Math.floor(camera.x / size) - margin, lastColumn: Math.floor((camera.x + viewW / camera.zoom) / size) + margin,
        firstRow: Math.floor(camera.y / size) - margin, lastRow: Math.floor((camera.y + viewH / camera.zoom) / size) + margin
    };
}

// Eksik karoları süre bütçesi içinde üretir; kalanlar sonraki karelere kalır.
function buildMissing(level, margin, deadline) {
    const { firstColumn, lastColumn, firstRow, lastRow } = tileRange(level, margin);
    for (let row = firstRow; row <= lastRow; row++) {
        for (let column = firstColumn; column <= lastColumn; column++) {
            const key = keyOf(level, column, row);
            if (tiles.has(key)) continue;
            if (performance.now() >= deadline) return;
            const tile = buildTile(level, column, row);
            tiles.set(key, tile);
            if (tile) tileCount++;
        }
    }
}

// Karenin görünen karoları. Karo hazır değilse yerine daha kaba bir karonun ilgili parçası kullanılır.
let visibleTiles = [];
export function prepareShore() {
    visibleTiles = [];
    if (!groundTones.sand || !groundTones.rock || !coasts.length) return;
    const level = Math.max(MIN_LEVEL, Math.min(MAX_LEVEL, Math.ceil(Math.log2(ctx.getTransform().a) - 0.5)));
    const deadline = performance.now() + BUILD_BUDGET_MS;
    buildMissing(MIN_LEVEL, 0, deadline);
    buildMissing(level, 0, deadline);
    // Çevredeki kaba karolar önceden hazırlanır; görünüm hızla kayınca kıyı çıplak kalmaz.
    buildMissing(MIN_LEVEL, 1, deadline);
    buildMissing(level, 1, deadline);
    const { size, firstColumn, lastColumn, firstRow, lastRow } = tileRange(level, 0);
    for (let row = firstRow; row <= lastRow; row++) {
        for (let column = firstColumn; column <= lastColumn; column++) {
            for (let up = 0; level - up >= MIN_LEVEL; up++) {
                const tile = readTile(keyOf(level - up, column >> up, row >> up));
                if (tile === undefined) continue;
                if (tile) visibleTiles.push({ tile, x: column * size, y: row * size, size, up, column, row });
                break;
            }
        }
    }
    dropOldTiles(Math.max(MAX_TILES, visibleTiles.length * 2));
}

// layer: 'bed' dalgaların altındaki dip, 'edge' karanın üstündeki kum.
export function drawShore(layer) {
    if (!visibleTiles.length) return;
    ctx.save();
    const scale = ctx.getTransform().a;
    // Karolar tam piksele oturur; yoksa aralarında ince çizgiler görünür.
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    for (const { tile, x, y, size, up, column, row } of visibleTiles) {
        const image = tile[layer];
        if (!image) continue;
        const left = Math.round((x - camera.x) * scale), top = Math.round((y - camera.y) * scale);
        const right = Math.round((x + size - camera.x) * scale), bottom = Math.round((y + size - camera.y) * scale);
        const parts = 2 ** up, part = image.width / parts;
        ctx.drawImage(image, (column & parts - 1) * part, (row & parts - 1) * part, part, part, left, top, right - left, bottom - top);
    }
    ctx.restore();
}
