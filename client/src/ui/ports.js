import { boat } from '../core/entities.js';
import { canUseGameplayControls, resetJoystick } from '../core/input.js';
import { ensureAudio } from '../core/sound.js';
import { gameState, playerState } from '../core/state.js';
import { gameNow } from '../game/calendar.js';
import { advanceCargoClock } from '../game/economy.js';
import { SPECIES_CONFIG } from '../game/config.js';
import { getServicePort } from '../game/geo.js';
import { captainRules } from '../game/captain.js';
import { isOpenAt } from '../game/regions.js';
import { cancelVoyage, getFastTravelDetails, startFastVoyage } from '../game/voyage.js';
import { FUEL_PRICE_PER_LITER, HARBOR_PORT, ICE_PORT, SERVICE_PORTS } from '../game/world.js';
import {
    auctionShop, coopShop, coopStatus, fishMarket, iceShop, marketAlert, marketBoard, marketStatus,
    orderHud, orderShop, portShopBtn, returnToMarketBtn, shopModal, yardShop
} from './dom.js';
import { openAuctions } from './auction.js';
import { openPersonalHarbor } from './harbor.js';
import { renderCoop, renderIceShop } from './ice-coop.js';
import { renderFishMarket, renderMarketBoard } from './market.js';
import { openOrders } from './orders.js';
import { openYard, renderNetCatalog } from '../yard/yard-ui.js';

const callIceBtn = document.getElementById('callIceBtn');
const shopToggleBtn = document.getElementById('shopToggleBtn');
const shopTitle = document.getElementById('shopTitle');
const portGuide = document.getElementById('portGuide');
const netShop = document.getElementById('netShop');
const marketToggleBtn = document.getElementById('marketToggleBtn');
const closeShopBtn = document.getElementById('closeShopBtn');

function renderFastPorts() {
    const list = document.getElementById('fastPortList');
    list.replaceChildren();
    for (const port of SERVICE_PORTS) {
        const { distance, miles, fee, arrivalRadius } = getFastTravelDetails(port);
        const row = document.createElement('div');
        row.className = 'flex items-center justify-between gap-2 rounded-xl bg-slate-800 p-3';
        const label = document.createElement('div');
        label.className = 'min-w-0';
        label.innerHTML = '<b></b><span class="block font-semibold text-white"></span><span class="block"></span>';
        const [name, trip, info] = label.children;
        name.textContent = port.name;
        name.style.color = port.color;
        trip.textContent = `${miles.toLocaleString('tr-TR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} mil · ${fee.toLocaleString('tr-TR')} TL`;
        info.textContent = [
            port.info,
            port.specialty && `Uzmanlığı ${SPECIES_CONFIG[port.specialty].name.toLocaleLowerCase('tr-TR')}: bu balığa daha çok öder.`,
            port.fuel && `Mazot ${FUEL_PRICE_PER_LITER} TL/L.`
        ].filter(Boolean).join(' ');
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'shrink-0 rounded-lg bg-sky-300 px-3 py-2 font-bold text-slate-950 disabled:bg-slate-700 disabled:text-slate-400';
        const isOpen = isOpenAt(port);
        button.textContent = !isOpen ? `🔒 Seviye ${captainRules.regionAt(port.x, port.y).level}` : distance <= arrivalRadius ? 'Buradasın' : playerState.tow ? 'Yedekte tekne var' : playerState.fuel <= 0 ? 'Mazot yok' : playerState.score < fee ? 'Bakiye yetersiz' : 'Hızlı git';
        button.disabled = !isOpen || distance <= arrivalRadius || Boolean(playerState.tow) || playerState.fuel <= 0 || playerState.score < fee || gameState.phase !== 'IDLE';
        button.addEventListener('click', () => startFastVoyage(port));
        row.append(label, button);
        list.append(row);
    }
}

export function openPortShop(port = null, section = port?.type) {
    ensureAudio();
    resetJoystick();
    cancelVoyage();
    boat.speed = 0;
    gameState.marketShopPort = section === 'market' ? port : null;
    shopTitle.textContent = section === 'offers' ? 'Balık teklifleri' : section === 'orders' ? 'Liman siparişleri' : section === 'auction' ? 'Balık mezadı' : port?.name || 'Limanlar';
    portGuide.classList.toggle('hidden', Boolean(section));
    if (!section) renderFastPorts();
    netShop.classList.toggle('hidden', section !== 'nets');
    yardShop.classList.toggle('hidden', section !== 'yard');
    fishMarket.classList.toggle('hidden', section !== 'market');
    marketBoard.classList.toggle('hidden', section !== 'offers');
    iceShop.classList.toggle('hidden', section !== 'ice');
    coopShop.classList.toggle('hidden', section !== 'coop');
    orderShop.classList.toggle('hidden', section !== 'orders');
    auctionShop.classList.toggle('hidden', section !== 'auction');
    if (section === 'auction') openAuctions();
    if (section === 'orders') {
        advanceCargoClock();
        openOrders();
    }
    if (section === 'coop') {
        advanceCargoClock();
        coopStatus.textContent = '';
        renderCoop();
    }
    if (section === 'ice') {
        advanceCargoClock();
        renderIceShop();
    }
    if (section === 'nets') renderNetCatalog();
    if (section === 'yard') openYard();
    if (section === 'market') {
        marketStatus.textContent = '';
        renderFishMarket();
    }
    if (section === 'offers') {
        advanceCargoClock();
        renderMarketBoard(gameNow());
    }
    shopModal.classList.remove('hidden');
    shopModal.firstElementChild.scrollTop = 0;
    closeShopBtn.focus();
}

export function closePortShop() {
    shopModal.classList.add('hidden');
}

function openBoard(section) {
    gameState.marketAlertUntil = 0;
    marketAlert.classList.add('hidden');
    openPortShop(null, section);
}
const openMarketBoard = () => openBoard('offers');
const openOrderBoard = () => openBoard('orders');
const openAuctionBoard = () => openBoard('auction');

callIceBtn.addEventListener('click', () => {
    if (canUseGameplayControls()) openPortShop(ICE_PORT);
});
marketToggleBtn.addEventListener('click', openMarketBoard);
marketAlert.addEventListener('click', () => openBoard(gameState.marketAlertTarget));
document.getElementById('auctionBtn').addEventListener('click', openAuctionBoard);
document.getElementById('marketAuctionBtn').addEventListener('click', openAuctionBoard);
document.getElementById('ordersBtn').addEventListener('click', openOrderBoard);
orderHud.addEventListener('click', openOrderBoard);
document.getElementById('guideMarketBtn').addEventListener('click', openMarketBoard);
document.getElementById('compareMarketBtn').addEventListener('click', openMarketBoard);
returnToMarketBtn.addEventListener('click', () => {
    const dock = getServicePort();
    if (dock?.type === 'market') openPortShop(dock);
});
shopToggleBtn.addEventListener('click', () => openPortShop());
portShopBtn.addEventListener('click', () => {
    const port = getServicePort();
    if (port === HARBOR_PORT) openPersonalHarbor();
    else if (port) openPortShop(port);
});
closeShopBtn.addEventListener('click', closePortShop);
shopModal.addEventListener('keydown', event => {
    if (event.key === 'Escape') closePortShop();
});
