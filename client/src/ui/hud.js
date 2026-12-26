import { boat, cargoFreshness, fishCargo, net } from '../core/entities.js';
import { gameState, playerState } from '../core/state.js';
import { STORM_NOTICE_MS } from '../game/forecast.js';
import { activeSpecies, formatGameClock, gameNow, getCalendar, getForecast, getMoon, getWeather, migrationRuns, MONTH_DURATION_MS, nightLevel, WEATHER_PERIOD_MS, weatherPercent } from '../game/calendar.js';
import { captainRules, formatFishGrams } from '../game/captain.js';
import { MAX_NET_GAP_KULAC, NET_TYPES, PIXELS_PER_KULAC, SPECIES_CONFIG } from '../game/config.js';
import { canCutNet } from '../game/fishing.js';
import { attackSummary } from '../game/predators.js';
import { getBoatKnots, getBoatWind, getCurrent } from '../game/navigation.js';
import { LAMP_MIN_NIGHT } from '../game/lamp.js';
import { formatMarketTime } from '../game/economy.js';
import { getRescueQuote } from '../game/fuel.js';
import { getDepthAtY, getServicePort, isNearDock } from '../game/geo.js';
import { getHullCondition, getHullLevel } from '../game/hull.js';
import { playerRules } from '../game/rules.js';
import { formatBoy, formatKg, formatKulac } from '../game/units.js';
import {
    effectiveNetGap, formatFishAmount, formatFishWeight, getCargoCapacity, getCargoLoad, getSonarRange
} from '../game/upgrades.js';
import { formatMiles, FUEL_PRICE_PER_LITER } from '../game/world.js';
import { renderCatchSale } from './catch-sale.js';
import { actionBtn, catchReport, cutNetBtn, iceHud, lampBtn, portShopBtn, refuelBtn, rescueBtn } from './dom.js';
import { formatIceTime } from './ice-coop.js';

const sonarLabel = document.getElementById('sonarLabel');

const scoreVal = document.getElementById('scoreVal');
const cargoHud = document.getElementById('cargoHud');
const catchLimitHud = document.getElementById('catchLimitHud');
const fishCounts = Object.fromEntries(Object.entries({
    palamut: 'fishCountVal', lufer: 'luferCountVal', torik: 'torikCountVal',
    sardalya: 'sardalyaCountVal', hamsi: 'hamsiCountVal'
}).map(([species, id]) => [species, document.getElementById(id)]));
const clockVal = document.getElementById('clockVal');
const nextWeatherHud = document.getElementById('nextWeatherHud');
const forecastHud = document.getElementById('forecastHud');
const migrationHud = document.getElementById('migrationHud');
const moonHud = document.getElementById('moonHud');
const currentHud = document.getElementById('currentHud');
const speedVal = document.getElementById('speedVal');
const windVal = document.getElementById('windVal');
const windHud = document.getElementById('windHud');
const loadHud = document.getElementById('loadHud');
const depthVal = document.getElementById('depthVal');
const fuelVal = document.getElementById('fuelVal');
const hullVal = document.getElementById('hullVal');
const catchReportBody = document.getElementById('catchReportBody');
document.getElementById('catchReportClose').addEventListener('click', () => catchReport.classList.add('hidden'));
const netRemaining = document.getElementById('netRemaining');
const predatorAlert = document.getElementById('predatorAlert');
const activeNetVal = document.getElementById('activeNetVal');
function connectToggle(button, panel, label) {
    const setExpanded = expanded => {
        panel.classList.toggle('is-expanded', expanded);
        button.setAttribute('aria-expanded', String(expanded));
        button.textContent = `${label} ${expanded ? '▴' : '▾'}`;
    };
    button.addEventListener('click', () => setExpanded(!panel.classList.contains('is-expanded')));
    return setExpanded;
}
connectToggle(document.getElementById('hudStatsToggle'), document.getElementById('hudStats'), 'Detaylar');

const hudMenu = document.getElementById('hudMenu');
const hudMenuToggle = document.getElementById('hudMenuToggle');
const setMenuExpanded = connectToggle(hudMenuToggle, hudMenu, 'Menü');
// Seçim yakalama aşamasında menüyü kapatır; açılan pencere kapanınca odak Menü düğmesine döner.
hudMenu.addEventListener('click', event => {
    if (!event.target.closest('button')) return;
    setMenuExpanded(false);
    hudMenuToggle.focus();
}, true);
document.addEventListener('pointerdown', event => {
    if (hudMenu.classList.contains('is-expanded') && !hudMenu.contains(event.target) && !hudMenuToggle.contains(event.target)) setMenuExpanded(false);
}, true);
document.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || !hudMenu.classList.contains('is-expanded')) return;
    setMenuExpanded(false);
    hudMenuToggle.focus();
});

const formatKnots = knots => `${knots.toLocaleString('tr-TR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} knot`;

const freshnessHud = Object.fromEntries(Object.entries(fishCounts).map(([species, count]) => {
    const label = document.createElement('div');
    label.className = 'text-[10px] text-slate-300';
    count.after(label);
    return [species, label];
}));

export function renderFreshnessHud() {
    for (const species of Object.keys(fishCargo)) {
        freshnessHud[species].textContent = fishCargo[species]
            ? `Tazelik %${Math.round(cargoFreshness[species] * 100)}` : '';
    }
}

const activeFishHud = document.getElementById('activeFishHud');
const reefBanHud = document.getElementById('reefBanHud');
const fishingHud = document.getElementById('fishingHud');
// Resif yasağı satırının bir ayı; o ay kapalı resif yoksa boştur.
function reefBanPart(label, month) {
    const names = reefRules.closedIds(month).map(id => reefRules.byId.get(id).name).join(', ');
    return names && `${label}: ${names}`;
}
// Boş metin satırı panelden kaldırır.
function setText(element, text) {
    if (element.textContent !== text) element.textContent = text;
}

function eatenText({ eaten }) {
    if (!eaten.length) return [];
    return [`Yenen: ${eaten.map(([species, amount]) => `${formatFishAmount(species, amount)} ${SPECIES_CONFIG[species].name.toLocaleLowerCase('tr-TR')}`).join(', ')}`];
}

export function updateHud() {
    const now = gameNow();
    const sonarText = `Sonar · ${formatMiles(getSonarRange(), 1)}`;
    if (sonarLabel.textContent !== sonarText) sonarLabel.textContent = sonarText;
    const weather = getWeather(now);
    const calendar = getCalendar(now);
    document.getElementById('calendarHud').textContent = `${calendar.month} · ${calendar.season.name} · ${formatMarketTime(MONTH_DURATION_MS - now % MONTH_DURATION_MS)} sonra ${getCalendar(now + MONTH_DURATION_MS).month}`;
    const month = reefRules.monthIndex(now);
    setText(reefBanHud, [reefBanPart('Resif yasağı', month), reefBanPart('Gelecek ay yasak', month + 1)].filter(Boolean).join(' · '));
    // Yalnızca takılı ağın tuttuğu türler yazılır.
    const targets = NET_TYPES[playerState.activeNet]?.species ?? [];
    const active = activeSpecies(now).filter(species => targets.includes(species)).map(species => SPECIES_CONFIG[species].name);
    setText(activeFishHud, active.length ? `Şu an hareketli: ${active.join(', ')}` : '');
    const runs = migrationRuns(now).filter(({ species }) => targets.includes(species)).map(({ species, area }) => `${SPECIES_CONFIG[species].name} → ${area.name}`);
    setText(migrationHud, runs.length ? `Göç: ${runs.join(', ')}` : '');
    fishingHud.classList.toggle('hidden', !active.length && !runs.length && !reefBanHud.textContent);
    const night = nightLevel(now);
    const moon = getMoon(now);
    setText(moonHud, night > 0.5 ? `Ay: ${moon.icon} ${moon.name}` : '');
    const current = getCurrent();
    setText(currentHud, current ? `Akıntı: ${current.arrow} ${formatKnots(current.knots)}` : '');
    const wind = getBoatWind();
    setText(windVal, `${wind.arrow} ${wind.name} · ${wind.force} bofor`);
    windVal.dataset.drifting = wind.drifting;
    windVal.title = `${wind.name}: ${wind.from} esiyor, ${wind.force} bofor`;
    setText(windHud, `Rüzgâr: ${wind.arrow} ${wind.name} · ${wind.from} · ${wind.force} bofor${wind.drifting ? ' · tekneyi sürüklüyor' : ''}`);
    const clockText = `${night > 0.5 ? moon.icon : '☀️'} ${formatGameClock(now)}`;
    if (clockVal.textContent !== clockText) clockVal.textContent = clockText;
    lampBtn.classList.toggle('hidden', night <= LAMP_MIN_NIGHT || gameState.mode !== 'PLAYING');
    lampBtn.setAttribute('aria-pressed', String(gameState.lampOn));
    const forecast = getForecast(now), [next] = forecast;
    const nextText = `${next.icon} ${formatMarketTime(next.startsAt - now)}`;
    if (nextWeatherHud.textContent !== nextText) {
        nextWeatherHud.textContent = nextText;
        nextWeatherHud.title = `Sıradaki hava: ${next.name}`;
        nextWeatherHud.dataset.storm = next.name !== 'Fırtınalı' ? 'no' : next.startsAt - now <= STORM_NOTICE_MS ? 'near' : 'yes';
        forecastHud.textContent = `Sırada: ${forecast.map(({ name, icon, startsAt }) => `${icon} ${name} ${formatGameClock(startsAt)}`).join(' → ')}`;
    }
    const clearNight = night > 0.5 && weather.name === 'Güneşli';
    document.getElementById('weatherHud').textContent = `${clearNight ? `${moon.icon} Açık` : `${weather.icon} ${weather.name}`} · ${formatMarketTime(WEATHER_PERIOD_MS - now % WEATHER_PERIOD_MS)}`;
    const effects = [['Fiyat', weather.priceRate], ['Mazot', weather.fuelRate]].filter(([, rate]) => rate !== 1).map(([label, rate]) => `${label} ${weatherPercent(rate)}`);
    if (weather.name === 'Fırtınalı') effects.push(`Açıkta gövde dakikada −%${(playerRules.config.wear.stormPerMinute * (1 - playerRules.hullProtection(playerState.platingLevel))).toLocaleString('tr-TR', { maximumFractionDigits: 1 })}`);
    setText(document.getElementById('weatherEffects'), effects.join(' · '));
    scoreVal.textContent = Math.round(playerState.score).toLocaleString('tr-TR') + ' TL';
    cargoHud.textContent = `${getCargoLoad().toLocaleString('tr-TR')} / ${formatKg(getCargoCapacity())}`;
    catchLimitHud.textContent = `Av sınırı: ${formatKg(gameState.maxCatchPerHaul)}`;
    // Ambarda olmayan tür gizlenir.
    for (const [species, count] of Object.entries(fishCounts)) {
        count.parentElement.classList.toggle('hidden', !fishCargo[species]);
        count.textContent = formatFishAmount(species, fishCargo[species]);
    }
    renderFreshnessHud();
    activeNetVal.textContent = NET_TYPES[playerState.activeNet]?.name ?? 'Yok';
    iceHud.textContent = playerState.iceRemainingMs > 0 ? formatIceTime() : 'Yok';
    setText(speedVal, formatKnots(getBoatKnots()));
    const loadPercent = Math.round((1 - playerRules.loadSpeed(playerState)) * 100);
    setText(loadHud, loadPercent ? `Yük −%${loadPercent}` : '');
    depthVal.textContent = formatKulac(getDepthAtY(boat.y));
    hullVal.textContent = `%${getHullCondition()}`;
    hullVal.dataset.level = getHullLevel();
    fuelVal.textContent = `${Math.ceil(playerState.fuel)} / ${playerState.fuelCapacity} L`;
    fuelVal.className = playerState.fuel <= playerState.fuelCapacity * 0.2
        ? 'text-base sm:text-xl font-extrabold text-rose-400 leading-tight'
        : 'text-base sm:text-xl font-extrabold text-orange-200 leading-tight';
    netRemaining.classList.toggle('hidden', gameState.phase !== 'DEPLOYING');
    if (gameState.phase === 'DEPLOYING') {
        const remainingKulac = Math.max(0, net.maxLength - net.currentLength) / PIXELS_PER_KULAC;
        const start = net.points[0];
        const closesAutomatically = net.currentLength > 140 && Math.hypot(boat.x - start.x, boat.y - start.y) <= 46;
        const gap = fishingService.gap(start, boat, closesAutomatically);
        const escape = gap > MAX_NET_GAP_KULAC ? 100 : Math.round(effectiveNetGap(gap));
        const remainingText = `Ağ kaldı: ${formatBoy(remainingKulac, 2)} · Açıklık: ${formatBoy(gap, 2)} · Kaçış: %${escape}${gameState.rocksInNet ? ` · ⚠ Taş: ${gameState.rocksInNet}` : ''}`;
        if (netRemaining.textContent !== remainingText) netRemaining.textContent = remainingText;
        netRemaining.style.color = escape === 100 || gameState.rocksInNet ? '#fca5a5' : escape >= 50 ? '#fcd34d' : '#a7f3d0';
    }

    const attack = gameState.phase === 'IDLE' ? null : attackSummary();
    predatorAlert.classList.toggle('hidden', !attack);
    if (attack) {
        const alertText = [`⚠ ${attack.names} saldırısı`, `Ağ hasarı: %${attack.damage}`, ...eatenText(attack)].join(' · ');
        if (predatorAlert.textContent !== alertText) predatorAlert.textContent = alertText;
    }

    const canCut = canCutNet();
    cutNetBtn.classList.toggle('hidden', !canCut);
    if (canCut) {
        const cutText = gameState.phase === 'PULLING' ? `✂ AĞI KES · %${Math.floor(net.pullProgress * 100)} toplandı` : '✂ AĞI KES';
        if (cutNetBtn.textContent !== cutText) cutNetBtn.textContent = cutText;
    }

    const canCallRescue = gameState.mode === 'PLAYING' && playerState.fuel <= 0 && !gameState.isTowing;
    rescueBtn.classList.toggle('hidden', !canCallRescue);
    if (canCallRescue) {
        const { fee } = getRescueQuote();
        rescueBtn.textContent = `🛟 YARDIMCI ÇAĞIR (${fee.toLocaleString('tr-TR')} TL)`;
    }

    const servicePort = getServicePort();
    portShopBtn.classList.toggle('hidden', !servicePort);
    if (servicePort) portShopBtn.textContent = servicePort.name;

    if (gameState.mode === 'PLAYING' && gameState.phase === 'IDLE' && !gameState.isTowing && isNearDock()) {
        const needed = Math.max(0, playerState.fuelCapacity - playerState.fuel);
        const cost = Math.ceil(needed * FUEL_PRICE_PER_LITER);
        refuelBtn.classList.remove('hidden');
        refuelBtn.textContent = needed >= 0.1 ? `⛽ FULLE (${cost.toLocaleString('tr-TR')} TL)` : '⛽ DEPO DOLU';
    } else {
        refuelBtn.classList.add('hidden');
    }
}

export function updateUIState() {
    if (gameState.isTowing) {
        actionBtn.classList.add('hidden');
        return;
    }
    if (gameState.phase === 'IDLE') {
        actionBtn.classList.remove('hidden');
        actionBtn.textContent = playerState.activeNet ? 'AĞ AT' : 'AĞ AL';
        actionBtn.className = 'px-6 py-4 rounded-2xl font-extrabold text-sm sm:text-base tracking-wide shadow-2xl border-2 transition-all active:scale-95 bg-gradient-to-br from-emerald-500 to-teal-600 border-emerald-200 text-white';
    } else if (gameState.phase === 'DEPLOYING') {
        actionBtn.classList.remove('hidden');
        actionBtn.textContent = 'HALKAYI KAPAT';
        actionBtn.className = 'px-5 py-4 rounded-2xl font-extrabold text-xs sm:text-sm tracking-wide shadow-2xl border-2 transition-all active:scale-95 bg-gradient-to-br from-amber-500 to-orange-600 border-amber-200 text-white';
    } else if (gameState.phase === 'PULLING') {
        actionBtn.classList.add('hidden');
    }
}

export function showCatchReport(targets, raw, depthLost, gapLost, haul, capacityInfo = null, attack = null, portion = 1, leftOpen = true, { snag = 0, partner = null, fish = [] } = {}) {
    catchReportBody.replaceChildren();
    for (const species of targets) {
        if (raw[species] < 1) continue;
        const row = document.createElement('div');
        row.className = 'flex items-center justify-between gap-3 rounded-lg bg-slate-800/80 px-3 py-2';
        const name = SPECIES_CONFIG[species].name;
        const landed = Math.floor(Math.max(0, haul[species]));
        const label = document.createElement('span');
        label.textContent = name;
        const amount = document.createElement('strong');
        amount.className = 'text-teal-200';
        amount.textContent = `${formatFishAmount(species, landed)}${landed ? ` (${formatFishWeight(species, landed)})` : ''}`;
        row.append(label, amount);
        catchReportBody.append(row);
    }
    const note = document.createElement('p');
    note.className = 'text-xs text-amber-200';
    if (portion < 1) {
        note.textContent = `Ağ kesildi: avın %${Math.floor(portion * 100)} kadarı toplanabildi.`;
    } else if (capacityInfo) {
        const reason = capacityInfo.catchLimit < capacityInfo.freeCargo ? 'Tek av sınırı' : capacityInfo.catchLimit > capacityInfo.freeCargo ? 'Ambardaki boş yer' : 'Tek av sınırı ve ambardaki boş yer';
        note.textContent = `${reason} nedeniyle avın bir kısmı denizde kaldı.`;
    } else if (targets.some(species => gapLost[species] > 0 && haul[species] < raw[species] - depthLost[species])) {
        note.textContent = leftOpen
            ? 'Ağın açıklığı nedeniyle balığın bir kısmı denizde kaldı.'
            : 'Ağ toplanırken balığın bir kısmı kaçtı.';
    }
    if (note.textContent) catchReportBody.append(note);
    if (targets.some(species => depthLost[species] > 0)) {
        const depthNote = document.createElement('p');
        depthNote.className = 'text-xs text-amber-200';
        depthNote.textContent = 'Ağın av derinliğinin altında kalan balıklar kaçtı.';
        catchReportBody.append(depthNote);
    }
    for (const text of [
        partner && `🤝 Halkayı ${partner} ile birlikte çevirdin; balık paylaşıldı, tek av sınırın bu avda %50 arttı.`,
        snag > 0 && `Ağ taşlara takıldı ve %${Math.round(snag)} yırtıldı.`
    ].filter(Boolean)) {
        const line = document.createElement('p');
        line.className = 'text-xs text-amber-200';
        line.textContent = text;
        catchReportBody.append(line);
    }
    for (const { species, grams, trophy, record } of fish) {
        const line = document.createElement('p');
        line.className = 'catch-fish';
        line.dataset.trophy = String(trophy);
        line.textContent = [`En iri ${SPECIES_CONFIG[species].name.toLocaleLowerCase('tr-TR')}: ${formatFishGrams(grams)}`,
            record && 'yeni rekorun', trophy && `🏆 kupa balığı, +${captainRules.TROPHY.money.toLocaleString('tr-TR')} TL`].filter(Boolean).join(' · ');
        catchReportBody.append(line);
    }
    if (attack) {
        const attackNote = document.createElement('p');
        attackNote.className = 'text-xs text-amber-200';
        attackNote.textContent = [`${attack.names} saldırdı`, `Ağ hasarı: %${attack.damage}`, ...eatenText(attack)].join(' · ');
        catchReportBody.append(attackNote);
    }
    catchReport.classList.remove('hidden');
    renderCatchSale();
}
