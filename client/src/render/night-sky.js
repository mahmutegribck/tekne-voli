// Gökyüzünün suya düşen izleri: güneşin ve dolunayın düşürdüğü bulut gölgeleri, açık gecelerde yıldız kayması. Yalnızca görüntüdür.
import { camera } from '../core/entities.js';
import { gameState } from '../core/state.js';
import { isInsideLand, smooth01 } from '../game/geo.js';
import { ctx } from '../ui/dom.js';

// Tam sayılardan 0 ile 1 arasında, her karede aynı kalan bir değer üretir.
function noise(a, b, salt = 0) {
    const value = Math.sin(a * 127.1 + b * 311.7 + salt * 74.7) * 43758.5453;
    return value - Math.floor(value);
}

const cloud = document.createElement('canvas');
cloud.width = 256;
cloud.height = 160;
{
    const paint = cloud.getContext('2d');
    for (const [x, y, radius] of [[80, 88, 62], [128, 70, 66], [176, 90, 60], [118, 104, 54], [150, 60, 48]]) {
        const gradient = paint.createRadialGradient(x, y, 0, x, y, radius);
        gradient.addColorStop(0, 'rgba(2, 9, 28, 0.6)');
        gradient.addColorStop(1, 'rgba(2, 9, 28, 0)');
        paint.fillStyle = gradient;
        paint.fillRect(0, 0, cloud.width, cloud.height);
    }
}
const CLOUD_CELL = 1500;

const DAY_SHADOW = 0.5;

// Bulutların aldığı yol. Rüzgârın yönü zamanla çarpılsaydı, yön değiştiği anda bütün gölgeler sıçrardı.
const drift = { x: 0, y: 0, time: 0 };
function advanceClouds(time, { level, directions }) {
    const step = Math.max(0, Math.min(0.1, time - drift.time)) * (18 + level * 24);
    drift.time = time;
    // Ağırlıkların kareleri toplamı 1'dir; rüzgâr dönerken bulut yavaşlayıp yeni yöne geçer.
    for (const { angle, weight } of directions) {
        drift.x += Math.cos(angle) * weight * weight * step;
        drift.y += Math.sin(angle) * weight * weight * step;
    }
}

// sunlight: açık gökte gündüz ışığı. moonlight: gecenin ve ay ışığının birlikte gücü; gölge ancak parlak ay altında seçilir.
// wind: calendar.js içindeki seaWind.
export function drawCloudShadows(left, top, right, bottom, time, wind, sunlight, moonlight) {
    advanceClouds(time, wind);
    const strength = Math.max(sunlight * DAY_SHADOW, smooth01((moonlight - 0.6) / 0.35)) * smooth01((camera.zoom - 0.12) / 0.2);
    if (strength <= 0) return;
    const { x: driftX, y: driftY } = drift;
    ctx.save();
    ctx.globalAlpha = strength;
    for (let row = Math.floor((top - driftY) / CLOUD_CELL) - 1; row * CLOUD_CELL + driftY < bottom + CLOUD_CELL; row++) {
        for (let column = Math.floor((left - driftX) / CLOUD_CELL) - 1; column * CLOUD_CELL + driftX < right + CLOUD_CELL; column++) {
            if (noise(column, row) < 0.45) continue;
            const width = 800 + noise(column, row, 1) * 800, height = width * 0.6;
            const x = (column + noise(column, row, 2)) * CLOUD_CELL + driftX, y = (row + noise(column, row, 3)) * CLOUD_CELL + driftY;
            if (x + width / 2 < left || x - width / 2 > right || y + height / 2 < top || y - height / 2 > bottom) continue;
            ctx.drawImage(cloud, x - width / 2, y - height / 2, width, height);
        }
    }
    ctx.restore();
}

const STAR_PERIOD = 26, STAR_CHANCE = 0.6, STAR_SECONDS = 1.1, STAR_PIECES = 26;
let star = { slot: null };

// Yıldızın kendisi değil sudaki yansıması görünür; dalgalar onu titrek parçalara böler.
export function drawShootingStar(time, night, moon) {
    const slot = Math.floor(time / STAR_PERIOD);
    const age = (time - slot * STAR_PERIOD - noise(slot, 1) * (STAR_PERIOD - STAR_SECONDS)) / STAR_SECONDS;
    if (night < 0.9 || camera.zoom < 0.25 || noise(slot, 0) > STAR_CHANCE || age < 0 || age > 1) return;
    const { zoom } = camera;
    if (star.slot !== slot) {
        const angle = 0.35 + noise(slot, 4) * 0.5, side = noise(slot, 5) < 0.5 ? 1 : -1;
        const length = 330 / zoom;
        star = {
            slot, dx: Math.cos(angle) * side * length, dy: Math.sin(angle) * length,
            x: camera.x + gameState.viewW / zoom * (0.5 - side * (0.05 + noise(slot, 2) * 0.25)),
            y: camera.y + gameState.viewH / zoom * (0.15 + noise(slot, 3) * 0.4)
        };
    }
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = '#dff1ff';
    ctx.lineCap = 'round';
    const strength = Math.sin(age * Math.PI) * night * (1 - 0.5 * moon);
    const length = Math.hypot(star.dx, star.dy), nx = -star.dy / length, ny = star.dx / length;
    // Kuyruk boyunca (0 baş, 1 uç) dalgayla salınan nokta.
    const pointAt = part => {
        const reach = Math.max(0, Math.min(1, age * 1.4 - part * 0.42));
        const sway = Math.sin(reach * 46 + time * 9) * (0.6 + part * 2.2) / zoom;
        return [star.x + star.dx * reach + nx * sway, star.y + star.dy * reach + ny * sway];
    };
    let from = pointAt(0);
    if (!isInsideLand(...from)) {
        const [x, y] = from, radius = 9 / zoom, head = ctx.createRadialGradient(x, y, 0, x, y, radius);
        head.addColorStop(0, 'rgba(235, 247, 255, 0.9)');
        head.addColorStop(1, 'rgba(150, 200, 255, 0)');
        ctx.globalAlpha = strength;
        ctx.fillStyle = head;
        ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);
    }
    for (let i = 1; i <= STAR_PIECES; i++) {
        const part = i / STAR_PIECES, to = pointAt(part);
        if (!isInsideLand(...to)) {
            ctx.globalAlpha = strength * (1 - part) ** 1.6 * (0.45 + 0.55 * Math.sin(i * 1.7 + time * 7) ** 2);
            ctx.lineWidth = (0.5 + 2.1 * (1 - part)) / zoom;
            ctx.beginPath();
            ctx.moveTo(...from);
            ctx.lineTo(...to);
            ctx.stroke();
        }
        from = to;
    }
    ctx.restore();
}
