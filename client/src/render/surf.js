// Kıyıya vuran dalga: açıkta kabarır, kumda yayılır, ardında köpük bırakıp çekilir. Yalnızca görüntüdür.
import { camera } from '../core/entities.js';
import { isInsideLand, smooth01 } from '../game/geo.js';
import { HARBOR_PORT, HARBOR_SHORE_COS, HARBOR_SHORE_SIN } from '../game/world.js';
import { ctx } from '../ui/dom.js';
import { coasts, shoreNoise } from './shoreline.js';

const CHUNK = 32;
const VIEW_MARGIN = 130;
const MAX_ROOM = 126, ROOM_STEP = 14;
const TAU = Math.PI * 2;

// Örgü gibi açılan köpük: hücre kenarları parlar, içleri boş kalır. Yer yer sıklaşır, yer yer kopar.
// layers: [hücre sayısı, örgünün kalınlığı, gücü]; hücre sayıları iri ve ince örgüyü birleştirir.
function foamPattern(size, layers, worldSize) {
    const tile = document.createElement('canvas');
    tile.width = tile.height = size;
    const paint = tile.getContext('2d'), pixels = paint.createImageData(size, size), alpha = new Float32Array(size * size);
    let seed = 5381;
    const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
    // Bütün dalgalar karonun kenarında tamamlanır; sinüsler bir kez hesaplanır.
    const sines = Float32Array.from({ length: size }, (_, i) => Math.sin(i / size * TAU));
    const wave = (value, turns) => sines[Math.round(value * turns) & size - 1];
    const bend = size / 256;
    for (const [cells, web, strength] of layers) {
        const cell = size / cells, seeds = Float32Array.from({ length: cells * cells * 2 }, random);
        for (let y = 0; y < size; y++) {
            for (let x = 0; x < size; x++) {
                // Kenarları birleşen bir bükülme, hücreleri düzgün çokgen olmaktan çıkarır.
                const u = (x + (wave(y, 3) * 5 + wave(x + y, 7) * 2.5) * bend + size) % size / cell;
                const v = (y + (wave(x, 4) * 5 + wave(x - y, 6) * 2.5) * bend + size) % size / cell;
                const column = Math.floor(u), row = Math.floor(v);
                let first = 9, second = 9;
                for (let dy = -1; dy <= 1; dy++) {
                    for (let dx = -1; dx <= 1; dx++) {
                        const seedIndex = ((row + dy + cells) % cells * cells + (column + dx + cells) % cells) * 2;
                        const ox = column + dx + seeds[seedIndex] - u, oy = row + dy + seeds[seedIndex + 1] - v;
                        const distance = ox * ox + oy * oy;
                        if (distance < first) [first, second] = [distance, first];
                        else if (distance < second) second = distance;
                    }
                }
                const density = 0.62 + 0.24 * wave(x + wave(y, 2) * 30 * bend, 2) + 0.24 * wave(y + wave(x, 1) * 40 * bend, 3);
                alpha[y * size + x] += smooth01(1 - (Math.sqrt(second) - Math.sqrt(first)) / (web * (0.5 + density))) * strength * density;
            }
        }
    }
    alpha.forEach((value, i) => pixels.data.set([247, 254, 251, Math.min(1, value) * 255], i * 4));
    paint.putImageData(pixels, 0, 0);
    const pattern = ctx.createPattern(tile, 'repeat');
    pattern.setTransform(new DOMMatrix().rotate(24).scale(worldSize / size));
    return pattern;
}
const lace = foamPattern(256, [[16, 0.2, 0.55], [34, 0.34, 0.6]], 210);
const froth = foamPattern(128, [[14, 0.9, 0.9], [29, 0.8, 0.7]], 82);

// Limanın içindeki rıhtıma dalga vurmaz.
function isHarborWater(x, y) {
    const dx = x - HARBOR_PORT.shoreX, dy = y - HARBOR_PORT.shoreY;
    const along = dx * HARBOR_SHORE_COS + dy * HARBOR_SHORE_SIN, out = dx * HARBOR_SHORE_SIN - dy * HARBOR_SHORE_COS;
    return Math.abs(along) < 670 && out > -240 && out < 940;
}

// Dalganın açıkta kabarabileceği uzaklık. Karşı kıyı yakınsa payın yarısı ona kalır.
function measureRoom({ x, y, nx, ny, hidden }, i) {
    if (hidden[i] || isHarborWater(x[i], y[i])) return 0;
    for (let reach = ROOM_STEP; reach <= MAX_ROOM * 2; reach += ROOM_STEP) {
        if (isInsideLand(x[i] + nx[i] * reach, y[i] + ny[i] * reach)) return reach <= ROOM_STEP ? 0 : (reach - ROOM_STEP) / 2;
    }
    return MAX_ROOM;
}

const surfCoasts = coasts.map(coast => {
    const chunks = [];
    for (let from = 0; from < coast.count; from += CHUNK) {
        const to = Math.min(coast.count, from + CHUNK), chunk = { from, to, ready: false, minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity };
        for (let i = from; i <= to; i++) {
            const x = coast.x[i % coast.count], y = coast.y[i % coast.count];
            chunk.minX = Math.min(chunk.minX, x);
            chunk.maxX = Math.max(chunk.maxX, x);
            chunk.minY = Math.min(chunk.minY, y);
            chunk.maxY = Math.max(chunk.maxY, y);
        }
        chunks.push(chunk);
    }
    const floats = () => new Float32Array(coast.count);
    return { ...coast, chunks, rawRoom: floats().fill(-1), room: floats(), delay: floats(), lobeA: floats(), lobeB: floats(), gap: floats() };
});

// Kıyı parçası ilk görüldüğünde bir kez hesaplanır.
function prepareChunk(coast, chunk) {
    chunk.ready = true;
    const { count, rawRoom } = coast;
    const rawAt = i => {
        const j = (i + count) % count;
        if (rawRoom[j] < 0) rawRoom[j] = measureRoom(coast, j);
        return rawRoom[j];
    };
    for (let i = chunk.from; i < chunk.to; i++) {
        // Dar yerlere yaklaşırken dalga birden kesilmez, incelerek biter.
        let room = MAX_ROOM;
        for (let offset = -6; offset <= 6; offset++) room = Math.min(room, rawAt(i + offset) + Math.abs(offset) * 9);
        coast.room[i] = rawAt(i) === 0 ? 0 : room;
        const x = coast.x[i], y = coast.y[i];
        coast.delay[i] = shoreNoise(x / 620, y / 620 + 17) * 1.3 + shoreNoise(x / 230 + 40, y / 230) * 0.5;
        coast.lobeA[i] = shoreNoise(x / 64, y / 64 + 70) * 1.5 + shoreNoise(x / 27, y / 27) * 0.5 - 1;
        coast.lobeB[i] = shoreNoise(x / 81 + 120, y / 81) * 1.5 + shoreNoise(x / 31, y / 31 + 9) * 0.5 - 1;
        coast.gap[i] = shoreNoise(x / 105 + 60, y / 105 + 33);
    }
}

// Görünen parçalar uç uca eklenir; her dizi kesintisiz bir kıyı boyudur.
function visibleRuns(coast, left, top, right, bottom, stride) {
    const runs = [];
    let run = null;
    for (const chunk of coast.chunks) {
        if (chunk.maxX < left - VIEW_MARGIN || chunk.minX > right + VIEW_MARGIN || chunk.maxY < top - VIEW_MARGIN || chunk.minY > bottom + VIEW_MARGIN) {
            run = null;
            continue;
        }
        if (!chunk.ready) prepareChunk(coast, chunk);
        if (!run) runs.push(run = []);
        for (let i = chunk.from; i < chunk.to; i += stride) run.push(i);
    }
    // Son nokta sonraki parçanın ilk noktasıdır; kapalı kıyıda çizgi başladığı yere bağlanır.
    for (const points of runs) {
        const next = (Math.floor(points[points.length - 1] / CHUNK) + 1) * CHUNK;
        const last = next >= coast.count ? 0 : next;
        if (coast.chunks[last / CHUNK].ready) points.push(last);
    }
    return runs;
}

// İki sınır arasındaki şerit; near ve far kıyıdan uzaklıktır, denize doğru artar.
function traceStrip(path, coast, points, near, far) {
    const { x, y, nx, ny } = coast, last = points.length - 1;
    const side = (offsets, from, to, step) => {
        let px = x[points[from]] + nx[points[from]] * offsets[from], py = y[points[from]] + ny[points[from]] * offsets[from];
        if (step > 0) path.moveTo(px, py);
        else path.lineTo(px, py);
        for (let k = from + step; k !== to + step; k += step) {
            const i = points[k], qx = x[i] + nx[i] * offsets[k], qy = y[i] + ny[i] * offsets[k];
            path.quadraticCurveTo(px, py, (px + qx) / 2, (py + qy) / 2);
            px = qx;
            py = qy;
        }
        path.lineTo(px, py);
    };
    side(near, 0, last, 1);
    side(far, last, 0, -1);
    path.closePath();
}

let surfClock = 0;
export function advanceSurf(dt, wind) {
    surfClock += dt * (0.115 + 0.075 * wind);
}

const BREAK = 0.52, RUN_UP = 0.7;
const WAVES = 2;
// Su tabakası açığa, tepenin gölgesi kıyıya doğru bu basamaklarla saydamlaşır; tek basamak keskin çizgi bırakır.
const FILM_REACHES = [8, 17, 26, 35], SHADOW_REACHES = [3, 6, 9];

// wind: 0 sakin, 1 sert. directions: rüzgârın yönleri (calendar.js, seaWind); rüzgâr alan kıyıda dalga büyür.
export function drawSurf(left, top, right, bottom, wind, directions) {
    const visibility = smooth01((camera.zoom - 0.11) / 0.13);
    if (visibility <= 0.01) return;
    // Uzaklaşınca nokta seyrekleşir, köpük biraz kalınlaşır.
    const stride = Math.max(1, Math.min(4, 2 ** Math.round(Math.log2(1.1 / camera.zoom))));
    const swell = Math.max(1, Math.min(1.9, 0.42 / camera.zoom));
    const windX = directions.reduce((sum, { angle, weight }) => sum + Math.cos(angle) * weight, 0);
    const windY = directions.reduce((sum, { angle, weight }) => sum + Math.sin(angle) * weight, 0);
    const [web, thickWeb, crest] = Array.from({ length: 3 }, () => new Path2D());
    const films = FILM_REACHES.map(() => new Path2D()), shadows = SHADOW_REACHES.map(() => new Path2D());

    for (const coast of surfCoasts) {
        for (const points of visibleRuns(coast, left, top, right, bottom, stride)) {
            if (points.length < 2) continue;
            for (let wave = 0; wave < WAVES; wave++) {
                const front = [], troughs = shadows.map(() => []), filmEnds = films.map(() => []), webEnd = [], thickEnd = [], crestEnd = [];
                for (const i of points) {
                    const phase = surfClock + wave / WAVES + coast.delay[i], turn = Math.floor(phase), p = phase - turn;
                    const room = coast.room[i], beach = coast.beach[i];
                    const exposure = -(coast.nx[i] * windX + coast.ny[i] * windY);
                    const hidden = coast.hidden[i];
                    const power = (0.55 + 0.6 * wind) * (1 + 0.32 * exposure) * smooth01(room / 45);
                    // Her dalganın dilleri ve kopuk yerleri farklıdır.
                    const angle = (turn + wave * 0.5) * 2.4;
                    const lobe = coast.lobeA[i] * Math.cos(angle) + coast.lobeB[i] * Math.sin(angle);
                    const broken = smooth01((0.5 + (coast.gap[i] - 0.5) * 1.3 + Math.sin(angle * 1.7 + coast.gap[i] * 9) * 0.3 - 0.16) / 0.4);
                    const runUp = (8 + 24 * beach) * power;
                    let distance, foam, webbing;
                    if (p < BREAK) {
                        const near = p / BREAK;
                        distance = Math.min(room, (58 + 62 * wind) * (0.5 + 0.5 * beach)) * (1 - near) ** 1.12;
                        foam = smooth01(near * 1.5 - 0.5) * broken;
                        webbing = smooth01(near * 1.4 - 0.45);
                    } else if (p < RUN_UP) {
                        const climb = (p - BREAK) / (RUN_UP - BREAK);
                        distance = -runUp * (1 - (1 - climb) ** 2);
                        foam = mix(1, 0.55, climb) * mix(broken, 1, climb);
                        webbing = 1;
                    } else {
                        const retreat = (p - RUN_UP) / (1 - RUN_UP);
                        distance = -runUp + (runUp + 10) * smooth01(retreat);
                        foam = 0.55 * smooth01(1 - retreat * 1.5);
                        webbing = smooth01(1.05 - retreat);
                    }
                    const edge = distance + lobe * (3 + 9 * beach) * power;
                    const rise = p < BREAK ? smooth01(p / BREAK * 2 - 0.7) * smooth01((1 - p / BREAK) * 3) : 0;
                    front.push(edge);
                    SHADOW_REACHES.forEach((reach, step) => troughs[step].push(edge - reach * rise * power * swell));
                    crestEnd.push(edge + (3 + 7.5 * power) * foam * swell * Math.min(1, power * 2));
                    const webWidth = (16 + 30 * power) * webbing * Math.min(1, power * 2) * (0.75 + 0.35 * coast.lobeB[i]);
                    webEnd.push(edge + webWidth);
                    thickEnd.push(edge + webWidth * (0.45 + 0.2 * coast.lobeA[i]));
                    // Kumun üstündeki ince su tabakası; açığa doğru saydamlaşır.
                    const cover = p < BREAK || hidden ? 0 : Math.min(1, power * 2) * smooth01((1 - p) / 0.12) * smooth01((p - BREAK) / 0.05);
                    FILM_REACHES.forEach((reach, step) => filmEnds[step].push(edge + Math.max(0, reach + (4 + step * 1.5) * lobe - edge) * cover));
                }
                shadows.forEach((path, step) => traceStrip(path, coast, points, troughs[step], front));
                films.forEach((path, step) => traceStrip(path, coast, points, front, filmEnds[step]));
                traceStrip(web, coast, points, front, webEnd);
                traceStrip(thickWeb, coast, points, front, thickEnd);
                traceStrip(crest, coast, points, front, crestEnd);
            }
        }
    }

    ctx.save();
    for (const [path, style, alpha] of [
        ...shadows.map(path => [path, 'rgb(8, 70, 76)', 0.053]), ...films.map(path => [path, 'rgb(172, 222, 206)', 0.095]),
        [web, lace, 0.5], [thickWeb, lace, 0.6], [crest, froth, 0.92]
    ]) {
        ctx.globalAlpha = alpha * visibility;
        ctx.fillStyle = style;
        ctx.fill(path);
    }
    ctx.restore();
}

function mix(a, b, t) {
    return a + (b - a) * t;
}
