// İmdat çağıran tekne, yedekte çekilen tekneler ve halatları.
import { boat, camera } from '../core/entities.js';
import { playerState } from '../core/state.js';
import { BOAT_HULL_LENGTH, LOCAL_BOAT_SCALE, ROOM_BOAT_SCALE } from '../game/config.js';
import { getDistress } from '../game/distress.js';
import { session } from '../net/session.js';
import { ctx } from '../ui/dom.js';
import { drawFloatingBoat, idleSway } from './boat-motion.js';
import { drawBoatSmoke } from './boats.js';

const TAU = Math.PI * 2;
const ROPE = 95;
const CASUALTY_WEAR = 88;
const MARK_ZOOM = 0.3;
// Çeken tekne -> yedekteki teknenin yeri; halatın ucunda geriden gelir.
const towed = new Map();

function drawCasualty(x, y, angle, length, time, wind) {
    const scale = LOCAL_BOAT_SCALE, bob = idleSway(time * 1.9 + x) * 0.05;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle + bob);
    ctx.scale(scale, scale);
    drawFloatingBoat(ctx, length, 'turuncu', CASUALTY_WEAR, { roll: 0.15 + bob * 4 });
    ctx.restore();
    drawBoatSmoke(x, y, length, scale, CASUALTY_WEAR, time, wind);
}

function drawTow(id, x, y, angle, hullLength, scale, length, time, wind) {
    const stern = [x - Math.cos(angle) * hullLength * scale * 0.95, y - Math.sin(angle) * hullLength * scale * 0.95];
    const half = BOAT_HULL_LENGTH[length] * LOCAL_BOAT_SCALE, reach = ROPE + half;
    let tail = towed.get(id);
    if (!tail || Math.hypot(tail.x - stern[0], tail.y - stern[1]) > reach * 3) {
        tail = { x: stern[0] - Math.cos(angle) * reach, y: stern[1] - Math.sin(angle) * reach, angle };
        towed.set(id, tail);
    }
    const dx = stern[0] - tail.x, dy = stern[1] - tail.y, distance = Math.hypot(dx, dy);
    if (distance > reach) {
        tail.x += dx / distance * (distance - reach);
        tail.y += dy / distance * (distance - reach);
    }
    const turn = Math.atan2(dy, dx) - tail.angle;
    tail.angle += Math.atan2(Math.sin(turn), Math.cos(turn)) * 0.12;
    const bow = [tail.x + Math.cos(tail.angle) * half * 0.9, tail.y + Math.sin(tail.angle) * half * 0.9];
    // Boşta kalan halat sarkar, gerilince düzleşir.
    const slack = Math.max(0, reach - distance) * 0.5 + 4 * Math.sin(time * 2);
    const bendX = (stern[0] + bow[0]) / 2 - Math.sin(angle) * slack, bendY = (stern[1] + bow[1]) / 2 + Math.cos(angle) * slack;
    ctx.save();
    ctx.lineCap = 'round';
    for (const [color, width] of [['rgba(40, 26, 8, .7)', 4.5], ['#f3d38a', 2.4]]) {
        ctx.strokeStyle = color;
        ctx.lineWidth = width;
        ctx.beginPath();
        ctx.moveTo(...stern);
        ctx.quadraticCurveTo(bendX, bendY, ...bow);
        ctx.stroke();
    }
    ctx.restore();
    drawCasualty(tail.x, tail.y, tail.angle, length, time, wind);
}

// Teknelerin altında kalır.
export function drawDistress(time, wind) {
    const present = new Set();
    if (playerState.tow) {
        present.add('own');
        drawTow('own', boat.x, boat.y, boat.angle, BOAT_HULL_LENGTH[playerState.boatLengthMeters], LOCAL_BOAT_SCALE, playerState.tow.length, time, wind);
    }
    for (const player of session.players) {
        if (!player.tow) continue;
        present.add(player.id);
        drawTow(player.id, player.x, player.y, player.heading, BOAT_HULL_LENGTH[player.length], ROOM_BOAT_SCALE, player.tow, time, wind);
    }
    for (const id of towed.keys()) if (!present.has(id)) towed.delete(id);
    const call = getDistress();
    if (call && camera.zoom >= 0.1) drawCasualty(call.x, call.y, call.id * 2.4 + Math.sin(time * 0.23) * 0.4, call.length, time, wind);
}

// İşaret fişeği ve uzak görünümdeki imdat işareti; gecenin karanlığından sonra çizilir.
export function drawDistressSignal(time) {
    const call = getDistress();
    if (!call) return;
    const px = 1 / camera.zoom, flicker = 0.75 + 0.25 * Math.sin(time * 23) * Math.sin(time * 7);
    ctx.save();
    ctx.translate(call.x, call.y);
    ctx.globalCompositeOperation = 'lighter';
    const radius = Math.max(150, 26 * px) * flicker;
    const glow = ctx.createRadialGradient(0, 0, 0, 0, 0, radius);
    glow.addColorStop(0, 'rgba(255, 190, 150, .75)');
    glow.addColorStop(0.15, 'rgba(255, 70, 50, .5)');
    glow.addColorStop(1, 'rgba(255, 30, 20, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(-radius, -radius, radius * 2, radius * 2);
    ctx.globalCompositeOperation = 'source-over';
    for (const offset of [0, 0.5]) {
        const phase = (time * 0.45 + offset) % 1;
        ctx.globalAlpha = (1 - phase) * 0.8;
        ctx.strokeStyle = '#fecaca';
        ctx.lineWidth = 2 * px;
        ctx.beginPath();
        ctx.arc(0, 0, Math.max(60, 10 * px) + phase * Math.max(170, 26 * px), 0, TAU);
        ctx.stroke();
    }
    ctx.globalAlpha = 1;
    const y = camera.zoom < MARK_ZOOM ? 0 : -(BOAT_HULL_LENGTH[call.length] * LOCAL_BOAT_SCALE + 26 * px);
    ctx.font = `800 ${11 * px}px Inter, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#dc2626';
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.6 * px;
    ctx.beginPath();
    ctx.roundRect(-20 * px, y - 9 * px, 40 * px, 18 * px, 9 * px);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.fillText('SOS', 0, y + 0.5 * px);
    ctx.restore();
}
