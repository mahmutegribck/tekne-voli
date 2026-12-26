import { boat, camera, mapPan } from './entities.js';
import { canUseGameplayControls } from './input.js';
import { renderScale } from './render-scale.js';
import { gameState } from './state.js';
import { resetNet } from '../game/fishing.js';
import { isLocalGame } from '../game/config.js';
import { isHarborObstruction, isInsideLand } from '../game/geo.js';
import { planVoyage } from '../game/voyage.js';
import { worldHeight, worldWidth } from '../game/world.js';
import { canvas, ctx } from '../ui/dom.js';
import { updateHud, updateUIState } from '../ui/hud.js';

const returnBoatBtn = document.getElementById('returnBoatBtn');
const zoomInBtn = document.getElementById('zoomInBtn');
const zoomOutBtn = document.getElementById('zoomOutBtn');
const zoomFitBtn = document.getElementById('zoomFitBtn');
const zoomValue = document.getElementById('zoomValue');
let mapPanStartX = 0;
let mapPanStartY = 0;
let mapPanMoved = false;
export const MAX_ZOOM = 1.8;
const ZERO_PERCENT_ZOOM = MAX_ZOOM * 0.03;
const ZOOM_FACTOR = 1.25;
const mapPointers = new Map();
let pinchDistance = 0;

export function setZoom(nextZoom, screenX = gameState.viewW / 2, screenY = gameState.viewH / 2) {
    const minZoom = ZERO_PERCENT_ZOOM;
    const worldX = camera.x + screenX / camera.zoom;
    const worldY = camera.y + screenY / camera.zoom;
    camera.zoom = Math.max(minZoom, Math.min(MAX_ZOOM, nextZoom));
    camera.x = worldX - screenX / camera.zoom;
    camera.y = worldY - screenY / camera.zoom;
    clampCamera();
    const zoomPercent = Math.max(0, (camera.zoom - ZERO_PERCENT_ZOOM) / (MAX_ZOOM - ZERO_PERCENT_ZOOM) * 100);
    const displayedPercent = zoomPercent > 0 && zoomPercent < 1 ? Math.ceil(zoomPercent * 10) / 10 : zoomPercent;
    zoomValue.textContent = displayedPercent.toLocaleString('tr-TR', { maximumFractionDigits: zoomPercent > 0 && zoomPercent < 1 ? 1 : 0 }) + '%';
    zoomInBtn.disabled = camera.zoom >= MAX_ZOOM;
    zoomOutBtn.disabled = camera.zoom <= minZoom;
}

export function centerOnBoat() {
    gameState.cameraFollow = true;
    camera.x = boat.x - gameState.viewW / camera.zoom / 2;
    camera.y = boat.y - gameState.viewH / camera.zoom / 2;
    clampCamera();
}

export function updateReturnBoatButton() {
    const x = (boat.x - camera.x) * camera.zoom;
    const y = (boat.y - camera.y) * camera.zoom;
    returnBoatBtn.classList.toggle('hidden', x >= 0 && x <= gameState.viewW && y >= 0 && y <= gameState.viewH);
}

export function clampCamera() {
    const viewWorldW = gameState.viewW / camera.zoom;
    const viewWorldH = gameState.viewH / camera.zoom;
    if (viewWorldW >= worldWidth) {
        camera.x = (worldWidth - viewWorldW) / 2;
    } else {
        camera.x = Math.max(0, Math.min(worldWidth - viewWorldW, camera.x));
    }
    if (viewWorldH >= worldHeight) {
        camera.y = (worldHeight - viewWorldH) / 2;
    } else {
        camera.y = Math.max(0, Math.min(worldHeight - viewWorldH, camera.y));
    }
}

// Yalnızca yerelde, Ctrl+tık ile. Oturum hız sınırını yine uygular: bekleyen tekne en çok birkaç mil atlayabilir.
function teleportBoatForTest(x, y) {
    if (!canUseGameplayControls() || isInsideLand(x, y) || isHarborObstruction(x, y)) return;
    resetNet();
    gameState.phase = 'IDLE';
    gameState.autopilotTarget = null;
    boat.x = x;
    boat.y = y;
    boat.speed = 0;
    gameState.cameraFollow = true;
    camera.x = x - gameState.viewW / camera.zoom / 2;
    camera.y = y - gameState.viewH / camera.zoom / 2;
    clampCamera();
    updateHud();
    updateUIState();
}

canvas.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || event.target !== canvas) return;
    mapPointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    canvas.setPointerCapture(event.pointerId);
    if (mapPointers.size === 1) {
        mapPan.active = true;
        mapPan.pointerId = event.pointerId;
        mapPan.lastX = mapPanStartX = event.clientX;
        mapPan.lastY = mapPanStartY = event.clientY;
        mapPanMoved = false;
        canvas.classList.add('is-panning');
    } else if (mapPointers.size === 2) {
        const [a, b] = mapPointers.values();
        pinchDistance = Math.hypot(a.x - b.x, a.y - b.y);
        mapPanMoved = true;
        gameState.cameraFollow = false;
    }
    event.preventDefault();
});
canvas.addEventListener('pointermove', (event) => {
    if (!mapPointers.has(event.pointerId)) return;
    const previous = mapPointers.get(event.pointerId);
    mapPointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (mapPointers.size === 2) {
        const [a, b] = mapPointers.values();
        const distance = Math.hypot(a.x - b.x, a.y - b.y);
        const rect = canvas.getBoundingClientRect();
        const midX = (a.x + b.x) / 2 - rect.left;
        const midY = (a.y + b.y) / 2 - rect.top;
        camera.x -= (event.clientX - previous.x) / 2 / camera.zoom;
        camera.y -= (event.clientY - previous.y) / 2 / camera.zoom;
        if (pinchDistance > 0) setZoom(camera.zoom * distance / pinchDistance, midX, midY);
        pinchDistance = distance;
    } else if (mapPan.active && event.pointerId === mapPan.pointerId) {
        camera.x -= (event.clientX - mapPan.lastX) / camera.zoom;
        camera.y -= (event.clientY - mapPan.lastY) / camera.zoom;
        if (Math.hypot(event.clientX - mapPanStartX, event.clientY - mapPanStartY) > 8) {
            mapPanMoved = true;
            gameState.cameraFollow = false;
        }
        mapPan.lastX = event.clientX;
        mapPan.lastY = event.clientY;
        clampCamera();
    }
    updateReturnBoatButton();
});
const stopMapPan = (event) => {
    if (!mapPointers.has(event.pointerId)) return;
    const wasPinching = mapPointers.size > 1;
    mapPointers.delete(event.pointerId);
    if (wasPinching) {
        mapPanMoved = true;
        const remaining = mapPointers.entries().next().value;
        if (remaining) {
            mapPan.pointerId = remaining[0];
            mapPan.lastX = remaining[1].x;
            mapPan.lastY = remaining[1].y;
        }
        return;
    }
    if (event.type === 'pointerup' && !mapPanMoved) {
        const rect = canvas.getBoundingClientRect();
        const x = camera.x + (event.clientX - rect.left) / camera.zoom;
        const y = camera.y + (event.clientY - rect.top) / camera.zoom;
        if (isLocalGame && event.ctrlKey && event.pointerType === 'mouse') {
            teleportBoatForTest(x, y);
        } else {
            planVoyage({ x, y });
        }
    }
    mapPan.active = false;
    mapPan.pointerId = null;
    canvas.classList.remove('is-panning');
};
canvas.addEventListener('pointerup', stopMapPan);
canvas.addEventListener('pointercancel', stopMapPan);
canvas.addEventListener('lostpointercapture', stopMapPan);
canvas.addEventListener('wheel', (event) => {
    event.preventDefault();
    const rect = canvas.getBoundingClientRect();
    gameState.cameraFollow = false;
    setZoom(camera.zoom * Math.exp(-event.deltaY * 0.001), event.clientX - rect.left, event.clientY - rect.top);
    updateReturnBoatButton();
}, { passive: false });

zoomInBtn.addEventListener('click', () => {
    gameState.cameraFollow = false;
    setZoom(camera.zoom * ZOOM_FACTOR);
    updateReturnBoatButton();
});
zoomOutBtn.addEventListener('click', () => {
    gameState.cameraFollow = false;
    setZoom(camera.zoom / ZOOM_FACTOR);
    updateReturnBoatButton();
});
returnBoatBtn.addEventListener('click', () => {
    centerOnBoat();
    updateReturnBoatButton();
});
zoomFitBtn.addEventListener('click', () => {
    setZoom(Math.min(gameState.viewW / worldWidth, gameState.viewH / worldHeight));
    gameState.cameraFollow = false;
    camera.x = 0;
    camera.y = 0;
    clampCamera();
    updateReturnBoatButton();
});

export function resize() {
    const dpr = renderScale.get(window.devicePixelRatio || 1);
    gameState.viewW = window.innerWidth;
    gameState.viewH = window.innerHeight;
    canvas.width = Math.floor(gameState.viewW * dpr);
    canvas.height = Math.floor(gameState.viewH * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
window.addEventListener('resize', resize);
resize();
export const INITIAL_BOAT_ZOOM = 0.75;
