// Kapalı deniz bölgeleri: denizin üstünde pus, sınırında şamandıralar, ortasında adı ve açılacağı seviye.
import { camera } from '../core/entities.js';
import { gameState, playerState } from '../core/state.js';
import { captainRules } from '../game/captain.js';
import { vectorLandEntries } from '../game/coastline.js';
import { isInsideLand } from '../game/geo.js';
import { ctx } from '../ui/dom.js';

const BUOY_GAP = 300;
const areas = captainRules.regions.filter(({ rects }) => rects);

// Pusun alanı ve şamandıralar yalnızca açık seviye değişince yeniden bulunur.
let hazePath = null, buoys = [], drawnLevel = null;

// Bitişik bölgeler tek yolda toplanır; ayrı doldurulursa aralarında çizgi görünür.
function createHazePath(closed) {
    const path = new Path2D();
    for (const { rects } of closed) for (const [x1, y1, x2, y2] of rects) path.rect(x1, y1, x2 - x1, y2 - y1);
    return path;
}

// Açık ve kapalı deniz arasındaki noktalar.
function findBuoys(level) {
    const isOpen = (x, y) => captainRules.isOpenAt(level, x, y);
    const result = new Map();
    const add = (x, y, dx, dy) => {
        // Kara ve harita dışı sınır sayılmaz.
        if (isInsideLand(x - dx, y - dy) || isInsideLand(x + dx, y + dy)) return;
        if (isOpen(x - dx, y - dy) !== isOpen(x + dx, y + dy)) result.set(`${x} ${y}`, [x, y]);
    };
    for (const { rects } of areas) {
        for (const [x1, y1, x2, y2] of rects) {
            for (let x = x1 + BUOY_GAP / 2; x < x2; x += BUOY_GAP) for (const y of [y1, y2]) add(x, y, 0, 1);
            for (let y = y1 + BUOY_GAP / 2; y < y2; y += BUOY_GAP) for (const x of [x1, x2]) add(x, y, 1, 0);
        }
    }
    return [...result.values()];
}

export function drawClosedRegions(left, top, right, bottom, time) {
    const level = playerState.openLevel, closed = areas.filter(area => area.level > level);
    if (gameState.mode !== 'PLAYING' || !closed.length) return;
    if (drawnLevel !== level) {
        drawnLevel = level;
        hazePath = createHazePath(closed);
        buoys = findBuoys(level);
    }
    const px = 1 / camera.zoom;
    ctx.save();
    // Karalar tek tek çıkarılır: burunlardaki kayalar birbirine bindiği için tek yolda kesişimleri puslu kalırdı.
    ctx.save();
    for (const { minX, minY, maxX, maxY, outsidePath } of vectorLandEntries) {
        if (minX <= right && maxX >= left && minY <= bottom && maxY >= top) ctx.clip(outsidePath, 'evenodd');
    }
    ctx.fillStyle = 'rgba(148, 170, 190, .5)';
    ctx.fill(hazePath);
    ctx.restore();
    const radius = Math.max(9, 2.5 * px);
    for (const [index, [x, y]] of buoys.entries()) {
        if (x < left || x > right || y < top || y > bottom) continue;
        const bob = Math.sin(time * 1.6 + index) * 2;
        ctx.fillStyle = index % 2 ? '#f97316' : '#fef3c7';
        ctx.strokeStyle = '#431407';
        ctx.lineWidth = radius * 0.25;
        ctx.beginPath();
        ctx.arc(x, y + bob, radius, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
    }
    ctx.restore();
}

// Adlar gece karanlığının üstünde çizilir, her saatte okunur.
export function drawRegionLabels(left, top, right, bottom) {
    if (gameState.mode !== 'PLAYING') return;
    const px = 1 / camera.zoom;
    ctx.save();
    ctx.textAlign = 'center';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 3 * px;
    for (const { name, level: opensAt, label: [x, y] } of areas) {
        if (opensAt <= playerState.openLevel) continue;
        if (x < left - 200 * px || x > right + 200 * px || y < top || y > bottom) continue;
        for (const [text, size, color, dy] of [[`🔒 ${name}`, 15, '#f8fafc', 0], [`${opensAt}. seviyede açılır`, 12, '#fde68a', 18]]) {
            ctx.font = `bold ${size * px}px Inter, sans-serif`;
            ctx.fillStyle = color;
            ctx.strokeText(text, x, y + dy * px);
            ctx.fillText(text, x, y + dy * px);
        }
    }
    ctx.restore();
}
