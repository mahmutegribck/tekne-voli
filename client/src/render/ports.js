import { camera } from '../core/entities.js';
import { playerState } from '../core/state.js';
import { harborBerths, LOCAL_BOAT_SCALE, ownsBoat } from '../game/config.js';
import {
    HARBOR_ANGLE, HARBOR_BREAKWATERS, HARBOR_PIERS, HARBOR_PORT, HARBOR_QUAY, HARBOR_SOLIDS, PORT_RADIUS
} from '../game/world.js';
import { drawFloatingBoat, idleSway } from './boat-motion.js';
import { addShadow, boxCorners, localShadow, warmSurface } from './daylight.js';
import { ctx } from '../ui/dom.js';

// Sabit yapılar bir kez görsele çizilir. Ekran ölçeğinin bir üst kademesi kullanıldığı için
// görsel büyütülmez, yakınlaştırınca bulanıklaşmaz.
const sprites = new Map();
const MIN_SPRITE_SCALE = 1 / 16;
// Bu ölçeğin üstünde liman görseli çok bellek tutar; liman doğrudan çizilir.
const HARBOR_SPRITE_MAX_SCALE = 2;
const HARBOR_BOUNDS = [-660, -170, 1335, 1120];

function drawSprite(name, [x, y, width, height], screenScale, paintSprite) {
    const scale = Math.max(MIN_SPRITE_SCALE, 2 ** Math.ceil(Math.log2(screenScale)));
    const key = `${name}:${scale}`;
    let sprite = sprites.get(key);
    if (!sprite) {
        sprite = document.createElement('canvas');
        sprite.width = Math.ceil(width * scale);
        sprite.height = Math.ceil(height * scale);
        const paint = sprite.getContext('2d');
        paint.scale(scale, scale);
        paint.translate(-x, -y);
        paintSprite(paint);
        sprites.set(key, sprite);
    }
    ctx.drawImage(sprite, x, y, sprite.width / scale, sprite.height / scale);
}

const isVisible = (x, y, reach, [left, top, right, bottom]) =>
    x + reach >= left && x - reach <= right && y + reach >= top && y - reach <= bottom;

// Gölgesi saate göre uzayan yapılar: [kutu, yükseklik]. Alçaklar suya, yüksekler rıhtıma da gölge düşürür.
const HARBOR_BUILDINGS = [-335, -75, 170].map(x => [x, -53, 152, 92]);
const HARBOR_LOW = HARBOR_SOLIDS.map(box => [box, 13]), HARBOR_HIGH = HARBOR_BUILDINGS.map(box => [box, 26]);
const STATION_LOW = [[[-80, -52, 160, 104], 10]], STATION_HIGH = [[[-66, -43, 62, 28], 12]];
const BUILDING_WIDTHS = { store: 66, hall: 96, wholesaler: 78, ice: 68, coop: 74, nets: 64, yard: 94 };
const EVERYWHERE = [-3000, -3000, 6000, 6000];

// Çizimin kendi eksenlerinde çağrılır. Gölge, düşüren kutuların üstüne binmez.
function drawShadows(blocks) {
    const [dx, dy] = localShadow(ctx), path = new Path2D(), outside = new Path2D();
    outside.rect(...EVERYWHERE);
    ctx.save();
    for (const [box, height] of blocks) {
        addShadow(path, boxCorners(box), dx * height, dy * height);
        // Kutular üst üste binebildiği için her biri ayrı kesilir.
        const hole = new Path2D(outside);
        hole.rect(...box);
        ctx.clip(hole, 'evenodd');
    }
    ctx.fillStyle = '#0b233666';
    ctx.fill(path);
    ctx.restore();
}

function warmBlocks(blocks) {
    const path = new Path2D();
    for (const [box] of blocks) path.rect(...box);
    warmSurface(ctx, () => ctx.fill(path));
}

function paintHarbor(paint, detailed) {
    paint.fillStyle = '#9a9588';
    paint.fillRect(...HARBOR_QUAY);
    paint.fillStyle = '#c8bfa9';
    paint.fillRect(-565, 88, 1130, 16);
    for (const [left, top, width, height] of HARBOR_BREAKWATERS) {
        paint.fillStyle = '#77766c';
        paint.fillRect(left, top, width, height);
        for (let y = top + 4; detailed && y < top + height - 8; y += 23) {
            for (let x = left + 4; x < left + width - 9; x += 23) {
                const shade = Math.abs((x * 7 + y * 11) % 37);
                paint.fillStyle = `hsl(38 13% ${38 + shade}%)`;
                paint.beginPath();
                paint.ellipse(x + 9, y + 8, 9, 7, shade / 11, 0, Math.PI * 2);
                paint.fill();
            }
        }
        paint.fillStyle = '#bcb39e';
        if (height > width) paint.fillRect(left + 32, top, 24, height);
        else paint.fillRect(left, top + 32, width, 24);
    }
    for (const [x, color] of [[-283, '#e8554d'], [283, '#47d6a0']]) {
        paint.fillStyle = '#293d44';
        paint.fillRect(x - 10, 878, 20, 20);
        paint.fillStyle = color;
        paint.fillRect(x - 6, 882, 12, 12);
    }
    for (const [left, top, width, height] of HARBOR_PIERS) {
        paint.fillStyle = '#535049';
        paint.fillRect(left, top, width, height);
        paint.fillStyle = '#b69a73';
        paint.fillRect(left + 5, top, width - 10, height - 5);
        paint.fillStyle = '#79624d';
        for (let y = top + 12; y < top + height - 6; y += 10) paint.fillRect(left + 5, y, width - 10, 1.5);
    }
    for (const [buildingX] of HARBOR_BUILDINGS) {
        paint.fillStyle = '#4d4b44';
        paint.fillRect(buildingX, -53, 152, 92);
        paint.fillStyle = '#d6c9ad';
        paint.fillRect(buildingX + 4, -49, 144, 87);
        paint.fillStyle = '#70807c';
        paint.fillRect(buildingX + 4, -49, 144, 64);
        paint.fillStyle = '#a0aaa0';
        paint.fillRect(buildingX + 4, -20, 144, 4);
    }
    paint.fillStyle = '#263634';
    for (const { berthY, cleatX } of harborBerths) {
        for (const offset of [-16, 16]) paint.fillRect(cleatX - 3, berthY + offset - 4, 6, 8);
    }
}

export function drawPersonalHarbor(left, top, right, bottom, waveTime) {
    const view = [left, top, right, bottom];
    const { shoreX, shoreY } = HARBOR_PORT;
    if (!isVisible(shoreX, shoreY, Math.hypot(680, 960), view)) return;

    const screenScale = ctx.getTransform().a;
    const detailed = camera.zoom >= 0.18;
    ctx.save();
    ctx.translate(shoreX, shoreY);
    ctx.rotate(HARBOR_ANGLE);
    ctx.scale(1, -1);
    drawShadows(HARBOR_LOW);
    if (screenScale > HARBOR_SPRITE_MAX_SCALE) paintHarbor(ctx, detailed);
    else drawSprite(`harbor:${detailed}`, HARBOR_BOUNDS, screenScale, paint => paintHarbor(paint, detailed));
    drawShadows(HARBOR_HIGH);
    warmBlocks([...HARBOR_LOW, ...HARBOR_HIGH]);

    for (const { length, side, berthY, cleatX, bowX: restBowX, boatX: restBoatX } of harborBerths) {
        if (!ownsBoat(length) || length === playerState.boatLengthMeters) continue;

        const drift = Math.sin(waveTime * 1.3 + length) * 2;
        const bowX = restBowX + drift;
        const boatX = restBoatX + drift;
        const boatY = berthY + Math.sin(waveTime + length) * 2;
        ctx.lineCap = 'round';
        ctx.beginPath();
        for (const offset of [-16, 16]) {
            ctx.moveTo(cleatX, berthY + offset);
            ctx.quadraticCurveTo((cleatX + bowX) / 2, (berthY + boatY + offset) / 2 + 4,
                bowX + side * 4, boatY);
        }
        ctx.lineWidth = 3.5;
        ctx.strokeStyle = '#233334';
        ctx.stroke();
        ctx.lineWidth = 1.7;
        ctx.strokeStyle = '#eee0bd';
        ctx.stroke();

        ctx.save();
        ctx.translate(boatX, boatY);
        if (side > 0) ctx.rotate(Math.PI);
        ctx.scale(LOCAL_BOAT_SCALE, LOCAL_BOAT_SCALE);
        drawFloatingBoat(ctx, length, playerState.boatPaints[length], 0, { roll: idleSway(waveTime * 1.1 + length * 2) * 0.14 });
        ctx.restore();
    }
    ctx.restore();
}

// Her tesis kıyı yönüne göre döner; servis alanı ve yanaşma koordinatları değişmez.
export function drawServicePort(port, left, top, right, bottom) {
    const view = [left, top, right, bottom];
    if (port.floating) {
        drawStation(port, view);
        return;
    }
    const angle = Math.atan2(port.y - port.shoreY, port.x - port.shoreX);
    const distance = Math.hypot(port.x - port.shoreX, port.y - port.shoreY);
    const length = distance / 1.25;
    const reach = Math.max(96, length * 0.72 + 20);
    if (isVisible(port.shoreX, port.shoreY, Math.hypot(reach, 80) * 1.25, view)) {
        const screenScale = ctx.getTransform().a * 1.25;
        ctx.save();
        ctx.translate(port.shoreX, port.shoreY);
        ctx.rotate(angle);
        ctx.scale(1.25, 1.25);
        const width = BUILDING_WIDTHS[port.building] ?? BUILDING_WIDTHS[port.type];
        const pier = [[[-8, -21, length * 0.72 + 16, 42], 8]];
        const building = width ? [[[-36, -width / 2 - 3, 55, width + 6], 14]] : [];
        drawShadows(pier);
        drawSprite(`${port.shoreX}:${port.shoreY}`, [-40, -80, reach + 40, 140], screenScale, paint => paintServicePort(paint, port, length));
        drawShadows(building);
        warmBlocks([...pier, ...building]);
        ctx.restore();
    }
}

// Yüzer istasyonların hepsi aynı görseli kullanır.
function drawStation({ x, y }, view) {
    if (!isVisible(x, y, 110, view)) return;
    ctx.save();
    ctx.translate(x, y);
    drawShadows(STATION_LOW);
    drawSprite('station', [-90, -70, 180, 140], ctx.getTransform().a, paintStation);
    drawShadows(STATION_HIGH);
    warmBlocks([...STATION_LOW, ...STATION_HIGH]);
    ctx.restore();
}

function paintStation(paint) {
    const box = (color, x, y, width, height) => { paint.fillStyle = color; paint.fillRect(x, y, width, height); };
    const disc = (color, x, y, radius) => { paint.fillStyle = color; paint.beginPath(); paint.arc(x, y, radius, 0, Math.PI * 2); paint.fill(); };
    // Güverteyi taşıyan dubalar ve usturmaçalar.
    for (const x of [-66, -22, 22, 66]) {
        for (const y of [-52, 52]) { disc('#263544', x, y, 12); disc('#e07b39', x, y, 9); disc('#f3b27a', x, y, 4); }
    }
    box('#3f4a50', -80, -52, 160, 104);
    box('#a9b0aa', -76, -48, 152, 96);
    for (let x = -57; x < 76; x += 19) box('#8a938f', x, -48, 1.5, 96);
    paint.strokeStyle = '#ead59a'; paint.lineWidth = 2; paint.strokeRect(-72, -44, 144, 88);
    // Alım kulübesi ve balık kasaları.
    box('#253442', -66, -43, 62, 28);
    box('#c96f3b', -64, -41, 58, 24);
    for (let x = -56; x < -8; x += 9) box('#a95a2e', x, -41, 1.5, 24);
    for (const [x, color] of [[4, '#9ed8c4'], [22, '#60a5a0'], [40, '#9ed8c4']]) { box('#263746', x - 1, -40, 16, 14); box(color, x, -39, 14, 12); }
    // Mazot tankları, boru ve pompa.
    box('#475569', -46, 27, 84, 4);
    for (const x of [-50, -22]) { disc('#253442', x, 29, 13); disc('#e8edf0', x, 29, 11); disc('#f59e0b', x, 29, 5); }
    box('#253442', 33, 18, 18, 22); box('#dc2626', 35, 20, 14, 18); box('#fef3c7', 38, 23, 8, 5);
}

function paintServicePort(paint, port, length) {
    // İskele ve bağlama babaları.
    paint.fillStyle = '#3f3028';
    paint.fillRect(-8, -21, length * 0.72 + 16, 42);
    paint.fillStyle = '#b98b5e';
    paint.fillRect(-4, -16, length * 0.72 + 8, 32);
    paint.strokeStyle = '#805c40';
    paint.lineWidth = 2;
    for (let x = 6; x < length * 0.72; x += 13) {
        paint.beginPath(); paint.moveTo(x, -16); paint.lineTo(x, 16); paint.stroke();
    }
    paint.fillStyle = '#263544';
    for (const x of [10, length * 0.6]) {
        paint.beginPath(); paint.arc(x, -14, 3, 0, Math.PI * 2); paint.arc(x, 14, 3, 0, Math.PI * 2); paint.fill();
    }
    // Kauçuk usturmaçalar ve iskele kenarındaki güvenlik şeridi.
    paint.fillStyle = '#222e32';
    for (let x = 18; x < length * 0.72; x += 24) {
        for (const side of [-1, 1]) {
            paint.beginPath(); paint.ellipse(x, side * 22, 5, 3, 0, 0, Math.PI * 2); paint.fill();
        }
    }
    paint.strokeStyle = '#ead59a'; paint.lineWidth = 1;
    paint.beginPath(); paint.moveTo(0, -11); paint.lineTo(length * 0.72, -11); paint.moveTo(0, 11); paint.lineTo(length * 0.72, 11); paint.stroke();

    // Kıyıdaki bina, her limanın faaliyetini yansıtan bir çatıya sahiptir.
    const building = (roof, wall) => {
        const width = BUILDING_WIDTHS[port.building] ?? BUILDING_WIDTHS[port.type];
        paint.fillStyle = '#253442'; paint.fillRect(-36, -width / 2 - 3, 55, width + 6);
        paint.fillStyle = wall; paint.fillRect(-32, -width / 2, 48, width);
        paint.fillStyle = roof; paint.fillRect(-35, -width / 2, 30, width);
        paint.strokeStyle = 'rgba(33, 48, 53, 0.35)'; paint.lineWidth = 1;
        for (let y = -width / 2 + 7; y < width / 2; y += 9) { paint.beginPath(); paint.moveTo(-35, y); paint.lineTo(-5, y); paint.stroke(); }
        paint.fillStyle = '#e8f4f3';
        for (let y = -width / 2 + 8; y < width / 2 - 4; y += 18) paint.fillRect(2, y, 8, 8);
    };
    const crate = (x, y, color) => {
        paint.fillStyle = '#263746'; paint.fillRect(x - 1, y - 1, 17, 15);
        paint.fillStyle = color; paint.fillRect(x, y, 15, 13);
        paint.strokeStyle = '#ffffff88'; paint.lineWidth = 1; paint.strokeRect(x + 3, y + 3, 9, 7);
    };
    const circle = (x, y, radius, color) => {
        paint.fillStyle = color; paint.beginPath(); paint.arc(x, y, radius, 0, Math.PI * 2); paint.fill();
    };
    if (port.building === 'store') {
        building('#b45336', '#f1dfbb');
        for (let i = 0; i < 3; i++) crate(24 + i * 17, -28, '#d69c49');
        paint.fillStyle = '#facc15'; paint.fillRect(28, 20, 35, 5);
    } else if (port.building === 'hall') {
        building('#158f80', '#d9f1e7');
        for (let i = 0; i < 4; i++) crate(25 + i * 16, -37, i % 2 ? '#60a5a0' : '#9ed8c4');
        for (let i = 0; i < 3; i++) crate(32 + i * 17, 25, '#c5e4d9');
    } else if (port.building === 'wholesaler') {
        building('#9f496b', '#f4d8cc');
        for (let i = 0; i < 3; i++) crate(25 + i * 17, 23, '#c27883');
        paint.fillStyle = '#eab56a'; paint.fillRect(32, -33, 42, 10);
        paint.fillStyle = '#fff0cf'; paint.fillRect(38, -30, 8, 4); paint.fillRect(54, -30, 8, 4);
    } else if (port.type === 'ice') {
        building('#3286aa', '#d8f4fa');
        for (let i = 0; i < 3; i++) crate(26 + i * 17, -27, '#9ee9f4');
        paint.strokeStyle = '#e3fbff'; paint.lineWidth = 3;
        paint.beginPath(); paint.moveTo(52, 17); paint.lineTo(52, 35); paint.moveTo(43, 26); paint.lineTo(61, 26); paint.moveTo(46, 20); paint.lineTo(58, 32); paint.moveTo(58, 20); paint.lineTo(46, 32); paint.stroke();
    } else if (port.type === 'coop') {
        building('#ad6343', '#f6e4c1');
        circle(37, -27, 10, '#a4774f'); circle(58, -27, 10, '#a4774f');
        circle(37, -27, 6, '#ddbd80'); circle(58, -27, 6, '#ddbd80');
        paint.fillStyle = '#ebc46e'; paint.fillRect(28, 23, 40, 9);
    } else if (port.type === 'nets') {
        building('#287e83', '#d3e5d9');
        paint.strokeStyle = '#d6e4c5'; paint.lineWidth = 2;
        for (let i = 0; i < 4; i++) {
            paint.beginPath(); paint.moveTo(28 + i * 12, -32); paint.lineTo(48 + i * 12, -17); paint.moveTo(28 + i * 12, -17); paint.lineTo(48 + i * 12, -32); paint.stroke();
        }
        circle(45, 29, 12, '#365d62'); circle(45, 29, 7, '#b7ded4'); circle(45, 29, 3, '#365d62');
    } else if (port.type === 'yard') {
        building('#67558f', '#d8d0c2');
        paint.strokeStyle = '#e6b65f'; paint.lineWidth = 6;
        paint.beginPath(); paint.moveTo(35, -35); paint.lineTo(35, -72); paint.lineTo(76, -72); paint.lineTo(76, -55); paint.stroke();
        paint.strokeStyle = '#374151'; paint.lineWidth = 2;
        paint.beginPath(); paint.moveTo(76, -55); paint.lineTo(76, -42); paint.stroke();
        paint.fillStyle = '#475569'; paint.fillRect(28, 24, 46, 7);
        paint.fillStyle = '#c6a56f'; paint.fillRect(37, 19, 28, 5);
    }
}

// Bulut gölgesi tabelayı karartmasın diye limanın kendisinden ayrı, daha sonra çizilir.
export function drawPortMarker(port, left, top, right, bottom) {
    const labelScale = Math.max(1, 12 / (19 * Math.max(0.01, camera.zoom)));
    if (!isVisible(port.x, port.y, Math.max(port.radius ?? PORT_RADIUS, 120 * labelScale), [left, top, right, bottom])) return;
    // İşaret daima okunur kalır ve teknenin yanaşma alanını gösterir.
    ctx.save();
    ctx.beginPath(); ctx.arc(port.x, port.y, port.radius ?? PORT_RADIUS, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(15,23,42,0.12)';
    ctx.fill();
    ctx.strokeStyle = port.color; ctx.lineWidth = 2; ctx.setLineDash([8, 7]); ctx.stroke(); ctx.setLineDash([]);
    ctx.font = `bold ${19 * labelScale}px Inter, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const labelWidth = ctx.measureText(port.sign).width + 24 * labelScale;
    ctx.fillStyle = '#0f172af2'; ctx.fillRect(port.x - labelWidth / 2, port.y - 13 * labelScale, labelWidth, 26 * labelScale);
    ctx.strokeStyle = port.color; ctx.lineWidth = 2 * labelScale;
    ctx.strokeRect(port.x - labelWidth / 2, port.y - 13 * labelScale, labelWidth, 26 * labelScale);
    ctx.fillStyle = '#ffffff'; ctx.fillText(port.sign, port.x, port.y);
    ctx.restore();
}
