// Ağ çizimi. Efektler yalnızca görüntüdür; av alanını belirleyen net.points hiçbir yerde değiştirilmez.
import { boat, camera, net } from '../core/entities.js';
import { gameState, playerState } from '../core/state.js';
import { BOAT_HULL_LENGTH, LOCAL_BOAT_SCALE, NET_TYPES, ROOM_BOAT_SCALE } from '../game/config.js';
import { smooth01 } from '../game/geo.js';
import { session } from '../net/session.js';
import { ctx } from '../ui/dom.js';

const THROW_SECONDS = 0.42;
const SPLASH_SECONDS = 0.9;
// Tek karede bundan çok nokta çıkarsa ağ yeni görülmüştür (odaya giriş, kapalı ekran); sıçrama gösterilmez.
const MAX_THROWS_PER_FRAME = 6;
const FLOAT_ZOOM = 0.22;
const SPLASH_ZOOM = 0.35;
const CLOSE_RADIUS = 46;
const MIN_CLOSE_LENGTH = 140;
const CLOSE_LINE_SECONDS = 0.35;
const CLOSE_FILL_SECONDS = 0.7;
const CINCH_SECONDS = 1;
const CINCH_PERIOD = 1.3;

// Tekne başına döküm durumu. Sıralar seyreltilmemiş ağa göredir: thrown[i], i. noktanın kıçtan çıktığı andır.
const tracks = new Map();
let frameNets = [];

const hullLength = (length, scale) => (BOAT_HULL_LENGTH[length] ?? 24) * scale;
const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

function netColor(species = []) {
    return Object.values(NET_TYPES).find(type => type.species.join() === species.join())?.color ?? '#67e8f9';
}

// 100 noktayı aşan ağ odaya iki noktada bir gönderilir (start.js netStep).
function sampleStep(points) {
    if (points.length <= 50) return 1;
    let length = 0;
    for (let i = 1; i < points.length; i++) length += distance(points[i - 1], points[i]);
    return length / (points.length - 1) > 27 ? 2 : 1;
}

function collectNets() {
    const nets = [];
    if (net.points.length > 0) {
        nets.push({
            id: boat, x: boat.x, y: boat.y, heading: boat.angle, hull: hullLength(playerState.boatLengthMeters, LOCAL_BOAT_SCALE),
            points: net.points.map(({ x, y }) => [x, y]), tears: net.tears,
            joined: net.partner !== null, deploying: gameState.phase === 'DEPLOYING', waiting: gameState.haulPending && net.pullProgress === 0, color: NET_TYPES[playerState.activeNet].color
        });
    }
    for (const player of session.players) {
        if (player.net.length === 0) continue;
        nets.push({
            id: player.id, x: player.x, y: player.y, heading: player.heading, hull: hullLength(player.length, ROOM_BOAT_SCALE),
            points: player.net, tears: new Set(player.tears),
            // Ortak halkada iki ağın uçları birbirine bağlıdır; kendi başlangıcına çizgi çekilmez.
            joined: player.name === net.partner, deploying: player.deploying === true, color: netColor(player.netSpecies)
        });
    }
    return nets;
}

function trackNet(item, time) {
    const { points, deploying } = item;
    let track = tracks.get(item.id);
    if (!track || (deploying && distance(track.start, points[0]) > 0.01)) {
        track = { start: points[0], thrown: [], step: sampleStep(points), points, time, deploying, closedAt: -Infinity, cinch: { at: -Infinity, strength: 0 } };
        tracks.set(item.id, track);
    }
    const closed = track.deploying && !deploying;
    track.deploying = deploying;
    if (deploying || closed) track.step = item.id === boat ? 1 : sampleStep(points);
    if (closed) {
        track.closedAt = time;
        track.cinch = { at: time, strength: 1 };
    } else if (item.waiting && time - track.cinch.at >= CINCH_PERIOD) {
        // Av onayı gecikirse ağ donuk kalmasın diye dalga hafifçe yinelenir.
        track.cinch = { at: time, strength: 0.55 };
    }
    if (deploying) {
        track.points = points;
        throwPoints(item, track, time);
    } else if (item.id === boat || track.points.length !== points.length) {
        track.points = points;
    } else {
        // Başka oyuncunun toplanan ağı sunucu yanıtları arasında yumuşatılır.
        const blend = 1 - Math.exp(-8 * Math.min(0.1, time - track.time));
        track.points = track.points.map((point, index) => mix(point, points[index], blend));
    }
    track.time = time;
    return track;
}

// Noktalar teknenin merkezinden kaydedilir; tekne boyu kadar geride kalınca kıçtan atılmış sayılır.
function throwPoints({ x, y, heading, hull, points }, track, time) {
    let last = points.length - 1;
    let behind = distance([x, y], points[last]);
    while (last >= 0 && behind < hull) {
        last--;
        if (last >= 0) behind += distance(points[last], points[last + 1]);
    }
    const count = last < 0 ? 0 : last * track.step + 1;
    const settled = count - track.thrown.length > MAX_THROWS_PER_FRAME;
    const deck = [x - Math.cos(heading) * hull * 0.7, y - Math.sin(heading) * hull * 0.7];
    while (track.thrown.length < count) track.thrown.push({ at: settled ? -Infinity : time, deck });
}

function swayPoints(points, step, time, wind, gust, angle) {
    const height = 0.8 + wind * 2.8;
    const cos = Math.cos(angle), sin = Math.sin(angle);
    return points.map(([x, y], index) => {
        const phase = index * step * 0.42;
        const along = Math.sin(time * 1.3 + gust - phase) * height;
        const across = Math.sin(time * 0.9 + phase * 1.7) * height * 0.45;
        return [x + cos * along - sin * across, y + sin * along + cos * across];
    });
}

// Büzülme dalgasının her noktadaki gücü. Dalga teknenin yanından iki yöne çıkar, karşıda buluşur.
function cinchLevels(count, { at, strength }, time) {
    const progress = (time - at) / CINCH_SECONDS;
    if (progress >= 1) return null;
    const front = progress * 1.15;
    const fade = strength * smooth01((1 - progress) * 5);
    return Array.from({ length: count }, (_, index) => {
        const along = index / (count - 1);
        return fade * Math.exp(-(((Math.min(along, 1 - along) * 2 - front) / 0.11) ** 2));
    });
}

function cinchPoints(points, levels) {
    const x = points.reduce((sum, point) => sum + point[0], 0) / points.length;
    const y = points.reduce((sum, point) => sum + point[1], 0) / points.length;
    return points.map((point, index) => {
        const reach = distance(point, [x, y]);
        return reach > 0 ? mix(point, [x, y], levels[index] * Math.min(18, reach * 0.14) / reach) : point;
    });
}

function drawCinch(points, levels, tears) {
    ctx.lineCap = 'round';
    for (let i = 1; i < points.length; i++) {
        const level = (levels[i - 1] + levels[i]) / 2;
        if (level < 0.06 || tears.has(i)) continue;
        ctx.strokeStyle = `rgba(240, 253, 255, ${0.85 * level})`;
        ctx.lineWidth = 3 + 3.5 * level;
        ctx.beginPath();
        ctx.moveTo(...points[i - 1]);
        ctx.lineTo(...points[i]);
        ctx.stroke();
    }
    ctx.lineCap = 'butt';
}

function strokeRope({ color, tears, deploying, joined }, points, { tail, closing = 1 }) {
    ctx.beginPath();
    ctx.moveTo(...points[0]);
    // Yırtılan parçada mantar yakada boşluk kalır.
    for (let i = 1; i < points.length; i++) ctx[tears.has(i) ? 'moveTo' : 'lineTo'](...points[i]);
    if (!deploying && !joined) ctx.lineTo(...mix(points.at(-1), points[0], closing));
    else if (deploying && tail) {
        ctx.lineTo(...tail.anchor);
        ctx.quadraticCurveTo(...tail.bend, ...tail.stern);
    }
    ctx.strokeStyle = color;
    ctx.lineWidth = 3;
    ctx.stroke();
}

// Suya değen son noktadan kıça uzanan, henüz havadaki ip.
function ropeTail({ x, y, heading, hull }, { thrown, step }, points, landed, time) {
    let anchor = points[landed];
    const next = thrown[(landed + 1) * step];
    if (next && points[landed + 1]) {
        const from = Math.max(next.at, thrown[landed * step].at + THROW_SECONDS);
        const duration = next.at + THROW_SECONDS - from;
        if (duration > 0) anchor = mix(anchor, points[landed + 1], Math.max(0, Math.min(1, (time - from) / duration)));
    }
    const stern = [x - Math.cos(heading) * hull * 0.92, y - Math.sin(heading) * hull * 0.92];
    const sag = 0.13 + 0.04 * Math.sin(time * 2.1);
    const middle = mix(anchor, stern, 0.5);
    const bend = [middle[0] - (stern[1] - anchor[1]) * sag, middle[1] + (stern[0] - anchor[0]) * sag];
    return { anchor, bend, stern };
}

// Yırtığın iki ucundan sarkan kopuk ipler.
function drawTears(points, tears) {
    ctx.strokeStyle = '#fda4af';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (const index of tears) {
        if (index === 0 || index >= points.length) continue;
        for (const [end, other] of [[index - 1, index], [index, index - 1]]) {
            const [x, y] = points[end];
            const angle = Math.atan2(points[other][1] - y, points[other][0] - x);
            for (const bend of [-0.9, 0, 0.9]) {
                ctx.moveTo(x, y);
                ctx.lineTo(x + Math.cos(angle + bend) * 7, y + Math.sin(angle + bend) * 7);
            }
        }
    }
    ctx.stroke();
}

function drawFloats(points, step, time) {
    ctx.beginPath();
    for (let i = 0; i < points.length; i++) {
        if (i * step % 2 !== 0) continue;
        const [x, y] = points[i];
        const radius = 3.2 + 0.35 * Math.sin(time * 2.2 - i * step * 0.42);
        ctx.moveTo(x + radius, y);
        ctx.arc(x, y, radius, 0, Math.PI * 2);
    }
    ctx.fillStyle = '#f59e0b';
    ctx.fill();
    ctx.strokeStyle = 'rgba(120, 53, 15, 0.65)';
    ctx.lineWidth = 0.8;
    ctx.stroke();
}

function drawSplash([x, y], age, seed) {
    const progress = age / SPLASH_SECONDS;
    const fade = 1 - progress;
    ctx.strokeStyle = `rgba(236, 254, 255, ${0.75 * fade})`;
    ctx.lineWidth = 0.6 + 1.4 * fade;
    ctx.beginPath();
    ctx.arc(x, y, 4 + 15 * Math.sqrt(progress), 0, Math.PI * 2);
    ctx.stroke();
    const burst = age / 0.38;
    if (burst >= 1) return;
    ctx.fillStyle = `rgba(240, 253, 255, ${0.9 * (1 - burst)})`;
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
        const angle = seed * 2.4 + i * Math.PI / 3;
        const reach = (7 + (i * 5 + seed) % 6) * burst;
        const dropX = x + Math.cos(angle) * reach;
        const dropY = y + Math.sin(angle) * reach - 9 * burst * (1 - burst) * 4 * 0.6;
        const radius = 1.5 * (1 - burst * 0.5);
        ctx.moveTo(dropX + radius, dropY);
        ctx.arc(dropX, dropY, radius, 0, Math.PI * 2);
    }
    ctx.fill();
}

// Ağın başındaki bayraklı şamandıra; bayrak rüzgâr yönünde dalgalanır.
function drawBuoy([x, y], time, wind, gust, angle) {
    const lean = Math.sin(time * 1.4 + gust) * (0.08 + wind * 0.12);
    ctx.save();
    ctx.translate(x, y);
    ctx.fillStyle = 'rgba(8, 35, 50, 0.25)';
    ctx.beginPath();
    ctx.ellipse(2, 3, 8, 4.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.rotate(lean);
    ctx.fillStyle = '#ea580c';
    ctx.strokeStyle = '#7c2d12';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(0, 0, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, -27);
    ctx.stroke();
    const side = Math.cos(angle) < 0 ? -1 : 1;
    const flap = Math.sin(time * 4 + gust * 5) * (1.2 + wind * 1.8);
    ctx.fillStyle = '#ef4444';
    ctx.beginPath();
    ctx.moveTo(0, -27);
    ctx.quadraticCurveTo(side * 8, -27 + flap, side * 16, -21.5 - flap);
    ctx.quadraticCurveTo(side * 8, -18 + flap, 0, -16);
    ctx.fill();
    ctx.restore();
}

// Kapanma halkası, ağ kapanabilir uzunluğa gelince tekne yaklaştıkça parlar.
function drawCloseRing([x, y], time) {
    const ready = smooth01((net.currentLength - MIN_CLOSE_LENGTH) / 120);
    const near = ready * smooth01(1 - (Math.hypot(boat.x - x, boat.y - y) - CLOSE_RADIUS) / 260);
    const pulse = 0.5 + 0.5 * Math.sin(time * 5);
    if (near > 0) {
        const radius = CLOSE_RADIUS * (1.25 + 0.2 * pulse);
        const glow = ctx.createRadialGradient(x, y, CLOSE_RADIUS * 0.3, x, y, radius);
        glow.addColorStop(0, 'rgba(74, 222, 128, 0)');
        glow.addColorStop(0.7, `rgba(74, 222, 128, ${near * (0.26 + 0.16 * pulse)})`);
        glow.addColorStop(1, 'rgba(74, 222, 128, 0)');
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(x, y, radius, 0, Math.PI * 2);
        ctx.fill();
    }
    ctx.strokeStyle = `rgba(${74 + 100 * near}, ${222 + 28 * near}, ${128 + 70 * near}, ${0.55 + 0.45 * near})`;
    ctx.lineWidth = 2 + 2 * near;
    ctx.setLineDash([6, 5]);
    ctx.lineDashOffset = -time * 14 * near;
    ctx.beginPath();
    ctx.arc(x, y, CLOSE_RADIUS, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.lineDashOffset = 0;
}

function isVisible({ x, y, hull }, points, [left, top, right, bottom]) {
    let minX = x - hull, maxX = x + hull, minY = y - hull, maxY = y + hull;
    for (const [px, py] of points) {
        minX = Math.min(minX, px);
        maxX = Math.max(maxX, px);
        minY = Math.min(minY, py);
        maxY = Math.max(maxY, py);
    }
    return maxX >= left - 60 && minX <= right + 60 && maxY >= top - 60 && minY <= bottom + 60;
}

function drawNet(item, track, time, wind, gust, angle) {
    const { thrown, step } = track;
    let points = swayPoints(track.points, step, time, wind, gust, angle);
    if (item.deploying) {
        if (item.id === boat) drawCloseRing(item.points[0], time);
        let landed = -1;
        while (landed + 1 < points.length && time - (thrown[(landed + 1) * step]?.at ?? Infinity) >= THROW_SECONDS) landed++;
        if (landed < 0) return;
        const tail = ropeTail(item, track, points, landed, time);
        points = points.slice(0, landed + 1);
        strokeRope(item, points, { tail });
    } else {
        if (points.length < 2) return;
        const levels = cinchLevels(points.length, track.cinch, time);
        if (levels) points = cinchPoints(points, levels);
        const age = time - track.closedAt;
        ctx.fillStyle = `rgba(56, 189, 248, ${0.22 * smooth01(age / CLOSE_FILL_SECONDS)})`;
        ctx.beginPath();
        for (const point of points) ctx.lineTo(...point);
        ctx.fill();
        strokeRope(item, points, { closing: smooth01(age / CLOSE_LINE_SECONDS) });
        if (levels) drawCinch(points, levels, item.tears);
    }
    track.shown = points;
    drawTears(points, item.tears);
    if (camera.zoom >= SPLASH_ZOOM && item.deploying) {
        // Yalnızca en son atılan mantarlar sıçratır.
        for (let i = points.length - 1; i >= 0; i--) {
            const age = time - thrown[i * step].at - THROW_SECONDS;
            if (age >= SPLASH_SECONDS) break;
            if (i * step % 2 === 0) drawSplash(points[i], age, i * step);
        }
    }
    if (camera.zoom >= FLOAT_ZOOM) {
        drawFloats(points, step, time);
        drawBuoy(points[0], time, wind, gust, angle);
    }
}

// Ortak ağda iki tekneyi birbirine çağıran çizgi; yaklaştıkça parlar.
function drawJointGuide(time) {
    const mate = gameState.jointMate && [...session.players].find(player => player.id === gameState.jointMate);
    if (!mate || gameState.phase !== 'DEPLOYING') return;
    const ready = smooth01(net.currentLength / 260), near = smooth01(1 - Math.hypot(mate.x - boat.x, mate.y - boat.y) / 900);
    ctx.save();
    ctx.globalAlpha = ready * (0.3 + 0.6 * near);
    ctx.strokeStyle = '#6ee7b7';
    ctx.lineWidth = 2 + 2 * near;
    ctx.setLineDash([12, 9]);
    ctx.lineDashOffset = -time * 26;
    ctx.beginPath();
    ctx.moveTo(boat.x, boat.y);
    ctx.lineTo(mate.x, mate.y);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(mate.x, mate.y, 95 + 6 * Math.sin(time * 4), 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
}

// Teknelerin altında kalan ağlar.
export function drawNets(view, time, wind, gust, angle) {
    frameNets = collectNets();
    const present = new Set(frameNets.map(({ id }) => id));
    for (const id of tracks.keys()) if (!present.has(id)) tracks.delete(id);
    ctx.save();
    ctx.lineJoin = 'round';
    for (const item of frameNets) {
        const track = trackNet(item, time);
        track.shown = [];
        if (isVisible(item, track.points, view)) drawNet(item, track, time, wind, gust, angle);
    }
    ctx.restore();
    drawJointGuide(time);
}

// Kıçtan atılan mantarlar güvertenin üstünden geçtiği için teknelerden sonra çizilir.
export function drawNetThrows(time) {
    if (camera.zoom < SPLASH_ZOOM) return;
    ctx.save();
    for (const { id, deploying } of frameNets) {
        if (!deploying) continue;
        const { thrown, step, points } = tracks.get(id);
        for (let i = Math.min(points.length, Math.ceil(thrown.length / step)) - 1; i >= 0; i--) {
            const { at, deck } = thrown[i * step];
            const progress = (time - at) / THROW_SECONDS;
            if (progress >= 1) break;
            if (i * step % 2 !== 0) continue;
            const lift = 4 * progress * (1 - progress);
            const [x, y] = mix(deck, points[i], progress);
            ctx.fillStyle = 'rgba(8, 35, 50, 0.28)';
            ctx.beginPath();
            ctx.arc(x + lift * 3, y + lift * 4, 3.2, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = '#f59e0b';
            ctx.strokeStyle = '#78350f';
            ctx.lineWidth = 0.8;
            ctx.beginPath();
            ctx.arc(x, y - lift * 15, 3.2 * (1 + lift * 0.55), 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
        }
    }
    ctx.restore();
}

// Gece ışıkları ağın ekranda göründüğü yere konur.
export function shownNetPoints() {
    return frameNets.map(({ id }) => {
        const { shown, step } = tracks.get(id);
        return { points: shown, step };
    });
}
