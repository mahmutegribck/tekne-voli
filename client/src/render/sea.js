import { boat, camera } from '../core/entities.js';
import { gameState } from '../core/state.js';
import { smooth01 } from '../game/geo.js';
import { ctx } from '../ui/dom.js';

const mix = (from, to, t) => from.map((value, i) => Math.round(value + (to[i] - value) * t)).join(', ');

// Sis görselleri yalnızca renk değişince, yani gün doğarken ve batarken yenilenir.
const FOG_SPRITE = 512;
const FOG_CLEAR_RADIUS = 210, FOG_RADIUS = 780;
const fogVeil = document.createElement('canvas');
const fogCloud = document.createElement('canvas');
let fogColor = '';

function paintFogSprite(sprite, innerRadius, stops) {
    const center = FOG_SPRITE / 2;
    sprite.width = sprite.height = FOG_SPRITE;
    const paint = sprite.getContext('2d');
    const gradient = paint.createRadialGradient(center, center, innerRadius * center, center, center, center);
    for (const [offset, alpha] of stops) gradient.addColorStop(offset, `rgba(${fogColor}, ${alpha})`);
    paint.fillStyle = gradient;
    paint.fillRect(0, 0, FOG_SPRITE, FOG_SPRITE);
}

// Sis teknenin yakınını açık bırakır, uzağı örter. Uzak görünümde rota seçilsin diye hafifler.
export function drawFog(level, night, time) {
    if (level <= 0) return;
    const { viewW, viewH } = gameState;
    const { zoom } = camera;
    const color = mix([205, 216, 223], [38, 50, 68], night);
    if (color !== fogColor) {
        fogColor = color;
        paintFogSprite(fogVeil, FOG_CLEAR_RADIUS / FOG_RADIUS, [[0, 0.12], [0.55, 0.72], [1, 1]]);
        paintFogSprite(fogCloud, 0, [[0, 1], [1, 0]]);
    }
    const alpha = level * (0.3 + 0.62 * smooth01(zoom / 0.5));
    ctx.save();
    ctx.globalAlpha = alpha;
    // Açıklığın kenarları tam piksele oturur; yoksa çevresindeki düz sisle arasında çizgi görünür.
    const pixelRatio = ctx.getTransform().a;
    const snap = value => Math.round(value * pixelRatio) / pixelRatio;
    const x = (boat.x - camera.x) * zoom, y = (boat.y - camera.y) * zoom, radius = FOG_RADIUS * zoom;
    const left = snap(x - radius), top = snap(y - radius), right = snap(x + radius), bottom = snap(y + radius);
    ctx.drawImage(fogVeil, left, top, right - left, bottom - top);
    ctx.fillStyle = `rgb(${color})`;
    const innerTop = Math.min(viewH, Math.max(0, top)), innerBottom = Math.max(innerTop, Math.min(viewH, bottom));
    ctx.fillRect(0, 0, viewW, innerTop);
    ctx.fillRect(0, innerBottom, viewW, viewH - innerBottom);
    if (left > 0) ctx.fillRect(0, innerTop, Math.min(viewW, left), innerBottom - innerTop);
    if (right < viewW) ctx.fillRect(Math.max(0, right), innerTop, viewW - Math.max(0, right), innerBottom - innerTop);
    // Ağır ağır kayan sis kümeleri.
    const size = Math.max(viewW, viewH) * 0.5;
    ctx.globalAlpha = alpha * 0.2;
    for (let i = 0; i < 5; i++) {
        const cx = (i * 0.37 * viewW + time * (9 + i * 3)) % (viewW + size * 2) - size;
        const cy = viewH * (0.12 + i * 0.2) + Math.sin(time * 0.13 + i * 2) * 40;
        ctx.drawImage(fogCloud, cx - size, cy - size, size * 2, size * 2);
    }
    ctx.restore();
}

// Şimşeğin çatallı yolu; aynı şimşek her karede aynı yolu izler.
let bolt = { id: null };
function traceBolt(id) {
    const { viewW, viewH } = gameState;
    let step = 0;
    const random = () => {
        const value = Math.sin(id % 9973 * 12.9898 + ++step * 78.233) * 43758.5453;
        return value - Math.floor(value);
    };
    const trunk = new Path2D(), branches = new Path2D();
    const walk = (path, x, y, lean, length, pieces, forks) => {
        path.moveTo(x, y);
        for (let i = 0; i < pieces; i++) {
            x += (lean + (random() - 0.5) * 1.5) * length / pieces;
            y += length / pieces * (0.7 + random() * 0.6);
            path.lineTo(x, y);
            if (forks && i > 1 && random() < 0.3) walk(branches, x, y, random() < 0.5 ? -0.8 : 0.8, length * (0.15 + random() * 0.2), 6, false);
        }
        return [x, y];
    };
    // Ekranın ortasındaki teknenin üstüne düşmez.
    const side = random() < 0.5 ? -1 : 1, startX = viewW * (0.5 + side * (0.2 + random() * 0.22));
    const [x, y] = walk(trunk, startX, -10, side * 0.15, viewH * (0.4 + random() * 0.3), 16, true);
    return { id, trunk, branches, x, y };
}
function drawBolt(id, strength) {
    if (strength < 0.02) return;
    if (bolt.id !== id) bolt = traceBolt(id);
    ctx.save();
    ctx.globalAlpha = Math.min(1, strength);
    ctx.lineCap = ctx.lineJoin = 'round';
    // Denize düştüğü yerin aydınlığı
    const radius = Math.min(gameState.viewW, gameState.viewH) * 0.3;
    const glow = ctx.createRadialGradient(bolt.x, bolt.y, 0, bolt.x, bolt.y, radius);
    glow.addColorStop(0, 'rgba(214, 228, 255, 0.6)');
    glow.addColorStop(1, 'rgba(170, 196, 255, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(bolt.x - radius, bolt.y - radius, radius * 2, radius * 2);
    for (const [color, width] of [['rgba(150, 180, 255, 0.16)', 14], ['rgba(190, 210, 255, 0.35)', 6], ['#f6f9ff', 2]]) {
        ctx.strokeStyle = color;
        ctx.lineWidth = width;
        ctx.stroke(bolt.trunk);
        ctx.lineWidth = width / 2;
        ctx.stroke(bolt.branches);
    }
    ctx.restore();
}

// Yumuşak iki parlama ve şimşeğin kendisi; hareketi azaltmak isteyen oyuncuya gösterilmez.
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
function drawLightning(level, lightning) {
    if (!lightning || lightning.age > 900 || reducedMotion.matches) return;
    const { age } = lightning;
    const glow = Math.max(Math.exp(-age / 90) * 0.7, age < 380 ? 0 : Math.exp(-(age - 380) / 160));
    ctx.fillStyle = `rgba(222, 234, 255, ${0.3 * level * glow})`;
    ctx.fillRect(0, 0, gameState.viewW, gameState.viewH);
    drawBolt(lightning.id, level * glow * 1.3);
}

const wrap = (value, size) => (value % size + size) % size;

function drawStorm(level, angle, time) {
    if (level <= 0) return;
    const { viewW, viewH } = gameState;
    ctx.save();
    ctx.fillStyle = `rgba(16, 28, 44, ${0.3 * level})`;
    ctx.fillRect(0, 0, viewW, viewH);
    // Yağmur rüzgârın estiği yöne savrulur.
    const windX = Math.cos(angle) * 520, fall = 620 + Math.sin(angle) * 240;
    const count = Math.ceil(Math.min(280, viewW * viewH / 3600) * level);
    ctx.strokeStyle = 'rgba(210, 230, 246, 0.55)';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    for (let i = 0; i < count; i++) {
        const speed = 0.8 + i % 7 * 0.07;
        // Altın oran benzeri katsayılar damlaları düzenli bir desen oluşturmadan dağıtır.
        const x = wrap(i * 0.7548777 % 1 * viewW + time * windX * speed, viewW + 60) - 30;
        const y = wrap(i * 0.5698403 % 1 * viewH + time * fall * speed, viewH + 60) - 30;
        ctx.moveTo(x, y);
        ctx.lineTo(x - windX * 0.032, y - fall * 0.032);
    }
    ctx.stroke();
    // Rüzgârın yönünü gösteren uzun, soluk esintiler.
    ctx.strokeStyle = `rgba(235, 246, 255, ${0.2 * level})`;
    ctx.lineWidth = 2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    const cos = Math.cos(angle), sin = Math.sin(angle);
    for (let i = 0; i < 9; i++) {
        const x = wrap(i * 0.618 % 1 * viewW + time * cos * 330, viewW + 300) - 150;
        const y = wrap(i * 0.377 % 1 * viewH + time * sin * 330, viewH + 300) - 150;
        const bend = Math.sin(time * 1.4 + i) * 14;
        ctx.moveTo(x, y);
        ctx.quadraticCurveTo(x - cos * 60 - sin * bend, y - sin * 60 + cos * bend, x - cos * 120, y - sin * 120);
    }
    ctx.stroke();
    ctx.restore();
}

// Yağış ekran koordinatlarında çizilir; yakınlaştırmadan etkilenmez. levels: { rain, snow, storm }, 0 ile 1 arasında.
export function drawWeatherEffects(levels, time, windAngle, lightning) {
    drawStorm(levels.storm, windAngle, time);
    drawLightning(levels.storm, lightning);
    const rain = levels.rain > 0, level = rain ? levels.rain : levels.snow;
    if (level <= 0) return;
    ctx.save();
    // Yağış önce seyrek ve soluk başlar, sonra sıklaşır.
    ctx.globalAlpha = smooth01(level);
    ctx.fillStyle = rain ? 'rgba(28, 50, 68, 0.12)' : 'rgba(210, 229, 240, 0.09)';
    ctx.fillRect(0, 0, gameState.viewW, gameState.viewH);
    const count = Math.ceil(Math.min(rain ? 200 : 130, gameState.viewW * gameState.viewH / (rain ? 5500 : 8500)) * level);
    // Damla ve kar taneleri de rüzgârın estiği yöne savrulur.
    const slantX = Math.cos(windAngle) * (rain ? 150 : 26);
    ctx.beginPath();
    for (let i = 0; i < count; i++) {
        const seedX = i * 0.7548777 % 1;
        const seedY = i * 0.5698403 % 1;
        const speed = rain ? 420 + (i % 5) * 35 : 35 + (i % 5) * 9;
        const y = (seedY * (gameState.viewH + 30) + time * speed) % (gameState.viewH + 30) - 15;
        const x = wrap(seedX * (gameState.viewW + 40) + time * slantX + (rain ? 0 : Math.sin(time * 1.5 + i) * 12), gameState.viewW + 40) - 20;
        if (rain) {
            ctx.moveTo(x, y);
            ctx.lineTo(x + slantX / speed * 15, y + 15);
        } else {
            ctx.moveTo(x + 1.5 + i % 2, y);
            ctx.arc(x, y, 1.5 + i % 2, 0, Math.PI * 2);
        }
    }
    if (rain) {
        ctx.strokeStyle = 'rgba(204, 231, 250, 0.7)';
        ctx.lineWidth = 1.2;
        ctx.stroke();
    } else {
        ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
        ctx.fill();
    }
    ctx.restore();
}

// Dikişsiz dalga yüzeyinin eğiminden gölge ve parlak tepeleri bir kez üret.
function buildSeaPatterns() {
    const size = 512;
    let seed = 207;
    // Kenarları birleşen gürültü. Katman: [sütun, satır, ağırlık].
    function noiseField(layers) {
        const height = new Float32Array(size * size);
        for (const [cols, rows, weight] of layers) {
            const grid = Float32Array.from({ length: cols * rows }, () => {
                seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
                return seed / 4294967296;
            });
            for (let y = 0; y < size; y++) {
                const v = y * rows / size;
                const a = Math.floor(v) * cols;
                const b = (a + cols) % grid.length;
                const t = smooth01(v % 1);
                for (let x = 0; x < size; x++) {
                    const u = x * cols / size;
                    const i = Math.floor(u), j = (i + 1) % cols;
                    const s = smooth01(u % 1);
                    const top = grid[a + i] * (1 - s) + grid[a + j] * s;
                    const bottom = grid[b + i] * (1 - s) + grid[b + j] * s;
                    height[y * size + x] += weight * (top + (bottom - top) * t);
                }
            }
        }
        return height;
    }
    const height = noiseField([[8, 16, 5], [16, 48, 3], [32, 96, 2], [64, 192, 1], [160, 256, 0.55]]);
    function pattern(glitter) {
        const tile = document.createElement('canvas');
        tile.width = tile.height = size;
        const paint = tile.getContext('2d');
        const pixels = paint.createImageData(size, size);
        const data = pixels.data;
        for (let i = 0; i < height.length; i++) {
            const slope = height[i] - height[(i + size) % height.length];
            const p = i * 4;
            data[p] = glitter ? 255 : slope > 0 ? 189 : 0;
            data[p + 1] = glitter ? 206 : slope > 0 ? 235 : 23;
            data[p + 2] = glitter ? 132 : slope > 0 ? 248 : 40;
            data[p + 3] = glitter ? (slope - 0.33) * 550
                : Math.abs(slope) * (slope > 0 ? 46 : 126) + Math.max(0, slope - 0.62) * 400;
        }
        paint.putImageData(pixels, 0, 0);
        return ctx.createPattern(tile, 'repeat');
    }
    // Fırtınanın iri dalgaları: geniş, yumuşak gölge ve ışık kuşakları.
    function rollers() {
        const swell = noiseField([[5, 9, 0.7], [10, 20, 0.3]]);
        const tile = document.createElement('canvas');
        tile.width = tile.height = size;
        const paint = tile.getContext('2d');
        const pixels = paint.createImageData(size, size);
        for (let i = 0; i < swell.length; i++) {
            const slope = (swell[i] - swell[(i + size * 4) % swell.length]) * 11;
            pixels.data.set(slope > 0 ? [150, 214, 236, Math.min(48, slope * 44)] : [0, 14, 30, Math.min(96, -slope * 92)], i * 4);
        }
        paint.putImageData(pixels, 0, 0);
        return ctx.createPattern(tile, 'repeat');
    }
    return { waves: pattern(false), glitter: pattern(true), rollers: rollers() };
}
const seaPatterns = buildSeaPatterns();
const reflection = document.createElement('canvas');

// Dalga katmanları önce küçük bir tuvalde birleşir, sahneye tek seferde basılır.
// Dalga dokusu yakın görünümde zaten büyütüldüğünden ayrıntı kaybı seçilmez.
const waveLayer = document.createElement('canvas');
const waveCtx = waveLayer.getContext('2d');
const WAVE_DETAIL = 0.76;
// Kazanç küçükse ara tuval kullanılmaz: uzak görünüm ve 1x ekranlar.
const MAX_WAVE_LAYER_RATIO = 0.75;

// Dokuda dalga aşağı yürür; bu açıyla rüzgârın yönüne çevrilir.
const wavesAlong = (angle, distance, scaleX, scaleY) => new DOMMatrix()
    .translate(Math.cos(angle) * distance, Math.sin(angle) * distance).rotate(angle * 180 / Math.PI - 90).scale(scaleX, scaleY);

// Bir yönden gelen denizin katmanları. Çırpıntı ölü dalgadan biraz sapar, yoksa desen fazla düzenli görünür.
function seaLayers({ angle, weight }, { time, gust }) {
    const drift = time * 3 + gust * 9;
    return {
        weight,
        swell: wavesAlong(angle, drift * 1.2, 1.8, 1.45),
        ripple: wavesAlong(angle + 0.21, drift, 1.04, 0.85),
        roller: wavesAlong(angle - 0.12, time * 6 + gust * 24, 2.6, 2.2)
    };
}

function fillWaves(target, left, top, width, height, seas, alpha, foam) {
    const fill = (pattern, transform, strength) => {
        target.fillStyle = pattern;
        target.globalAlpha = Math.min(1, strength);
        pattern.setTransform(transform);
        target.fillRect(left, top, width, height);
    };
    for (const { weight, swell, ripple, roller } of seas) {
        fill(seaPatterns.waves, swell, alpha * weight);
        fill(seaPatterns.waves, ripple, alpha * weight * 0.76);
        // Sert havada iri dalgalar eklenir.
        if (foam > 0.01) fill(seaPatterns.rollers, roller, alpha * weight * foam);
    }
}

function drawWaves(left, top, width, height, seas, alpha, foam) {
    const { zoom } = camera;
    const sceneRatio = ctx.getTransform().a / zoom;
    const layerRatio = Math.max(sceneRatio / 2, WAVE_DETAIL / zoom);
    if (layerRatio > sceneRatio * MAX_WAVE_LAYER_RATIO) {
        fillWaves(ctx, left, top, width, height, seas, alpha, foam);
        return;
    }
    // Tuval en büyük boyutta kalır; yakınlaştırırken her karede yeniden ayrılmaz.
    const maxWidth = Math.ceil(gameState.viewW * sceneRatio * MAX_WAVE_LAYER_RATIO);
    const maxHeight = Math.ceil(gameState.viewH * sceneRatio * MAX_WAVE_LAYER_RATIO);
    if (waveLayer.width !== maxWidth || waveLayer.height !== maxHeight) {
        waveLayer.width = maxWidth;
        waveLayer.height = maxHeight;
    }
    const w = Math.min(maxWidth, Math.ceil(gameState.viewW * layerRatio));
    const h = Math.min(maxHeight, Math.ceil(gameState.viewH * layerRatio));
    const scale = zoom * layerRatio;
    waveCtx.setTransform(1, 0, 0, 1, 0, 0);
    waveCtx.clearRect(0, 0, w, h);
    waveCtx.setTransform(scale, 0, 0, scale, -camera.x * scale, -camera.y * scale);
    fillWaves(waveCtx, left, top, width, height, seas, alpha, foam);
    ctx.globalAlpha = 1;
    ctx.drawImage(waveLayer, 0, 0, w, h, camera.x, camera.y, w / scale, h / scale);
}

const REFLECTION_WIDTH = 0.52;
// Güneşin veya ayın sudaki ışık yolu.
// Yansımanın konumu kameraya, dalga tepeleri dünya koordinatlarına bağlı.
function drawReflection(x, color, blend, strength, seas) {
    if (strength <= 0.01) return;
    const w = Math.ceil(gameState.viewW * REFLECTION_WIDTH), h = Math.ceil(gameState.viewH);
    if (reflection.width !== w || reflection.height !== h) {
        reflection.width = w;
        reflection.height = h;
    }
    const light = reflection.getContext('2d');
    light.clearRect(0, 0, w, h);
    const mask = light.createLinearGradient(0, 0, w, h * 0.12);
    mask.addColorStop(0, 'transparent');
    mask.addColorStop(0.58, color);
    mask.addColorStop(1, 'transparent');
    light.save();
    light.fillStyle = seaPatterns.glitter;
    const transform = new DOMMatrix().scale(camera.zoom).translate(-x, -camera.y);
    for (const { weight, swell, ripple } of seas) {
        light.globalAlpha = weight;
        seaPatterns.glitter.setTransform(transform.multiply(swell));
        light.fillRect(0, 0, w, h);
        light.globalAlpha = weight * 0.55;
        seaPatterns.glitter.setTransform(transform.multiply(ripple));
        light.fillRect(0, 0, w, h);
    }
    light.globalAlpha = 1;
    // Desen gün batımı rengindedir; 'source-in' onu verilen renge boyar.
    light.globalCompositeOperation = blend;
    light.fillStyle = mask;
    light.fillRect(0, 0, w, h);
    light.restore();
    ctx.globalAlpha = strength;
    ctx.drawImage(reflection, x, camera.y, w / camera.zoom, h / camera.zoom);
}

// sea: { time, gust, wind, foam, directions }; rüzgârın alanları game/calendar.js içindeki seaWind'den gelir.
export function drawSeaSurface(left, top, right, bottom, sea, sunset, moonlight) {
    const width = right - left, height = bottom - top;
    const detail = smooth01(camera.zoom / 0.35);
    ctx.save();
    ctx.fillStyle = '#10182e';
    ctx.globalAlpha = sunset * 0.52;
    ctx.fillRect(left, top, width, height);
    if (detail > 0.03) {
        const seas = sea.directions.map(direction => seaLayers(direction, sea));
        drawWaves(left, top, width, height, seas, detail * (0.45 + sea.wind * 0.55), sea.foam);
        // Güneş solda, ay sağda parlar; gölgeler de sağa düşer (daylight.js).
        const moonX = camera.x + gameState.viewW * (1 - REFLECTION_WIDTH) / camera.zoom;
        drawReflection(camera.x, '#ffb24e', 'destination-in', sunset * detail, seas);
        drawReflection(moonX, '#e3eeff', 'source-in', moonlight * detail, seas);
    }
    ctx.restore();
}
