// Rüzgârda kırılan köpüklü tepeler ve yağmurun sudaki halkaları. Yalnızca görüntüdür.
import { camera } from '../core/entities.js';
import { smooth01 } from '../game/geo.js';
import { ctx } from '../ui/dom.js';

// Tam sayılardan 0 ile 1 arasında, her karede aynı kalan bir değer üretir.
function noise(a, b, salt = 0) {
    const value = Math.sin(a * 127.1 + b * 311.7 + salt * 74.7) * 43758.5453;
    return value - Math.floor(value);
}

// Görsellerde rüzgâr sağa eser: tepe öndedir, dağılan köpük arkasında kalır.
const SPRITE_W = 96, SPRITE_H = 160, VARIANTS = 5;
function paintSprite(variant, trail) {
    const sprite = document.createElement('canvas');
    sprite.width = SPRITE_W;
    sprite.height = SPRITE_H;
    const paint = sprite.getContext('2d');
    paint.fillStyle = '#f4fcff';
    const count = trail ? 520 : 420;
    for (let i = 0; i < count; i++) {
        const random = salt => noise(i, variant + (trail ? 40 : 0), salt);
        const along = random(1) * 2 - 1, taper = 1 - along * along;
        // Tepe hattı düz değildir: uçları geride kalır, ortası dalgalanır.
        const bend = Math.sin(along * 4.3 + variant * 1.9) * 5 + Math.sin(along * 11 + variant) * 2.5;
        const crest = 74 - along * along * 20 + bend;
        const behind = trail ? random(2) ** 1.4 * 62 * (0.35 + 0.65 * taper) : random(2) ** 2.4 * 15 * taper;
        // Köpük, rüzgâr boyunca uzanan şeritlere toplanır.
        const strand = trail ? 0.25 + 0.75 * Math.sin(along * 17 + variant * 2.3 + behind * 0.05) ** 2 : 1;
        paint.globalAlpha = (trail ? 0.24 * (1 - behind / 75) : 0.6) * strand * (0.35 + 0.65 * taper);
        const radius = (trail ? 1.4 + random(3) * 2.6 : 0.9 + random(3) * 2.6) * (0.45 + 0.55 * taper);
        paint.beginPath();
        paint.ellipse(crest - behind, SPRITE_H / 2 + along * 72, radius * (trail ? 1.9 : 1), radius, 0, 0, Math.PI * 2);
        paint.fill();
    }
    return sprite;
}
const crests = Array.from({ length: VARIANTS }, (_, i) => paintSprite(i, false));
const trails = Array.from({ length: VARIANTS }, (_, i) => paintSprite(i, true));

const CELL = 125;

// Her hücrede sırayla bir tepe kabarır, kırılır ve ardında köpük bırakarak söner.
// foam: 0 köpüksüz, 1 fırtına. angle: rüzgârın estiği yön.
export function drawWhitecaps(left, top, right, bottom, time, foam, angle, weight) {
    const visibility = weight * smooth01((camera.zoom - 0.2) / 0.22);
    if (foam <= 0.01 || visibility <= 0.01) return;
    const cos = Math.cos(angle), sin = Math.sin(angle);
    // Hücreler rüzgâra hizalıdır; görünen alanın köşeleri bu eksenlere çevrilir.
    const corners = [[left, top], [right, top], [left, bottom], [right, bottom]];
    const us = corners.map(([x, y]) => x * cos + y * sin), vs = corners.map(([x, y]) => y * cos - x * sin);
    const density = 0.02 + foam * 0.7;
    ctx.save();
    ctx.rotate(angle);
    for (let row = Math.floor(Math.min(...vs) / CELL) - 1; row * CELL < Math.max(...vs) + CELL; row++) {
        for (let column = Math.floor(Math.min(...us) / CELL) - 1; column * CELL < Math.max(...us) + CELL; column++) {
            const clock = time / (3.4 + noise(column, row) * 2.6) + noise(column, row, 1);
            const turn = Math.floor(clock), age = clock - turn, seed = row + turn * 57;
            // Eşiğe yakın tepeler soluk çizilir; rüzgâr değişirken köpük birden belirmez.
            const strength = Math.min(1, (density - noise(column, seed, 2)) * 5);
            if (strength <= 0) continue;
            const u = (column + noise(column, seed, 3)) * CELL, v = (row + noise(column, seed, 4)) * CELL;
            const x = u * cos - v * sin, y = u * sin + v * cos;
            if (x < left - CELL || x > right + CELL || y < top - CELL || y > bottom + CELL) continue;
            const size = (0.38 + noise(column, seed, 5) ** 2 * 0.6) * (0.65 + foam * 0.45);
            const spread = size * (0.45 + 0.55 * smooth01(age / 0.35)), height = SPRITE_H * spread;
            const variant = (column * 3 + seed & 0x7fffffff) % VARIANTS;
            const run = age * 46;
            // Köpük suda kalır, tepe onun önünden ilerler.
            ctx.globalAlpha = visibility * strength * smooth01(age / 0.3) * smooth01((1 - age) / 0.6) * 0.95;
            const length = SPRITE_W * size * (0.6 + age * 0.9);
            ctx.drawImage(trails[variant], u + run * 0.75 - length * 0.75, v - height / 2, length, height);
            const breaking = smooth01(age / 0.16) * smooth01((0.62 - age) / 0.34);
            if (breaking <= 0) continue;
            ctx.globalAlpha = visibility * strength * breaking;
            ctx.drawImage(crests[variant], u + run - SPRITE_W * size * 0.75, v - height / 2, SPRITE_W * size, height);
        }
    }
    ctx.restore();
}

const DROP_STAGES = 4;

// Damlaların açtığı halkalar; aynı solukluktakiler tek yolda çizilir. level: yağışın gücü.
export function drawRainRings(left, top, right, bottom, time, level) {
    const visibility = level * smooth01((camera.zoom - 0.3) / 0.3);
    if (visibility <= 0.01) return;
    const cell = 58 / Math.min(1, camera.zoom);
    const stages = Array.from({ length: DROP_STAGES }, () => new Path2D());
    for (let row = Math.floor(top / cell); row * cell < bottom; row++) {
        for (let column = Math.floor(left / cell); column * cell < right; column++) {
            const clock = time / 0.9 + noise(column, row);
            const turn = Math.floor(clock), age = clock - turn, seed = row + turn * 31;
            if (noise(column, seed, 1) > 0.6) continue;
            const x = (column + noise(column, seed, 2)) * cell, y = (row + noise(column, seed, 3)) * cell;
            const radius = 1 + age * (8 + noise(column, seed, 4) * 6), path = stages[Math.floor(age * DROP_STAGES)];
            path.moveTo(x + radius, y);
            path.arc(x, y, radius, 0, Math.PI * 2);
            // Dıştaki halkayı içten ikincisi izler.
            if (age < 0.35) continue;
            const inner = 0.5 + (age - 0.35) * 8;
            path.moveTo(x + inner, y);
            path.arc(x, y, inner, 0, Math.PI * 2);
        }
    }
    ctx.save();
    ctx.strokeStyle = '#e6f6ff';
    ctx.lineWidth = 1.1;
    stages.forEach((path, stage) => {
        ctx.globalAlpha = visibility * 0.7 * (1 - stage / DROP_STAGES);
        ctx.stroke(path);
    });
    ctx.restore();
}
