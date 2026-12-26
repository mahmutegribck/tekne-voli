// Oturumdan gelen oyuncu durumunun gösterime uygulanması.
import { boat, cargoFreshness, fishCargo } from '../core/entities.js';
import { gameState, playerState } from '../core/state.js';
import { gameNow } from './calendar.js';
import { announceProgress } from './captain.js';
import { isHarborObstruction } from './geo.js';
import { announce } from './notices.js';
import { describeOrder } from './orders.js';
import { announceRegions } from './regions.js';
import { getEngineMaxSpeed, recalculateCapacity, updateNetLength } from './upgrades.js';
import { HARBOR_PORT } from './world.js';

function announceMissedOrders(orders) {
    const now = gameNow(), open = new Set(orders.map(({ id }) => id));
    for (const order of playerState.orders) {
        if (order.deadline > now || open.has(order.id)) continue;
        announce(`order:${order.id}`, () => `Sipariş kaçtı: ${describeOrder(order)}`, { color: '#fca5a5' });
    }
}

// fuelUsed: isteğin gönderilmesinden bu yana ekranda harcanan, durumda henüz görünmeyen mazot.
export function applyPlayer({ fishCargo: cargo, cargoFreshness: freshness, boatX, boatY, boatAngle, ...fields }, fuelUsed = 0) {
    if (gameState.mode === 'PLAYING') {
        announceMissedOrders(fields.orders);
        announceProgress(playerState.captain, fields.captain);
        announceRegions(playerState.openLevel, fields.openLevel);
    }
    Object.assign(playerState, fields);
    Object.assign(fishCargo, cargo);
    Object.assign(cargoFreshness, freshness);
    playerState.fuel = Math.max(0, fields.fuel - Math.max(0, fuelUsed));
    recalculateCapacity();
    updateNetLength();
    boat.maxSpeed = getEngineMaxSpeed();
}

export function placeBoat({ boatX, boatY, boatAngle }) {
    boat.x = boatX;
    boat.y = boatY;
    boat.angle = boatAngle;
    boat.speed = 0;
    leaveHarborObstruction();
}

// Tekne değişince büyüyen gövde rıhtıma değebilir.
export function leaveHarborObstruction() {
    if (!isHarborObstruction(boat.x, boat.y)) return;
    boat.x = HARBOR_PORT.x;
    boat.y = HARBOR_PORT.y;
}
