import { sfx } from '../core/sound.js';
import { gameState, playerState } from '../core/state.js';
import { gameNow } from '../game/calendar.js';
import { sendCommand } from '../game/commands.js';
import { ICE_DELIVERY_FEE, ICE_PRICE } from '../game/config.js';
import { getCoopOrders } from '../game/economy.js';
import { getServicePort } from '../game/geo.js';
import { formatFishWeight } from '../game/upgrades.js';
import { ICE_PORT } from '../game/world.js';
import { coopShop, coopStatus, iceShop, shopModal } from './dom.js';

const iceShopStock = document.getElementById('iceShopStock');
const buyIceBtn = document.getElementById('buyIceBtn');
const iceShopPrice = document.getElementById('iceShopPrice');
const coopOrders = document.getElementById('coopOrders');

export function formatIceTime() {
    const seconds = Math.ceil(playerState.iceRemainingMs / 1000);
    return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

export function renderIceShop() {
    iceShopStock.textContent = `Kalan buz süresi: ${formatIceTime()}`;
    const deliveryFee = getServicePort() === ICE_PORT ? 0 : ICE_DELIVERY_FEE;
    const total = ICE_PRICE + deliveryFee;
    iceShopPrice.textContent = deliveryFee
        ? `Buz: ${ICE_PRICE.toLocaleString('tr-TR')} TL + çağırma bedeli: ${deliveryFee.toLocaleString('tr-TR')} TL = toplam ${total.toLocaleString('tr-TR')} TL. Buz hemen teslim edilir.`
        : `İskele fiyatı: ${ICE_PRICE.toLocaleString('tr-TR')} TL · Çağırma bedeli yok.`;
    buyIceBtn.disabled = playerState.score < total;
    buyIceBtn.textContent = `${deliveryFee ? '5 dakikalık buz çağır' : '5 dakikalık buz al'} · ${total.toLocaleString('tr-TR')} TL${playerState.score < total ? ' · Bakiye yetersiz' : ''}`;
}

buyIceBtn.addEventListener('click', async () => {
    if (gameState.mode !== 'PLAYING' || shopModal.classList.contains('hidden') || iceShop.classList.contains('hidden')) return;
    const result = await sendCommand('buyIce');
    if (!result) return;
    renderIceShop();
    if (result.error) iceShopStock.textContent = result.error;
    else sfx.catch();
});

export function renderCoop(now = gameNow()) {
    const orders = getCoopOrders(now);
    const signature = JSON.stringify(orders);
    if (coopOrders.dataset.orders === signature) return;
    coopOrders.dataset.orders = signature;
    coopOrders.replaceChildren();
    for (const order of orders) {
        const row = document.createElement('div');
        row.className = 'space-y-2 rounded-xl bg-slate-800 p-3';
        const details = document.createElement('p');
        details.className = 'font-semibold text-white';
        details.textContent = `${order.name} · ${order.quantity} ${order.unit} (${formatFishWeight(order.species, order.quantity)}) isteniyor · Teknede ${order.available} ${order.unit}`;
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'w-full rounded-lg bg-pink-300 p-2 font-bold text-slate-950 disabled:bg-slate-700 disabled:text-white';
        button.disabled = order.delivered || order.available < order.quantity;
        button.textContent = order.delivered ? 'Bugün teslim edildi'
            : `Teslim et · ${order.payout.toLocaleString('tr-TR')} TL`;
        button.addEventListener('click', async () => {
            if (shopModal.classList.contains('hidden') || coopShop.classList.contains('hidden')) return;
            const result = await sendCommand('coop', { species: order.species, expected: order.payout });
            if (!result) return;
            renderCoop();
            coopStatus.textContent = result.error
                ?? `${result.quantity} ${order.unit} teslim edildi. +${result.payout.toLocaleString('tr-TR')} TL`;
            if (!result.error) sfx.catch();
        });
        row.append(details, button);
        coopOrders.append(row);
    }
}
