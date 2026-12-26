import { boat, camera } from '../core/entities.js';
import { gameState, playerState } from '../core/state.js';
import { moonLight, nightLevel } from '../game/calendar.js';
import { BOAT_HULL_HALF_WIDTH, BOAT_HULL_LENGTH, LOCAL_BOAT_SCALE, ROOM_BOAT_SCALE } from '../game/config.js';
import { smooth01 } from '../game/geo.js';
import { HARBOR_PORT, HARBOR_SHORE_COS, HARBOR_SHORE_SIN, SERVICE_PORTS } from '../game/world.js';
import { drawLandLights } from './land.js';
import { shownNetPoints } from './net.js';
import { drawSeaGlow } from './surface-signs.js';
import { ctx } from '../ui/dom.js';
import { session } from '../net/session.js';

const WARM = '255, 196, 105';
const MASK_SCALE = 0.5;
const mask = document.createElement('canvas');
const maskCtx = mask.getContext('2d');

const light = (x, y, radius, color = WARM, glow = 0.3) => ({ x, y, radius, color, glow });

// Liman çiziminin yerel koordinatlarını dünyaya çevirir.
function harborLight(x, y, radius, color, glow) {
    return light(HARBOR_PORT.shoreX + x * HARBOR_SHORE_COS + y * HARBOR_SHORE_SIN,
        HARBOR_PORT.shoreY + x * HARBOR_SHORE_SIN - y * HARBOR_SHORE_COS, radius, color, glow);
}

const portLights = [
    ...SERVICE_PORTS.filter(port => port !== HARBOR_PORT).flatMap(port => [
        light(port.shoreX, port.shoreY, 170),
        light(port.shoreX + (port.x - port.shoreX) * 0.7, port.shoreY + (port.y - port.shoreY) * 0.7, 120),
        light(port.x, port.y, 110, WARM, 0.12)
    ]),
    ...[-259, 1, 246].map(x => harborLight(x, 30, 190)),
    ...[-415, 415].flatMap(x => [130, 330, 530, 725].map(y => harborLight(x, y, 135))),
    ...[-611, 611].flatMap(x => [200, 500, 800].map(y => harborLight(x, y, 95))),
    light(HARBOR_PORT.x, HARBOR_PORT.y, 130, WARM, 0.12)
];
const beacons = [harborLight(-283, 888, 110, '255, 80, 70', 0.55), harborLight(283, 888, 110, '70, 255, 160', 0.55)];

function boatLights(x, y, angle, length, scale) {
    const side = (BOAT_HULL_HALF_WIDTH[length] ?? 10) * scale * 0.8;
    const sin = Math.sin(angle), cos = Math.cos(angle);
    // İskele kırmızı, sancak yeşil seyir feneri; ortada kabin ışığı.
    return [
        light(x, y, 45 + (BOAT_HULL_LENGTH[length] ?? 24) * scale * 1.1, WARM, 0.16),
        light(x + sin * side, y - cos * side, 11, '255, 70, 60', 0.9),
        light(x - sin * side, y + cos * side, 11, '60, 255, 140', 0.9)
    ];
}

function paintLight(target, { x, y, radius }, color, alpha) {
    const gradient = target.createRadialGradient(x, y, 0, x, y, radius);
    gradient.addColorStop(0, `rgba(${color}, ${alpha})`);
    gradient.addColorStop(0.45, `rgba(${color}, ${alpha * 0.55})`);
    gradient.addColorStop(1, `rgba(${color}, 0)`);
    target.fillStyle = gradient;
    target.beginPath();
    target.arc(x, y, radius, 0, Math.PI * 2);
    target.fill();
}

// İç içe ince dilimler huzmenin kenarlarını yumuşatır. Huzme sağa bakacak şekilde bir kez
// görsele çizilir; her karede tek görsel olarak döndürülüp büyütülür.
const BEAM_LAYERS = 12;
const BEAM_SPRITE = 512;
function createBeamSprite(color, alpha, composite) {
    const sprite = document.createElement('canvas');
    sprite.width = sprite.height = BEAM_SPRITE;
    const paint = sprite.getContext('2d');
    paint.globalCompositeOperation = composite;
    paint.translate(0, BEAM_SPRITE / 2);
    const gradient = paint.createRadialGradient(0, 0, 0, 0, 0, BEAM_SPRITE);
    gradient.addColorStop(0, `rgba(${color}, ${alpha})`);
    gradient.addColorStop(0.6, `rgba(${color}, ${alpha * 0.6})`);
    gradient.addColorStop(1, `rgba(${color}, 0)`);
    paint.fillStyle = gradient;
    for (let layer = 0; layer < BEAM_LAYERS; layer++) {
        const half = roomRules.lampHalfAngle * (1 - layer / BEAM_LAYERS * 0.7);
        paint.beginPath();
        paint.moveTo(0, 0);
        paint.arc(0, 0, BEAM_SPRITE, -half, half);
        paint.fill();
    }
    return sprite;
}
// Kırmızı ışık suyu daha az açar, yoksa rengi beyaza döner.
const whiteBeam = {
    mask: createBeamSprite('0, 0, 0', 0.19, 'source-over'),
    glow: createBeamSprite('255, 226, 150', 0.035, 'lighter')
};
const redBeam = {
    mask: createBeamSprite('0, 0, 0', 0.08, 'source-over'),
    glow: createBeamSprite('255, 38, 24', 0.075, 'lighter')
};

function paintBeam(target, { x, y, angle, start, level }, layer) {
    const range = roomRules.lampViewRanges[level] - start;
    const beam = level >= roomRules.lampRedLevel ? redBeam : whiteBeam;
    target.save();
    target.translate(x, y);
    target.rotate(angle);
    target.drawImage(beam[layer], start, -range / 2, range, range);
    target.restore();
}

const bowDistance = (length, scale) => (BOAT_HULL_LENGTH[length] ?? 24) * scale * 0.9;

// Dünya koordinatlarında çağrılır; karanlığı serer ve ışıkların olduğu yerleri açar.
export function drawNight(time) {
    const night = nightLevel();
    if (night <= 0) return;
    const moon = moonLight();
    const { zoom } = camera;
    const width = gameState.viewW / zoom, height = gameState.viewH / zoom;
    const lights = [...portLights];
    if (Math.sin(time * 2.6) > -0.2) lights.push(...beacons);
    lights.push(...boatLights(boat.x, boat.y, boat.angle, playerState.boatLengthMeters, LOCAL_BOAT_SCALE));
    const beams = [];
    if (gameState.lampOn) beams.push({ x: boat.x, y: boat.y, angle: boat.angle, level: playerState.lampLevel, start: bowDistance(playerState.boatLengthMeters, LOCAL_BOAT_SCALE) });
    for (const player of session.players) {
        lights.push(...boatLights(player.x, player.y, player.heading, player.length, ROOM_BOAT_SCALE));
        if (player.lamp) beams.push({ x: player.x, y: player.y, angle: player.heading, level: player.lampLevel ?? 0, start: bowDistance(player.length, ROOM_BOAT_SCALE) });
    }
    // Ağın yeri gece de seçilsin diye şamandıralarda küçük ışıklar yanar.
    for (const { points, step } of shownNetPoints()) {
        points.forEach(([x, y], index) => {
            if (index * step % 5 === 0) lights.push(light(x, y, index ? 24 : 60, '255, 214, 130', 0.35));
        });
    }
    // Haritanın tamamına bakarken limanlar ışık noktası olarak seçilir.
    const visible = lights
        .map(item => ({ ...item, radius: Math.max(item.radius, item.radius > 30 ? 7 / zoom : 0) }))
        .filter(({ x, y, radius }) => x + radius > camera.x && x - radius < camera.x + width
            && y + radius > camera.y && y - radius < camera.y + height);

    const maskWidth = Math.ceil(gameState.viewW * MASK_SCALE), maskHeight = Math.ceil(gameState.viewH * MASK_SCALE);
    if (mask.width !== maskWidth || mask.height !== maskHeight) {
        mask.width = maskWidth;
        mask.height = maskHeight;
    }
    maskCtx.setTransform(1, 0, 0, 1, 0, 0);
    maskCtx.globalCompositeOperation = 'copy';
    // Uzak görünümde rota seçilebilsin diye karanlık hafifler. Yeni ay geceyi koyultur, dolunay gümüşi maviye açar.
    const darkness = night * (0.5 + 0.26 * smooth01(zoom / 0.5)) * (1.1 - 0.42 * moon);
    maskCtx.fillStyle = `rgba(${4 + 10 * moon}, ${11 + 19 * moon}, ${34 + 30 * moon}, ${darkness})`;
    maskCtx.fillRect(0, 0, maskWidth, maskHeight);
    maskCtx.globalCompositeOperation = 'destination-out';
    const scale = zoom * MASK_SCALE;
    maskCtx.setTransform(scale, 0, 0, scale, -camera.x * scale, -camera.y * scale);
    const view = [camera.x, camera.y, camera.x + width, camera.y + height];
    drawLandLights(maskCtx, 'mask', ...view, time, 1);
    for (const item of visible) paintLight(maskCtx, item, '0, 0, 0', 0.85);
    for (const beam of beams) paintBeam(maskCtx, beam, 'mask');

    ctx.save();
    ctx.drawImage(mask, camera.x, camera.y, maskWidth / scale, maskHeight / scale);
    ctx.globalCompositeOperation = 'lighter';
    drawLandLights(ctx, 'glow', ...view, time, night);
    ctx.globalAlpha = night;
    for (const item of visible) paintLight(ctx, item, item.color, item.glow);
    for (const beam of beams) paintBeam(ctx, beam, 'glow');
    drawSeaGlow(time, night, moon);
    ctx.restore();
}
