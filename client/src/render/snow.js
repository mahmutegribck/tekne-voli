// Karadaki kar örtüsü. Önce öbek öbek tutar, sonra her yeri kaplar; dalganın ıslattığı kıyı şeridi açık kalır.
import { camera } from '../core/entities.js';
import { gameState } from '../core/state.js';
import { vectorLandPath } from '../game/coastline.js';
import { smooth01 } from '../game/geo.js';
import { ctx } from '../ui/dom.js';

// Döşenince eki görünmeyen kar dokusu. patchy: arasından toprak görünen öbekler.
const TILE = 512, TILE_UNITS = 1400;
function createSnowPattern(patchy) {
    const tile = document.createElement('canvas');
    tile.width = tile.height = TILE;
    const paint = tile.getContext('2d');
    let seed = patchy ? 71 : 1301;
    const random = () => {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        return seed / 4294967296;
    };
    if (!patchy) {
        paint.fillStyle = '#e9f0f6';
        paint.fillRect(0, 0, TILE, TILE);
    }
    for (let i = 0; i < (patchy ? 420 : 260); i++) {
        const x = random() * TILE, y = random() * TILE, radius = 6 + random() ** 2 * (patchy ? 34 : 60);
        const color = patchy || i % 2 ? '255, 255, 255' : '186, 205, 224', alpha = patchy ? 0.75 : 0.3;
        for (const dx of [-TILE, 0, TILE]) for (const dy of [-TILE, 0, TILE]) {
            const cx = x + dx, cy = y + dy;
            if (cx < -radius || cy < -radius || cx > TILE + radius || cy > TILE + radius) continue;
            const spot = paint.createRadialGradient(cx, cy, 0, cx, cy, radius);
            spot.addColorStop(0, `rgba(${color}, ${alpha})`);
            spot.addColorStop(1, `rgba(${color}, 0)`);
            paint.fillStyle = spot;
            paint.fillRect(cx - radius, cy - radius, radius * 2, radius * 2);
        }
    }
    const pattern = ctx.createPattern(tile, 'repeat');
    pattern.setTransform(new DOMMatrix().scale(TILE_UNITS / TILE));
    return pattern;
}
let patterns = null;

// Kar önce yarı çözünürlüklü ayrı bir tuvalde kıyıdan yumuşakça silinir, sonra sahneye basılır.
const layer = document.createElement('canvas');
const paint = layer.getContext('2d');
const LAYER_RATIO = 0.5;
// Kıyı çizgisinin iki yanından silinen şeritler: [genişlik, silme gücü].
const SHORE_BANDS = [[96, 0.3], [70, 0.45], [44, 0.75], [22, 1]];

// cover: 0 karsız, 1 tam örtü.
export function drawSnowCover(left, top, right, bottom, cover) {
    if (cover <= 0) return;
    patterns ??= { patchy: createSnowPattern(true), full: createSnowPattern(false) };
    const ratio = ctx.getTransform().a / camera.zoom * LAYER_RATIO, scale = camera.zoom * ratio;
    const width = Math.ceil(gameState.viewW * ratio), height = Math.ceil(gameState.viewH * ratio);
    if (layer.width !== width || layer.height !== height) {
        layer.width = width;
        layer.height = height;
    }
    paint.setTransform(1, 0, 0, 1, 0, 0);
    paint.clearRect(0, 0, width, height);
    paint.setTransform(scale, 0, 0, scale, -camera.x * scale, -camera.y * scale);
    paint.save();
    paint.clip(vectorLandPath);
    for (const [pattern, alpha] of [[patterns.patchy, smooth01(cover / 0.6)], [patterns.full, smooth01((cover - 0.25) / 0.75) * 0.8]]) {
        paint.fillStyle = pattern;
        paint.globalAlpha = alpha;
        paint.fillRect(left, top, right - left, bottom - top);
    }
    paint.restore();
    paint.save();
    paint.globalCompositeOperation = 'destination-out';
    paint.lineJoin = 'round';
    for (const [lineWidth, alpha] of SHORE_BANDS) {
        paint.lineWidth = lineWidth;
        paint.globalAlpha = alpha;
        paint.stroke(vectorLandPath);
    }
    paint.restore();
    ctx.drawImage(layer, camera.x, camera.y, width / scale, height / scale);
}
