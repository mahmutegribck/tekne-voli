// Kıyının çizim için örneklenmiş hâli: eşit aralıklı noktalar, denize bakan yönleri ve kumsal payı.
// Zemin (shore.js) ve kıyıya vuran dalga (surf.js) aynı noktaları kullanır.
import { beachSpots, coastShapes } from '../game/coastline.js';
import { smooth01 } from '../game/geo.js';

export const SAMPLE_SPACING = 14;
const CURVE_STEPS = 6;
const INDEX_CELL = 512;

// Dünya konumundan 0 ile 1 arasında, yumuşak ve her açılışta aynı kalan gürültü.
const NOISE_SIZE = 256;
const noiseGrid = (() => {
    let seed = 90173;
    return Float32Array.from({ length: NOISE_SIZE * NOISE_SIZE }, () => {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        return seed / 4294967296;
    });
})();
export function shoreNoise(x, y) {
    const x0 = Math.floor(x), y0 = Math.floor(y), tx = x - x0, ty = y - y0;
    const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
    const left = x0 & 255, right = left + 1 & 255, above = (y0 & 255) * NOISE_SIZE, below = (y0 + 1 & 255) * NOISE_SIZE;
    const top = noiseGrid[above + left] + (noiseGrid[above + right] - noiseGrid[above + left]) * sx;
    const bottom = noiseGrid[below + left] + (noiseGrid[below + right] - noiseGrid[below + left]) * sx;
    return top + (bottom - top) * sy;
}

// 0 kayalık, 1 kumsal. Açıktaki kayalıklarda kum birikmez.
function beachLevel(x, y, offshore) {
    if (offshore) return 0;
    const natural = 0.3 + 0.55 * smooth01((shoreNoise(x / 1250, y / 1250) - 0.3) / 0.45);
    return beachSpots.reduce((level, spot) =>
        Math.max(level, smooth01(2 - Math.hypot(x - spot.x, y - spot.y) / spot.reach)), natural);
}

// Kapalı eğriyi eşit aralıklı noktalara çevirir; eğri coastline.js içindeki kıyıyla aynıdır.
function resample(points) {
    const flat = [];
    for (let i = 0; i < points.length; i++) {
        const before = points[(i || points.length) - 1], [cx, cy] = points[i], after = points[(i + 1) % points.length];
        const fromX = (before[0] + cx) / 2, fromY = (before[1] + cy) / 2, toX = (cx + after[0]) / 2, toY = (cy + after[1]) / 2;
        for (let step = 0; step < CURVE_STEPS; step++) {
            const t = step / CURVE_STEPS, s = 1 - t;
            flat.push([s * s * fromX + 2 * s * t * cx + t * t * toX, s * s * fromY + 2 * s * t * cy + t * t * toY]);
        }
    }
    const lengths = flat.map(([x, y], i) => Math.hypot(flat[(i + 1) % flat.length][0] - x, flat[(i + 1) % flat.length][1] - y));
    const total = lengths.reduce((sum, length) => sum + length, 0);
    const count = Math.max(8, Math.round(total / SAMPLE_SPACING)), spacing = total / count;
    const samples = [];
    let index = 0, passed = 0;
    for (let i = 0; i < count; i++) {
        while (index < flat.length - 1 && passed + lengths[index] < i * spacing) passed += lengths[index++];
        const t = lengths[index] ? (i * spacing - passed) / lengths[index] : 0, [x, y] = flat[index], next = flat[(index + 1) % flat.length];
        samples.push([x + (next[0] - x) * t, y + (next[1] - y) * t]);
    }
    return samples;
}

function isInside(points, x, y) {
    let inside = false;
    for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
        const [ax, ay] = points[i], [bx, by] = points[j];
        if ((ay > y) !== (by > y) && x < (bx - ax) * (y - ay) / (by - ay) + ax) inside = !inside;
    }
    return inside;
}

function boundsOf(points) {
    const xs = points.map(point => point[0]), ys = points.map(point => point[1]);
    return [xs, ys].flatMap(values => [values.reduce((a, b) => Math.min(a, b)), values.reduce((a, b) => Math.max(a, b))]);
}

function buildCoast({ points, offshore }, shape, bounds) {
    const line = resample(points), count = line.length;
    const area = line.reduce((sum, [x, y], i) => sum + x * line[(i + 1) % count][1] - line[(i + 1) % count][0] * y, 0);
    const side = Math.sign(area);
    const coast = {
        count, x: new Float32Array(count), y: new Float32Array(count),
        // Denize bakan birim yön
        nx: new Float32Array(count), ny: new Float32Array(count),
        beach: new Float32Array(count),
        // Başka bir karanın içinde kalan, yani görünmeyen kıyı
        hidden: new Uint8Array(count)
    };
    line.forEach(([x, y], i) => {
        const before = line[(i - 2 + count) % count], after = line[(i + 2) % count];
        const dx = after[0] - before[0], dy = after[1] - before[1], length = Math.hypot(dx, dy) || 1;
        coast.x[i] = x;
        coast.y[i] = y;
        coast.nx[i] = side * dy / length;
        coast.ny[i] = -side * dx / length;
        coast.beach[i] = beachLevel(x, y, offshore);
        coast.hidden[i] = Number(coastShapes.some((other, index) => index !== shape
            && x > bounds[index][0] && x < bounds[index][1] && y > bounds[index][2] && y < bounds[index][3]
            && isInside(other.points, x, y)));
    });
    return coast;
}

const shapeBounds = coastShapes.map(({ points }) => boundsOf(points));
export const coasts = coastShapes.map((shape, index) => buildCoast(shape, index, shapeBounds));

// Hücre -> [kıyı, nokta, kıyı, nokta, ...]
const index = new Map();
coasts.forEach(({ count, x, y, hidden }, coast) => {
    for (let i = 0; i < count; i++) {
        if (hidden[i]) continue;
        const key = `${Math.floor(x[i] / INDEX_CELL)}:${Math.floor(y[i] / INDEX_CELL)}`;
        if (!index.has(key)) index.set(key, []);
        index.get(key).push(coast, i);
    }
});

export function eachSampleIn(left, top, right, bottom, visit) {
    for (let row = Math.floor(top / INDEX_CELL); row <= Math.floor(bottom / INDEX_CELL); row++) {
        for (let column = Math.floor(left / INDEX_CELL); column <= Math.floor(right / INDEX_CELL); column++) {
            const cell = index.get(`${column}:${row}`);
            if (!cell) continue;
            for (let i = 0; i < cell.length; i += 2) visit(coasts[cell[i]], cell[i + 1]);
        }
    }
}
