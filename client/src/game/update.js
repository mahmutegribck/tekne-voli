// Bir oyun adımı; bütün modlarda aynıdır.
import { clampCamera, updateReturnBoatButton } from '../core/camera.js';
import { boat, camera, mapPan } from '../core/entities.js';
import { updateAmbience, updateBoatSounds } from '../core/sound.js';
import { gameState } from '../core/state.js';
import { gameNow, migrationRuns } from './calendar.js';
import { SPECIES_CONFIG } from './config.js';
import { updateDistress } from './distress.js';
import { updateNet } from './fishing.js';
import { updateForecast } from './forecast.js';
import { updateLamp } from './lamp.js';
import { updateBoat } from './navigation.js';
import { announce } from './notices.js';
import { updatePredators } from './predators.js';
import { getSonarSweepSeconds } from './upgrades.js';
import { captainDialog, fishGuideModal, personalHarbor, reserveDialog, settingsDialog, shopModal } from '../ui/dom.js';
import { updateHud } from '../ui/hud.js';

let warnedReef = null;
function closedReefHere() {
    const reef = reefRules.at(boat.x, boat.y);
    return reef && reefRules.isClosed(reef.id, gameNow()) ? reef : null;
}
function warnClosedReef() {
    const closed = closedReefHere();
    if (closed && closed !== warnedReef) {
        announce('reef', () => closedReefHere() === closed ? `${closed.name}: bu ay av yasağı var` : null, { color: '#fca5a5', urgent: true });
    }
    warnedReef = closed;
}

let announcedMonth = null;
function announceMigration() {
    const month = reefRules.monthIndex(gameNow());
    if (month === announcedMonth) return;
    const started = announcedMonth !== null;
    announcedMonth = month;
    if (!started) return;
    announce('migration', () => migrationRuns().map(({ species, area }) => `${SPECIES_CONFIG[species].name} akını: ${area.name}`).join('\n'),
        { color: '#fde68a', seconds: 5 });
}

function updateFloatingTexts(dt) {
    for (const ft of gameState.floatingTexts) {
        ft.y -= 28 * dt;
        ft.life -= dt;
    }
    gameState.floatingTexts = gameState.floatingTexts.filter(ft => ft.life > 0);
}

// Harita, elle sürüklenmediği sürece tekneyi takip eder.
function followBoatWithCamera(dt) {
    if (!gameState.cameraFollow || mapPan.active) return;
    const targetX = boat.x - (gameState.viewW / camera.zoom) / 2;
    const targetY = boat.y - (gameState.viewH / camera.zoom) / 2;
    const smooth = 1 - Math.exp(-8 * dt);
    camera.x += (targetX - camera.x) * smooth;
    camera.y += (targetY - camera.y) * smooth;
}

export const isPaused = () => gameState.mode !== 'PLAYING' || personalHarbor.open || settingsDialog.open || captainDialog.open || reserveDialog.open || gameState.patrolPending
    || !shopModal.classList.contains('hidden') || !fishGuideModal.classList.contains('hidden');

export function update(dt) {
    updateBoatSounds();
    updateAmbience(dt);
    gameState.sonarAngle = (gameState.sonarAngle + dt * Math.PI * 2 / getSonarSweepSeconds()) % (Math.PI * 2);
    if (isPaused()) return;
    gameState.playClock += dt * 1000;

    updateBoat(dt);
    warnClosedReef();
    announceMigration();
    updateNet(dt);
    updatePredators(dt);
    updateLamp();
    updateForecast();
    updateDistress();
    updateFloatingTexts(dt);
    followBoatWithCamera(dt);
    clampCamera();
    updateReturnBoatButton();
    updateHud();
}
