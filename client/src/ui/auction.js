import { fishCargo } from '../core/entities.js';
import { sfx } from '../core/sound.js';
import { gameState, playerState } from '../core/state.js';
import { AUCTION, bidProblem, getAuctionPort, getOpening, getResaleValue, sellProblem } from '../game/auction.js';
import { gameNow } from '../game/calendar.js';
import { sendCommand } from '../game/commands.js';
import { SPECIES_CONFIG } from '../game/config.js';
import { advanceCargoClock, formatMarketTime } from '../game/economy.js';
import { describeOrder } from '../game/orders.js';
import { auctionRules } from '../game/rules.js';
import { formatFishAmount, formatFishWeight } from '../game/upgrades.js';
import { auctionShop, shopModal } from './dom.js';
import { updateHud } from './hud.js';
import { showMarketAlert } from './market.js';

const status = document.getElementById('auctionStatus');
const list = document.getElementById('auctionList');
const sellHint = document.getElementById('auctionSellHint');
const form = document.getElementById('auctionForm');
const speciesSelect = document.getElementById('auctionSpecies');
const quantityInput = document.getElementById('auctionQuantity');
const quantityText = document.getElementById('auctionQuantityText');
const preview = document.getElementById('auctionPreview');

const formatPrice = value => `${value.toLocaleString('tr-TR')} TL`;
const formatPercent = rate => `%${Math.round(rate * 100)}`;
const isShown = () => !shopModal.classList.contains('hidden') && !auctionShop.classList.contains('hidden');

const openingInputs = AUCTION.openings.map(opening => {
    const label = document.createElement('label'), input = document.createElement('input');
    Object.assign(input, { type: 'radio', name: 'auctionOpening', value: opening, checked: opening === 1 });
    label.append(input, ` Piyasanın ${formatPercent(opening)}'${opening === 0.8 ? 'i' : opening === 1 ? 'ü' : 'si'}`);
    document.getElementById('auctionOpenings').append(label);
    return input;
});
const selectedOpening = () => Number(openingInputs.find(input => input.checked).value);

// Açık mezattaki değişikliği duyurur; previous, aynı mezadın önceki yanıttaki hâlidir.
function describeChange(auction, previous) {
    const { result, mine, leading, price, sellerName } = auction, fish = describeOrder(auction);
    if (result && !previous?.result) {
        if (mine && result.sold) return { text: `Mezatta satıldı: ${fish} · +${formatPrice(result.payout)}`, good: true };
        if (mine) return { text: `Mezatta alıcı çıkmadı: ${fish} ambara döndü` };
        if (leading && result.sold) return { text: `Mezadı kazandın: ${fish} · ${formatPrice(price)}`, good: true };
        return previous?.leading ? { text: `Mezat iptal oldu: ${fish} · paran geri verildi` } : null;
    }
    if (result) return null;
    if (!previous) return mine ? null : { text: `${sellerName} mezat açtı: ${fish}` };
    return previous.leading && !leading ? { text: `Teklifin geçildi: ${fish} · ${formatPrice(price)}` } : null;
}

// Oturum yanıtındaki mezatlar. İlk yanıtta duyuru yapılmaz.
export function applyAuctions(auctions, announce = true) {
    const previous = new Map(gameState.auctions.map(auction => [auction.id, auction]));
    gameState.auctions = auctions;
    if (announce) {
        for (const auction of auctions) {
            const change = describeChange(auction, previous.get(auction.id));
            if (!change) continue;
            showMarketAlert(change.text, gameNow(), 'auction');
            if (isShown()) status.textContent = change.text;
            if (change.good) sfx.catch();
            // Bakiye ve ambar, pencere açıkken de sonucu göstermelidir.
            updateHud();
        }
    }
    if (isShown()) renderAuctions();
}

function bidButton(auction, amount, primary) {
    const button = document.createElement('button'), problem = bidProblem(auction, amount);
    button.type = 'button';
    button.disabled = Boolean(problem);
    button.dataset.primary = String(primary);
    button.textContent = `${formatPrice(amount)} ver`;
    button.addEventListener('click', async () => {
        const result = await sendCommand('bid', { id: auction.id, amount });
        if (!result) return;
        status.textContent = result.error ?? `Teklif verildi: ${describeOrder(auction)} · ${formatPrice(amount)}`;
        renderAuctions();
    });
    return button;
}

function priceText({ result, price, leader, leading, nextBid }) {
    if (result) return result.sold ? `Satıldı · ${formatPrice(price)} · ${leading ? 'sen aldın' : leader}` : result.cancelled ? 'İptal edildi' : 'Alıcı çıkmadı';
    return price === null ? `Açılış ${formatPrice(nextBid)} · henüz teklif yok` : `${formatPrice(price)} · ${leading ? 'sen öndesin' : `${leader} önde`}`;
}

function createCard(auction, now) {
    const { species, quantity, freshness, mine, leading, result, nextBid, cap } = auction;
    const card = document.createElement('article');
    card.className = 'order-card';
    card.innerHTML = '<h4></h4><p class="order-port"></p><p class="order-pay"></p><p data-note class="empty:hidden"></p><div class="order-actions auction-bids empty:hidden"></div>';
    card.querySelector('h4').textContent = `${describeOrder(auction)} (${formatFishWeight(species, quantity)})`;
    const origin = card.querySelector('.order-port');
    origin.textContent = `${mine ? 'Senin balığın' : auction.sellerName} · ${getAuctionPort(auction).name} · tazelik ${formatPercent(freshness)}`;
    if (!result) {
        const time = document.createElement('b');
        time.dataset.auction = auction.id;
        origin.append(' · ', time);
    }
    card.querySelector('.order-pay').textContent = priceText(auction);
    if (result || mine) return card;
    const note = card.querySelector('[data-note]');
    if (leading) note.textContent = 'Teklifinin tutarı ayrıldı; geçilirsen geri verilir.';
    else if (nextBid === null) note.textContent = 'En yüksek fiyata ulaşıldı.';
    else {
        note.textContent = [`Alıcılarda en iyi ≈ ${formatPrice(getResaleValue(auction, now))}`, bidProblem(auction, nextBid)].filter(Boolean).join(' · ');
        const raised = Math.min(cap, auctionRules.roundUp(nextBid * 1.15));
        card.querySelector('.order-actions').append(...[...new Set([nextBid, raised])].map((amount, index) => bidButton(auction, amount, index === 0)));
    }
    return card;
}

function renderPreview(now) {
    const species = speciesSelect.value, quantity = Number(quantityInput.value);
    quantityText.textContent = `${formatFishAmount(species, quantity)} (${formatFishWeight(species, quantity)})`;
    const { value, price } = getOpening(species, quantity, selectedOpening(), now);
    preview.textContent = `Açılış ${formatPrice(price)} · buradaki değeri ${formatPrice(value)} · komisyon ${formatPercent(AUCTION.commission)}`;
}

let stockSignature = '';
function renderForm(now) {
    const problem = sellProblem();
    sellHint.textContent = problem ?? '';
    form.hidden = Boolean(problem);
    if (problem) return;
    // Seçim, yalnızca ambardaki balık değişince yenilenir.
    const signature = JSON.stringify(fishCargo);
    if (signature !== stockSignature) {
        stockSignature = signature;
        const selected = speciesSelect.value;
        const available = Object.keys(fishCargo).filter(species => fishCargo[species]);
        speciesSelect.replaceChildren(...available.map(species => new Option(SPECIES_CONFIG[species].name, species)));
        if (available.includes(selected)) speciesSelect.value = selected;
        resetQuantity();
    }
    renderPreview(now);
}
function resetQuantity() {
    // Sınır önce yazılmalıdır; tarayıcı değeri eski sınıra kırpar.
    quantityInput.max = fishCargo[speciesSelect.value];
    quantityInput.value = quantityInput.max;
}

let listSignature = '';
export function renderAuctions(now = gameNow()) {
    advanceCargoClock(now);
    const { auctions } = gameState;
    // Süreler her saniye, kartlar yalnızca içerik değişince yenilenir; basılan düğme elden kaçmaz.
    const signature = JSON.stringify(auctions.map(({ endsAt, ...auction }) =>
        [auction, auction.nextBid && bidProblem(auction, auction.nextBid), getResaleValue(auction, now), playerState.score >= auction.nextBid * 1.15]));
    if (signature !== listSignature) {
        listSignature = signature;
        list.replaceChildren(...[...auctions].sort((a, b) => Boolean(a.result) - Boolean(b.result) || a.endsAt - b.endsAt).map(auction => createCard(auction, now)));
        if (!auctions.length) list.textContent = 'Şu an açık mezat yok.';
    }
    // Son saniyelerde gelen teklif süreyi uzatır; süre karttan değil güncel yanıttan yazılır.
    const endsAt = new Map(auctions.map(auction => [auction.id, auction.endsAt]));
    for (const time of list.querySelectorAll('[data-auction]')) time.textContent = `${formatMarketTime(endsAt.get(time.dataset.auction) - now)} kaldı`;
    renderForm(now);
}

export function openAuctions() {
    status.textContent = '';
    listSignature = stockSignature = '';
    renderAuctions();
}

speciesSelect.addEventListener('change', () => { resetQuantity(); renderPreview(gameNow()); });
form.addEventListener('input', () => renderPreview(gameNow()));
form.addEventListener('submit', async event => {
    event.preventDefault();
    const lot = { species: speciesSelect.value, quantity: Number(quantityInput.value) };
    const result = await sendCommand('openAuction', { ...lot, opening: selectedOpening() });
    if (!result) return;
    status.textContent = result.error ?? `Mezat başladı: ${describeOrder(lot)}`;
    renderAuctions();
});
