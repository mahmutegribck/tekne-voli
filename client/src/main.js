import { centerOnBoat, INITIAL_BOAT_ZOOM, resize, setZoom } from './core/camera.js';
import { boat } from './core/entities.js';
import { isFrameDue, targetFrameMs } from './core/frame-rate.js';
import { canUseGameplayControls } from './core/input.js';
import { renderScale } from './core/render-scale.js';
import { syncAudioState } from './core/sound.js';
import { gameState, playerState } from './core/state.js';
import { LOCAL_BOAT_SCALE, ROOM_BOAT_SCALE } from './game/config.js';
import { gameNow } from './game/calendar.js';
import { advanceCargoClock } from './game/economy.js';
import { isNearDock } from './game/geo.js';
import { updateGoalHud } from './game/goals.js';
import { getPlayerWaterSpeed, getWaterSpeed } from './game/navigation.js';
import { updateHorns } from './game/horn.js';
import { updateFish } from './game/shoals.js';
import { updateSignals } from './game/signals.js';
import { showMenuWorld } from './game/start.js';
import { updateNotices } from './game/notices.js';
import { isPaused, update } from './game/update.js';
import { cancelVoyage, updateVoyageInfo } from './game/voyage.js';
import { PORT_RADIUS, SERVICE_PORTS } from './game/world.js';
import { session } from './net/session.js';
import { boatWakes, updateBoatWake } from './render/boats.js';
import { draw } from './render/scene.js';
import { auctionShop, coopShop, fishMarket, iceHud, iceShop, isSceneCovered, marketBoard, orderShop, shopModal, voyagePanel } from './ui/dom.js';
import { renderAuctions } from './ui/auction.js';
import { updateCaptainHud } from './ui/captain.js';
import { renderCatchSale } from './ui/catch-sale.js';
import { renderCrew } from './ui/crew.js';
import './ui/fish-guide.js';
import { renderFreshnessHud, updateHud, updateUIState } from './ui/hud.js';
import { formatIceTime, renderCoop, renderIceShop } from './ui/ice-coop.js';
import { renderFishMarket, renderMarketBoard, renderMarketHud } from './ui/market.js';
import './ui/menu.js';
import { renderOrders, updateOrderHud } from './ui/orders.js';
import { renderSessionHud } from './ui/session-hud.js';
import './ui/settings.js';

let lastTime = 0;
let canvasCleared = false;

function loop(ts) {
    requestAnimationFrame(loop);
    // Liman ve ayar pencerelerinin arkasında deniz görünür, ama tam hız gerekmez.
    if (!isFrameDue(ts, isPaused())) return;
    if (!lastTime) lastTime = ts;
    const dt = Math.min(0.05, (ts - lastTime) / 1000);
    lastTime = ts;
    if (gameState.mode === 'PLAYING') session.update(dt);
    const nearPort = isNearDock() || SERVICE_PORTS.some(port => Math.hypot(boat.x - port.x, boat.y - port.y) < PORT_RADIUS * 2);
    const steps = !gameState.fastVoyage && gameState.autopilotTarget && gameState.phase === 'IDLE' && !gameState.isTowing && !nearPort && canUseGameplayControls() ? gameState.voyageSpeed : 1;
    const elapsed = dt * steps;
    const maxBoatStep = Math.max(boat.maxSpeed, boat.speed, gameState.isTowing ? 240 : 0, gameState.fastVoyage?.speed ?? 0) * elapsed + 1;
    for (let i = 0; i < steps; i++) update(dt);
    if (!isPaused()) updateNotices(dt);
    if (gameState.mode === 'PLAYING') {
        updateFish(session.now(), dt);
        updateHorns();
        updateBoatWake(boat, boat.x, boat.y, boat.angle, playerState.boatLengthMeters, LOCAL_BOAT_SCALE, dt, elapsed, maxBoatStep, getWaterSpeed());
        const presentBoats = new Set([boat]);
        for (const player of session.players) {
            presentBoats.add(player.id);
            updateBoatWake(player.id, player.x, player.y, player.heading, player.length, ROOM_BOAT_SCALE, dt, dt, 1200 * dt, getPlayerWaterSpeed(player));
        }
        for (const id of boatWakes.keys()) {
            if (!presentBoats.has(id)) boatWakes.delete(id);
        }
    } else {
        boatWakes.clear();
    }
    if (!gameState.autopilotTarget && !voyagePanel.classList.contains('hidden')) cancelVoyage();
    updateVoyageInfo();
    renderSessionHud();
    const sceneCovered = isSceneCovered();
    if (sceneCovered) renderScale.pause();
    // Yeni ölçek tuvali siler; sahne hemen ardından çizildiği için boş kare görünmez.
    else if (renderScale.measure(ts, targetFrameMs(), window.devicePixelRatio || 1)) resize();
    if (canvasCleared || !sceneCovered) {
        draw();
        canvasCleared = false;
    }
}
// Boyut değişince tuval silinir; perdenin arkası boş kalmasın diye bir kare çizilir.
window.addEventListener('resize', () => { canvasCleared = true; });

setInterval(() => {
    const now = gameNow();
    if (gameState.mode === 'PLAYING') {
        advanceCargoClock();
        updateOrderHud(now);
        updateGoalHud(now);
        updateCaptainHud(now);
        updateSignals();
        renderCrew();
        renderCatchSale(now);
        iceHud.textContent = playerState.iceRemainingMs > 0 ? formatIceTime() : 'Yok';
        renderFreshnessHud();
        renderMarketHud(now);
    }
    if (shopModal.classList.contains('hidden')) return;
    if (!iceShop.classList.contains('hidden')) renderIceShop();
    if (!coopShop.classList.contains('hidden')) renderCoop(now);
    if (!auctionShop.classList.contains('hidden')) renderAuctions(now);
    if (!orderShop.classList.contains('hidden')) renderOrders(now);
    if (!fishMarket.classList.contains('hidden')) renderFishMarket(now);
    if (!marketBoard.classList.contains('hidden')) renderMarketBoard(now);
}, 1000);
document.addEventListener('visibilitychange', syncAudioState);

void showMenuWorld();
updateHud();
updateUIState();
setZoom(INITIAL_BOAT_ZOOM);
centerOnBoat();
window.onload = () => {
    resize();
    requestAnimationFrame(loop);
};
