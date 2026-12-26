import { clampCamera, setZoom, updateReturnBoatButton } from '../core/camera.js';
import { boat, camera } from '../core/entities.js';
import { resetJoystick } from '../core/input.js';
import { ensureAudio, sfx } from '../core/sound.js';
import { gameState, playerState } from '../core/state.js';
import { sendCommand } from '../game/commands.js';
import { BOAT_PAINTS, boatModels, getNetLengthKulac, NET_TYPES, ownsBoat } from '../game/config.js';
import { isAtFleetDock } from '../game/geo.js';
import { formatBoy, formatKg, formatNetDepth } from '../game/units.js';
import { getBoatName, getCargoCapacity, getCargoLoad, netFitsBoat, switchBoat } from '../game/upgrades.js';
import { cancelVoyage, planVoyage } from '../game/voyage.js';
import { HARBOR_PORT, HARBOR_SHORE_COS, HARBOR_SHORE_SIN } from '../game/world.js';
import { drawBoatPreview } from '../render/boats.js';
import { personalHarbor, portShopBtn } from './dom.js';
import { closePortShop } from './ports.js';

const harborLocation = document.getElementById('harborLocation');
const harborRoute = document.getElementById('harborRouteBtn');
const closeHarborBtn = document.getElementById('closeHarborBtn');
const harborStatus = document.getElementById('harborStatus');
const harborFleet = document.getElementById('harborFleet');
const harborNets = document.getElementById('harborNets');

function renderPersonalHarbor() {
    const docked = isAtFleetDock();
    harborLocation.textContent = docked ? 'Tekne ve ağ değiştirebilirsin.'
        : 'Tekne ve ağ değiştirmek için Limanım’a veya Tersane’ye yanaş.';
    harborRoute.hidden = docked || gameState.phase !== 'IDLE' || gameState.isTowing || playerState.fuel <= 0;
    if (!docked && gameState.phase !== 'IDLE') harborLocation.textContent += ' Önce avı tamamla.';
    else if (!docked && playerState.fuel <= 0) harborLocation.textContent += ' Rota çizmek için mazot gerekli.';
    harborFleet.replaceChildren();
    for (let length = 8; length <= playerState.highestOwnedBoatLength; length++) {
        if (!ownsBoat(length)) continue;
        const model = boatModels[length];
        const active = length === playerState.boatLengthMeters;
        const capacity = getCargoCapacity(length);
        const overloaded = getCargoLoad() > capacity;
        const stowsNet = !netFitsBoat(playerState.activeNet, length);
        const card = document.createElement('article');
        card.className = 'harbor-berth';
        card.dataset.active = String(active);
        card.innerHTML = `
                    <canvas width="240" height="150" aria-hidden="true"></canvas>
                    <div class="harbor-boat-info">
                        <div><strong></strong><small></small></div>
                        <button type="button" class="harbor-action"></button>
                    </div>`;
        const name = getBoatName(length);
        card.querySelector('strong').textContent = name;
        const paint = BOAT_PAINTS[playerState.boatPaints[length]];
        if (paint) {
            const dot = document.createElement('i');
            dot.className = 'boat-paint-dot';
            dot.style.background = paint.color;
            card.querySelector('strong').prepend(dot);
        }
        card.querySelector('small').textContent = `${name === model.name ? '' : `${model.name} · `}${length} m · ${formatKg(capacity)}`;
        drawBoatPreview(card.querySelector('canvas'), null, length);
        const button = card.querySelector('button');
        button.textContent = active ? 'Aktif tekne' : overloaded ? 'Ambar yetersiz' : docked ? 'Tekneye geç' : 'Yanaşman gerekiyor';
        button.setAttribute('aria-label', `${name} · ${button.textContent}`);
        button.setAttribute('aria-pressed', String(active));
        button.disabled = active || overloaded || !docked;
        if (!active && (overloaded || stowsNet)) {
            const reason = document.createElement('small');
            reason.className = 'harbor-reason';
            reason.textContent = overloaded ? 'Mevcut yük bu teknenin ambarına sığmaz.'
                : 'Takılı ağ bu tekneye sığmadığı için depoya alınır.';
            card.lastElementChild.append(reason);
        }
        button.addEventListener('click', async () => {
            const result = await switchBoat(length);
            if (!result) return;
            renderPersonalHarbor();
            harborStatus.textContent = result.error ?? `${name} aktif teknen oldu.`;
            closeHarborBtn.focus();
        });
        harborFleet.append(card);
    }
    harborNets.replaceChildren();
    const ownedNets = Object.entries(playerState.netUpgrades);
    if (!ownedNets.length) {
        harborNets.innerHTML = '<p class="harbor-location">Depon boş. İlk ağını Balıklı Ağcısı’ndan alabilirsin.</p>';
    }
    for (const [key, { depth }] of ownedNets) {
        const row = document.createElement('div');
        row.className = 'harbor-net';
        row.innerHTML = '<div><strong></strong><small></small></div><button type="button" class="harbor-action"></button>';
        row.querySelector('strong').textContent = NET_TYPES[key].name;
        row.querySelector('small').textContent = `${formatBoy(getNetLengthKulac(key))} uzunluk · ${formatNetDepth(key, depth)}`;
        const button = row.querySelector('button');
        const fits = netFitsBoat(key, playerState.boatLengthMeters);
        button.textContent = key === playerState.activeNet ? 'Takılı' : fits ? 'Ağı tak' : 'Tekneye sığmaz';
        button.setAttribute('aria-label', `${NET_TYPES[key].name} · ${button.textContent}`);
        button.setAttribute('aria-pressed', String(key === playerState.activeNet));
        button.disabled = key === playerState.activeNet || !fits || !docked;
        button.addEventListener('click', async () => {
            const result = await sendCommand('equipNet', { key });
            if (!result) return;
            renderPersonalHarbor();
            harborStatus.textContent = result.error ?? `${NET_TYPES[key].name} takıldı.`;
            if (!result.error) sfx.catch();
            closeHarborBtn.focus();
        });
        harborNets.append(row);
    }
}

export function openPersonalHarbor() {
    if (gameState.mode !== 'PLAYING' || gameState.isTowing || personalHarbor.open) return;
    ensureAudio();
    resetJoystick();
    cancelVoyage();
    boat.speed = 0;
    closePortShop();
    harborStatus.textContent = '';
    renderPersonalHarbor();
    personalHarbor.showModal();
    personalHarbor.scrollTop = 0;
    closeHarborBtn.focus();
}

document.getElementById('yardHarborBtn').addEventListener('click', openPersonalHarbor);
closeHarborBtn.addEventListener('click', () => personalHarbor.close());
personalHarbor.addEventListener('close', () => {
    if (document.activeElement === document.body && !portShopBtn.classList.contains('hidden')) portShopBtn.focus();
});
harborRoute.addEventListener('click', () => {
    personalHarbor.close();
    void planVoyage(HARBOR_PORT);
});
document.getElementById('showHarborBtn').addEventListener('click', () => {
    personalHarbor.close();
    gameState.cameraFollow = false;
    setZoom(Math.min(1, gameState.viewW / 1480, gameState.viewH / 1210));
    camera.x = HARBOR_PORT.shoreX + 435 * HARBOR_SHORE_SIN - gameState.viewW / camera.zoom / 2;
    camera.y = HARBOR_PORT.shoreY - 435 * HARBOR_SHORE_COS - gameState.viewH / camera.zoom / 2;
    clampCamera();
    updateReturnBoatButton();
});
