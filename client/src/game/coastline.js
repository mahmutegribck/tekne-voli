import { VECTOR_SCALE, worldHeight, worldWidth } from './world.js';

const marmaraVectorData = window.MARMARA_VECTOR_DATA || null;
export const vectorLandEntries = [];
export const vectorLandPath = new Path2D();
// Kıyı çizgisi kısa parçalara bölünür; her karede yalnızca görünen parçalar çizilir.
const COAST_CHUNK_POINTS = 24;
const COAST_MARGIN = 120;
const coastlines = [];
// Çizilen kıyıların noktaları; offshore: açıktaki kayalık.
export const coastShapes = [];
export const limestoneBand = new Path2D();
export const headlandRockPath = new Path2D();
export const submergedRockPath = new Path2D();
const coastalRocks = [
    // Paşalimanı'nın kuzeybatı burnu
    [3840, 3496, 68, 38, 0.48], [3751, 3458, 52, 27, 0.38],
    [3677, 3442, 33, 20, 0.18], [3628, 3416, 24, 12, 0.6, true],
    [3585, 3423, 19, 11, 0.18, true], [3724, 3501, 32, 17, -0.4, true],
    // Koyun Adası'nın batı burnu
    [1288, 4854, 55, 37, 0.14], [1219, 4844, 39, 20, 0.36],
    [1162, 4830, 24, 15, 0.42], [1117, 4808, 25, 13, 0.65, true],
    [1240, 4890, 28, 17, -0.3, true],
    // Kuzeydeki adacığın doğu ucu
    [2805, 1272, 47, 25, -0.42], [2871, 1245, 33, 19, -0.5],
    [2921, 1208, 21, 12, -0.55], [2962, 1187, 19, 11, -0.48, true],
    [2912, 1254, 28, 15, 0.24, true]
];

function terrainOutline(x, y, radiusX, radiusY, rotation, steps, sizeAt = () => 1) {
    const cos = Math.cos(rotation);
    const sin = Math.sin(rotation);
    const phase = (x + y * 0.7) / 83;
    return Array.from({ length: steps }, (_, i) => {
        const angle = i * 2 * Math.PI / steps;
        const edge = sizeAt(angle) * (1 + 0.14 * Math.sin(angle * 3 + phase) + 0.09 * Math.cos(angle * 7 - phase));
        const dx = Math.cos(angle) * radiusX * edge;
        const dy = Math.sin(angle) * radiusY * edge;
        return [(x + dx * cos - dy * sin) * VECTOR_SCALE, (y + dx * sin + dy * cos) * VECTOR_SCALE];
    });
}

// Dıştan içe daralan halkalar ve en sonda opak orta alan; üst üste binerek kenarı yumuşatırlar.
// Her halkanın girintisi farklıdır, yoksa kenarda iç içe çizgiler seçilir.
// Halkaların ortası boştur; opak alanın altında kalacak doku boşuna boyanmaz.
const PATCH_RINGS = 12, PATCH_OUTER = 1.09, PATCH_CORE = 0.87, PATCH_HOLE = 0.82;
function terrainPatchPaths(patches) {
    return patches.map(([x, y, radiusX, radiusY, rotation]) => {
        const xs = [], ys = [];
        const rings = Array.from({ length: PATCH_RINGS + 1 }, (_, ring) => {
            const path = new Path2D(), size = PATCH_OUTER + (PATCH_CORE - PATCH_OUTER) * ring / PATCH_RINGS;
            const fray = angle => size + 0.012 * Math.sin(angle * 13 + ring * 2.4) + 0.009 * Math.sin(angle * 23 - ring * 4.1);
            const outline = terrainOutline(x, y, radiusX, radiusY, rotation, 96, fray);
            for (const [px, py] of outline) {
                xs.push(px);
                ys.push(py);
            }
            traceSmoothClosedPath(path, outline);
            // Ters yönde çizilen iç sınır, dolguda delik açar.
            if (ring < PATCH_RINGS) traceSmoothClosedPath(path, terrainOutline(x, y, radiusX, radiusY, rotation, 48, () => PATCH_HOLE).reverse());
            return path;
        });
        return { rings, box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] };
    });
}

// Konumlar vektör haritanın koordinat sistemindedir.
export const meadowPatches = [
    [2350, 8450, 590, 440, 0.72], [3430, 8100, 780, 420, -0.47],
    [5510, 4790, 730, 540, -0.36], [5470, 8920, 850, 395, -0.34],
    [7810, 5930, 610, 330, -0.15], [7260, 7410, 770, 415, 0.76],
    [8810, 10260, 780, 350, 0.7], [9880, 9840, 540, 275, -0.7],
    [1980, 2910, 440, 190, 1.65], [1895, 4380, 440, 255, -0.58],
    [2440, 1420, 200, 91, 0.53]
];
export const meadowPaths = terrainPatchPaths(meadowPatches);
export const woodlandPatches = [
    [4470, 4070, 525, 260, 0.63], [4940, 5550, 440, 290, 1.05],
    [6320, 5290, 590, 295, 0.42], [6400, 6640, 720, 390, -0.55],
    [8010, 6480, 450, 245, -0.81], [4840, 7440, 790, 380, 0.45],
    [3280, 7540, 450, 260, -0.66], [3040, 9110, 640, 400, 0.55],
    [6510, 9110, 430, 650, 0.58], [7670, 9920, 655, 260, 0.48],
    [10001, 10910, 650, 300, -1.18], [2050, 2380, 248, 180, 0.28],
    [1970, 3700, 430, 250, 1.42], [1980, 5000, 280, 185, 0.38],
    [2555, 1488, 190, 115, -0.5]
];
export const woodlandPaths = terrainPatchPaths(woodlandPatches);
export const inlandRockPatches = [
    [4040, 3650, 205, 80, 0.75], [5150, 6460, 440, 135, 0.53],
    [7250, 5660, 390, 105, 0.45], [4030, 8680, 430, 110, -0.81],
    [6930, 9430, 310, 105, 0.6], [9540, 10860, 265, 115, 0.8],
    [1540, 4780, 190, 85, -0.58], [2670, 1338, 135, 55, -0.43]
];
export const inlandRockPaths = terrainPatchPaths(inlandRockPatches);
const beachPatches = [
    [2242, 3250, 139, 51, 1.47],
    [2340, 7850, 144, 69, -1.15],
    [8080, 5390, 190, 86, 0.42],
    [7375, 8840, 175, 91, 0.79],
    [2577, 1670, 94, 38, -0.54]
];
export const beachPaths = terrainPatchPaths(beachPatches);
export const beachSpots = beachPatches.map(([x, y, radius]) =>
    ({ x: x * VECTOR_SCALE, y: y * VECTOR_SCALE, reach: radius * VECTOR_SCALE }));
export const vectorLabels = (marmaraVectorData && Array.isArray(marmaraVectorData.labels))
    ? marmaraVectorData.labels.map(l => ({ text: l.text, x: l.x * VECTOR_SCALE, y: l.y * VECTOR_SCALE, kind: l.kind }))
    : [];

// Keskin poligon köşelerini yumuşak ve doğal kıyı kıvrımlarına dönüştür (Laplacian + Chaikin + quadraticCurveTo)
function relaxClosedPolygon(pts, iterations = 3, strength = 0.36) {
    let cur = pts;
    for (let it = 0; it < iterations; it++) {
        const n = cur.length;
        const next = new Array(n);
        for (let i = 0; i < n; i++) {
            const prev = cur[(i - 1 + n) % n];
            const p = cur[i];
            const nxt = cur[(i + 1) % n];
            const avgX = (prev[0] + nxt[0]) * 0.5;
            const avgY = (prev[1] + nxt[1]) * 0.5;
            next[i] = [
                p[0] + (avgX - p[0]) * strength,
                p[1] + (avgY - p[1]) * strength
            ];
        }
        cur = next;
    }
    return cur;
}

function smoothClosedPolygon(pts, iterations = 2) {
    let cur = pts;
    for (let it = 0; it < iterations; it++) {
        const next = [];
        const n = cur.length;
        for (let i = 0; i < n; i++) {
            const a = cur[i];
            const b = cur[(i + 1) % n];
            next.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25]);
            next.push([a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]);
        }
        cur = next;
    }
    return cur;
}

function traceSmoothClosedPath(path, pts) {
    const n = pts.length;
    if (n < 3) return;
    const startX = (pts[n - 1][0] + pts[0][0]) * 0.5;
    const startY = (pts[n - 1][1] + pts[0][1]) * 0.5;
    path.moveTo(startX, startY);
    for (let i = 0; i < n; i++) {
        const cur = pts[i];
        const nxt = pts[(i + 1) % n];
        path.quadraticCurveTo(cur[0], cur[1], (cur[0] + nxt[0]) * 0.5, (cur[1] + nxt[1]) * 0.5);
    }
    path.closePath();
}

// traceSmoothClosedPath ile aynı eğrileri, kıyının başına uzaklıklarıyla birlikte parçalara ayırır.
function splitCoastline(pts) {
    const chunks = [];
    let distance = 0;
    let previous = pts[pts.length - 1];
    let fromX = (previous[0] + pts[0][0]) * 0.5, fromY = (previous[1] + pts[0][1]) * 0.5;
    for (let i = 0; i < pts.length; i++) {
        if (i % COAST_CHUNK_POINTS === 0) {
            chunks.push({ fromX, fromY, distance, curves: [], minX: fromX, maxX: fromX, minY: fromY, maxY: fromY });
        }
        const chunk = chunks[chunks.length - 1];
        const [cx, cy] = pts[i], next = pts[(i + 1) % pts.length];
        const toX = (cx + next[0]) * 0.5, toY = (cy + next[1]) * 0.5;
        chunk.curves.push([cx, cy, toX, toY]);
        chunk.minX = Math.min(chunk.minX, cx, toX);
        chunk.maxX = Math.max(chunk.maxX, cx, toX);
        chunk.minY = Math.min(chunk.minY, cy, toY);
        chunk.maxY = Math.max(chunk.maxY, cy, toY);
        let lastX = fromX, lastY = fromY;
        for (let step = 1; step <= 8; step++) {
            const t = step / 8, s = 1 - t;
            const x = s * s * fromX + 2 * s * t * cx + t * t * toX;
            const y = s * s * fromY + 2 * s * t * cy + t * t * toY;
            distance += Math.hypot(x - lastX, y - lastY);
            lastX = x;
            lastY = y;
        }
        fromX = toX;
        fromY = toY;
    }
    return chunks;
}

// Görünen kıyıyı çizen bir fonksiyon döndürür. Komşu parçalar tek yolda birleşir ve kesikli desen
// kıyının başından sayılır; böylece kamera kayarken köpük yer değiştirmez, ek yeri görünmez.
export function createCoastStroker() {
    let visibleKey = null;
    let runs = [];
    return (target, left, top, right, bottom) => {
        const visible = coastlines.map(chunks => chunks.map(chunk =>
            chunk.maxX >= left - COAST_MARGIN && chunk.minX <= right + COAST_MARGIN
            && chunk.maxY >= top - COAST_MARGIN && chunk.minY <= bottom + COAST_MARGIN));
        const key = visible.map(flags => flags.map(Number).join('')).join();
        if (key !== visibleKey) {
            visibleKey = key;
            runs = [];
            coastlines.forEach((chunks, line) => chunks.forEach((chunk, i) => {
                if (!visible[line][i]) return;
                if (i === 0 || !visible[line][i - 1]) {
                    runs.push({ path: new Path2D(), distance: chunk.distance });
                    runs[runs.length - 1].path.moveTo(chunk.fromX, chunk.fromY);
                }
                const { path } = runs[runs.length - 1];
                for (const curve of chunk.curves) path.quadraticCurveTo(...curve);
            }));
        }
        const dashOffset = target.lineDashOffset;
        for (const { path, distance } of runs) {
            target.lineDashOffset = dashOffset + distance;
            target.stroke(path);
        }
        target.lineDashOffset = dashOffset;
    };
}

if (marmaraVectorData) {
    const rockPolygons = [];
    for (const [x, y, radiusX, radiusY, rotation, submerged] of coastalRocks) {
        const points = terrainOutline(x, y, radiusX, radiusY, rotation, 9);
        if (submerged) traceSmoothClosedPath(submergedRockPath, points);
        else rockPolygons.push(points.reverse());
    }
    const landPolygons = marmaraVectorData.landPolys.map(points =>
        points.map(([x, y]) => [x * VECTOR_SCALE, y * VECTOR_SCALE]));
    for (const scaled of [...landPolygons, ...rockPolygons]) {
        const offshore = rockPolygons.includes(scaled);
        if (scaled.length < 3) continue;
        const relaxed = offshore ? scaled : relaxClosedPolygon(scaled, 3, 0.36);
        const ptsCollision = smoothClosedPolygon(relaxed, 2);
        const ptsVisual = smoothClosedPolygon(relaxed, 3);
        let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
        for (let i = 0; i < ptsCollision.length; i++) {
            const px = ptsCollision[i][0], py = ptsCollision[i][1];
            if (px < minX) minX = px;
            if (px > maxX) maxX = px;
            if (py < minY) minY = py;
            if (py > maxY) maxY = py;
        }
        traceSmoothClosedPath(vectorLandPath, ptsVisual);
        coastlines.push(splitCoastline(ptsVisual));
        coastShapes.push({ points: ptsVisual, offshore });
        // Haritanın bu kara dışında kalanı; 'evenodd' ile kırpılır.
        const outsidePath = new Path2D();
        outsidePath.rect(0, 0, worldWidth, worldHeight);
        traceSmoothClosedPath(outsidePath, ptsVisual);
        if (offshore) {
            traceSmoothClosedPath(headlandRockPath, ptsVisual);
        } else {
            traceCoastalBand(limestoneBand, ptsVisual, 32, 135);
        }
        // Yatay şeritler, her kara kontrolünde tüm kıyı noktalarını taramayı önler.
        const bandSize = 500;
        const bands = new Map();
        for (let i = 0, j = ptsCollision.length - 1; i < ptsCollision.length; j = i++) {
            const a = ptsCollision[i], b = ptsCollision[j];
            if (a[1] === b[1]) continue;
            const firstBand = Math.floor(Math.min(a[1], b[1]) / bandSize);
            const lastBand = Math.floor(Math.max(a[1], b[1]) / bandSize);
            for (let band = firstBand; band <= lastBand; band++) {
                if (!bands.has(band)) bands.set(band, []);
                bands.get(band).push([a, b]);
            }
        }
        vectorLandEntries.push({ pts: ptsCollision, minX, maxX, minY, maxY, bandSize, bands, outsidePath });
    }
}

function traceCoastalBand(path, points, minWidth, widthVariation) {
    const firstSide = [];
    const secondSide = [];
    let distance = 0;
    let nextSample = 0;
    for (let i = 0; i < points.length; i++) {
        const [x, y] = points[i];
        const [nextX, nextY] = points[(i + 1) % points.length];
        const dx = nextX - x;
        const dy = nextY - y;
        const length = Math.hypot(dx, dy);
        if (length === 0) continue;
        while (nextSample < distance + length) {
            const t = (nextSample - distance) / length;
            const cx = x + dx * t;
            const cy = y + dy * t;
            const variation = 0.5 + Math.sin(nextSample / 185) * 0.27
                + Math.sin(nextSample / 67) * 0.15 + Math.sin(nextSample / 26) * 0.08;
            const width = minWidth + widthVariation * variation;
            const nx = -dy / length * width;
            const ny = dx / length * width;
            firstSide.push([cx + nx, cy + ny]);
            secondSide.push([cx - nx, cy - ny]);
            nextSample += 44;
        }
        distance += length;
    }
    traceSmoothClosedPath(path, firstSide);
    traceSmoothClosedPath(path, secondSide.reverse());
}
