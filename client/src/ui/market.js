import { boat } from '../core/entities.js';
import { sfx } from '../core/sound.js';
import { gameState, playerState } from '../core/state.js';
import {
    gameNow, getWeather, isMorningMarket, MARKET_PERIOD_MS, msUntilGameHour, weatherPercent
} from '../game/calendar.js';
import { sendCommand } from '../game/commands.js';
import { MORNING_MARKET } from '../game/config.js';
import {
    advanceCargoClock, formatMarketTime, freshnessImpactText, getMarketOffer, getMarketPrices
} from '../game/economy.js';
import { getServicePort } from '../game/geo.js';
import { captainRules } from '../game/captain.js';
import { orderSlot } from '../game/orders.js';
import { isOpenAt } from '../game/regions.js';
import { formatFishWeight } from '../game/upgrades.js';
import { getFastTravelDetails, planVoyage, startFastVoyage } from '../game/voyage.js';
import { formatMiles, MARKET_PORTS } from '../game/world.js';
import { fishMarket, marketAlert, marketStatus, returnToMarketBtn, shopModal } from './dom.js';
import { closePortShop } from './ports.js';

const marketDate = document.getElementById('marketDate');
const marketRows = document.getElementById('marketRows');
const sellCatchBtn = document.getElementById('sellCatchBtn');
const returnToHaulBtn = document.getElementById('returnToHaulBtn');
const marketCycle = document.getElementById('marketCycle');
const marketOffers = document.getElementById('marketOffers');
const marketAlertText = document.getElementById('marketAlertText');
let displayedTotal = 0;

const marketCards = MARKET_PORTS.map(port => {
    const card = document.createElement('article');
    card.className = 'flex items-center justify-between gap-3 rounded-xl border border-slate-700 bg-slate-800/80 p-3';
    card.innerHTML = `
                <div class="min-w-0">
                    <h3 class="text-sm font-extrabold"></h3>
                    <strong class="block text-base text-emerald-200" data-total></strong>
                </div>
                <button type="button" class="shrink-0 rounded-lg bg-sky-300 px-3 py-2 font-bold text-slate-950 disabled:bg-slate-700 disabled:text-slate-300" data-go></button>`;
    const title = card.querySelector('h3');
    title.textContent = port.name;
    title.style.color = port.color;
    const goBtn = card.querySelector('[data-go]');
    goBtn.addEventListener('click', () => startFastVoyage(port));
    marketOffers.append(card);
    return { card, goBtn, total: card.querySelector('[data-total]') };
});

function morningText(now) {
    const { start, end, rate } = MORNING_MARKET;
    return isMorningMarket(now) ? `Sabah hali açık: ${weatherPercent(rate)} · ${formatMarketTime(msUntilGameHour(end, now))} kaldı`
        : `Sabah hali (${weatherPercent(rate)}) ${formatMarketTime(msUntilGameHour(start, now))} sonra`;
}

const MARKET_ALERT_MS = 8000;
const marketAlertAction = document.getElementById('marketAlertAction');
const ALERT_ACTIONS = { offers: 'Teklifleri aç →', orders: 'Siparişleri aç →', auction: 'Mezadı aç →' };
export function showMarketAlert(text, now, target = 'offers', until = now + MARKET_ALERT_MS) {
    marketAlertText.textContent = text;
    marketAlertAction.textContent = ALERT_ACTIONS[target];
    gameState.marketAlertTarget = target;
    gameState.marketAlertUntil = until;
}

// Sabah halinden iki oyun saati önce ve açılışta haber verir.
function announceMorningMarket(now) {
    const hour = roomRules.gameHour(now);
    const stage = isMorningMarket(now) ? 'open' : hour >= MORNING_MARKET.start - 2 && hour < MORNING_MARKET.start ? 'soon' : null;
    if (stage === gameState.morningStage) return;
    gameState.morningStage = stage;
    if (stage === 'soon') showMarketAlert(`Sabah hali 05.00'te açılıyor: fiyatlar ${weatherPercent(MORNING_MARKET.rate)}`, now);
    if (stage === 'open') showMarketAlert(`Sabah hali açıldı: 08.00'e kadar ${weatherPercent(MORNING_MARKET.rate)}`, now);
}

function announceOrders(now) {
    const slot = orderSlot(now);
    if (slot === gameState.lastOrderSlot) return;
    const first = gameState.lastOrderSlot === null;
    gameState.lastOrderSlot = slot;
    if (!first || now >= gameState.marketAlertUntil) showMarketAlert('Limanlardan yeni siparişler var', now, 'orders');
}

export function renderMarketBoard(now) {
    marketCycle.textContent = `Piyasa fiyatları ${formatMarketTime(MARKET_PERIOD_MS - now % MARKET_PERIOD_MS)} sonra yenilenir · Hava: ${getWeather(now).name} (fiyat ${weatherPercent(getWeather(now).priceRate)}) · ${morningText(now)}`;
    const offers = MARKET_PORTS.map(port => getMarketOffer(port, now));
    const bestTotal = Math.max(...offers.filter(({ port }) => isOpenAt(port)).map(({ quote }) => quote.total));
    for (const [index, offer] of offers.entries()) {
        const { port, quote } = offer;
        const card = marketCards[index];
        const isOpen = isOpenAt(port), best = isOpen && quote.total > 0 && quote.total === bestTotal;
        card.card.classList.toggle('border-emerald-400', best);
        card.card.classList.toggle('border-slate-700', !best);
        card.total.textContent = quote.total ? `${quote.total.toLocaleString('tr-TR')} TL` : 'Ambar boş';
        const { distance, fee, arrivalRadius } = getFastTravelDetails(port);
        card.goBtn.disabled = !isOpen || distance <= arrivalRadius || Boolean(playerState.tow) || playerState.fuel <= 0 || playerState.score < fee || gameState.phase !== 'IDLE' || gameState.fastTravelPending;
        const feeText = `${fee.toLocaleString('tr-TR')} TL`;
        card.goBtn.textContent = !isOpen ? `🔒 Seviye ${captainRules.regionAt(port.x, port.y).level}` : distance <= arrivalRadius ? 'Buradasın' : playerState.tow ? 'Yedekte tekne var' : playerState.fuel <= 0 ? 'Mazot yok' : playerState.score < fee ? `Yetersiz bakiye · ${feeText}` : `Git · ${feeText}`;
        card.goBtn.setAttribute('aria-label', `${port.name}: ${card.goBtn.textContent}`);
    }
    const dock = getServicePort();
    returnToMarketBtn.classList.toggle('hidden', dock?.type !== 'market');
    if (dock?.type === 'market') returnToMarketBtn.textContent = `${dock.name} · Satışa geç`;
}

export function renderMarketHud(now) {
    const period = Math.floor(now / MARKET_PERIOD_MS);
    if (period !== gameState.lastMarketPeriod) {
        const port = MARKET_PORTS[period % MARKET_PORTS.length];
        const { promotionEnd } = getMarketPrices(port, now);
        if (promotionEnd && isOpenAt(port)) {
            showMarketAlert(`${port.name} avantajlı alım açtı`, now, 'offers', Math.min(now + MARKET_ALERT_MS, promotionEnd));
        } else if (gameState.lastMarketPeriod !== null) {
            showMarketAlert('Balık alıcıları fiyatlarını yeniledi', now);
        }
        gameState.lastMarketPeriod = period;
    }
    announceMorningMarket(now);
    announceOrders(now);
    marketAlert.classList.toggle('hidden', now >= gameState.marketAlertUntil);
}

export function renderFishMarket(now = gameNow()) {
    advanceCargoClock();
    const { quote, promotionEnd } = getMarketOffer(gameState.marketShopPort, now);
    const { rows, total } = quote;
    displayedTotal = total;
    document.getElementById('marketFreshnessImpact').textContent = freshnessImpactText(quote);
    marketDate.textContent = [
        promotionEnd ? `Avantajlı alım · ${formatMarketTime(promotionEnd - now)} kaldı` : 'Güncel fiyatlar', morningText(now)
    ].join(' · ');
    marketRows.replaceChildren();
    for (const { species, name, unit, quantity, price, freshness, basePrice } of rows) {
        const row = document.createElement('tr');
        const speciesCell = document.createElement('th');
        speciesCell.scope = 'row';
        speciesCell.className = 'py-2 font-semibold text-white';
        speciesCell.textContent = name;
        const quantityCell = document.createElement('td');
        quantityCell.className = 'py-2 text-right';
        quantityCell.textContent = `${quantity.toLocaleString('tr-TR')} ${unit}`;
        if (quantity) {
            const weight = document.createElement('span');
            weight.className = 'block text-[10px] text-slate-400';
            weight.textContent = formatFishWeight(species, quantity);
            quantityCell.append(weight);
        }
        const freshnessCell = document.createElement('td');
        freshnessCell.className = 'py-2 text-right';
        freshnessCell.textContent = quantity ? `%${Math.round(freshness * 100)}` : '—';
        const priceCell = document.createElement('td');
        priceCell.className = 'py-2 text-right text-emerald-200';
        priceCell.textContent = `${price.toLocaleString('tr-TR')} TL / ${unit}`;
        if (price < basePrice) {
            const freshPrice = document.createElement('span');
            freshPrice.className = 'block text-[10px] text-slate-400';
            freshPrice.textContent = `Tam taze: ${basePrice.toLocaleString('tr-TR')} TL`;
            priceCell.append(freshPrice);
        }
        row.append(speciesCell, quantityCell, freshnessCell, priceCell);
        marketRows.append(row);
    }
    sellCatchBtn.disabled = total === 0;
    sellCatchBtn.textContent = total > 0
        ? `Tümünü sat · ${total.toLocaleString('tr-TR')} TL`
        : 'Teknede satılacak balık yok';
    const spot = total === 0 && gameState.lastHaulSpot;
    returnToHaulBtn.hidden = !spot;
    if (spot) returnToHaulBtn.textContent = `Av yerine dön · ${formatMiles(Math.hypot(spot.x - boat.x, spot.y - boat.y), 1)}`;
}

returnToHaulBtn.addEventListener('click', () => {
    closePortShop();
    void planVoyage(gameState.lastHaulSpot);
});

sellCatchBtn.addEventListener('click', async () => {
    if (!gameState.marketShopPort || shopModal.classList.contains('hidden') || fishMarket.classList.contains('hidden')) return;
    const impact = freshnessImpactText(getMarketOffer(gameState.marketShopPort, gameNow()).quote);
    const result = await sendCommand('sell', { expected: displayedTotal });
    if (!result || !gameState.marketShopPort) return;
    renderFishMarket();
    if (result.error) {
        marketStatus.textContent = result.error;
        return;
    }
    marketStatus.textContent = `Balıklar satıldı. Bakiyeye ${result.total.toLocaleString('tr-TR')} TL eklendi. ${impact}.`;
    sfx.catch();
});
