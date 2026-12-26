// Denizdeki balıklar: kuyruk vuruşu, derinlik, dönüş parıltısı, dip gölgesi ve sıçrama. Yalnızca görüntüdür;
// buradaki derinlik avı etkilemez.
import { camera, net } from '../core/entities.js';
import { gameState } from '../core/state.js';
import { cloudCover, gameNow, moonLight, nightLevel } from '../game/calendar.js';
import { SPECIES_CONFIG } from '../game/config.js';
import { sampleBathymetryDepth, smooth01 } from '../game/geo.js';
import { ctx } from '../ui/dom.js';
import { daylight } from './daylight.js';
import { drawFish, fishStyles } from './fish.js';

const TAU = Math.PI * 2;
const FRAMES = 8;
const SPRITE_SCALE = 6;
const BLUR_STEPS = 16;
// Yüzeyden derine: bulanıklık (gövde genişliğine oranı) ve suyun rengine karışma payı.
const DEPTH_LEVELS = [[0, 0], [0.16, 0.2], [0.32, 0.38], [0.5, 0.54]];
const GLINT_ROW = DEPTH_LEVELS.length, SHADOW_ROW = GLINT_ROW + 1;
const DEEP_COLOR = '#1f6488';
// Bu yakınlığın altında ayrıntı seçilmez; balık yeri belli olsun diye daha az solar.
const DETAIL_ZOOM = 0.3;
// Dibi bundan (kulaç) derin suda gölge görünmez.
const SHADOW_DEPTH = 12;
const JUMP_SECONDS = 0.75;
const JUMP_PERIOD = 26, TRAPPED_JUMP_PERIOD = 5;
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

const makeCanvas = (width, height) => {
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(width);
    canvas.height = Math.ceil(height);
    return canvas;
};

// ---- Hazır kareler ----
// Türün her satırı bir derinlik düzeyi, parıltı ya da gölge; her sütunu kuyruk vuruşunun bir anıdır.
const sheets = new Map();

function bakeSheet(typeKey) {
    const { l: L, w: W } = fishStyles[typeKey];
    const margin = W * 0.6 + 1, sway = L * 0.2;
    const originX = L * 1.28 + margin, originY = W * 1.4 + sway + margin;
    const width = Math.ceil((originX + L + margin) * SPRITE_SCALE), height = Math.ceil(originY * 2 * SPRITE_SCALE);
    const sheet = makeCanvas(width * FRAMES, height * (SHADOW_ROW + 1));
    const target = sheet.getContext('2d');

    const straight = makeCanvas(width, height), straightCtx = straight.getContext('2d');
    straightCtx.setTransform(SPRITE_SCALE, 0, 0, SPRITE_SCALE, originX * SPRITE_SCALE, originY * SPRITE_SCALE);
    drawFish(straightCtx, typeKey);

    const tinted = (source, color, amount) => {
        const copy = makeCanvas(width, height), paint = copy.getContext('2d');
        paint.drawImage(source, 0, 0);
        paint.globalCompositeOperation = 'source-atop';
        paint.globalAlpha = amount;
        paint.fillStyle = color;
        paint.fillRect(0, 0, width, height);
        return copy;
    };
    // Kaydırılmış kopyaların ortalaması; bağlamın filter özelliği her tarayıcıda yoktur.
    const stamp = (source, frame, row, blur) => {
        const x = frame * width, y = row * height, steps = blur ? BLUR_STEPS : 1;
        target.save();
        target.globalCompositeOperation = 'lighter';
        target.globalAlpha = 1 / steps;
        for (let i = 0; i < steps; i++) {
            const radius = blur * W * SPRITE_SCALE * Math.sqrt(i / steps), angle = i * 2.399963;
            target.drawImage(source, x + Math.cos(angle) * radius, y + Math.sin(angle) * radius);
        }
        target.restore();
    };

    for (let frame = 0; frame < FRAMES; frame++) {
        // Dalga baştan kuyruğa büyür: burun neredeyse sabit, kuyruk ucu en geniş salınımda.
        const bent = makeCanvas(width, height), bentCtx = bent.getContext('2d');
        for (let column = 0; column < width; column++) {
            const back = Math.max(0, (L - (column / SPRITE_SCALE - originX)) / (L * 2.28));
            const shift = sway * back * back * Math.sin(frame / FRAMES * TAU - back * 2.6);
            bentCtx.drawImage(straight, column, 0, 1, height, column, shift * SPRITE_SCALE, 1, height);
        }
        for (const [row, [blur, tint]] of DEPTH_LEVELS.entries()) {
            stamp(tint ? tinted(bent, DEEP_COLOR, tint) : bent, frame, row, blur);
        }
        stamp(tinted(bent, '#f4fdff', 1), frame, GLINT_ROW, 0.12);
        stamp(tinted(bent, '#06283a', 1), frame, SHADOW_ROW, 0.4);
    }
    return { sheet, width, height, originX, originY };
}

function drawSprite(typeKey, row, frame, x, y, heading, scale, alpha) {
    if (alpha < 0.02) return;
    if (!sheets.has(typeKey)) sheets.set(typeKey, bakeSheet(typeKey));
    const { sheet, width, height, originX, originY } = sheets.get(typeKey);
    ctx.save();
    ctx.globalAlpha = Math.min(1, alpha);
    ctx.translate(x, y);
    ctx.rotate(heading);
    ctx.scale(scale, scale);
    ctx.drawImage(sheet, frame * width, row * height, width, height, -originX, -originY, width / SPRITE_SCALE, height / SPRITE_SCALE);
    ctx.restore();
}

// ---- Balığın görünüşü ----
const looks = new WeakMap();
let lastTime = 0;

function updateLook(fish, time, dt, activity) {
    const course = Math.atan2(fish.vy, fish.vx);
    const seed = fish.school.id * 0.737 + fish.schoolIndex * 0.618034;
    let look = looks.get(fish);
    // Görüş alanına yeni giren balık eski yönünden dönerek parlamasın.
    if (!look || time - look.time > 0.5) {
        look = { heading: course, turn: 0, swim: seed * TAU, depth: null, seed: seed % 1, floor: 0, floorAt: -Infinity };
        looks.set(fish, look);
    }
    look.time = time;
    const step = Math.atan2(Math.sin(course - look.heading), Math.cos(course - look.heading)) * (1 - Math.exp(-9 * dt));
    look.heading += step;
    if (dt > 0) look.turn += (Math.abs(step) / dt - look.turn) * (1 - Math.exp(-6 * dt));
    look.swim += dt * (fish.trapped ? 22 : 4 + Math.min(80, Math.hypot(fish.vx, fish.vy)) * 0.17);

    // Sürü katman katman yüzer. Hareketli saatinde yüzeye yaklaşır; ağ toplandıkça balık yukarı çıkar.
    const layer = 0.5 + 0.38 * Math.sin(look.seed * TAU) + 0.22 * Math.sin(time * 0.23 + look.seed * 19);
    const depth = fish.trapped ? 0.35 * (1 - net.pullProgress) : Math.max(0, Math.min(1, layer)) * (1 - 0.6 * activity);
    look.depth = look.depth === null ? depth : look.depth + (depth - look.depth) * (1 - Math.exp(-1.5 * dt));

    if (time - look.floorAt > 1) {
        look.floor = sampleBathymetryDepth(fish.x, fish.y);
        look.floorAt = time;
    }
    return look;
}

// Sıçramanın neresinde olduğu (0-1), sıçramıyorsa null. Hareketli ya da ağda sıkışan balıklar sıçrar.
function jumpPhase(fish, look, time, activity) {
    if (reducedMotion.matches || camera.zoom < DETAIL_ZOOM) return null;
    const eager = fish.trapped ? net.pullProgress > 0.3 : activity > 0.3 && fish.schoolIndex % 3 === 0;
    if (!eager) return null;
    const passed = (time + look.seed * 977) % (fish.trapped ? TRAPPED_JUMP_PERIOD : JUMP_PERIOD);
    return passed < JUMP_SECONDS ? passed / JUMP_SECONDS : null;
}

// Suyu yaran balığın çevresinde açılan halka ve damlalar.
function drawSplash(x, y, age, size) {
    ctx.save();
    ctx.globalAlpha = (1 - age) * 0.8;
    ctx.strokeStyle = ctx.fillStyle = '#f0fcff';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.arc(x, y, size * (0.35 + age * 0.9), 0, TAU);
    ctx.stroke();
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
        const angle = i * 1.05 + x, distance = size * (0.3 + age * (0.8 + i % 3 * 0.25)), drop = 1.5 * (1 - age);
        const dropX = x + Math.cos(angle) * distance, dropY = y + Math.sin(angle) * distance;
        ctx.moveTo(dropX + drop, dropY);
        ctx.arc(dropX, dropY, drop, 0, TAU);
    }
    ctx.fill();
    ctx.restore();
}

export function drawFishSchools(time) {
    const dt = Math.min(0.1, Math.max(0, time - lastTime));
    lastTime = time;
    const left = camera.x - 60, right = camera.x + gameState.viewW / camera.zoom + 60;
    const top = camera.y - 60, bottom = camera.y + gameState.viewH / camera.zoom + 60;
    const now = gameNow(), night = nightLevel(now);
    const sun = (1 - night) * (1 - 0.6 * cloudCover(now));
    const shine = Math.max(sun, night * moonLight(now) * 0.45);
    const detail = smooth01((camera.zoom - DETAIL_ZOOM) / 0.2);

    const activities = new Map(), shown = [];
    for (const fish of gameState.fishes) {
        if (fish.caught || fish.motionVisible === false) continue;
        const { x, y, typeKey } = fish;
        if (x < left || x > right || y < top || y > bottom) continue;
        if (!activities.has(typeKey)) activities.set(typeKey, roomRules.speciesActivity(typeKey, now));
        const activity = activities.get(typeKey), look = updateLook(fish, time, dt, activity);
        shown.push({
            fish, look, jump: jumpPhase(fish, look, time, activity),
            frame: Math.floor(look.swim / TAU * FRAMES) % FRAMES,
            scale: (0.85 + fish.school.sizeRatio * 0.55) * SPECIES_CONFIG[typeKey].scale
        });
    }
    // Üstteki balık alttakini örter.
    shown.sort((a, b) => b.look.depth - a.look.depth);

    if (detail > 0 && sun > 0) {
        for (const { fish, look, frame, scale } of shown) {
            const strength = 0.55 * sun * detail * (1 - smooth01(look.floor / SHADOW_DEPTH));
            const drop = 5 + look.floor * 2.2 * (1 - look.depth * 0.6);
            drawSprite(fish.typeKey, SHADOW_ROW, frame, fish.x + daylight.x * drop, fish.y + daylight.y * drop, look.heading, scale, strength);
        }
    }

    for (const { fish, look, jump, frame, scale } of shown) {
        if (jump !== null) continue;
        const { x, y, typeKey } = fish, { depth, heading } = look;
        const level = detail > 0 ? Math.min(GLINT_ROW - 1, Math.floor(depth * GLINT_ROW)) : 0;
        const size = scale * (1 - depth * 0.14);
        drawSprite(typeKey, level, frame, x, y, heading, size, 1 - depth * (0.2 + 0.24 * detail));
        // Dönen balık yan yatıp gümüş karnını gösterir; parıltı sürünün içinden dalga gibi geçer.
        const wave = Math.max(0, Math.sin(time * 5.5 - (x + y * 0.6) * 0.035 + look.seed * 1.5));
        const glint = shine * smooth01((look.turn - 0.12) / 0.6) * wave * wave * (1 - depth * 0.65);
        drawSprite(typeKey, GLINT_ROW, frame, x, y, heading, size, glint * 0.85);
    }

    for (const { fish, look, jump, frame, scale } of shown) {
        if (jump === null) continue;
        const { x, y, typeKey } = fish;
        const height = Math.sin(jump * Math.PI), splash = fishStyles[typeKey].l * scale * 1.3;
        const lift = height * 11;
        drawSprite(typeKey, SHADOW_ROW, frame, x + daylight.x * lift, y + daylight.y * lift, look.heading, scale, 0.3 * (0.3 + 0.7 * sun));
        // Çıkış ve düşüş sıçratması
        if (jump < 0.45) drawSplash(x, y, jump / 0.45, splash);
        if (jump > 0.7) drawSplash(x, y, (jump - 0.7) / 0.3, splash * 1.25);
        drawSprite(typeKey, 0, frame, x, y - lift * 0.5, look.heading, scale * (1 + height * 0.3), 1);
        drawSprite(typeKey, GLINT_ROW, frame, x, y - lift * 0.5, look.heading, scale * (1 + height * 0.3), shine * height * 0.4);
    }
}
