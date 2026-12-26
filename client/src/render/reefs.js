import { camera } from '../core/entities.js';
import { gameNow, getCalendar } from '../game/calendar.js';
import { SPECIES_CONFIG } from '../game/config.js';
import { isInsideLand } from '../game/geo.js';
import { ctx } from '../ui/dom.js';

// Her resifin rengi ve baskın mercan türü farklıdır. Renkler: gölge, gövde, ışık.
const CORAL = ['#7a3338', '#c2604f', '#e89a7c'];
const AMBER = ['#6f5426', '#b98d48', '#dfc07c'];
const VIOLET = ['#4c3a62', '#80659a', '#b49bc6'];
const MOSS = ['#2f5a4a', '#5f9272', '#a3c492'];
const ROSE = ['#7a3f52', '#b96f7c', '#dfa8a6'];
const LOOKS = {
    liman: { colors: [MOSS, AMBER, CORAL], kinds: ['soft', 'brain', 'branch'] },
    bati: { colors: [AMBER, MOSS], kinds: ['table', 'soft'] },
    hilal: { colors: [CORAL, ROSE, AMBER], kinds: ['branch', 'branch', 'table'] },
    ikiz: { colors: [VIOLET, ROSE], kinds: ['brain', 'soft', 'branch'] },
    yildiz: { colors: [AMBER, CORAL], kinds: ['table', 'branch', 'brain'] },
    parcali: { colors: [MOSS, VIOLET, ROSE], kinds: ['brain', 'brain', 'table'] },
    sarmal: { colors: [ROSE, VIOLET, CORAL], kinds: ['soft', 'branch'] }
};
const SPRITE = 128;
const SPRITE_RADIUS = 52;
const OVERVIEW = 768;
const OVERVIEW_ZOOM = 0.3;
const CELL = 48;

function randomFrom(seed) {
    let state = seed >>> 0;
    return () => {
        state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
        return state / 4294967296;
    };
}

function blob(paint, radius, wobble, phase) {
    paint.beginPath();
    for (let i = 0; i <= 40; i++) {
        const angle = i / 40 * Math.PI * 2;
        const edge = radius * (1 + wobble * Math.sin(angle * 3 + phase) + wobble * 0.6 * Math.cos(angle * 5 - phase));
        paint.lineTo(Math.cos(angle) * edge, Math.sin(angle) * edge);
    }
    paint.closePath();
}

const painters = {
    branch(paint, s, [dark, body, light], random) {
        const twigs = [];
        const grow = (x, y, angle, length, width) => {
            const endX = x + Math.cos(angle) * length, endY = y + Math.sin(angle) * length;
            twigs.push([x, y, endX, endY, width]);
            if (width < s * 0.045) return;
            const count = random() < 0.35 ? 3 : 2;
            for (let i = 0; i < count; i++) {
                grow(endX, endY, angle + (i - (count - 1) / 2) * 0.75 + (random() - 0.5) * 0.3, length * 0.7, width * 0.72);
            }
        };
        for (let i = 0; i < 7; i++) grow(0, 0, i / 7 * Math.PI * 2 + random() * 0.4, s * 0.33, s * 0.15);
        paint.lineCap = 'round';
        for (const [scale, color] of [[1.5, dark], [1, body], [0.38, light]]) {
            paint.strokeStyle = color;
            for (const [x, y, endX, endY, width] of twigs) {
                paint.lineWidth = width * scale;
                paint.beginPath();
                paint.moveTo(x, y);
                paint.lineTo(endX, endY);
                paint.stroke();
            }
        }
    },
    brain(paint, s, [dark, body, light], random) {
        const shade = paint.createRadialGradient(-s * 0.3, -s * 0.3, 0, 0, 0, s);
        shade.addColorStop(0, light);
        shade.addColorStop(0.6, body);
        shade.addColorStop(1, dark);
        paint.fillStyle = shade;
        blob(paint, s * 0.93, 0.05, random() * 6);
        paint.fill();
        paint.clip();
        paint.strokeStyle = dark;
        paint.globalAlpha = 0.7;
        paint.lineWidth = s * 0.05;
        for (let row = -7; row < 8; row++) {
            paint.beginPath();
            for (let i = -10; i <= 10; i++) {
                paint.lineTo(i * s * 0.1, row * s * 0.15 + Math.sin(i * 0.95 + row * 1.9) * s * 0.075);
            }
            paint.stroke();
        }
    },
    table(paint, s, [dark, body, light], random) {
        const phase = random() * 6;
        paint.fillStyle = dark;
        blob(paint, s, 0.08, phase);
        paint.fill();
        paint.fillStyle = body;
        blob(paint, s * 0.9, 0.08, phase);
        paint.fill();
        paint.strokeStyle = light;
        paint.globalAlpha = 0.65;
        paint.lineWidth = s * 0.035;
        for (let i = 0; i < 34; i++) {
            const angle = i / 34 * Math.PI * 2;
            const from = s * (0.12 + 0.28 * random()), to = s * (0.68 + 0.17 * random());
            paint.beginPath();
            paint.moveTo(Math.cos(angle) * from, Math.sin(angle) * from);
            paint.lineTo(Math.cos(angle + 0.07) * to, Math.sin(angle + 0.07) * to);
            paint.stroke();
        }
    },
    soft(paint, s, [dark, body, light], random) {
        for (let i = 0; i < 26; i++) {
            const angle = random() * Math.PI * 2, distance = s * 0.8 * Math.sqrt(random());
            const size = s * (0.13 + 0.1 * random());
            const x = Math.cos(angle) * distance, y = Math.sin(angle) * distance;
            for (const [offset, scale, color] of [[0.22, 1, dark], [0, 0.9, body], [-0.25, 0.38, light]]) {
                paint.fillStyle = color;
                paint.beginPath();
                paint.arc(x + size * offset, y + size * offset, size * scale, 0, Math.PI * 2);
                paint.fill();
            }
        }
    }
};

function makeSprite(kind, colors, seed) {
    const sprite = document.createElement('canvas');
    sprite.width = sprite.height = SPRITE;
    const paint = sprite.getContext('2d');
    const random = randomFrom(seed);
    paint.translate(SPRITE / 2, SPRITE / 2);
    paint.fillStyle = 'rgba(3, 40, 48, .34)';
    paint.save();
    paint.translate(6, 8);
    blob(paint, SPRITE_RADIUS * 0.97, 0.08, 1);
    paint.fill();
    paint.restore();
    paint.save();
    painters[kind](paint, SPRITE_RADIUS, colors, random);
    paint.restore();
    // Mercan su altında kaldığı için renkler suya yaklaştırılır.
    paint.globalCompositeOperation = 'source-atop';
    paint.fillStyle = 'rgba(8, 112, 124, .28)';
    paint.fillRect(-SPRITE / 2, -SPRITE / 2, SPRITE, SPRITE);
    return sprite;
}

function buildReef(reef, order) {
    const look = LOOKS[reef.id];
    const random = randomFrom(9157 + order * 7919);
    const sprites = look.colors.flatMap((colors, c) => look.kinds.map((kind, k) => makeSprite(kind, colors, 31 + order * 97 + c * 13 + k)));
    const reach = Math.max(reef.rx, reef.ry) * 1.3;
    const colonies = [];
    for (let y = reef.y - reach; y < reef.y + reach; y += CELL) {
        for (let x = reef.x - reach; x < reef.x + reach; x += CELL) {
            const px = x + (random() - 0.5) * CELL * 0.9, py = y + (random() - 0.5) * CELL * 0.9;
            const chance = random(), large = random(), pick = random();
            const density = reefRules.coral(reef, px, py);
            if (density < 0.06) continue;
            // Mercanlar kümelenir, aralarda kumluk kalır.
            const patch = 0.5 + 0.5 * Math.sin(px / 210 + Math.sin(py / 170) * 1.7) * Math.cos(py / 240);
            if (chance > (0.12 + density) * (0.3 + patch)) continue;
            if ([[0, 0], [90, 0], [-90, 0], [0, 90], [0, -90]].some(([dx, dy]) => isInsideLand(px + dx, py + dy))) continue;
            const hue = (Math.sin(px / 330 + order) + Math.cos(py / 290)) * 0.25 + 0.5;
            const index = Math.floor((hue * 0.75 + pick * 0.25) * sprites.length) % sprites.length;
            colonies.push({ x: px, y: py, size: 13 + large * large * 30, angle: pick * Math.PI * 2, sprite: sprites[index] });
        }
    }
    colonies.sort((a, b) => b.size - a.size);

    const overview = document.createElement('canvas');
    overview.width = overview.height = OVERVIEW;
    const paint = overview.getContext('2d');
    paint.scale(OVERVIEW / (reach * 2), OVERVIEW / (reach * 2));
    paint.translate(reach - reef.x, reach - reef.y);
    for (const colony of colonies) paintColony(paint, colony);
    return { reef, reach, colonies, overview };
}

function paintColony(paint, { x, y, size, angle, sprite }) {
    const scale = size / SPRITE_RADIUS;
    paint.save();
    paint.translate(x, y);
    paint.rotate(angle);
    paint.drawImage(sprite, -SPRITE / 2 * scale, -SPRITE / 2 * scale, SPRITE * scale, SPRITE * scale);
    paint.restore();
}

const built = new Map();

export function drawReefs(left, top, right, bottom) {
    for (const [order, reef] of reefRules.reefs.entries()) {
        const range = Math.max(reef.rx, reef.ry) * 1.3;
        if (reef.x + range < left || reef.x - range > right || reef.y + range < top || reef.y - range > bottom) continue;
        if (!built.has(reef.id)) built.set(reef.id, buildReef(reef, order));
        const { reach, colonies, overview } = built.get(reef.id);
        if (camera.zoom < OVERVIEW_ZOOM) {
            ctx.drawImage(overview, reef.x - reach, reef.y - reach, reach * 2, reach * 2);
            continue;
        }
        for (const colony of colonies) {
            const { x, y, size } = colony;
            if (x + size < left || x - size > right || y + size < top || y - size > bottom) continue;
            paintColony(ctx, colony);
        }
    }
}

export function drawReefLabels(left, top, right, bottom) {
    const now = gameNow();
    const closed = reefRules.closedIds(reefRules.monthIndex(now));
    const px = 1 / camera.zoom;
    ctx.save();
    ctx.textAlign = 'center';
    ctx.lineJoin = 'round';
    for (const reef of reefRules.reefs) {
        const range = Math.max(reef.rx, reef.ry) * 1.1;
        if (reef.x + range < left || reef.x - range > right || reef.y + range < top || reef.y - range > bottom) continue;
        const banned = closed.includes(reef.id);
        if (banned) {
            ctx.beginPath();
            ctx.ellipse(reef.x, reef.y, reef.rx * 1.1, reef.ry * 1.1, reef.angle, 0, Math.PI * 2);
            ctx.fillStyle = 'rgba(239, 68, 68, .2)';
            ctx.fill();
            ctx.strokeStyle = 'rgba(254, 202, 202, .85)';
            ctx.lineWidth = 2 * px;
            ctx.setLineDash([10 * px, 7 * px]);
            ctx.stroke();
            ctx.setLineDash([]);
        }
        const fish = `${SPECIES_CONFIG[reef.main].name} bol · ${SPECIES_CONFIG[reef.second].name}`;
        const lines = [[reef.name, 14, '#f0fdfa'], [banned ? `AV YASAĞI · ${getCalendar(now).month}` : fish, 12, banned ? '#fecaca' : '#a7f3d0']];
        for (const [index, [text, size, color]] of lines.entries()) {
            const y = reef.y + index * 17 * px;
            ctx.font = `bold ${size * px}px Inter, sans-serif`;
            ctx.strokeStyle = banned ? '#451a1a' : '#082f3a';
            ctx.lineWidth = 3 * px;
            ctx.strokeText(text, reef.x, y);
            ctx.fillStyle = color;
            ctx.fillText(text, reef.x, y);
        }
    }
    ctx.restore();
}
