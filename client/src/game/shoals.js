// Oturumdan gelen sürü stoklarını ve balık hareketini oyun dünyasına uygular.
import { gameState } from '../core/state.js';
import { session } from '../net/session.js';

const EXTRAPOLATION_MS = 180;
// İki sunucu yanıtı arasında bundan uzağa giden balık yüzmemiş, sürüsü yeni yerine taşınmıştır.
const RELOCATION_DISTANCE = 500;
// Arka plandan dönünce balıklar eski yerlerinden kaymasın, doğrudan yeni yerlerinde görünsün.
const LONG_GAP_MS = 3000;
const motionFrames = [];
let renderTime = null;

export function initShoals() {
    motionFrames.length = 0;
    renderTime = null;
    gameState.schools = gameState.shoals.map(([species, x, y, , spreadRadius], id) => ({
        id, species, x, y, spreadRadius, sizeRatio: 0.5, totalPairs: 0
    }));
    gameState.fishes = gameState.schools.flatMap(school => Array.from({ length: roomRules.fishPerSchool }, (_, index) => {
        const offset = roomRules.fishOffset(school.id, index, school.spreadRadius);
        return {
            school, typeKey: school.species, schoolIndex: index,
            x: school.x + offset.x,
            y: school.y + offset.y,
            vx: Math.cos(offset.angle), vy: Math.sin(offset.angle),
            pairs: 0, caught: false, trapped: false
        };
    }));
    refreshStocks();
}

export function applyMotion(motion, immediate = false) {
    if (!Array.isArray(motion)) return;
    let time = -Infinity;
    for (const state of motion) {
        if (Number.isFinite(state?.time)) time = Math.max(time, state.time);
    }
    if (time <= (motionFrames.at(-1)?.time ?? -Infinity)) return;
    if (time - motionFrames.at(-1)?.time > LONG_GAP_MS) {
        motionFrames.length = 0;
        immediate = true;
    }
    motionFrames.push({ time, motion });
    if (motionFrames.length > 8) motionFrames.shift();
    if (!immediate) return;
    for (const fish of gameState.fishes) {
        const row = motion[fish.school.id]?.fish?.[fish.schoolIndex];
        if (row && !fish.trapped) [fish.x, fish.y, fish.vx, fish.vy] = row;
    }
}

export function updateFish(timeMs, dt) {
    if (!motionFrames.length) return;
    const target = timeMs - session.renderDelayMs;
    if (renderTime === null || target - renderTime > 1500) renderTime = target;
    else renderTime += Math.max(0, Math.min(dt * 1200, target - renderTime));
    while (motionFrames.length > 1 && motionFrames[1].time <= renderTime) {
        motionFrames.shift();
    }
    const [previous, next] = motionFrames;
    const renderBlend = 1 - Math.exp(-20 * dt);
    const releaseBlend = 1 - Math.exp(-10 * dt);
    for (const fish of gameState.fishes) {
        if (fish.caught) fish.motionVisible = false;
        if (fish.caught || fish.trapped) continue;
        const from = previous.motion[fish.school.id];
        const row = from?.fish?.[fish.schoolIndex];
        const wasVisible = fish.motionVisible;
        fish.motionVisible = Boolean(row);
        if (!row) continue;
        const to = next?.motion[fish.school.id];
        const nextRow = to?.fish?.[fish.schoolIndex];
        if (nextRow && Math.hypot(nextRow[0] - row[0], nextRow[1] - row[1]) > RELOCATION_DISTANCE) {
            [fish.x, fish.y, fish.vx, fish.vy] = nextRow;
            continue;
        }
        const [x, y, vx, vy] = row;
        const age = Math.max(0, renderTime - from.time);
        const span = nextRow ? to.time - from.time : 0;
        const travel = Math.min(age, EXTRAPOLATION_MS) / 1000;
        const fraction = span > 0 ? Math.min(1, age / span) : 0;
        const targetX = span > 0 ? x + (nextRow[0] - x) * fraction : x + vx * travel;
        const targetY = span > 0 ? y + (nextRow[1] - y) * fraction : y + vy * travel;
        const blend = wasVisible === false ? 1 : fish.motionRecovery > 0 ? releaseBlend : renderBlend;
        fish.x += (targetX - fish.x) * blend;
        fish.y += (targetY - fish.y) * blend;
        fish.vx = span > 0 ? vx + (nextRow[2] - vx) * fraction : vx;
        fish.vy = span > 0 ? vy + (nextRow[3] - vy) * fraction : vy;
        if (fish.motionRecovery > 0) fish.motionRecovery -= dt;
    }
}

// Verilen noktanın çevresindeki sürüler ve balıklarının ortalama yeri.
export function nearbySchools(x, y, range) {
    const groups = new Map();
    for (const fish of gameState.fishes) {
        if (fish.caught || fish.trapped || fish.motionVisible === false) continue;
        if (Math.abs(fish.x - x) > range || Math.abs(fish.y - y) > range) continue;
        const group = groups.get(fish.school) ?? { school: fish.school, x: 0, y: 0, fish: [] };
        group.x += fish.x;
        group.y += fish.y;
        group.fish.push(fish);
        groups.set(fish.school, group);
    }
    return [...groups.values()].map(({ school, x: sumX, y: sumY, fish }) =>
        ({ school, x: sumX / fish.length, y: sumY / fish.length, fish }));
}

export function applyStocks({ stocks, stockRevision, schoolSizes, shoalPositions, fishStocks }) {
    if (!Array.isArray(stocks) || stockRevision < gameState.stockRevision) return;
    gameState.stockRevision = stockRevision;
    gameState.stocks = stocks;
    if (Array.isArray(fishStocks)) gameState.fishStocks = fishStocks;
    for (const [id, size] of (schoolSizes ?? []).entries()) {
        if (Number.isSafeInteger(size) && size > 0) gameState.shoals[id][3] = size;
    }
    for (const [id, [x, y, roam]] of (shoalPositions ?? []).entries()) {
        const shoal = gameState.shoals[id];
        [shoal[1], shoal[2], shoal[5]] = [x, y, roam];
    }
    refreshStocks();
}

// Son bilinen stokları ağda olmayan balıklara dağıtır.
export function refreshStocks() {
    for (const school of gameState.schools) {
        school.sizeRatio = roomRules.motionParameters(school.species, gameState.shoals[school.id][3]).sizeRatio;
        school.totalPairs = gameState.stocks[school.id] ?? 0;
        school.fishStocks = gameState.fishStocks?.[school.id] ?? roomRules.distributeStock(school.totalPairs);
    }
    for (const fish of gameState.fishes) {
        if (fish.trapped) continue;
        fish.pairs = fish.school.fishStocks[fish.schoolIndex] ?? 0;
        fish.caught = fish.pairs === 0;
    }
}
