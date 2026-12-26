// Su üstündeki ipuçları: hareketli sürülerin halkaları, martılar ve gece yakamozu.
import { boat, camera } from '../core/entities.js';
import { gameState } from '../core/state.js';
import { gameNow, nightLevel, stormLevel } from '../game/calendar.js';
import { smooth01 } from '../game/geo.js';
import { packVisibility } from '../game/predators.js';
import { nearbySchools } from '../game/shoals.js';
import { getFishCapacityCost } from '../game/upgrades.js';
import { ctx } from '../ui/dom.js';

const GULL_RANGE = 3200;
const GULL_SOUND_RANGE = 900;
const GLOW_RANGE = 750;
const DOLPHIN_GLOW_RANGE = 1100;

let schools = [];

// Hareketli saatindeki balıklar yüzeyde halkalar bırakır. Teknelerin altında kalsın diye önce çizilir.
export function drawFishRipples(time) {
    schools = nearbySchools(boat.x, boat.y, GULL_RANGE);
    if (camera.zoom < 0.3) return;
    const now = gameNow();
    ctx.save();
    ctx.strokeStyle = '#e8fbff';
    ctx.lineWidth = 1.4;
    for (const { school, fish } of schools) {
        const activity = roomRules.speciesActivity(school.species, now);
        if (activity <= 0) continue;
        for (const { x, y, schoolIndex } of fish) {
            if (schoolIndex % 4) continue;
            const phase = (time * 0.55 + schoolIndex * 0.37 + school.id * 0.61) % 1;
            ctx.globalAlpha = activity * 0.5 * Math.sin(phase * Math.PI);
            ctx.beginPath();
            ctx.arc(x, y, 5 + phase * 17, 0, Math.PI * 2);
            ctx.stroke();
        }
    }
    ctx.restore();
}

// Hareketli sürülerin tamamını, durgunların yaklaşık yarısını martılar bulur.
const hasGulls = (school, now) => roomRules.speciesActivity(school.species, now) > 0 || (school.id * 7 + 3) % 11 < 5;

function drawGull(x, y, angle, flap, scale) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.scale(scale, scale);
    const span = 8.5 + flap * 2.5, sweep = 2.6 - flap * 1.6;
    for (const side of [-1, 1]) {
        ctx.fillStyle = '#f8fafc';
        ctx.beginPath();
        ctx.moveTo(2.2, side * 0.8);
        ctx.quadraticCurveTo(3.4, side * span * 0.5, -sweep, side * span);
        ctx.quadraticCurveTo(-0.2, side * span * 0.5, -2, side * 0.8);
        ctx.fill();
        ctx.fillStyle = '#334155';
        ctx.beginPath();
        ctx.arc(-sweep + 0.4, side * (span - 0.8), 0.9, 0, Math.PI * 2);
        ctx.fill();
    }
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.ellipse(0, 0, 4.4, 1.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#f59e0b';
    ctx.fillRect(4, -0.5, 1.8, 1);
    ctx.restore();
}

// Martılar gündüz sürülerin üstünde döner; gece ve fırtınada kıyıya çekilirler.
export function drawGulls(time) {
    const now = gameNow();
    const presence = (1 - smooth01(nightLevel(now) * 2.5)) * (1 - smooth01(stormLevel(now) * 2));
    gameState.gullsNearby = 0;
    if (presence <= 0) return;
    const visible = camera.zoom >= 0.12;
    // Uzak görünümde de seçilebilsinler.
    const scale = Math.max(1.5, 0.75 / camera.zoom);
    ctx.save();
    for (const { school, x, y } of schools) {
        if (!hasGulls(school, now)) continue;
        const load = school.totalPairs * getFishCapacityCost(school.species);
        const count = Math.max(2, Math.min(7, Math.round(Math.log10(Math.max(10, load)) * 2 - 1)));
        if (Math.hypot(x - boat.x, y - boat.y) < GULL_SOUND_RANGE) gameState.gullsNearby += count;
        if (!visible) continue;
        for (let i = 0; i < count; i++) {
            const seed = school.id * 3.1 + i * 2.399963;
            const turn = i % 3 === 0 ? -1 : 1;
            const orbit = seed + time * turn * (0.42 + i % 4 * 0.07);
            const radius = 38 + i * 15 + 14 * Math.sin(time * 0.5 + seed);
            const gullX = x + Math.cos(orbit) * radius * 1.25, gullY = y + Math.sin(orbit) * radius;
            // Süzülme ile kanat çırpma arasında gidip gelirler.
            const flap = Math.sin(time * 9 + seed * 5) * smooth01(Math.sin(time * 0.7 + seed) + 0.5);
            ctx.globalAlpha = presence * 0.2;
            ctx.fillStyle = '#082f49';
            ctx.beginPath();
            ctx.ellipse(gullX + 12, gullY + 18, 6 * scale, 2.5 * scale, orbit, 0, Math.PI * 2);
            ctx.fill();
            ctx.globalAlpha = presence;
            drawGull(gullX, gullY, Math.atan2(Math.cos(orbit) * turn, -Math.sin(orbit) * 1.25 * turn), flap, scale);
        }
    }
    ctx.restore();
}

const glowSprite = document.createElement('canvas');
glowSprite.width = glowSprite.height = 64;
{
    const paint = glowSprite.getContext('2d');
    const gradient = paint.createRadialGradient(32, 32, 0, 32, 32, 32);
    gradient.addColorStop(0, 'rgba(150, 255, 240, 1)');
    gradient.addColorStop(0.25, 'rgba(60, 220, 235, 0.55)');
    gradient.addColorStop(1, 'rgba(20, 120, 220, 0)');
    paint.fillStyle = gradient;
    paint.fillRect(0, 0, 64, 64);
}
let glowStrength = 0;
let glowTime = 0;

// Yunuslar iri olduğundan daha uzaktan seçilir, arkalarında uzun bir iz bırakır.
function drawDolphinGlow(strength, spread) {
    for (const group of gameState.predators) {
        const visible = strength * packVisibility(group);
        if (visible < 0.02) continue;
        for (const { x, y, vx, vy, heading, swim } of group.members) {
            const distance = Math.hypot(x - boat.x, y - boat.y);
            if (distance > DOLPHIN_GLOW_RANGE) continue;
            const brightness = visible * (1 - smooth01(distance / DOLPHIN_GLOW_RANGE)) * Math.min(1, 0.4 + Math.hypot(vx, vy) / 160);
            const cos = Math.cos(heading), sin = Math.sin(heading);
            for (let i = 0; i < 8; i++) {
                const back = i * 17 - 12, side = Math.sin(swim - i * 0.8) * i * 1.5, size = (62 - i * 5) * spread;
                ctx.globalAlpha = brightness * 0.6 * (1 - i / 8);
                ctx.drawImage(glowSprite, x - cos * back - sin * side - size / 2, y - sin * back + cos * side - size / 2, size, size);
            }
        }
    }
}

// Fener sönükken karanlıkta yüzen balıklar ve yunuslar suyu parlatır. Göz karanlığa birkaç saniyede alışır.
// Ay ışığı yakamozu bastırır: yeni ayda iri ve parlak, dolunayda soluktur.
// Işıkların eklendiği 'lighter' karışımıyla çağrılır.
export function drawSeaGlow(time, night, moon) {
    const step = Math.min(0.1, Math.max(0, time - glowTime));
    glowTime = time;
    glowStrength += ((gameState.lampOn ? 0 : 1) - glowStrength) * (1 - Math.exp(-step * (gameState.lampOn ? 6 : 1.1)));
    const strength = glowStrength * smooth01((night - 0.3) / 0.6) * (1 - 0.75 * moon);
    const spread = 1.25 - 0.4 * moon;
    if (strength < 0.02 || camera.zoom < 0.25) return;
    const alpha = ctx.globalAlpha;
    for (const { school, fish } of schools) {
        for (const { x, y, vx, vy, schoolIndex } of fish) {
            const distance = Math.hypot(x - boat.x, y - boat.y);
            if (distance > GLOW_RANGE) continue;
            const speed = Math.hypot(vx, vy);
            const twinkle = 0.6 + 0.4 * Math.sin(time * 2.3 + schoolIndex * 1.9 + school.id);
            const brightness = strength * twinkle * (1 - smooth01(distance / GLOW_RANGE)) * Math.min(1, 0.45 + speed / 70);
            for (const [trail, width, fade] of [[0, 44, 0.95], [0.32, 32, 0.55], [0.64, 22, 0.3]]) {
                const size = width * spread;
                ctx.globalAlpha = brightness * fade;
                ctx.drawImage(glowSprite, x - vx * trail - size / 2, y - vy * trail - size / 2, size, size);
            }
        }
    }
    drawDolphinGlow(strength, spread);
    // Teknenin dümen suyu da parlar.
    const wake = strength * Math.min(1, boat.speed / 90);
    for (let i = 0; i < 9 && wake > 0.02; i++) {
        const back = 42 + i * 15, side = Math.sin(i * 2.4 + time * 1.7) * (4 + i * 2.2);
        const size = (26 + i * 3) * spread;
        ctx.globalAlpha = wake * 0.3 * (1 - i / 9);
        ctx.drawImage(glowSprite,
            boat.x - Math.cos(boat.angle) * back - Math.sin(boat.angle) * side - size / 2,
            boat.y - Math.sin(boat.angle) * back + Math.cos(boat.angle) * side - size / 2, size, size);
    }
    ctx.globalAlpha = alpha;
}
