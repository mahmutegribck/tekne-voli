import { cargoFreshness, fishCargo } from '../core/entities.js';
import { sfx } from '../core/sound.js';
import { gameState, playerState } from '../core/state.js';
import { formatGameClock, gameNow } from '../game/calendar.js';
import { sendCommand } from '../game/commands.js';
import { SPECIES_CONFIG } from '../game/config.js';
import { formatMarketTime } from '../game/economy.js';
import {
    canAccept, describeOrder, getDeliveryStatus, getOffers, getOrderPayout, getOrderPort, MAX_ACTIVE_ORDERS, orderSlot, orderSlotEnd
} from '../game/orders.js';
import { formatFishAmount, formatFishWeight } from '../game/upgrades.js';
import { getFastTravelDetails, startFastVoyage } from '../game/voyage.js';
import { orderHud } from './dom.js';

const activeOrders = document.getElementById('activeOrders');
const orderOffers = document.getElementById('orderOffers');
const orderNext = document.getElementById('orderNext');
const orderStatus = document.getElementById('orderStatus');
const orderHudText = document.getElementById('orderHudText');
const orderHudTime = document.getElementById('orderHudTime');

const formatPrice = value => `${value.toLocaleString('tr-TR')} TL`;

function createCard(order, now, buttons) {
    const port = getOrderPort(order);
    const card = document.createElement('article');
    card.className = 'order-card';
    card.innerHTML = '<h4></h4><p class="order-port"></p><p class="order-pay"></p><div class="order-actions"></div>';
    card.querySelector('h4').textContent = `${describeOrder(order)} (${formatFishWeight(order.species, order.quantity)})`;
    const portLabel = card.querySelector('.order-port');
    portLabel.textContent = `${port.name} · son teslim ${formatGameClock(order.deadline)}`;
    const time = document.createElement('b');
    time.dataset.deadline = order.deadline;
    portLabel.append(' · ', time);
    const freshness = fishCargo[order.species] ? cargoFreshness[order.species] : 1;
    card.querySelector('.order-pay').textContent =
        `≈ ${formatPrice(getOrderPayout(order, now, freshness))} · piyasanın %${Math.round(order.bonus * 100)} üstünde`;
    const actions = card.querySelector('.order-actions');
    for (const { label, disabled = false, primary = false, run } of buttons) {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = label;
        button.disabled = disabled;
        button.dataset.primary = String(primary);
        button.addEventListener('click', run);
        actions.append(button);
    }
    return card;
}

function activeButtons(order) {
    const status = getDeliveryStatus(order);
    const port = getOrderPort(order);
    const have = fishCargo[order.species], { name } = SPECIES_CONFIG[order.species];
    if (status === 'ready') {
        return [{
            label: 'Teslim et', primary: true, run: async () => {
                const result = await sendCommand('deliverOrder', { id: order.id });
                if (!result) return;
                orderStatus.textContent = result.error ?? `Teslim edildi: ${describeOrder(order)} · +${formatPrice(result.payout)}`;
                if (!result.error) sfx.catch();
                renderOrders();
            }
        }];
    }
    const progress = { label: `Teknede ${formatFishAmount(order.species, have)} ${name.toLocaleLowerCase('tr-TR')}`, disabled: true, run() {} };
    if (status === 'short' || have < order.quantity) return [progress];
    const { fee } = getFastTravelDetails(port);
    const blocked = Boolean(playerState.tow) || playerState.fuel <= 0 || playerState.score < fee || gameState.phase !== 'IDLE' || gameState.fastTravelPending;
    return [{ label: playerState.tow ? 'Yedekte tekne var' : `Limana git · ${formatPrice(fee)}`, primary: true, disabled: blocked, run: () => startFastVoyage(port) }];
}

let signature = '';
export function renderOrders(now = gameNow()) {
    const offers = getOffers(now);
    // Süreler her saniye, kartlar yalnızca içerik değişince yenilenir; basılan düğme elden kaçmaz.
    const nextSignature = JSON.stringify([
        playerState.orders.map(order => [order, getDeliveryStatus(order), fishCargo[order.species], getOrderPayout(order, now, cargoFreshness[order.species]), playerState.score >= getFastTravelDetails(getOrderPort(order)).fee]),
        offers.map(offer => [offer, canAccept(offer, now), getOrderPayout(offer, now)]), gameState.phase, gameState.fastTravelPending, Boolean(playerState.tow)
    ]);
    if (nextSignature !== signature) {
        signature = nextSignature;
        activeOrders.replaceChildren(...playerState.orders.map(order => createCard(order, now, activeButtons(order))));
        if (!playerState.orders.length) activeOrders.textContent = 'Kabul ettiğin sipariş yok.';
        const full = playerState.orders.length >= MAX_ACTIVE_ORDERS;
        orderOffers.replaceChildren(...offers.map(offer => createCard(offer, now, [{
            label: full ? `En çok ${MAX_ACTIVE_ORDERS} sipariş alabilirsin` : canAccept(offer, now) ? 'Kabul et' : 'Süre yetmez',
            primary: true, disabled: !canAccept(offer, now),
            run: async () => {
                const result = await sendCommand('acceptOrder', { id: offer.id });
                if (!result) return;
                orderStatus.textContent = result.error ?? `Sipariş alındı: ${describeOrder(offer)}`;
                renderOrders();
                updateOrderHud();
            }
        }])));
        if (!offers.length) orderOffers.textContent = 'Bu dilimdeki tekliflerin hepsini aldın.';
    }
    for (const time of document.querySelectorAll('#orderShop [data-deadline]')) {
        time.textContent = `${formatMarketTime(Number(time.dataset.deadline) - now)} kaldı`;
    }
    const slotEnd = orderSlotEnd(orderSlot(now));
    orderNext.textContent = `Yeni teklifler ${formatGameClock(slotEnd)}'de (${formatMarketTime(slotEnd - now)})`;
}

export function openOrders() {
    orderStatus.textContent = '';
    signature = '';
    renderOrders();
}

// Süresi en yakın sipariş ekranda tek satırda görünür.
export function updateOrderHud(now = gameNow()) {
    const order = [...playerState.orders].sort((a, b) => a.deadline - b.deadline)[0];
    orderHud.classList.toggle('hidden', !order || gameState.mode !== 'PLAYING');
    if (!order) return;
    const ready = playerState.orders.find(item => getDeliveryStatus(item) === 'ready');
    const shown = ready ?? order;
    orderHud.dataset.ready = String(Boolean(ready));
    const text = ready ? `📦 Teslim et: ${describeOrder(ready)}`
        : `📦 ${fishCargo[shown.species].toLocaleString('tr-TR')}/${describeOrder(shown)} → ${getOrderPort(shown).name}`;
    if (orderHudText.textContent !== text) orderHudText.textContent = text;
    const left = shown.deadline - now;
    orderHudTime.textContent = formatMarketTime(left);
    orderHud.dataset.late = String(left < 60_000);
}
