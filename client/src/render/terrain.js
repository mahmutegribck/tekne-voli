import { camera } from '../core/entities.js';
import { MAX_SEA_DEPTH } from '../game/config.js';
import { sampleBathymetryDepth, smooth01 } from '../game/geo.js';
import { worldHeight, worldWidth } from '../game/world.js';
import { ctx } from '../ui/dom.js';

const terrainAtlas = new Image();
const groundAtlas = new Image();
export let terrainTones;
// Kıyı karolarının kullandığı doku ayrıntısı; görseller yüklenince dolar.
export const groundTones = { sand: null, rock: null };

function buildTerrainTones() {
    const tones = document.createElement('canvas');
    tones.width = 640;
    tones.height = Math.round(tones.width * worldHeight / worldWidth);
    const paint = tones.getContext('2d');
    let seed = 31871;
    const random = () => {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        return seed / 4294967296;
    };
    const colors = ['#28391e', '#5c7534', '#d8b370', '#c9b98d'];
    for (const spacing of [42, 15]) {
        for (let row = -1; row <= Math.ceil(tones.height / spacing); row++) {
            for (let col = -1; col <= Math.ceil(tones.width / spacing); col++) {
                const x = (col + random()) * spacing;
                const y = (row + random()) * spacing;
                const radius = spacing * (0.64 + random() * 0.64);
                const tone = paint.createRadialGradient(x, y, 0, x, y, radius);
                tone.addColorStop(0, colors[Math.floor(random() * colors.length)] + (spacing === 42 ? 'd8' : '9a'));
                tone.addColorStop(1, 'transparent');
                paint.fillStyle = tone;
                paint.fillRect(x - radius, y - radius, radius * 2, radius * 2);
            }
        }
    }
    return tones;
}

// Yakın görünümün deseni ve uzak görünümde tekrarı seçilmeyen geniş deseni.
const textures = {};
// Tuval pikseli / dünya birimi bu değerin altındayken geniş desen kullanılır.
const FAR_SCALE = 0.34;
const FAR_TILE = 1024, FAR_UNITS = 5200;

// Kaynaktan yumuşak kenarlı yuvarlak parçalar keser, rastgele döndürüp üst üste serper. Aynalamanın ve düz
// tekrarın bıraktığı simetrik desenler böyle kaybolur. Kenardan taşan parça karşı kenardan girer; karo eksiz döşenir.
function scatterTile(source, [left, top, width, height], size, patchScale, seed) {
    let state = seed;
    const random = () => {
        state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
        return state / 4294967296;
    };
    const tile = document.createElement('canvas');
    tile.width = tile.height = size;
    const target = tile.getContext('2d');
    target.imageSmoothingQuality = 'high';
    const cut = Math.floor(Math.min(width, height) * 0.62), stamp = Math.max(48, Math.round(cut * patchScale));
    const stamps = Array.from({ length: 7 }, () => {
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = stamp;
        const paint = canvas.getContext('2d');
        paint.imageSmoothingQuality = 'high';
        paint.drawImage(source, left + random() * (width - cut), top + random() * (height - cut), cut, cut, 0, 0, stamp, stamp);
        const fade = paint.createRadialGradient(stamp / 2, stamp / 2, stamp * 0.27, stamp / 2, stamp / 2, stamp / 2);
        fade.addColorStop(0, '#000');
        fade.addColorStop(1, 'transparent');
        paint.globalCompositeOperation = 'destination-in';
        paint.fillStyle = fade;
        paint.fillRect(0, 0, stamp, stamp);
        return canvas;
    });
    const count = Math.ceil(size / (stamp * 0.42)), gap = size / count;
    // Parçaların arasında boşluk kalmasın diye zemin önce kaynağın küçültülmüş hâliyle kaplanır.
    target.drawImage(source, left, top, width, height, 0, 0, size, size);
    const places = Array.from({ length: count * count }, (_, i) => i).sort(() => random() - 0.5);
    for (const place of places) {
        const x = (place % count + random()) * gap, y = (Math.floor(place / count) + random()) * gap;
        const image = stamps[Math.floor(random() * stamps.length)], angle = random() * Math.PI * 2;
        for (const dx of [-size, 0, size]) for (const dy of [-size, 0, size]) {
            const cx = x + dx, cy = y + dy;
            if (cx < -stamp || cy < -stamp || cx > size + stamp || cy > size + stamp) continue;
            target.setTransform(Math.cos(angle), Math.sin(angle), -Math.sin(angle), Math.cos(angle), cx, cy);
            target.drawImage(image, -stamp / 2, -stamp / 2);
        }
    }
    return tile;
}

function toPattern(tile, units) {
    const pattern = ctx.createPattern(tile, 'repeat');
    pattern.setTransform(new DOMMatrix().scale(units / tile.width));
    return pattern;
}

// Dokunun ortalama rengi ve her noktasının ortalamaya göre parlaklığı (128 ortalamadır).
// size 2'nin kuvvetidir; period dokunun dünyadaki tekrar uzunluğudur.
function readGroundTone(tile, period, size) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const paint = canvas.getContext('2d', { willReadFrequently: true });
    paint.drawImage(tile, 0, 0, size, size);
    const { data } = paint.getImageData(0, 0, size, size);
    const count = size * size, sums = [0, 0, 0];
    for (let i = 0; i < data.length; i += 4) for (let channel = 0; channel < 3; channel++) sums[channel] += data[i + channel];
    const color = sums.map(sum => sum / count), average = color[0] + color[1] + color[2];
    const tone = Uint8Array.from({ length: count }, (_, i) =>
        Math.min(255, (data[i * 4] + data[i * 4 + 1] + data[i * 4 + 2]) / average * 128));
    return { size, period, tone, color };
}

// repeatWidth: atlastaki bir hücrenin dünyada kapladığı genişlik. size: yakın karonun kenarı, piksel.
function addTexture(name, atlas, column, row, rows, repeatWidth, size, seed) {
    const padding = 4;
    const cellWidth = Math.floor(atlas.naturalWidth / 2), cellHeight = Math.floor(atlas.naturalHeight / rows);
    const cell = [column * cellWidth + padding, row * cellHeight + padding, cellWidth - padding * 2, cellHeight - padding * 2];
    const unitsPerPixel = repeatWidth / cell[2];
    const near = scatterTile(atlas, cell, size, 1, seed);
    const far = scatterTile(near, [0, 0, size, size], FAR_TILE, unitsPerPixel * FAR_TILE / FAR_UNITS, seed + 1);
    textures[name] = { near: toPattern(near, size * unitsPerPixel), far: toPattern(far, FAR_UNITS) };
    if (name === 'sand') groundTones.sand = readGroundTone(near, size * unitsPerPixel, 512);
    if (name === 'limestone') groundTones.rock = readGroundTone(near, size * unitsPerPixel, 512);
}

// scale: tuval pikseli / dünya birimi. Görseller yüklenene kadar undefined döner.
export const terrainTexture = (name, scale) => textures[name]?.[scale < FAR_SCALE ? 'far' : 'near'];

terrainAtlas.addEventListener('load', () => {
    addTexture('woodland', terrainAtlas, 0, 0, 1, 650, 1536, 101);
    addTexture('limestone', terrainAtlas, 1, 0, 1, 265, 1024, 211);
    terrainTones = buildTerrainTones();
});
terrainAtlas.src = 'assets/images/marmara-terrain.webp';
groundAtlas.addEventListener('load', () => {
    addTexture('meadow', groundAtlas, 0, 0, 2, 545, 1536, 307);
    addTexture('dry', groundAtlas, 1, 0, 2, 500, 1536, 401);
    addTexture('sand', groundAtlas, 0, 1, 2, 320, 1024, 503);
    addTexture('outcrop', groundAtlas, 1, 1, 2, 425, 1024, 601);
});
groundAtlas.src = 'assets/images/marmara-ground.webp';

// Görünümün dışında kalan alanlar boyanmaz; uzakta kenar birkaç piksel olduğundan halkaların üçte biri yeter.
export function fillTerrainPatches(patches, material, [left, top, right, bottom]) {
    const stride = camera.zoom < 0.2 ? 3 : 1;
    ctx.fillStyle = material;
    // Üst üste binen halkaların toplam örtüsü dıştan içe yumuşakça 0'dan 1'e çıkar.
    for (const { rings, box: [x1, y1, x2, y2] } of patches) {
        if (x2 < left || x1 > right || y2 < top || y1 > bottom) continue;
        let covered = 0;
        for (let i = 0; i < rings.length; i += stride) {
            const cover = smooth01((i + stride) / (rings.length - 1 + stride));
            ctx.globalAlpha = (cover - covered) / (1 - covered);
            covered = cover;
            ctx.fill(rings[i]);
        }
    }
    ctx.globalAlpha = 1;
}

// Doğal, yumuşak deniz haritası renk skalası (göz yormayan mavi-turkuaz tonlar)
const BATHY_COLOR_STOPS = [
    { d: 1,  r: 111, g: 207, b: 175 },
    { d: 4,  r: 18, g: 156, b: 145 },
    { d: 9,  r: 4, g: 103, b: 115 },
    { d: 16, r: 5, g: 72, b: 93 },
    { d: 23, r: 6, g: 54, b: 78 },
    { d: 30, r: 7, g: 40, b: 65 },
    { d: 37, r: 5, g: 20, b: 44 },
    { d: 45, r: 3, g: 9, b: 28 }
];

function depthToSeaRGB(depth) {
    const c = Math.max(1, Math.min(MAX_SEA_DEPTH, depth));
    for (let i = 0; i < BATHY_COLOR_STOPS.length - 1; i++) {
        const a = BATHY_COLOR_STOPS[i];
        const b = BATHY_COLOR_STOPS[i + 1];
        if (c >= a.d && c <= b.d) {
            const t = (c - a.d) / (b.d - a.d);
            return [
                Math.round(a.r + (b.r - a.r) * t),
                Math.round(a.g + (b.g - a.g) * t),
                Math.round(a.b + (b.b - a.b) * t)
            ];
        }
    }
    const last = BATHY_COLOR_STOPS[BATHY_COLOR_STOPS.length - 1];
    return [last.r, last.g, last.b];
}

// Batimetri renk katmanını pürüzsüz offscreen canvas'a çiz (sıfır kare/blok izi)
export const bathymetryCanvas = document.createElement('canvas');
bathymetryCanvas.width = 480;
bathymetryCanvas.height = Math.round(480 * (worldHeight / worldWidth));
(function buildBathymetryLayer() {
    const bctx = bathymetryCanvas.getContext('2d');
    const bw = bathymetryCanvas.width;
    const bh = bathymetryCanvas.height;
    const img = bctx.createImageData(bw, bh);
    const data = img.data;
    for (let py = 0; py < bh; py++) {
        const wy = ((py + 0.5) / bh) * worldHeight;
        for (let px = 0; px < bw; px++) {
            const wx = ((px + 0.5) / bw) * worldWidth;
            const d = sampleBathymetryDepth(wx, wy);
            const [r, g, b] = depthToSeaRGB(d);
            const idx = (py * bw + px) * 4;
            data[idx] = r;
            data[idx + 1] = g;
            data[idx + 2] = b;
            data[idx + 3] = 255;
        }
    }
    bctx.putImageData(img, 0, 0);
})();
