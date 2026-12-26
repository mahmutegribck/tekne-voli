import { boat } from '../core/entities.js';
import { sfx } from '../core/sound.js';
import { playerState } from '../core/state.js';
import { sendCommand } from '../game/commands.js';
import {
    BOAT_NAME_PRICE, BOAT_PAINT_PRICE, BOAT_PAINTS, boatModels, ENGINE_BOAT_CLASSES, ENGINE_CATALOG, getNetLengthKulac, KULAC_PER_BOY, MAX_BOAT_LENGTH,
    NET_QUALITY_BONUS, NET_TYPES, NET_UPGRADE_LABELS, ownsBoat, SPECIES_CONFIG
} from '../game/config.js';
import { captainRules } from '../game/captain.js';
import { addFloatingText } from '../game/fishing.js';
import { getServicePort } from '../game/geo.js';
import { getHullCondition, getHullLevel } from '../game/hull.js';
import { attackRange } from '../game/predator-rules.js';
import { playerRules } from '../game/rules.js';
import { leaveHarborObstruction } from '../game/save.js';
import { formatBoy, formatKg, formatKulac, formatNetDepth } from '../game/units.js';
import {
    canBuyBoat, crewCatchProtection, getBoatName, getCargoCapacity, getCargoLoad, getEngineBoatClass,
    getEngineTopSpeedKnots, getInstalledEngine, getLitersPerMile, getNetDepthLimit, getRequiredBoatEngine,
    getSonarClarity, getSonarRange, getSonarSweepSeconds, netFitsBoat, switchBoat
} from '../game/upgrades.js';
import { formatMiles, YARD_PORT } from '../game/world.js';
import { yardShop } from '../ui/dom.js';
import { yardModels } from './yard-models.js';

const FULL_TURN = Math.PI * 2;
const SHOW_TURN = 0.9;
const { capacity: TANK_BASE, step: TANK_STEP, max: TANK_MAX_LEVEL } = playerRules.config.tank;
const { parts: PARTS } = playerRules.config;

const netCatalog = document.getElementById('netCatalog');
const yardReceipt = document.getElementById('yardReceipt');
const yardTabs = document.getElementById('yardTabs');
const yardRail = document.getElementById('yardRail');
const yardPrevious = document.getElementById('yardPrev');
const yardNext = document.getElementById('yardNext');
const yardBoatModel = document.getElementById('yardBoatModel');
const yardBoatStats = document.getElementById('yardBoatStats');
const yardBoatAction = document.getElementById('yardBoatAction');
const yardBoatHint = document.getElementById('yardBoatHint');
const yardBoatProgress = document.getElementById('yardBoatProgress');
const yardRepair = document.getElementById('yardRepair');
const yardRepairAction = document.getElementById('yardRepairAction');
const yardCustom = document.getElementById('yardCustom');
const yardPaints = document.getElementById('yardPaints');
const yardPaintAction = document.getElementById('yardPaintAction');
const yardNameInput = document.getElementById('yardNameInput');
const yardNameAction = document.getElementById('yardNameAction');
const yardPartGrid = document.getElementById('yardPartGrid');
const yardPartEffects = document.getElementById('yardPartEffects');
const yardPartAction = document.getElementById('yardPartAction');
const showYardBoat = yardModels.mount(yardBoatModel, []);
const showYardPart = yardModels.mount(document.getElementById('yardPartModel'), []);

let yardTab = 'boat';
let selectedLength = 8;
let selectedPart = 'engine';
let previewPaint; // denenen boya; null fabrika boyası, undefined deneme yok

const formatNumber = (value, digits = 0) => value.toLocaleString('tr-TR', { maximumFractionDigits: digits });
const formatPrice = value => `${formatNumber(value)} TL`;

function showYardReceipt(message) {
    yardReceipt.textContent = message;
    yardReceipt.removeAttribute('data-flash');
    requestAnimationFrame(() => yardReceipt.setAttribute('data-flash', ''));
}

// Satın almayı oturuma bildirir. Olumluysa true döner; reddedilirse nedeni makbuz satırında görünür.
async function purchase(type, args, message, color) {
    const result = await sendCommand(type, args);
    if (!result) return false;
    if (result.error) {
        showYardReceipt(result.error);
        return false;
    }
    const text = typeof message === 'function' ? message() : message;
    showYardReceipt(text);
    leaveHarborObstruction();
    sfx.catch();
    addFloatingText(boat.x, boat.y - 34, text, color);
    return true;
}

function selectYardTab(tab) {
    yardReceipt.textContent = '';
    yardTab = tab;
    previewPaint = undefined;
    renderYard(SHOW_TURN);
}

// Tekne sekmesi

// Teknede çalışacak makineyle, pervane dahil gerçek azami hız.
function getBoatSpeed(length) {
    const { minTier } = getEngineBoatClass(length);
    const engine = playerState.highestEngineTier < minTier ? ENGINE_CATALOG[minTier] : getInstalledEngine(length);
    return getSpeedWith(engine, playerState.propellerLevel, length);
}

function getSpeedWith(engine, propellerLevel, length = playerState.boatLengthMeters) {
    return getEngineTopSpeedKnots(engine, length) * (1 + propellerLevel * 0.025);
}

function getBoatStats(length) {
    return {
        cargo: getCargoCapacity(length),
        speed: getBoatSpeed(length),
        netLength: boatModels[length].maxBoy * KULAC_PER_BOY,
        depth: getNetDepthLimit(playerState.activeNet, length)
    };
}

function formatChange(value, unit, digits = 0) {
    const rounded = Number(value.toFixed(digits));
    return rounded ? `${rounded > 0 ? '+' : '−'}${formatNumber(Math.abs(rounded), digits)} ${unit}` : '';
}

function renderBoatStats() {
    const stats = getBoatStats(selectedLength);
    const current = getBoatStats(playerState.boatLengthMeters);
    const fleet = Object.keys(boatModels).map(length => getBoatStats(Number(length)));
    const best = key => Math.max(...fleet.map(entry => entry[key]));
    const rows = [
        { label: 'Ambar', key: 'cargo', value: formatKg(stats.cargo), change: formatChange(stats.cargo - current.cargo, 'kg') },
        { label: 'Hız', key: 'speed', value: `${formatNumber(stats.speed, 1)} knot`, change: formatChange(stats.speed - current.speed, 'knot', 1) },
        { label: 'En uzun ağ', key: 'netLength', value: formatBoy(stats.netLength), change: formatChange((stats.netLength - current.netLength) / KULAC_PER_BOY, 'boy') },
        { label: `En derin ağ${playerState.activeNet ? ` (${NET_TYPES[playerState.activeNet].name})` : ''}`, key: 'depth', value: formatKulac(stats.depth), change: formatChange(stats.depth - current.depth, 'kulaç') }
    ];
    yardBoatStats.replaceChildren(...rows.map(({ label, key, value, change }) => {
        const row = document.createElement('div');
        row.className = 'yard-stat';
        row.innerHTML = '<dt></dt><dd><span></span><b></b></dd><i aria-hidden="true"></i>';
        row.querySelector('dt').textContent = label;
        row.querySelector('b').textContent = value;
        const changeText = row.querySelector('span');
        changeText.textContent = change;
        changeText.dataset.worse = String(change.startsWith('−'));
        const bar = row.querySelector('i');
        bar.style.setProperty('--value', stats[key] / best(key));
        bar.style.setProperty('--current', current[key] / best(key));
        return row;
    }));
}

const yardSteps = Object.entries(boatModels).map(([key, model]) => {
    const length = Number(key);
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = length - 7;
    button.addEventListener('click', () => selectYardBoat(length));
    yardRail.append(button);
    return { length, name: model.name, button };
});

function selectYardBoat(length) {
    yardReceipt.textContent = '';
    selectedLength = Math.max(8, Math.min(MAX_BOAT_LENGTH, length));
    previewPaint = undefined;
    renderYardBoat(SHOW_TURN);
}
yardPrevious.addEventListener('click', () => selectYardBoat(selectedLength - 1));
yardNext.addEventListener('click', () => selectYardBoat(selectedLength + 1));

function getBoatStatus(length) {
    if (length === playerState.boatLengthMeters) return 'Mevcut tekne';
    if (ownsBoat(length)) return 'Filonda';
    return canBuyBoat(length) ? 'Sıradaki tekne' : 'Kilitli';
}

// Seçili tekne için yapılabilecek tek işlem.
function getBoatAction(length) {
    if (length === playerState.boatLengthMeters) return { label: 'Bu teknedesin' };
    if (ownsBoat(length)) {
        if (getCargoLoad() > getCargoCapacity(length)) return { label: 'Ambar yetersiz', hint: 'Mevcut yük bu teknenin ambarına sığmaz.' };
        return {
            label: 'Bu tekneye geç',
            hint: netFitsBoat(playerState.activeNet, length) ? '' : 'Takılı ağ bu tekneye sığmadığı için depoya alınır.',
            run: async () => {
                const result = await switchBoat(length);
                if (!result) return;
                if (!result.error) sfx.catch();
                showYardReceipt(result.error ?? `${getBoatName(length)} aktif teknen oldu`);
            }
        };
    }
    const cost = boatModels[length].price;
    if (!canBuyBoat(length)) {
        return { label: `Kilitli · ${formatPrice(cost)}`, hint: `Önce ${boatModels[playerState.highestOwnedBoatLength + 1].name} alınmalı.` };
    }
    const requiredEngine = getRequiredBoatEngine(length);
    if (requiredEngine) {
        return {
            label: 'Makineyi yükselt →',
            hint: `${formatPrice(cost)} · Bu tekne için önce ${requiredEngine.brand} makinesi gerekli.`,
            jump: () => {
                selectedPart = 'engine';
                selectYardTab('parts');
            }
        };
    }
    const label = `Satın al · ${formatPrice(cost)}`;
    if (playerState.score < cost) {
        return { label, hint: `${formatPrice(cost - playerState.score)} kaldı`, progress: playerState.score / cost };
    }
    return { label, run: () => purchase('buyBoat', { length }, `${boatModels[length].name} filoya katıldı`, '#fde047') };
}

yardBoatAction.addEventListener('click', async () => {
    if (getServicePort() !== YARD_PORT) return;
    const action = getBoatAction(selectedLength);
    if (action.jump) {
        action.jump();
        yardTabs.querySelector('[aria-pressed=true]').focus();
    } else if (action.run) {
        await action.run();
        renderYard(FULL_TURN);
    }
});

// Yıpranan gövde yalnızca burada onarılır.
function renderRepair() {
    yardRepair.hidden = !ownsBoat(selectedLength);
    if (yardRepair.hidden) return;
    const condition = getHullCondition(selectedLength);
    const { wear, needed, affordable, full, repaired, cost } = playerRules.repairQuote(playerState, selectedLength);
    const slow = Math.round((1 - playerRules.wearSpeed(wear)) * 100);
    yardRepair.dataset.level = getHullLevel(selectedLength);
    document.getElementById('yardHullValue').textContent = `%${condition}${slow ? ` · hız −%${slow}` : ''}`;
    document.getElementById('yardHullBar').style.setProperty('--value', condition / 100);
    yardRepairAction.hidden = !needed;
    yardRepairAction.disabled = !affordable;
    yardRepairAction.textContent = full || !affordable ? `Gövdeyi onar · ${formatPrice(playerRules.repairQuote({ ...playerState, score: Infinity }, selectedLength).cost)}`
        : `Kısmen onar (+%${Math.max(1, Math.round(repaired))}) · ${formatPrice(cost)}`;
    document.getElementById('yardRepairHint').textContent = needed && !full
        ? affordable ? 'Paran gövdenin tamamını onarmaya yetmiyor.' : 'Onarım için yeterli paran yok.' : '';
}

yardRepairAction.addEventListener('click', async () => {
    const length = selectedLength;
    if (!canCustomize()) return;
    if (await purchase('repairBoat', { length }, () => `${getBoatName(length)} onarıldı · Gövde %${getHullCondition(length)}`, '#6ee7b7')) renderYard(FULL_TURN);
});

// Boya ve ad yalnızca filodaki teknelerde değişir.
const paintButtons = [[null, { name: 'Fabrika boyası' }], ...Object.entries(BOAT_PAINTS)].map(([key, { name, color }]) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.setAttribute('aria-label', name);
    button.title = name;
    if (color) button.style.background = color;
    button.addEventListener('click', () => {
        yardReceipt.textContent = '';
        previewPaint = key;
        renderYardBoat();
    });
    yardPaints.append(button);
    return { key, button };
});

const currentPaint = () => playerState.boatPaints[selectedLength] ?? null;
const canCustomize = () => getServicePort() === YARD_PORT && ownsBoat(selectedLength);

yardPaintAction.addEventListener('click', async () => {
    const paint = previewPaint, length = selectedLength;
    if (!canCustomize() || paint === undefined) return;
    if (!await purchase('paintBoat', { length, paint }, `${getBoatName(length)} · ${paint ? BOAT_PAINTS[paint].name : 'Fabrika boyası'}`, '#fde047')) return;
    previewPaint = undefined;
    renderYard(FULL_TURN);
});

// Boş ad, teknenin model adına ücretsiz döner.
function getNameOffer() {
    const name = playerRules.cleanBoatName(yardNameInput.value);
    return { name, cost: name ? BOAT_NAME_PRICE : 0, changed: name !== (playerState.boatNames[selectedLength] ?? '') };
}

function renderNameAction() {
    const { cost, changed } = getNameOffer();
    yardNameAction.textContent = !cost && playerState.boatNames[selectedLength] ? 'Adı sil' : `Yaz · ${formatPrice(BOAT_NAME_PRICE)}`;
    yardNameAction.disabled = !changed || playerState.score < cost;
}

yardNameInput.addEventListener('input', renderNameAction);
yardCustom.addEventListener('submit', async event => {
    event.preventDefault();
    const { name, changed } = getNameOffer();
    if (!canCustomize() || !changed) return;
    if (await purchase('renameBoat', { length: selectedLength, name }, name ? `Teknenin adı artık ${name}` : 'Tekne model adına döndü', '#fde047')) renderYard();
});

function renderCustomization() {
    yardCustom.hidden = !ownsBoat(selectedLength);
    if (yardCustom.hidden) return;
    const shown = previewPaint === undefined ? currentPaint() : previewPaint;
    for (const { key, button } of paintButtons) button.setAttribute('aria-pressed', String(key === shown));
    yardPaintAction.hidden = shown === currentPaint();
    yardPaintAction.textContent = shown ? `${BOAT_PAINTS[shown].name} boya · ${formatPrice(BOAT_PAINT_PRICE)}` : 'Fabrika boyasına dön · Ücretsiz';
    yardPaintAction.disabled = Boolean(shown) && playerState.score < BOAT_PAINT_PRICE;
    if (document.activeElement !== yardNameInput) yardNameInput.value = playerState.boatNames[selectedLength] ?? '';
    renderNameAction();
}

function renderYardBoat(turn = 0) {
    const model = boatModels[selectedLength];
    const status = getBoatStatus(selectedLength);
    document.getElementById('yardBoatName').textContent = getBoatName(selectedLength);
    document.getElementById('yardBoatStatus').textContent = `${selectedLength} m · ${model.trait} · ${status}`;
    document.getElementById('yardBoatSummary').textContent = playerState.boatNames[selectedLength] ? `${model.name}. ${model.summary}` : model.summary;
    yardBoatModel.dataset.locked = String(status === 'Kilitli');
    const paint = previewPaint === undefined ? currentPaint() : previewPaint;
    showYardBoat(yardModels.boat(selectedLength, BOAT_PAINTS[paint]?.color.slice(1)), turn);
    yardPrevious.disabled = selectedLength === 8;
    yardNext.disabled = selectedLength === MAX_BOAT_LENGTH;
    for (const { length, name, button } of yardSteps) {
        button.setAttribute('aria-current', String(length === selectedLength));
        button.setAttribute('aria-label', `${name} · ${getBoatStatus(length)}`);
        button.dataset.owned = String(ownsBoat(length));
    }
    renderBoatStats();
    renderRepair();
    renderCustomization();

    const { label, hint = '', progress, run, jump } = getBoatAction(selectedLength);
    yardBoatAction.textContent = label;
    yardBoatAction.disabled = !run && !jump;
    yardBoatHint.textContent = hint;
    yardBoatProgress.hidden = progress === undefined;
    yardBoatProgress.value = progress ?? 0;
}

// Donanım sekmesi

// Her donanım aynı kartla gösterilir ve aynı yoldan satın alınır.
// effects(level): [ad, değer] satırları; artışı olumsuz olanlara 'cost' eklenir. Kart bunları "şimdi → sonra" olarak yan yana yazar.
const yardParts = {
    engine: {
        name: 'Makine', max: ENGINE_CATALOG.length - 1,
        // Küçük tekneye büyük makine sığmaz; değerler teknede çalışan makineyi gösterir.
        activeLevel: () => ENGINE_CATALOG.findIndex(({ id }) => id === getInstalledEngine().id),
        effects: level => {
            const engine = ENGINE_CATALOG[level];
            return [
                ['Model', `${engine.brand} ${engine.hp} HP`],
                ['Azami hız', `${formatNumber(getSpeedWith(engine, playerState.propellerLevel), 1)} knot`],
                ['Mazot', `${formatNumber(getLitersPerMile(engine), 2)} L/mil`, 'cost']
            ];
        },
        requiredBoat: level => {
            const group = ENGINE_BOAT_CLASSES.findIndex(({ maxTier }) => maxTier >= level + 1);
            return ENGINE_BOAT_CLASSES[group - 1].maxLength + 1;
        }
    },
    propeller: {
        name: 'Pervane', max: PARTS.propeller.max,
        effects: level => [
            ['Azami hız', `${formatNumber(getSpeedWith(getInstalledEngine(), level), 1)} knot`],
            ['Mazot', `${formatNumber(getLitersPerMile(getInstalledEngine(), level), 2)} L/mil`]
        ]
    },
    cargo: {
        name: 'Ambar', max: PARTS.cargo.max,
        effects: level => [
            ['Kapasite', formatKg(getCargoCapacity(playerState.boatLengthMeters, level))]
        ]
    },
    tank: {
        name: 'Depo', max: TANK_MAX_LEVEL,
        effects: level => {
            const liters = TANK_BASE + level * TANK_STEP;
            return [
                ['Mazot', `${liters} L`],
                ['Menzil', `${formatNumber(liters / getLitersPerMile())} mil`]
            ];
        }
    },
    crew: {
        name: 'Personel', max: PARTS.crew.max,
        effects: level => [['Ekip', `${level + 1} kişi`], ['Kaçış azaltma', `%${Math.round(crewCatchProtection(level) * 100)}`]]
    },
    sonar: {
        name: 'Sonar', min: 1, max: playerRules.config.sonar.max,
        effects: level => [
            ['Menzil', formatMiles(getSonarRange(level), 1)],
            ['Tarama turu', `${formatNumber(getSonarSweepSeconds(level), 1)} sn`],
            ['Netlik', `%${Math.round(getSonarClarity(level) * 100)}`],
            ['En yakın sürü', ['Yazmaz', 'Mesafe', 'Tür, mesafe', 'Tür, mesafe', 'Tür, mesafe, miktar'][level - 1]]
        ]
    },
    pinger: {
        name: 'Yunus kovucu', max: PARTS.pinger.max,
        effects: level => {
            const range = attackRange(level);
            return [
                ['Yunus saldırı mesafesi', range > 0 ? formatMiles(range) : 'Saldırmaz']
            ];
        }
    },
    plating: {
        name: 'Kaplama', max: PARTS.plating.max,
        effects: level => {
            const left = 1 - playerRules.hullProtection(level), { rock, shore, stormPerMinute } = playerRules.config.wear;
            return [
                ['Hasar azaltma', `%${Math.round((1 - left) * 100)}`],
                ['Taşa çarpma', `%${formatNumber(rock * left, 1)}`],
                ['Kıyıya çarpma', `%${formatNumber(shore * left, 1)}`],
                ['Fırtına', `dakikada %${formatNumber(stormPerMinute * left, 1)}`]
            ];
        }
    },
    lamp: {
        name: 'Fener', max: PARTS.lamp.max,
        effects: level => [
            ['Görüş menzili', formatMiles(roomRules.lampViewRanges[level])],
            ['Işık', level >= roomRules.lampRedLevel ? 'Kırmızı' : 'Beyaz'],
            ['Balık ürkütme', `%${Math.round(roomRules.lampScare(level) * 100)}`]
        ]
    }
};

function getPartOffer(kind) {
    const { level, cost, blocked } = playerRules.partOffer(playerState, kind);
    if (cost === null) return { level, maxed: true };
    return { level, cost, requiredBoat: blocked ? yardParts[kind].requiredBoat(level) : null, affordable: !blocked && playerState.score >= cost };
}

const yardPartTiles = Object.entries(yardParts).map(([kind, part]) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'yard-part';
    button.innerHTML = '<b></b><span class="yard-pips" aria-hidden="true"></span><small></small>';
    button.querySelector('b').textContent = part.name;
    const pips = button.querySelector('.yard-pips');
    for (let i = part.min ?? 0; i < part.max; i++) pips.append(document.createElement('i'));
    button.addEventListener('click', () => {
        yardReceipt.textContent = '';
        selectedPart = kind;
        renderYardParts(SHOW_TURN);
    });
    yardPartGrid.append(button);
    return { kind, part, button, pips: [...pips.children], price: button.querySelector('small') };
});

function renderYardParts(turn = 0) {
    for (const { kind, part, button, pips, price } of yardPartTiles) {
        const { level, cost, maxed, requiredBoat, affordable } = getPartOffer(kind);
        const filled = level - (part.min ?? 0);
        button.setAttribute('aria-pressed', String(kind === selectedPart));
        button.dataset.affordable = String(Boolean(affordable));
        pips.forEach((pip, index) => { pip.dataset.on = String(index < filled); });
        price.textContent = maxed ? 'Tamam' : requiredBoat ? `${requiredBoat} m tekne` : formatPrice(cost);
        button.setAttribute('aria-label', `${part.name} · ${filled} / ${pips.length} yükseltme · ${price.textContent}`);
    }

    const part = yardParts[selectedPart];
    const { level, cost, maxed, requiredBoat, affordable } = getPartOffer(selectedPart);
    const activeLevel = part.activeLevel?.() ?? level;
    const now = part.effects(activeLevel);
    const next = maxed || requiredBoat ? null : part.effects(level + 1);
    showYardPart(yardModels.part(selectedPart, activeLevel), turn);
    document.getElementById('yardPartTitle').textContent = part.name;
    yardPartEffects.replaceChildren(...now.map(([label, value, kind], index) => {
        const row = document.createElement('div');
        const term = document.createElement('dt');
        term.textContent = label;
        const detail = document.createElement('dd');
        detail.textContent = value;
        if (next && next[index][1] !== value) {
            const after = document.createElement('b');
            after.textContent = next[index][1];
            after.dataset.worse = String(kind === 'cost');
            detail.append(' → ', after);
        }
        row.append(term, detail);
        return row;
    }));
    yardPartAction.textContent = maxed ? 'Azami seviye'
        : requiredBoat ? `${requiredBoat} m tekneye geç →` : `Yükselt · ${formatPrice(cost)}`;
    yardPartAction.disabled = maxed || (!requiredBoat && !affordable);
    document.getElementById('yardPartHint').textContent = maxed || affordable ? ''
        : requiredBoat ? `${ENGINE_CATALOG[level + 1].brand} makinesi bu tekneye sığmaz.`
            : `${formatPrice(cost - playerState.score)} kaldı`;
    document.getElementById('yardRetention').textContent =
        `Personelin ağdan kaçan balığı %${Math.round(crewCatchProtection() * 100)} azaltıyor.`;
}

yardPartAction.addEventListener('click', async () => {
    if (getServicePort() !== YARD_PORT) return;
    const part = yardParts[selectedPart];
    const kind = selectedPart;
    const { level, requiredBoat } = getPartOffer(kind);
    if (requiredBoat) {
        selectedLength = requiredBoat;
        selectYardTab('boat');
        yardTabs.querySelector('[aria-pressed=true]').focus();
        return;
    }
    if (await purchase('upgradePart', { kind }, () => `${part.name} yükseltildi · ${part.effects(level + 1)[0][1]}`, '#6ee7b7')) renderYard(FULL_TURN);
});

yardTabs.addEventListener('click', event => {
    const tab = event.target.closest('[data-yard-tab]')?.dataset.yardTab;
    if (tab) selectYardTab(tab);
});

function renderYard(turn = 0) {
    for (const button of yardTabs.querySelectorAll('button')) {
        button.setAttribute('aria-pressed', String(button.dataset.yardTab === yardTab));
    }
    for (const panel of yardShop.querySelectorAll('[data-yard-panel]')) {
        panel.hidden = panel.dataset.yardPanel !== yardTab;
    }
    document.getElementById('yardBalance').textContent = formatPrice(playerState.score);
    if (yardTab === 'boat') renderYardBoat(turn);
    else renderYardParts(turn);
}

export function openYard() {
    yardReceipt.textContent = '';
    yardTab = 'boat';
    previewPaint = undefined;
    // Yavaşlayan tekne varken önce onarımı görünür.
    selectedLength = getHullLevel() === 'good' ? Math.min(playerState.highestOwnedBoatLength + 1, MAX_BOAT_LENGTH) : playerState.boatLengthMeters;
    renderYard(SHOW_TURN);
}

export function renderNetCatalog() {
    netCatalog.replaceChildren();
    for (const [key, type] of Object.entries(NET_TYPES)) {
        const card = document.createElement('section');
        card.className = 'rounded-xl bg-slate-800 border border-slate-700 p-3';
        const header = document.createElement('div');
        header.className = 'flex items-center justify-between gap-3';
        const info = document.createElement('div');
        const name = document.createElement('h3');
        name.className = 'text-xs font-bold';
        name.style.color = type.color;
        name.textContent = type.name;
        const details = document.createElement('p');
        details.className = 'mt-0.5 text-[11px] text-slate-300';
        details.textContent = type.species.map(species => SPECIES_CONFIG[species].name).join(' · ');
        info.append(name, details);

        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'shrink-0 rounded-lg bg-cyan-300 px-2.5 py-2 text-[11px] font-extrabold text-slate-950 disabled:bg-slate-700 disabled:text-slate-300';
        const owned = Object.hasOwn(playerState.netUpgrades, key);
        const fits = netFitsBoat(key, playerState.boatLengthMeters);
        const locked = captainRules.levelOf(playerState.captain.xp) < type.level;
        button.disabled = locked || !fits || key === playerState.activeNet || (!owned && playerState.score < type.price);
        button.textContent = locked ? `🔒 Seviye ${type.level}` : !fits ? 'Tekneye sığmaz' : key === playerState.activeNet ? 'Takılı' : owned ? 'Tak' : `${type.price.toLocaleString('tr-TR')} TL`;
        button.setAttribute('aria-label', `${type.name} · ${button.textContent}`);
        button.addEventListener('click', async () => {
            const result = await sendCommand(owned ? 'equipNet' : 'buyNet', { key });
            if (!result) return;
            if (result.error) addFloatingText(boat.x, boat.y - 34, result.error, '#f87171');
            else sfx.catch();
            renderNetCatalog();
        });
        header.append(info, button);
        card.append(header);
        if (owned) {
            const upgrades = document.createElement('ul');
            upgrades.className = 'mt-2 divide-y divide-slate-700 border-t border-slate-700';
            for (const [stat, label] of Object.entries(NET_UPGRADE_LABELS)) {
                const { value, level, next, levels, price, atMax, atBoatLimit } = playerRules.netUpgradeOffer(playerState, key, stat);

                const row = document.createElement('li');
                row.className = 'flex items-center justify-between gap-2 py-2 last:pb-0';
                const description = document.createElement('div');
                const title = document.createElement('p');
                title.className = 'text-xs font-bold text-white';
                title.textContent = `${label} · Seviye ${level}/${levels}`;
                const effect = document.createElement('p');
                effect.className = 'text-[11px] text-slate-300';
                if (stat === 'boy') effect.textContent = formatBoy(getNetLengthKulac(key));
                if (stat === 'depth') effect.textContent = formatNetDepth(key, value);
                if (stat === 'quality') effect.textContent = `Av kapasitesi +%${(level - 1) * NET_QUALITY_BONUS}`;
                description.append(title, effect);

                const upgradeBtn = document.createElement('button');
                upgradeBtn.type = 'button';
                upgradeBtn.className = 'shrink-0 rounded-lg bg-emerald-400 px-2.5 py-2 text-[11px] font-extrabold text-slate-950 hover:bg-emerald-300 disabled:bg-slate-700 disabled:text-slate-300';
                upgradeBtn.disabled = atMax || atBoatLimit || playerState.score < price;
                if (atMax) {
                    upgradeBtn.textContent = 'Maksimum';
                } else if (atBoatLimit) {
                    const [requiredBoat] = Object.entries(boatModels).find(([length, { maxBoy }]) =>
                        (stat === 'depth' ? getNetDepthLimit(key, Number(length)) : maxBoy) >= next);
                    upgradeBtn.textContent = `${requiredBoat} m tekne gerekli`;
                } else {
                    upgradeBtn.textContent = `${price.toLocaleString('tr-TR')} TL`;
                }
                upgradeBtn.setAttribute('aria-label', `${type.name} · ${label} yükselt · ${upgradeBtn.textContent}`);
                upgradeBtn.addEventListener('click', async () => {
                    const result = await sendCommand('upgradeNet', { key, stat, value });
                    if (!result) return;
                    if (!result.error) sfx.catch();
                    addFloatingText(boat.x, boat.y - 34, result.error ?? `${type.name} · ${label} seviye ${result.level}`, result.error ? '#f87171' : type.color);
                    renderNetCatalog();
                });
                row.append(description, upgradeBtn);
                upgrades.append(row);
            }
            card.append(upgrades);
        }
        netCatalog.append(card);
    }
}
