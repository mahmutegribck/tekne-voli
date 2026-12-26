// Teknenin suda duruşu: gölge, yalpa, dönüşte yatma ve pruva serpintisi. Yalnızca görüntüdür; teknenin yerini değiştirmez.
import { camera } from '../core/entities.js';
import { gameState } from '../core/state.js';
import { BOAT_HULL_HALF_WIDTH, BOAT_HULL_LENGTH, STARTER_BOAT_MAX_SPEED } from '../game/config.js';
import { ctx } from '../ui/dom.js';
import { daylight, localShadow, WARM_COLOR } from './daylight.js';
import { applyHullList, boatFrame, boatWakes, drawBoatArt, drawFishingBoat } from './boats.js';

const TAU = Math.PI * 2;
// Daha uzak görünümde gölge ve yatma seçilmez; tekne tek görsel olarak çizilir.
const DETAIL_ZOOM = 0.25;
const SPRAY_ZOOM = 0.35;
const MAX_DROPS = 70;
const FORGET_SECONDS = 2;
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
// Duran teknenin salınımı; "hareketi azalt" ayarında durur.
export const idleSway = phase => reducedMotion.matches ? 0 : Math.sin(phase);

// ---- Duruş ----
// roll: -1 iskeleye, 1 sancağa tam yatık. pitch: 1 pruva yukarıda, -1 suya gömülü.
const motions = new Map();

export function updateBoatMotion(id, x, y, heading, length, scale, time, wind, windDirection) {
    let motion = motions.get(id);
    if (!motion) {
        motion = { roll: 0, rollSpeed: 0, pitch: 0, speed: 0, heading, time, swell: motions.size * 2.4, drops: [], pending: 0 };
        motions.set(id, motion);
    }
    const dt = Math.min(0.05, Math.max(0, time - motion.time));
    motion.time = time;
    if (dt === 0) return motion;

    const speed = boatWakes.get(id)?.strength ?? 0;
    const turn = Math.atan2(Math.sin(heading - motion.heading), Math.cos(heading - motion.heading)) / dt;
    const surge = (speed - motion.speed) / dt;
    motion.heading = heading;
    motion.speed = speed;

    // Dalga bordadan gelince yalpa, baştan ve kıçtan gelince baş kıç vurma artar. Büyük tekne daha ağır sallanır.
    const hull = BOAT_HULL_LENGTH[length] ?? 24, heavy = Math.sqrt(24 / hull);
    const sway = reducedMotion.matches ? 0 : (0.1 + 0.42 * wind) * (0.55 + 0.45 * heavy);
    motion.swell += dt * (1.25 + 0.75 * wind) * (0.6 + 0.4 * heavy);
    const across = Math.abs(Math.sin(windDirection - heading));
    const swellRoll = sway * (0.4 + 0.6 * across) * (Math.sin(motion.swell) + 0.35 * Math.sin(motion.swell * 1.73 + 1));
    const swellPitch = sway * (1 - 0.6 * across) * Math.sin(motion.swell * 1.31 + 2) * (1 + speed * 0.6);

    // Tekne dönüşün dışına yatar. Yay hareketi sayesinde doğrulurken bir iki kez sallanır.
    const lean = -Math.tanh(turn * 0.42) * speed * 0.95;
    const stiffness = 34 * heavy;
    motion.rollSpeed += ((lean + swellRoll - motion.roll) * stiffness - motion.rollSpeed * 3.6) * dt;
    motion.roll = Math.max(-1, Math.min(1, motion.roll + motion.rollSpeed * dt));
    const pitch = swellPitch + speed * 0.25 + Math.max(-0.6, Math.min(0.6, surge * 0.4));
    motion.pitch += (pitch - motion.pitch) * (1 - Math.exp(-dt * 7));

    updateSpray(motion, x, y, hull * scale, (BOAT_HULL_HALF_WIDTH[length] ?? 10) * scale, dt, wind);
    return motion;
}

// Denizden çıkan oyuncuların kaydını siler; her karede bir kez çağrılır.
export function forgetBoatMotions(time) {
    for (const [id, motion] of motions) if (time - motion.time > FORGET_SECONDS) motions.delete(id);
}

// ---- Gövde ----
// Her tekne boyunun gölgesi, su çizgisi, bordası ve ışığı bir kez görsele çizilir.
const MARGIN = 40;
const hullSprites = new Map();

function silhouette({ image, x, width, height }, color, blur) {
    const sprite = document.createElement('canvas');
    sprite.width = width + MARGIN * 2;
    sprite.height = height + MARGIN * 2;
    const paint = sprite.getContext('2d');
    // Asıl resim tuvalin dışında kalır, içeriye yalnızca gölgesi düşer.
    paint.shadowColor = color;
    paint.shadowBlur = blur;
    paint.shadowOffsetX = sprite.width;
    paint.drawImage(image, x, 0, width, height, MARGIN - sprite.width, MARGIN, width, height);
    return sprite;
}

// side: yatan borda (1 sancak). O taraf koyulaşır, kalkan taraf ışık alır.
function rollLight(frame, side) {
    const sprite = silhouette(frame, '#000', 0), paint = sprite.getContext('2d');
    const middle = sprite.height / 2, reach = frame.height * 0.36;
    const light = paint.createLinearGradient(0, middle - side * reach, 0, middle + side * reach);
    light.addColorStop(0, 'rgba(255, 244, 214, .42)');
    light.addColorStop(0.45, 'rgba(255, 244, 214, 0)');
    light.addColorStop(0.5, 'rgba(4, 18, 32, 0)');
    light.addColorStop(1, 'rgba(4, 18, 32, .66)');
    paint.globalCompositeOperation = 'source-in';
    paint.fillStyle = light;
    paint.fillRect(0, 0, sprite.width, sprite.height);
    return sprite;
}

function getHullSprites(length) {
    if (hullSprites.has(length)) return hullSprites.get(length);
    const frame = boatFrame(length);
    if (!frame) return null;
    const sprites = {
        unit: frame.unit,
        shadow: silhouette(frame, '#04202f', 14),
        foam: silhouette(frame, '#e4fbff', 20),
        side: silhouette(frame, '#13232c', 0),
        warm: silhouette(frame, WARM_COLOR, 0),
        port: rollLight(frame, -1),
        starboard: rollLight(frame, 1)
    };
    hullSprites.set(length, sprites);
    return sprites;
}

function stamp(context, sprite, unit, x, y, alpha, grow = 1) {
    const width = sprite.width * unit * grow, height = sprite.height * unit * grow;
    context.globalAlpha = alpha;
    context.drawImage(sprite, x - width / 2, y - height / 2, width, height);
}

// load: ambarın doluluğu, 0-1. Yüklü tekne suya gömülür: gölgesi kısalır, su çizgisindeki köpük artar.
// drawFishingBoat gibi teknenin kendi eksenlerinde çağrılır; tekneyi gölgesi ve yatışıyla suya oturtur.
export function drawFloatingBoat(context, length, paint, wear, { roll = 0, pitch = 0, speed = 0, load = 0 }) {
    const sprites = camera.zoom < DETAIL_ZOOM ? null : getHullSprites(length);
    if (!sprites) return drawFishingBoat(context, length, paint, wear);
    const beam = BOAT_HULL_HALF_WIDTH[length], { unit } = sprites, tilt = Math.abs(roll);

    // Güneş ekranda hep sol üsttedir; gölge tekne dönse de sağ alta düşer, güneş alçaldıkça uzar.
    const reach = beam * (0.5 - load * 0.18 + pitch * 0.06);
    const [shadowX, shadowY] = localShadow(context).map(part => part * reach);

    context.save();
    context.save();
    applyHullList(context, length, wear);
    // Öğlen gölgesinin üstüne, güneş alçaldıkça uca doğru uzayan parçalar eklenir; hiçbiri birden belirmez.
    const { stretch } = daylight, tail = 0.34 * Math.min(1, stretch - 1);
    const shade = (part, alpha) => stamp(context, sprites.shadow, unit, shadowX * part, shadowY * part + roll * beam * 0.12, alpha);
    shade(1 / stretch, 0.55);
    for (let i = 1; tail > 0.01 && i <= 3; i++) shade((1 + (stretch - 1) * i / 3) / stretch, tail);
    stamp(context, sprites.foam, unit, 0, 0, 0.2 + speed * 0.2 + tilt * 0.12 + load * 0.16, 1.015 + load * 0.015);
    // Yatınca kalkan bordanın yan yüzü, teknenin kendi renginin koyusuyla görünür.
    if (tilt > 0.02) {
        context.globalAlpha = 1;
        context.translate(0, -roll * beam * 0.12);
        drawBoatArt(context, length, paint);
        stamp(context, sprites.side, unit, 0, 0, 0.5);
    }
    context.restore();

    context.globalAlpha = 1;
    context.translate(pitch * beam * 0.05, roll * beam * 0.13);
    context.scale(1 + pitch * 0.018, 1 - tilt * 0.09);
    drawFishingBoat(context, length, paint, wear);
    if (tilt > 0.02 || daylight.sunset > 0.01) applyHullList(context, length, wear);
    if (daylight.sunset > 0.01) {
        context.globalCompositeOperation = 'soft-light';
        stamp(context, sprites.warm, unit, 0, 0, daylight.sunset * 0.7);
        context.globalCompositeOperation = 'source-over';
    }
    if (tilt > 0.02) {
        stamp(context, roll > 0 ? sprites.starboard : sprites.port, unit, 0, 0, Math.min(1, tilt * 1.15));
    }
    context.restore();
}

// ---- Pruva serpintisi ----
// Görsellerde su sağa savrulur: öndeki damlalar iri, arkada kalanlar ince bir pustur.
const DROP_SIZE = 64;
const dropSprites = Array.from({ length: 6 }, () => {
    const sprite = document.createElement('canvas');
    sprite.width = sprite.height = DROP_SIZE;
    const paint = sprite.getContext('2d'), middle = DROP_SIZE / 2;
    const scatter = () => (Math.random() + Math.random() + Math.random()) / 1.5 - 1;
    for (let i = 0; i < 7; i++) {
        const x = middle + scatter() * 17 - 5, y = middle + scatter() * 11, radius = 8 + Math.random() * 8;
        const mist = paint.createRadialGradient(x, y, 0, x, y, radius);
        mist.addColorStop(0, 'rgba(238, 251, 255, .34)');
        mist.addColorStop(1, 'rgba(238, 251, 255, 0)');
        paint.fillStyle = mist;
        paint.fillRect(0, 0, DROP_SIZE, DROP_SIZE);
    }
    paint.fillStyle = '#f8feff';
    for (let i = 0; i < 34; i++) {
        const radius = 0.5 + Math.random() ** 3 * 2.3;
        paint.globalAlpha = 0.45 + Math.random() * 0.5;
        paint.beginPath();
        paint.ellipse(middle + scatter() * 27 + radius * 2, middle + scatter() * 19, radius * 1.7, radius, 0, 0, TAU);
        paint.fill();
    }
    return sprite;
});

function updateSpray(motion, x, y, hull, beam, dt, wind) {
    const { drops, speed, heading } = motion;
    for (let i = drops.length - 1; i >= 0; i--) {
        const drop = drops[i];
        drop.age += dt;
        if (drop.age >= drop.life) {
            drops[i] = drops[drops.length - 1];
            drops.pop();
            continue;
        }
        const drag = Math.exp(-dt * 2.2);
        drop.vx *= drag;
        drop.vy *= drag;
        drop.x += drop.vx * dt;
        drop.y += drop.vy * dt;
    }
    const visible = camera.zoom >= SPRAY_ZOOM && x > camera.x - 200 && y > camera.y - 200
        && x < camera.x + gameState.viewW / camera.zoom + 200 && y < camera.y + gameState.viewH / camera.zoom + 200;
    if (!visible || speed < 0.25) {
        motion.pending = 0;
        return;
    }
    // Pruva dalgaya gömüldükçe serpinti artar; sert havada patlama gibi gelir.
    const plunge = Math.max(0, Math.sin(motion.swell * 1.31 + 2 + Math.PI));
    motion.pending += dt * speed * speed * (26 + plunge * (14 + 90 * wind));
    const cos = Math.cos(heading), sin = Math.sin(heading), power = Math.sqrt(hull / 40);
    for (; motion.pending >= 1; motion.pending--) {
        if (drops.length >= MAX_DROPS) continue;
        // Yatılan taraf daha çok su kaldırır.
        const side = Math.random() < 0.5 + motion.roll * 0.35 ? 1 : -1;
        const back = Math.random(), along = hull * (0.93 - back * 0.38), across = side * beam * (0.12 + back * 0.72);
        const out = side * (26 + Math.random() * 44 + plunge * wind * 40) * power;
        const ahead = STARTER_BOAT_MAX_SPEED * speed * (0.3 + Math.random() * 0.25);
        const vx = cos * ahead - sin * out, vy = sin * ahead + cos * out;
        drops.push({
            x: x + cos * along - sin * across, y: y + sin * along + cos * across, vx, vy, angle: Math.atan2(vy, vx),
            age: 0, life: 0.38 + Math.random() * 0.42, size: (9 + Math.random() * 13) * power,
            sprite: dropSprites[Math.floor(Math.random() * dropSprites.length)]
        });
    }
}

// Dünya koordinatlarındadır; teknenin üstüne çizilir.
export function drawBowSpray({ drops }) {
    if (drops.length === 0 || camera.zoom < SPRAY_ZOOM) return;
    for (const { x, y, angle, age, life, size, sprite } of drops) {
        const progress = age / life, reach = size * (0.6 + progress * 1.2);
        ctx.save();
        ctx.globalAlpha = 0.95 * Math.min(1, progress * 8) * (1 - progress) ** 1.2;
        ctx.translate(x, y);
        ctx.rotate(angle);
        ctx.drawImage(sprite, -reach * 0.6, -reach / 2, reach * 1.2, reach);
        ctx.restore();
    }
}
