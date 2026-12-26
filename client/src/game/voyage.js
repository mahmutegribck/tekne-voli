import { clampCamera, setZoom } from '../core/camera.js';
import { boat, camera } from '../core/entities.js';
import { canUseGameplayControls } from '../core/input.js';
import { gameState, playerState } from '../core/state.js';
import { sendCommand } from './commands.js';
import { addFloatingText } from './fishing.js';
import { getServicePort, isHarborObstruction, isInsideLand } from './geo.js';
import { getDeliveryStatus } from './orders.js';
import { canSailTo, lockText } from './regions.js';
import { rockOnRoute } from './rocks.js';
import { playerRules } from './rules.js';
import { getCargoLoad, getFuelBurnPerSecond } from './upgrades.js';
import {
    formatMiles, PORT_RADIUS, SERVICE_PORTS, worldHeight,
    worldWidth
} from './world.js';
import { voyagePanel } from '../ui/dom.js';
import { session } from '../net/session.js';
import { updateHud } from '../ui/hud.js';
import { closePortShop, openPortShop } from '../ui/ports.js';

// Hız sınırlarını sunucu da uygular: shared/player-rules.js, moveBoat.
const { speed: FAST_VOYAGE_MULTIPLIER, freeSpeed } = playerRules.config.fastTravel;
const VOYAGE_SPEEDS = [1, freeSpeed];
// Rota hesaplanırken fırtınanın ve akıntının tekneyi sürükleyebileceği yol; süzülme payı buna eklenir. Daha çok kıpırdayan tekneyi kaptan sürüyordur.
const PLANNING_DRIFT = 90;
let voyagePlanningId = 0;
const voyageInfo = document.getElementById('voyageInfo');
const voyageSpeedBtn = document.getElementById('voyageSpeed');
// Ödenen yolun kalanı oturumda silinir. İstek, süren yanıt işlendikten sonra gönderilir.
function endFastTravel() {
    Promise.resolve().then(() => session.command('endFastTravel', {}))
        .catch(error => console.error('Hızlı gidişin bittiği bildirilemedi.', error));
}
export function cancelVoyage(message = '') {
    if (gameState.fastVoyage) endFastTravel();
    voyagePlanningId++;
    gameState.autopilotTarget = null;
    gameState.voyageRoute = [];
    gameState.fastVoyage = null;
    gameState.voyageSpeed = 1;
    voyagePanel.classList.add('hidden');
    voyageSpeedBtn.textContent = 'Hız: 1×';
    voyageSpeedBtn.classList.remove('hidden');
    if (message) addFloatingText(boat.x, boat.y - 35, message, '#fcd34d');
}
// Rota tamamlandı. Teslim edilecek sipariş ya da satılacak balık varsa iskelenin ekranı kendiliğinden açılır.
export function arriveVoyage() {
    cancelVoyage('Varış noktasına ulaşıldı');
    const port = getServicePort();
    if (!port || playerState.tow || !canUseGameplayControls()) return;
    if (playerState.orders.some(order => getDeliveryStatus(order) === 'ready')) openPortShop(null, 'orders');
    else if (port.type === 'market' && getCargoLoad() > 0) openPortShop(port);
}
document.getElementById('voyageCancel').addEventListener('click', () => cancelVoyage());
// Reklam entegrasyonu ileride bu izin noktasına eklenebilir.
function allowVoyageAcceleration() { return true; }
voyageSpeedBtn.addEventListener('click', () => {
    if (!gameState.autopilotTarget || gameState.phase !== 'IDLE' || !allowVoyageAcceleration()) return;
    gameState.voyageSpeed = VOYAGE_SPEEDS[(VOYAGE_SPEEDS.indexOf(gameState.voyageSpeed) + 1) % VOYAGE_SPEEDS.length];
    voyageSpeedBtn.textContent = `Hız: ${gameState.voyageSpeed}×`;
});
function waterLine(a, b) {
    if (rockOnRoute(a, b, playerState.boatLengthMeters)) return false;
    const steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 35));
    for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const x = a.x + (b.x - a.x) * t, y = a.y + (b.y - a.y) * t;
        if (!canSailTo(x, y) || isInsideLand(x, y) || isHarborObstruction(x, y)) return false;
    }
    return true;
}
export async function planVoyage(destination, fast = false) {
    if (gameState.fastTravelPending && !fast) return false;
    if (!canUseGameplayControls() || gameState.phase !== 'IDLE' || playerState.fuel <= 0) return false;
    const planningId = ++voyagePlanningId;
    const nearbyPort = fast || destination.type ? null : SERVICE_PORTS.find(port => Math.hypot(port.x - destination.x, port.y - destination.y) <= Math.max(port.radius ?? PORT_RADIUS, 14 / camera.zoom));
    const { x: endX, y: endY } = nearbyPort ?? destination;
    // free: taşın yakınından başlayan ya da orada biten rota da çizilebilir.
    destination = { x: endX, y: endY, free: true };
    if (!canSailTo(endX, endY)) { cancelVoyage(lockText(destination)); return false; }
    if (isInsideLand(endX, endY) || isHarborObstruction(endX, endY) || rockOnRoute(destination, destination, playerState.boatLengthMeters)) {
        cancelVoyage('Geçişe açık bir su noktası seç'); return false;
    }
    const start = { x: boat.x, y: boat.y, free: true };
    const maxDrift = PLANNING_DRIFT + boat.speed * playerRules.glideSeconds(playerState);
    let path = [destination];
    if (!waterLine(start, destination)) {
        const cell = 300, cols = Math.ceil(worldWidth / cell), rows = Math.ceil(worldHeight / cell);
        const point = (x, y) => ({ x: (x + 0.5) * cell, y: (y + 0.5) * cell });
        const nearest = p => {
            const cx = Math.floor(p.x / cell), cy = Math.floor(p.y / cell);
            let best = null, bestDist = Infinity;
            for (let r = 0; r <= 5 && !best; r++) {
                for (let y = cy - r; y <= cy + r; y++) for (let x = cx - r; x <= cx + r; x++) {
                    if (x < 0 || y < 0 || x >= cols || y >= rows) continue;
                    const q = point(x, y), d = Math.hypot(q.x - p.x, q.y - p.y);
                    if (d < bestDist && waterLine(p, q)) { best = { x, y }; bestDist = d; }
                }
            }
            return best;
        };
        const first = nearest(start), last = nearest(destination);
        if (!first || !last) { cancelVoyage('Güvenli rota bulunamadı'); return false; }
        const key = (x, y) => y * cols + x, goal = key(last.x, last.y);
        const queue = [], costs = new Map(), parents = new Map(), blocked = new Map();
        function push(n) { queue.push(n); let i = queue.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (queue[p].f <= n.f) break; queue[i] = queue[p]; i = p; } queue[i] = n; }
        function pop() { const top = queue[0], end = queue.pop(); if (queue.length) { let i = 0; while (i * 2 + 1 < queue.length) { let c = i * 2 + 1; if (c + 1 < queue.length && queue[c + 1].f < queue[c].f) c++; if (queue[c].f >= end.f) break; queue[i] = queue[c]; i = c; } queue[i] = end; } return top; }
        const firstKey = key(first.x, first.y); costs.set(firstKey, 0); push({ ...first, f: 0, g: 0 });
        let found = false, examined = 0, sliceStart = performance.now();
        while (queue.length && examined++ < 60000) {
            if (examined % 32 === 0 && performance.now() - sliceStart >= 8) {
                await new Promise(resolve => setTimeout(resolve, 0));
                if (planningId !== voyagePlanningId || !canUseGameplayControls() || gameState.phase !== 'IDLE'
                    || Math.hypot(boat.x - start.x, boat.y - start.y) > maxDrift) return false;
                sliceStart = performance.now();
            }
            const current = pop(), k = key(current.x, current.y);
            if (current.g !== costs.get(k)) continue;
            if (k === goal) { found = true; break; }
            for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
                if (!dx && !dy) continue;
                const x = current.x + dx, y = current.y + dy;
                if (x < 0 || y < 0 || x >= cols || y >= rows) continue;
                const nk = key(x, y), q = point(x, y);
                const g = current.g + Math.hypot(dx, dy);
                if (g >= (costs.get(nk) ?? Infinity)) continue;
                if (!blocked.has(nk)) blocked.set(nk, isInsideLand(q.x, q.y));
                if (blocked.get(nk) || !waterLine(point(current.x, current.y), q)) continue;
                costs.set(nk, g); parents.set(nk, k);
                push({ x, y, g, f: g + Math.hypot(x - last.x, y - last.y) });
            }
        }
        if (!found) { cancelVoyage('Güvenli rota bulunamadı'); return false; }
        path = [destination]; let k = goal;
        while (k !== firstKey) { path.push(point(k % cols, Math.floor(k / cols))); k = parents.get(k); }
        path.push(point(first.x, first.y)); path.reverse();
        const simplified = []; let anchor = start, i = 0;
        while (i < path.length) { let j = i; while (j + 1 < path.length && waterLine(anchor, path[j + 1])) j++; simplified.push(path[j]); anchor = path[j]; i = j + 1; }
        path = simplified;
    }
    // Rota hesaplanırken süzülen tekne, ilk noktaya doğrudan gidemiyorsa önce hesabın başladığı yere döner.
    if ((boat.x !== start.x || boat.y !== start.y) && !waterLine({ x: boat.x, y: boat.y, free: true }, path[0])) path.unshift(start);
    gameState.voyageRoute = path; gameState.autopilotTarget = path[0]; gameState.voyageSpeed = 1;
    voyageSpeedBtn.textContent = 'Hız: 1×'; voyagePanel.classList.remove('hidden'); gameState.cameraFollow = true;
    updateVoyageInfo();
    return true;
}
const CURRENT_SAMPLE = 400;
// Akıntı otomatik seyrin süresini uzatır ya da kısaltır; ücretli hızlı gidişi etkilemez.
function legSeconds(from, to, distance) {
    if (gameState.fastVoyage) return distance / boat.maxSpeed;
    const steps = Math.max(1, Math.ceil(distance / CURRENT_SAMPLE)), dx = to.x - from.x, dy = to.y - from.y;
    let seconds = 0;
    for (let i = 0; i < steps && distance > 0; i++) {
        const t = (i + 0.5) / steps, flow = playerRules.currentAt(from.x + dx * t, from.y + dy * t);
        seconds += distance / steps / (boat.maxSpeed + (flow.x * dx + flow.y * dy) / distance);
    }
    return seconds;
}
export function updateVoyageInfo() {
    if (!gameState.autopilotTarget) return;
    let distance = 0, seconds = 0, previous = boat;
    for (const point of gameState.voyageRoute) {
        const leg = Math.hypot(point.x - previous.x, point.y - previous.y);
        distance += leg;
        seconds += legSeconds(previous, point, leg);
        previous = point;
    }
    const liters = seconds * getFuelBurnPerSecond(1);
    if (gameState.fastVoyage) { voyageInfo.textContent = `Hızlı gidiş ${FAST_VOYAGE_MULTIPLIER}×: ${gameState.fastVoyage.name} • Kalan rota: ${formatMiles(distance, 1)} • Mazot: ${liters.toFixed(1)} L${liters > playerState.fuel ? ' • Yakıt yetersiz!' : ''}`; return; }
    voyageInfo.textContent = `Kalan rota: ${formatMiles(distance, 1)} • Tahmini süre: ${Math.ceil(seconds / gameState.voyageSpeed)} sn • Mazot: ${liters.toFixed(1)} L${liters > playerState.fuel ? ' • Yakıt yetersiz!' : ''}`;
}

export const getFastTravelDetails = port => playerRules.fastTravelQuote(boat.x, boat.y, port);

export async function startFastVoyage(port) {
    const { distance, fee, arrivalRadius } = getFastTravelDetails(port);
    if (gameState.fastTravelPending || playerState.tow || distance <= arrivalRadius || playerState.score < fee || playerState.fuel <= 0 || gameState.phase !== 'IDLE') return;
    gameState.fastTravelPending = true;
    try {
        closePortShop();
        addFloatingText(boat.x, boat.y - 35, 'Rota hesaplanıyor...', '#7dd3fc');
        if (!await planVoyage(port, true)) return;
        boat.speed = 0;
        // Rotayı ve mazotu sunucu denetler, ücreti o keser. Yanıt gelene kadar tekne yerinde bekler.
        const result = await sendCommand('fastTravel', { port: port.key, route: gameState.voyageRoute.map(({ x, y }) => [x, y]) });
        if (!result || result.error) { cancelVoyage(result?.error ?? 'Hızlı gidiş başlatılamadı'); return; }
        // Yanıt beklenirken yolculuk iptal edilmiş olabilir.
        if (!gameState.autopilotTarget) return endFastTravel();
        // Yolda yıpranan tekne yavaşlar; sunucunun hız sınırı da onunla düşer.
        gameState.fastVoyage = { name: port.name, get speed() { return boat.maxSpeed * FAST_VOYAGE_MULTIPLIER; } };
        voyageSpeedBtn.classList.add('hidden');
        const points = [boat, ...gameState.voyageRoute];
        const xs = points.map(point => point.x), ys = points.map(point => point.y);
        const left = Math.min(...xs), right = Math.max(...xs), top = Math.min(...ys), bottom = Math.max(...ys);
        setZoom(Math.min(gameState.viewW * 0.7 / Math.max(500, right - left), gameState.viewH * 0.6 / Math.max(500, bottom - top), 0.5));
        gameState.cameraFollow = false;
        camera.x = (left + right) / 2 - gameState.viewW / camera.zoom / 2;
        camera.y = (top + bottom) / 2 - gameState.viewH / camera.zoom / 2;
        clampCamera();
        updateHud(); updateVoyageInfo();
    } finally {
        gameState.fastTravelPending = false;
    }
}
