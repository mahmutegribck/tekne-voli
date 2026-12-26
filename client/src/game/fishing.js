import { boat, net } from '../core/entities.js';
import { sfx } from '../core/sound.js';
import { gameState, playerState } from '../core/state.js';
import { gameNow } from './calendar.js';
import { MAX_NET_GAP_KULAC, NET_TYPES, SPECIES_CONFIG } from './config.js';
import { getServicePort } from './geo.js';
import { jointCandidate, jointPartner } from './joint.js';
import { showAchievements } from './logbook.js';
import { attackSummary, TORN_MESSAGE } from './predators.js';
import { reserveRules } from './reserves.js';
import { playerRules } from './rules.js';
import { ROCKS } from './rocks.js';
import { refreshStocks } from './shoals.js';
import { formatBoy } from './units.js';
import {
    effectiveNetGap, formatFishAmount, getFishCapacityCost
} from './upgrades.js';
import { cancelVoyage } from './voyage.js';
import { NET_PORT } from './world.js';
import { session } from '../net/session.js';
import { catchReport } from '../ui/dom.js';
import { showCatchReport, updateHud, updateUIState } from '../ui/hud.js';
import { openPortShop } from '../ui/ports.js';
import { openReserveWarning } from '../ui/reserve-warning.js';

const inspectedReserves = new Set(); // bu avda denetlenen yasak alanlar
const ROCK_ROWS = ROCKS.map(({ x, y, radius }) => [x, y, radius]);
const HAUL_REJECTED = 'Av onaylanamadı. Bağlantını kontrol et.';

function resetNetDamage() {
    net.damage = 0;
    net.tears.clear();
    net.sentPoints.clear();
    net.eaten = {};
    net.attackers.clear();
    net.bites = [];
    net.snag = 0;
    net.partner = null;
    gameState.rocksInNet = 0;
    gameState.jointMate = null;
}

export function resetNet() {
    net.points = [];
    net.currentLength = 0;
    net.pullProgress = 0;
    net.gapKulac = 0;
    net.openGapKulac = 0;
    for (const fish of net.trappedFish) {
        fish.trapped = false;
        fish.motionRecovery = 0.65;
    }
    net.trappedFish = [];
    refreshStocks();
    resetNetDamage();
    gameState.netStartedAt = null;
    gameState.haul = null;
}

function getPullSpeed() {
    const load = net.trappedFish.reduce((sum, fish) => sum + fish.pairs * getFishCapacityCost(fish.typeKey), 0);
    return fishingService.pullSpeed(load, net.currentLength, net.maxLength);
}

// Toplama hızının boş ağa oranı, 0-1; ırgatın sesi bunu izler.
export const pullPace = () => Math.min(1, getPullSpeed() / fishingService.pullSpeed(0, net.currentLength, net.maxLength));

export function triggerAction() {
    if (gameState.phase === 'IDLE') {
        if (gameState.autopilotTarget) cancelVoyage();
        if (!playerState.activeNet) {
            if (getServicePort() === NET_PORT) openPortShop(NET_PORT);
            else addFloatingText(boat.x, boat.y - 30, 'Balıklı Ağcısı’ndan Sardalya Ağı al', '#fcd34d');
            return;
        }
        const problem = playerRules.castProblem(playerState, boat.x, boat.y);
        if (problem) {
            addFloatingText(boat.x, boat.y - 30, problem, '#f87171');
            return;
        }
        // Başlangıç zamanı avın kimliğidir; denetim sonucu buna bağlanır.
        const startedAt = session.now();
        inspectedReserves.clear();
        const reserve = uninspectedReserve([[boat.x, boat.y]]);
        if (!reserve) return deployNet(startedAt);
        openReserveWarning({
            reserve, fine: reserveRules.fine(playerState.score),
            onConfirm: async () => { if (await passPatrol(reserve, startedAt)) deployNet(startedAt); }
        });
    } else if (gameState.phase === 'DEPLOYING') {
        closeNet(false);
    }
}

function deployNet(startedAt) {
    gameState.phase = 'DEPLOYING';
    gameState.netStartedAt = startedAt;
    catchReport.classList.add('hidden');
    net.points = [{ x: boat.x, y: boat.y }];
    net.currentLength = 0;
    net.pullProgress = 0;
    net.gapKulac = 0;
    net.trappedFish = [];
    resetNetDamage();
    sfx.deploy();
    updateUIState();
    session.command('cast', { haul: startedAt, clock: Math.round(gameState.playClock) }).catch(error => {
        console.error('Ağ atma onaylanamadı.', error);
        if (gameState.netStartedAt === startedAt) failNet(error.status ? error.message : HAUL_REJECTED);
    });
}

// Bu avda henüz denetlenmemiş, noktalara değen ilk yasak alan.
function uninspectedReserve(points) {
    return reserveRules.touching(points, gameNow()).find(reserve => !inspectedReserves.has(reserve.id));
}

// Ağ sudayken yeni bir yasak alana girilince ya da ağın bulunduğu yerde yasak başlayınca sorulur.
function warnOnReserve() {
    const points = gameState.phase === 'PULLING' ? gameState.haul.points
        : [...net.points.map(point => [point.x, point.y]), [boat.x, boat.y]];
    const reserve = uninspectedReserve(points);
    if (!reserve) return false;
    openReserveWarning({
        reserve, fine: reserveRules.fine(playerState.score), netInWater: true,
        onConfirm: () => passPatrol(reserve, gameState.netStartedAt),
        onCancel: () => failNet('Ağ toplandı, av bırakıldı.')
    });
    return true;
}

// Denetimi oturum yapar; yanıt gelene kadar oyun durur. Yakalanılmadıysa true döner.
async function passPatrol(reserve, haul) {
    gameState.patrolPending = true;
    let result;
    try {
        result = await session.inspect({ reserve: reserve.id, haul });
    } catch (error) {
        console.error('Denetim tamamlanamadı.', error);
        failNet(HAUL_REJECTED);
        return false;
    } finally {
        gameState.patrolPending = false;
    }
    inspectedReserves.add(reserve.id);
    if (!result.caught) return true;
    gameState.coastGuardVisit = { x: boat.x, y: boat.y, startedAt: performance.now() };
    catchReport.classList.add('hidden');
    failNet(`Sahil Güvenlik: ${result.fine.toLocaleString('tr-TR')} TL ceza kesildi, ağ toplandı.`);
    updateHud();
    return false;
}

// partner: ağının ucu bu ağla birleşen oyuncu; halka iki ağla kapanır.
async function closeNet(autoClosed, partner = null) {
    if (gameState.haulPending) return;
    if (net.points.length < 3) {
        failNet('Ağ çok kısa kaldı!');
        return;
    }
    const closedAt = session.now();
    const polygon = net.points.map(point => [point.x, point.y]);
    const gapKulac = fishingService.gap(net.points[0], net.points.at(-1), autoClosed || partner !== null);
    if (gapKulac > MAX_NET_GAP_KULAC) {
        const targets = NET_TYPES[playerState.activeNet].species;
        const raw = Object.fromEntries(targets.map(species => [species, 0]));
        for (const f of gameState.fishes) {
            if (!f.caught && targets.includes(f.typeKey) && fishingService.contains(f.x, f.y, polygon)) raw[f.typeKey] += f.pairs;
        }
        const zero = Object.fromEntries(targets.map(species => [species, 0]));
        showCatchReport(targets, raw, zero, raw, zero, false);
        failNet(`Ağ ${formatBoy(gapKulac, 2)} açık kaldı, balıklar kaçtı!`);
        return;
    }
    const haul = gameState.haul = { haul: gameState.netStartedAt, points: polygon, closedAt };
    gameState.phase = 'PULLING';
    gameState.haulPending = true;
    updateUIState();
    let held;
    try {
        held = await session.capture(partner ? { ...haul, partner: partner.id } : haul);
    } catch (error) {
        console.error('Ağ kapatma onaylanamadı.', error);
        if (gameState.haul === haul) failNet(partner && error.status ? error.message : HAUL_REJECTED);
        return;
    } finally {
        gameState.haulPending = false;
    }
    // Yanıt beklenirken yardımcı çağrıldıysa av bırakılmıştır.
    if (gameState.haul === haul) holdNet(held, held.partner ? 0 : gapKulac);
}

// Ortağımız iki ağı birden kapattı; bunu oturumun yanıtından öğreniriz.
export function acceptJoint(joint) {
    if (gameState.phase !== 'DEPLOYING' || joint.haul !== gameState.netStartedAt) return;
    gameState.haul = { haul: joint.haul, points: net.points.map(point => [point.x, point.y]), closedAt: joint.closedAt };
    gameState.phase = 'PULLING';
    holdNet(joint, 0);
}

// Kapanan ağı toplamaya başlar. held: oturumun belirlediği balıklar, takılan taşlar ve varsa ortak.
function holdNet({ enclosed, closedAt, snag, partner }, gapKulac) {
    gameState.haul.closedAt = closedAt;
    net.snag = snag.damage;
    net.partner = partner;
    for (const index of snag.points) net.tears.add(Math.max(1, Math.min(index, net.points.length - 1)));
    net.openGapKulac = gapKulac;
    net.gapKulac = effectiveNetGap(gapKulac);
    net.trappedFish = [];
    const { species } = NET_TYPES[playerState.activeNet];
    for (const f of gameState.fishes) {
        if (f.caught || !species.includes(f.typeKey)) continue;
        if (enclosed[f.school.id]?.includes(f.schoolIndex)) {
            f.trapped = true;
            f.trappedPairs = f.pairs;
            net.trappedFish.push(f);
        }
    }

    if (net.trappedFish.length === 0) {
        failNet('Halkada bu ağa uygun balık yok!');
        return;
    }

    net.pullProgress = 0;
    sfx.close();
    if (snag.damage > 0) {
        sfx.escape();
        addFloatingText(boat.x, boat.y - 52, `Ağ taşa takıldı! Yırtık %${Math.round(snag.damage)}`, '#fca5a5', 3.2);
    }
    const closeText = partner ? `🤝 ${partner} ile ortak ağ` : gapKulac > 0 ? `Açıklık: ${formatBoy(gapKulac, 2)}` : 'Ağ tam kapandı';
    addFloatingText(boat.x, boat.y - 30, `${closeText} (%${Math.round(net.gapKulac)} kaçış)`, gapKulac > 0 ? '#fbbf24' : '#6ee7b7');
    updateUIState();
}

export function failNet(msg) {
    sfx.escape();
    addFloatingText(boat.x, boat.y - 28, msg, '#f87171');
    resetNet();
    gameState.phase = 'IDLE';
    updateUIState();
}

export function canCutNet() {
    return net.attackers.size > 0 && !gameState.haulPending
        && (gameState.phase === 'DEPLOYING' || (gameState.phase === 'PULLING' && net.pullProgress >= 0.1));
}

// Saldırı sırasında ağı keser: o ana kadar toplanan kısım teknede kalır, gerisi kaçar.
export function cutNet() {
    if (!canCutNet()) return;
    if (gameState.phase === 'DEPLOYING') failNet('Ağ kesildi, av bırakıldı.');
    else landHaul(Math.min(1, net.pullProgress));
}

function landHaul(portion = 1) {
    finishPull(portion).catch(error => {
        console.error('Ağ toplama tamamlanamadı.', error);
        failNet('Ağ toplama tamamlanamadı. Sorun sürerse sayfayı yenile.');
    });
}

async function finishPull(portion) {
    const { species: targets } = NET_TYPES[playerState.activeNet];
    const { haul: landing } = gameState;
    let result;
    gameState.haulPending = true;
    try {
        result = await session.land({ closedAt: landing.closedAt, portion });
        if (gameState.haul !== landing) return;
        if (result.torn) return failNet(TORN_MESSAGE);
        if (!result.report) throw new Error('Av kabul edilmedi.');
    } catch (error) {
        console.error('Av onaylanamadı.', error);
        if (gameState.haul === landing) failNet(HAUL_REJECTED);
        return;
    } finally {
        gameState.haulPending = false;
    }
    const { raw, gapLost, depthLost, capacityInfo, damage, eaten } = result.report;
    Object.assign(net, { damage, eaten });
    const haul = Object.fromEntries(targets.map(species => [species, result.accepted[species] ?? 0]));
    const caught = [];

    for (const species of targets) {
        const name = SPECIES_CONFIG[species].name.toLocaleLowerCase('tr-TR');
        const landed = haul[species];
        if (landed) caught.push(`${formatFishAmount(species, landed)} ${name}`);
    }

    if (caught.length) {
        gameState.lastHaulSpot = { x: boat.x, y: boat.y };
        sfx.catch();
        showAchievements(result.achievements);
        addFloatingText(boat.x, boat.y - 32, `Tekneye alındı: ${caught.join(', ')}`, '#6ee7b7');
    } else {
        sfx.escape();
        addFloatingText(boat.x, boat.y - 32, 'Av alınamadı. Balıklar denizde kaldı.', '#f87171');
    }

    showCatchReport(targets, raw, depthLost, gapLost, haul, capacityInfo, attackSummary(), portion, net.openGapKulac > 0,
        { snag: net.snag, partner: net.partner, fish: result.report.fish });
    resetNet();
    gameState.phase = 'IDLE';
    updateHud();
    updateUIState();
}

export function addFloatingText(x, y, text, color = '#ffffff', life = 2.2) {
    gameState.floatingTexts.push({ x, y, text, color, life, maxLife: life });
}

// Halkada kalan taşlar ağı yırtar; kaptan ağı kapatmadan önce görür.
function warnOnRocks() {
    if (net.currentLength < 140) return;
    const ring = [...net.points.map(point => [point.x, point.y]), [boat.x, boat.y]];
    const count = fishingService.rockSnags(ring, ROCK_ROWS).length;
    if (count && !gameState.rocksInNet) addFloatingText(boat.x, boat.y - 52, 'Halkada taş var, ağ takılır!', '#fcd34d', 3);
    gameState.rocksInNet = count;
}

function findPartner() {
    const mate = jointCandidate();
    if (mate && mate.id !== gameState.jointMate) {
        addFloatingText(boat.x, boat.y - 66, `🤝 ${mate.name} ile ortak ağ: teknelerinizi buluşturun`, '#a7f3d0', 4);
    }
    gameState.jointMate = mate?.id ?? null;
    return mate && jointPartner();
}

export function updateNet(dt) {
    if (gameState.phase === 'DEPLOYING') {
        if (warnOnReserve()) return;
        const last = net.points[net.points.length - 1];
        const d = Math.hypot(boat.x - last.x, boat.y - last.y);
        if (d >= 16) {
            net.points.push({ x: boat.x, y: boat.y });
            net.currentLength += d;
        }

        const startPt = net.points[0];
        const distToStart = Math.hypot(boat.x - startPt.x, boat.y - startPt.y);
        warnOnRocks();
        const partner = findPartner();
        if (partner) {
            closeNet(true, partner);
        } else if (net.currentLength > 140 && distToStart <= 46) {
            closeNet(true);
        } else if (net.currentLength >= net.maxLength) {
            closeNet(false);
        } else {
            updateUIState();
        }
    } else if (gameState.phase === 'PULLING' && !gameState.haulPending) {
        if (warnOnReserve()) return;
        const pullStep = dt * getPullSpeed();
        net.pullProgress += pullStep;
        const shrinkRatio = Math.min(1, pullStep / Math.max(0.05, 1 - net.pullProgress + pullStep));
        for (const pt of net.points) {
            pt.x += (boat.x - pt.x) * shrinkRatio;
            pt.y += (boat.y - pt.y) * shrinkRatio;
        }
        for (const f of net.trappedFish) {
            f.x += (boat.x - f.x) * shrinkRatio;
            f.y += (boat.y - f.y) * shrinkRatio;
        }
        if (net.pullProgress >= 1) {
            landHaul();
        } else {
            updateUIState();
        }
    }
}
