import { camera } from '../core/entities.js';
import {
    BOAT_HULL_HALF_WIDTH, BOAT_HULL_LENGTH, BOAT_PAINTS, boatModels, MAX_BOAT_LENGTH, STARTER_BOAT_MAX_SPEED
} from '../game/config.js';
import { smooth01 } from '../game/geo.js';
import { ctx } from '../ui/dom.js';

const WAKE_SAMPLE_INTERVAL = 1 / 30;
const WAKE_LIFETIME = 2.85;
const WAKE_MIN_SPEED = 5;
export const boatWakes = new Map();

const conceptBoatArt = new Image();
const intermediateBoatArt = new Image();
const mapBoatArt = new Image();
const offshoreBoatArt = new Image();
const mapBoatTextures = new Map();
for (const art of [mapBoatArt, offshoreBoatArt]) {
    art.addEventListener('load', () => {
        const texture = document.createElement('canvas');
        texture.width = art.naturalWidth;
        texture.height = art === offshoreBoatArt ? 192 : art.naturalHeight;
        const paint = texture.getContext('2d');
        paint.filter = 'contrast(1.10) saturate(1.08)';
        paint.drawImage(art, 0, 0);
        mapBoatTextures.set(art, texture);
    });
}
const MAP_BOAT_FRAME_WIDTH = 320;
const MAP_BOAT_FRAME_HEIGHT = 192;
const MAP_BOAT_SPRITE_LENGTH = 304;
const boatPreviews = {
    8: { image: conceptBoatArt, bounds: [63, 252, 589, 478] },
    9: { image: intermediateBoatArt, bounds: [75, 168, 472, 466] },
    10: { image: intermediateBoatArt, bounds: [750, 112, 572, 536] },
    11: { image: intermediateBoatArt, bounds: [1440, 65, 700, 604] },
    12: { image: conceptBoatArt, bounds: [656, 36, 1090, 766] }
};
for (let length = 13; length <= MAX_BOAT_LENGTH; length++) {
    boatPreviews[length] = {
        image: offshoreBoatArt,
        bounds: [(length - 13) * MAP_BOAT_FRAME_WIDTH, MAP_BOAT_FRAME_HEIGHT, MAP_BOAT_FRAME_WIDTH, MAP_BOAT_FRAME_HEIGHT]
    };
}

for (const image of [conceptBoatArt, intermediateBoatArt, offshoreBoatArt]) {
    image.addEventListener('load', () => {
        for (const preview of document.querySelectorAll('#harborFleet canvas')) {
            const length = Number(preview.dataset.boatLength);
            if (boatPreviews[length]?.image === image) drawBoatPreview(preview, null, length);
        }
    });
}
conceptBoatArt.src = 'assets/images/fishing-boats-8-12.webp';
intermediateBoatArt.src = 'assets/images/fishing-boats-9-11.webp';
mapBoatArt.src = 'assets/images/fishing-boats-top.webp';
offshoreBoatArt.src = 'assets/images/fishing-boats-offshore.webp';

// Üstten görünen teknenin bordasını boyar: kenara yakın pikseller, kendi ışığı korunarak renklenir.
const paintedBoats = new Map();
function getPaintedBoat(texture, frameX, length, paint) {
    const key = `${length}:${paint}`;
    if (paintedBoats.has(key)) return paintedBoats.get(key);
    const width = MAP_BOAT_FRAME_WIDTH, height = MAP_BOAT_FRAME_HEIGHT, rim = 9;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    context.drawImage(texture, frameX, 0, width, height, 0, 0, width, height);
    const image = context.getImageData(0, 0, width, height);
    const source = image.data.slice();
    const color = BOAT_PAINTS[paint].color.match(/[^#]{2}/g).map(channel => parseInt(channel, 16));
    const solid = (x, y) => x >= 0 && y >= 0 && x < width && y < height && source[4 * (y * width + x) + 3] > 128;
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            if (!solid(x, y) || (solid(x - rim, y) && solid(x + rim, y) && solid(x, y - rim) && solid(x, y + rim))) continue;
            const p = 4 * (y * width + x);
            const light = 0.55 + 0.75 * (source[p] * 0.3 + source[p + 1] * 0.59 + source[p + 2] * 0.11) / 255;
            for (let c = 0; c < 3; c++) image.data[p + c] = color[c] * light;
        }
    }
    context.putImageData(image, 0, 0);
    paintedBoats.set(key, canvas);
    return canvas;
}

// Yıpranmış gövdenin izleri: çizikler, yamalar ve su aldıkça koyulaşan borda. Yerleri tekne boyuna göre sabittir.
const SCRATCH_WEAR = 15, PATCH_WEAR = 45, LIST_WEAR = 70;
function drawHullDamage(context, length, wear) {
    const hull = BOAT_HULL_LENGTH[length] ?? 24, beam = BOAT_HULL_HALF_WIDTH[length] ?? 10;
    const random = index => Math.abs(Math.sin((index + 1) * 12.9898 + length * 78.233) * 43758.5453) % 1;
    const severity = Math.min(1, (wear - SCRATCH_WEAR) / (100 - SCRATCH_WEAR));
    context.save();
    context.beginPath();
    context.ellipse(-hull * 0.08, 0, hull * 0.86, beam * 0.8, 0, 0, Math.PI * 2);
    context.clip();
    context.lineCap = 'round';
    for (let i = 0; i < Math.round(8 + severity * 13); i++) {
        const side = i % 2 ? 1 : -1, x = (random(i) * 1.6 - 0.9) * hull, y = side * beam * (0.42 + random(i + 40) * 0.34);
        const reach = hull * (0.12 + random(i + 80) * 0.18), tilt = (random(i + 120) - 0.5) * beam * 0.35;
        for (const [color, width, shift] of [['rgba(24, 14, 10, .85)', 1.1 + hull * 0.012, 0], ['rgba(255, 240, 215, .8)', 0.7, 0.9]]) {
            context.strokeStyle = color;
            context.lineWidth = width;
            context.beginPath();
            context.moveTo(x, y + shift);
            context.lineTo(x + reach, y + tilt + shift);
            context.stroke();
        }
    }
    // Kırıkların üstüne çakılmış, rengi tutmayan tahtalar.
    for (let i = 0; wear >= PATCH_WEAR && i < 1 + Math.round(severity * 3); i++) {
        context.save();
        context.translate((random(i + 200) * 1.3 - 0.75) * hull, (i % 2 ? -1 : 1) * beam * 0.5);
        context.rotate((random(i + 240) - 0.5) * 0.7);
        const width = hull * 0.2, height = beam * 0.3;
        context.fillStyle = '#17110d';
        context.fillRect(-width * 0.6, -height * 0.7, width * 1.2, height * 1.4);
        context.fillStyle = '#a9713f';
        context.fillRect(-width / 2, -height / 2, width, height * 0.42);
        context.fillStyle = '#8c5a30';
        context.fillRect(-width / 2, height * 0.04, width, height * 0.42);
        context.restore();
    }
    if (wear >= LIST_WEAR) {
        const flood = context.createLinearGradient(0, -beam * 0.2, 0, beam);
        flood.addColorStop(0, 'rgba(8, 50, 66, 0)');
        flood.addColorStop(1, `rgba(8, 50, 66, ${0.35 + 0.4 * (wear - LIST_WEAR) / (100 - LIST_WEAR)})`);
        context.fillStyle = flood;
        context.fillRect(-hull, -beam, hull * 2, beam * 2);
    }
    context.restore();
}

// Kenarları dağılan, topak topak bir duman bulutu.
const smokeSprite = document.createElement('canvas');
smokeSprite.width = smokeSprite.height = 96;
{
    const paint = smokeSprite.getContext('2d');
    for (let i = 0; i < 15; i++) {
        const angle = i * 2.399963, reach = i ? 7 + i * 1.35 : 0;
        const x = 48 + Math.cos(angle) * reach, y = 48 + Math.sin(angle) * reach, radius = 21 - i * 0.55;
        const puff = paint.createRadialGradient(x - 3, y - 4, 0, x, y, radius);
        puff.addColorStop(0, 'rgba(92, 96, 102, .34)');
        puff.addColorStop(0.55, 'rgba(56, 59, 65, .2)');
        puff.addColorStop(1, 'rgba(40, 43, 48, 0)');
        paint.fillStyle = puff;
        paint.fillRect(0, 0, 96, 96);
    }
}

// Yıpranan makineden tüten duman. Dünya koordinatlarındadır; rüzgârla sürüklenir.
export function drawBoatSmoke(x, y, length, scale, wear, time, wind) {
    if (wear < PATCH_WEAR || camera.zoom < 0.2) return;
    const severity = (wear - PATCH_WEAR) / (100 - PATCH_WEAR), size = (BOAT_HULL_LENGTH[length] ?? 24) * scale;
    const puffs = Math.round(6 + severity * 8);
    ctx.save();
    for (let i = 0; i < puffs; i++) {
        const phase = (time * 0.28 + i / puffs) % 1, sway = Math.sin(time * 1.3 + i * 2.4) * 7 * phase;
        const drift = phase * (80 + severity * 110);
        const radius = size * (0.16 + phase * (0.42 + severity * 0.3));
        ctx.globalAlpha = (0.4 + severity * 0.5) * Math.min(1, phase * 6) * (1 - phase) ** 1.3;
        ctx.save();
        ctx.translate(x + Math.cos(wind) * drift - Math.sin(wind) * sway, y + Math.sin(wind) * drift + Math.cos(wind) * sway);
        ctx.rotate(i * 1.7 + time * 0.25 * (i % 2 ? 1 : -1));
        ctx.drawImage(smokeSprite, -radius, -radius, radius * 2, radius * 2);
        ctx.restore();
    }
    ctx.restore();
}

// Su alan tekne bir yana yatar: üstten bakınca gövde daralır, hafifçe döner ve kayar.
export function applyHullList(context, length, wear = 0) {
    if (wear < LIST_WEAR) return;
    const list = (wear - LIST_WEAR) / (100 - LIST_WEAR), beam = BOAT_HULL_HALF_WIDTH[length] ?? 10;
    context.rotate(0.03 + list * 0.05);
    context.translate(0, beam * (0.08 + list * 0.12));
    context.transform(1, 0, 0.06 + list * 0.1, 0.93 - list * 0.13, 0, 0);
}

export function drawFishingBoat(context, length, paint = null, wear = 0) {
    if (wear < SCRATCH_WEAR) return drawBoatArt(context, length, paint);
    context.save();
    applyHullList(context, length, wear);
    drawBoatArt(context, length, paint);
    drawHullDamage(context, length, wear);
    context.restore();
}

// Üstten görünüşün görseldeki yeri; görsel yüklenmediyse null. unit: bir görsel pikselinin tekne ölçüsündeki karşılığı.
export function boatFrame(length) {
    const offshore = length >= 13, image = mapBoatTextures.get(offshore ? offshoreBoatArt : mapBoatArt);
    if (!image || !BOAT_HULL_LENGTH[length]) return null;
    return {
        image, x: (length - (offshore ? 13 : 8)) * MAP_BOAT_FRAME_WIDTH,
        width: MAP_BOAT_FRAME_WIDTH, height: MAP_BOAT_FRAME_HEIGHT, unit: 2 * BOAT_HULL_LENGTH[length] / MAP_BOAT_SPRITE_LENGTH
    };
}

export function drawBoatArt(context, length, paint) {
    const offshore = length >= 13;
    const art = offshore ? offshoreBoatArt : mapBoatArt;
    if (art.naturalWidth && BOAT_HULL_LENGTH[length]) {
        // The atlas is viewed straight down, with every bow pointing along +x.
        const scale = 2 * BOAT_HULL_LENGTH[length] / MAP_BOAT_SPRITE_LENGTH;
        const width = MAP_BOAT_FRAME_WIDTH * scale;
        const height = MAP_BOAT_FRAME_HEIGHT * scale;
        context.imageSmoothingQuality = 'high';
        const texture = mapBoatTextures.get(art);
        const frameX = (length - (offshore ? 13 : 8)) * MAP_BOAT_FRAME_WIDTH;
        const painted = texture && paint && Object.hasOwn(BOAT_PAINTS, paint)
            ? getPaintedBoat(texture, frameX, length, paint) : null;
        context.drawImage(painted || texture || art, painted ? 0 : frameX, 0, MAP_BOAT_FRAME_WIDTH, MAP_BOAT_FRAME_HEIGHT,
            -width / 2, -height / 2, width, height);
        return;
    }
    drawFallbackBoat(context, length);
}

function drawFallbackBoat(context, length) {
    const hullLength = BOAT_HULL_LENGTH[length] || 22;
    const boatTier = Math.max(0, Math.min(4, length - 8));
    const hullHalfWidth = BOAT_HULL_HALF_WIDTH[length] || 10;
    const sternX = -hullLength;
    context.fillStyle = 'rgba(0, 0, 0, 0.25)';
    context.beginPath();
    context.ellipse(-hullLength * 0.42, 4, hullLength * 1.08, hullHalfWidth * 1.2, 0, 0, Math.PI * 2);
    context.fill();

    // Referanstaki gibi üstten görünen, açık renkli ve kalın bordalı balıkçı teknesi.
    context.fillStyle = '#26384a';
    context.strokeStyle = '#172b3b';
    context.lineWidth = 2.2;
    context.beginPath();
    context.moveTo(hullLength, 0);
    context.quadraticCurveTo(hullLength * 0.78, hullHalfWidth * 0.95, sternX + 5, hullHalfWidth * 0.78);
    context.quadraticCurveTo(sternX - 2, hullHalfWidth * 0.58, sternX, 0);
    context.quadraticCurveTo(sternX - 2, -hullHalfWidth * 0.58, sternX + 5, -hullHalfWidth * 0.78);
    context.quadraticCurveTo(hullLength * 0.78, -hullHalfWidth * 0.95, hullLength, 0);
    context.closePath();
    context.fill();
    context.stroke();

    // Canlı borda çizgisi ve açık renkli iç güverte.
    context.strokeStyle = boatTier >= 3 ? '#ef5962' : '#39a9b5';
    context.lineWidth = 1.8;
    context.beginPath();
    context.moveTo(hullLength * 0.88, 0);
    context.quadraticCurveTo(hullLength * 0.72, hullHalfWidth * 0.7, sternX + 7, hullHalfWidth * 0.56);
    context.quadraticCurveTo(sternX + 3, 0, sternX + 7, -hullHalfWidth * 0.56);
    context.quadraticCurveTo(hullLength * 0.72, -hullHalfWidth * 0.7, hullLength * 0.88, 0);
    context.stroke();

    const deckInset = boatTier === 0 ? 4 : 5;
    context.fillStyle = '#d9d2bd';
    context.beginPath();
    context.moveTo(hullLength - deckInset, 0);
    context.quadraticCurveTo(hullLength * 0.72, hullHalfWidth * 0.55, sternX + deckInset, hullHalfWidth * 0.43);
    context.lineTo(sternX + deckInset, -hullHalfWidth * 0.43);
    context.quadraticCurveTo(hullLength * 0.72, -hullHalfWidth * 0.55, hullLength - deckInset, 0);
    context.closePath();
    context.fill();

    // 8 m: avcı teknesi. 9 m: ağ sepetleri. 10 m: yükseltilmiş kabin.
    // 11 m: vinçli geniş güverte. 12 m: büyük profesyonel tekne donanımı.
    if (boatTier === 0) {
        context.fillStyle = '#ef5350';
        context.fillRect(-hullLength * 0.25, -hullHalfWidth * 0.42, hullLength * 0.18, hullHalfWidth * 0.84);
        context.fillStyle = '#f8fafc';
        context.fillRect(-hullLength * 0.31, -hullHalfWidth * 0.22, hullLength * 0.07, hullHalfWidth * 0.44);
    } else if (boatTier === 1) {
        for (const side of [-1, 1]) {
            context.fillStyle = side < 0 ? '#527b69' : '#d78043';
            context.beginPath();
            context.ellipse(-hullLength * 0.53, side * hullHalfWidth * 0.25, 3, 2, 0, 0, Math.PI * 2);
            context.fill();
            context.strokeStyle = '#49545a';
            context.lineWidth = 0.8;
            context.stroke();
        }
        context.fillStyle = '#e85b58';
        context.fillRect(-hullLength * 0.22, -hullHalfWidth * 0.47, hullLength * 0.2, hullHalfWidth * 0.94);
        context.fillStyle = '#8bd0de';
        context.fillRect(-hullLength * 0.15, -hullHalfWidth * 0.34, hullLength * 0.1, hullHalfWidth * 0.68);
    } else {
        // Kabin: beyaz çerçeve, cam ve kırmızı çatı.
        const cabinX = boatTier === 2 ? -hullLength * 0.28 : -hullLength * 0.12;
        const cabinW = boatTier === 2 ? hullLength * 0.32 : hullLength * 0.27;
        context.fillStyle = '#f8fafc';
        context.fillRect(cabinX, -hullHalfWidth * 0.49, cabinW, hullHalfWidth * 0.98);
        context.strokeStyle = '#34495a';
        context.lineWidth = 1;
        context.strokeRect(cabinX, -hullHalfWidth * 0.49, cabinW, hullHalfWidth * 0.98);
        context.fillStyle = '#c94f55';
        context.fillRect(cabinX + cabinW * 0.2, -hullHalfWidth * 0.39, cabinW * 0.58, hullHalfWidth * 0.78);
        context.fillStyle = '#a9dce5';
        context.fillRect(cabinX + cabinW * 0.05, -hullHalfWidth * 0.28, cabinW * 0.18, hullHalfWidth * 0.56);
        context.fillStyle = '#f8fafc';
        context.beginPath();
        context.arc(cabinX + cabinW * 0.54, 0, Math.max(1.2, hullHalfWidth * 0.12), 0, Math.PI * 2);
        context.fill();

        // Balık kasaları ve çalışma alanı, her seviyede büyüyen kıç güverteye yerleşir.
        context.fillStyle = '#bd7042';
        context.fillRect(sternX + deckInset + 2, -hullHalfWidth * 0.32, hullLength * 0.16, hullHalfWidth * 0.25);
        context.fillStyle = '#57836e';
        context.fillRect(sternX + deckInset + 2, hullHalfWidth * 0.08, hullLength * 0.16, hullHalfWidth * 0.22);
        if (boatTier >= 3) {
            // Vinç kolu.
            context.strokeStyle = '#e9b84c';
            context.lineWidth = 2;
            context.beginPath();
            context.moveTo(-hullLength * 0.55, -hullHalfWidth * 0.4);
            context.lineTo(-hullLength * 0.78, -hullHalfWidth * 1.38);
            context.lineTo(-hullLength * 0.16, -hullHalfWidth * 0.38);
            context.stroke();
            context.fillStyle = '#e9b84c';
            context.beginPath();
            context.arc(-hullLength * 0.55, -hullHalfWidth * 0.4, 2, 0, Math.PI * 2);
            context.fill();
        }
        if (boatTier === 4) {
            // Son seviyede geniş sancak/iskele donanımı, iki ağ makarası ve radar.
            context.fillStyle = '#647887';
            context.fillRect(-hullLength * 0.78, -hullHalfWidth * 0.78, hullLength * 0.12, hullHalfWidth * 0.28);
            context.fillRect(-hullLength * 0.78, hullHalfWidth * 0.5, hullLength * 0.12, hullHalfWidth * 0.28);
            context.strokeStyle = '#d5e0e5';
            context.lineWidth = 1;
            for (const side of [-1, 1]) {
                context.beginPath();
                context.ellipse(-hullLength * 0.42, side * hullHalfWidth * 0.64, 2.1, 3.4, 0, 0, Math.PI * 2);
                context.stroke();
            }
            context.strokeStyle = '#e9b84c';
            context.lineWidth = 1.6;
            context.beginPath();
            context.moveTo(hullLength * 0.48, -hullHalfWidth * 0.25);
            context.lineTo(hullLength * 0.78, -hullHalfWidth * 1.2);
            context.stroke();
            context.fillStyle = '#60d4c5';
            context.fillRect(-hullLength * 0.08, -hullHalfWidth * 0.84, hullLength * 0.16, 2);
            context.fillRect(-hullLength * 0.08, hullHalfWidth * 0.72, hullLength * 0.16, 2);
        }
    }
}

export function drawBoatPreview(preview, name, length) {
    const context = preview.getContext('2d');
    context.clearRect(0, 0, preview.width, preview.height);
    preview.dataset.boatLength = length;
    const sprite = boatPreviews[length];
    if (sprite?.image.naturalWidth) {
        const [x, y, width, height] = sprite.bounds;
        const fill = Math.min(1, 0.72 + (length - 8) * 0.06);
        const scale = fill * Math.min(preview.width / width, preview.height / height);
        context.imageSmoothingQuality = 'high';
        context.drawImage(sprite.image, x, y, width, height,
            (preview.width - width * scale) / 2, (preview.height - height * scale) / 2,
            width * scale, height * scale);
    } else {
        context.save();
        context.translate(preview.width / 2, preview.height / 2);
        context.scale(2.4, 2.4);
        drawFallbackBoat(context, length);
        context.restore();
    }
    if (name) name.textContent = `Sv. ${length - 7} · ${boatModels[length].name} · ${length} m`;
}

// waterSpeed: teknenin suya göre hızı. Akıntı ve rüzgârla sürüklenen duran tekne iz bırakmaz.
export function updateBoatWake(id, x, y, heading, length, scale, dt, elapsed, maxStep, waterSpeed) {
    let wake = boatWakes.get(id);
    if (!wake) {
        wake = { x, y, samples: [], clock: WAKE_SAMPLE_INTERVAL, strength: 0, sequence: 0 };
        boatWakes.set(id, wake);
    }
    const distance = Math.hypot(x - wake.x, y - wake.y);
    wake.x = x;
    wake.y = y;
    for (const sample of wake.samples) sample.age += dt;
    while (wake.samples[0]?.age >= WAKE_LIFETIME) wake.samples.shift();
    // Bağlantı düzeltmeleri ve konum sıçramaları yeni bir iz üretmez.
    const speed = elapsed > 0 && distance <= maxStep ? Math.min(waterSpeed, distance / elapsed) : 0;
    const strength = Math.max(0, Math.min(1, (speed - WAKE_MIN_SPEED) / (STARTER_BOAT_MAX_SPEED - WAKE_MIN_SPEED)));
    wake.strength += (strength - wake.strength) * (1 - Math.exp(-dt * 12));
    wake.clock += dt;
    if (strength === 0 || wake.clock < WAKE_SAMPLE_INTERVAL) return;
    wake.clock %= WAKE_SAMPLE_INTERVAL;
    const forwardX = Math.cos(heading), forwardY = Math.sin(heading);
    const hull = (BOAT_HULL_LENGTH[length] || 22) * scale;
    wake.samples.push({
        bowX: x + forwardX * hull * 0.77, bowY: y + forwardY * hull * 0.77,
        sternX: x - forwardX * hull, sternY: y - forwardY * hull,
        forwardX, forwardY, heading, beam: (BOAT_HULL_HALF_WIDTH[length] || 10) * scale,
        strength: Math.min(strength, wake.strength), age: 0, index: wake.sequence++
    });
}

// Gözenekli köpük dokularını bir kez üret, iz boyunca farklı ölçeklerde kullan.
const wakeFoamTiles = [];
function makeWakeFoamTile(seed) {
    const tile = document.createElement('canvas');
    const width = tile.width = 120;
    const height = tile.height = 64;
    const paint = tile.getContext('2d');
    const pixels = paint.createImageData(width, height);
    const cell = 11;
    const cols = Math.ceil(width / cell) + 2;
    const rows = Math.ceil(height / cell) + 2;
    const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
    const bubbles = Array.from({ length: cols * rows }, (_, i) => ({
        x: (i % cols - 1 + random()) * cell,
        y: (Math.floor(i / cols) - 1 + random()) * cell
    }));
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const row = Math.floor(y / cell) + 1;
            const col = Math.floor(x / cell) + 1;
            let nearest = Infinity, second = Infinity;
            for (let dy = -1; dy <= 1; dy++) {
                for (let dx = -1; dx <= 1; dx++) {
                    const bubble = bubbles[(row + dy) * cols + col + dx];
                    const distance = Math.hypot(x - bubble.x, y - bubble.y);
                    if (distance < nearest) {
                        second = nearest;
                        nearest = distance;
                    } else if (distance < second) {
                        second = distance;
                    }
                }
            }
            const u = (x + 0.5) / width * 2 - 1;
            const v = (y + 0.5) / height * 2 - 1;
            const envelope = smooth01(1 - Math.hypot(u, v + 0.12 * Math.sin(x / 9)));
            const lace = Math.max(0, 1 - (second - nearest) / 2.4);
            const grain = random();
            const p = 4 * (y * width + x);
            pixels.data[p] = 223 + grain * 32;
            pixels.data[p + 1] = 244 + grain * 11;
            pixels.data[p + 2] = 255;
            pixels.data[p + 3] = envelope * (26 + 220 * lace + 38 * grain);
        }
    }
    paint.putImageData(pixels, 0, 0);
    return tile;
}

function stampWakeFoam(tile, x, y, angle, length, width, opacity) {
    if (opacity < 0.015) return;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.globalAlpha = opacity;
    ctx.drawImage(tile, -length / 2, -width / 2, length, width);
    ctx.restore();
}

export function drawBoatWakes(left, top, right, bottom) {
    if (camera.zoom < 0.13 || boatWakes.size === 0) return;
    if (wakeFoamTiles.length === 0) {
        for (const seed of [1453, 6679, 7541, 3313, 9419, 1061]) {
            wakeFoamTiles.push(makeWakeFoamTile(seed));
        }
    }
    for (const { x, y, samples } of boatWakes.values()) {
        if (x < left - 1100 || x > right + 1100 || y < top - 1100 || y > bottom + 1100) continue;
        for (const sample of samples) {
            const { sternX, sternY, bowX, bowY, heading, forwardX, forwardY, beam, strength, age, index } = sample;
            if (index % 2 !== 0 && age > 0.2) continue;
            const progress = age / WAKE_LIFETIME;
            const fade = (1 - progress) ** 1.65;
            const phase = index * 2.39996;
            const tile = wakeFoamTiles[(index + Math.floor(index / 6)) % wakeFoamTiles.length];

            // Pervane suyu kıçta yoğun, geride daha geniş ve seyrek.
            const churn = Math.max(0, 1 - age / (1.0 + 0.85 * strength));
            const spread = Math.sin(phase + age * 2) * (beam * 0.31 + age * 15);
            stampWakeFoam(tile, sternX - forwardX * age * 13 - forwardY * spread,
                sternY - forwardY * age * 13 + forwardX * spread, heading + Math.sin(phase) * 0.15,
                beam * (1.8 + progress * 4) + 9, beam * (1.3 + progress * 2.5) + 6,
                Math.sqrt(strength) * churn ** 1.28 * 0.93);

            // İki dalga sırtı, teknenin geçtiği hat boyunca düzensiz biçimde açılır.
            for (const side of [-1, 1]) {
                const wobble = Math.sin(phase * 0.61 + side + age * 2.5);
                const lateral = side * (beam * 0.9 + age * (21 + strength * 29) + wobble * (2 + age * 5));
                const drift = age * (13 + strength * 22);
                const ridgeX = bowX - forwardX * drift - forwardY * lateral;
                const ridgeY = bowY - forwardY * drift + forwardX * lateral;
                const crest = 0.78 + wobble * 0.22;
                stampWakeFoam(tile, ridgeX, ridgeY, heading - side * (0.28 + wobble * 0.16),
                    beam * (1.55 + progress * 2.55) + 12, beam * (0.36 + progress * 0.8) + 4,
                    Math.sqrt(strength) * fade * crest * 0.86);
                if (index % 4 !== 0) continue;
                const ripple = side * (6 + progress * 23);
                stampWakeFoam(wakeFoamTiles[(index + 3) % wakeFoamTiles.length],
                    ridgeX - forwardY * ripple, ridgeY + forwardX * ripple,
                    heading - side * 0.44, beam * (1.25 + progress * 1.7) + 10,
                    5 + progress * 8, strength * fade * crest * 0.42);
            }
        }
    }
}
