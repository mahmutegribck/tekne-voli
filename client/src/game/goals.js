// Ekrandaki tek satırlık hedef: ilk avda ne yapılacağı, sonra balığın satışı ve sıradaki alım için birikim.
// Hedef her zaman oyuncunun durumundan bulunur, ayrıca kaydedilmez.
import { boat } from '../core/entities.js';
import { canUseGameplayControls } from '../core/input.js';
import { gameState, playerState } from '../core/state.js';
import { gameNow } from './calendar.js';
import { boatModels, ENGINE_CATALOG, NET_TYPES, SPECIES_CONFIG } from './config.js';
import { addFloatingText } from './fishing.js';
import { getServicePort, isInsideLand } from './geo.js';
import { compassHeading } from './navigation.js';
import { isOpenAt } from './regions.js';
import { reserveRules } from './reserves.js';
import { playerRules } from './rules.js';
import { bestSale } from './trade.js';
import { getCargoCapacity, getCargoLoad } from './upgrades.js';
import { planVoyage } from './voyage.js';
import { formatMiles, YARD_PORT } from './world.js';
import { openPortShop } from '../ui/ports.js';

const goalHud = document.getElementById('goalHud');
const goalText = document.getElementById('goalHudText');
const goalBar = document.getElementById('goalHudBar');
// Rota, sürüyü ürkütmeden bu kadar kala biter; NEAR_DISTANCE içindeki balık için ağ atılabilir.
const ROUTE_GAP = 250, NEAR_DISTANCE = 500;
const FULL_CARGO = 0.9;
const formatAmount = value => Math.floor(value).toLocaleString('tr-TR');
let target = null;

// Sıradaki alım: önce ucuz ilk ambar, sonra tekneler ve onların istediği makineler. Filo tamamsa null.
export function nextPurchase(state) {
    if (state.highestOwnedBoatLength === 8 && state.cargoUpgradeLevel === 0) {
        return { type: 'upgradePart', args: { kind: 'cargo' }, name: 'Ambar yükseltmesi', cost: playerRules.partOffer(state, 'cargo').cost };
    }
    const length = state.highestOwnedBoatLength + 1;
    if (length > playerRules.MAX_BOAT_LENGTH) return null;
    if (playerRules.engineClass(length).minTier > state.highestEngineTier) {
        const { brand, hp, price } = ENGINE_CATALOG[state.highestEngineTier + 1];
        return { type: 'upgradePart', args: { kind: 'engine' }, name: `${brand} ${hp} hp makine`, cost: price };
    }
    return { type: 'buyBoat', args: { length }, name: `${length} m ${boatModels[length].name}`, cost: boatModels[length].price };
}

const distanceTo = ({ x, y }) => Math.hypot(x - boat.x, y - boat.y);
const direction = point => `${compassHeading(point.x - boat.x, point.y - boat.y)[0]} ${formatMiles(distanceTo(point), 1)}`;

// Takılı ağın tuttuğu, açık bölgede olup yasak alanda olmayan en yakın sürü. Sürüler merkezlerinden uzakta gezinir; yeri balıklarının ortasıdır.
function nearestSchool(now) {
    const species = NET_TYPES[playerState.activeNet]?.species ?? [], schools = new Map();
    for (const { school, x, y, pairs } of gameState.fishes) {
        if (pairs <= 0 || !species.includes(school.species)) continue;
        const sum = schools.get(school) ?? { x: 0, y: 0, count: 0 };
        schools.set(school, { x: sum.x + x, y: sum.y + y, count: sum.count + 1 });
    }
    return [...schools].map(([school, { x, y, count }]) => ({ school, species: school.species, x: x / count, y: y / count }))
        .sort((a, b) => distanceTo(a) - distanceTo(b))
        .find(({ x, y }) => isOpenAt({ x, y }) && !reserveRules.touching([[x, y]], now).length);
}

function firstHaulGoal(now) {
    if (gameState.phase === 'PULLING') return { text: 'Ağ toplanıyor, bekle' };
    if (gameState.phase === 'DEPLOYING') return { text: 'Sürünün çevresinden dolaş, başladığın yere dön' };
    const school = nearestSchool(now);
    if (!school) return null;
    const near = gameState.fishes.some(fish => fish.school === school.school && fish.pairs > 0 && distanceTo(fish) <= NEAR_DISTANCE);
    if (near) return { text: 'Balık yakında: ağı at ve sürünün çevresinden dolaş' };
    return { text: `En yakın ${SPECIES_CONFIG[school.species].name.toLocaleLowerCase('tr-TR')} sürüsü ${direction(school)}`, target: school };
}

function currentGoal(now) {
    if (playerState.logbook.hauls === 0 && playerState.activeNet) return firstHaulGoal(now);
    const purchase = nextPurchase(playerState), load = getCargoLoad();
    const isBeginner = purchase?.args.kind === 'cargo';
    if (load > 0 && gameState.phase === 'IDLE' && (isBeginner || load >= getCargoCapacity() * FULL_CARGO)) {
        const { port } = bestSale(now);
        return { text: `Balığını sat: ${port.name} ${direction(port)}`, target: port };
    }
    if (!purchase) return null;
    const { name, cost } = purchase, { score } = playerState;
    if (score >= cost) return { text: `Paran yetiyor: ${name} · Tersane ${direction(YARD_PORT)}`, target: YARD_PORT, progress: 1 };
    return { text: `${name}: ${formatAmount(score)} / ${formatAmount(cost)} TL`, progress: score / cost };
}

export function updateGoalHud(now = gameNow()) {
    const goal = gameState.mode === 'PLAYING' ? currentGoal(now) : null;
    goalHud.classList.toggle('hidden', !goal);
    target = goal?.target ?? null;
    if (!goal) return;
    if (goalText.textContent !== goal.text) goalText.textContent = goal.text;
    goalHud.disabled = !target;
    goalHud.title = target ? 'Rota çiz' : '';
    goalBar.hidden = goal.progress === undefined;
    goalBar.style.setProperty('--progress', goal.progress ?? 0);
}

goalHud.addEventListener('click', () => {
    if (!target || !canUseGameplayControls()) return;
    if (gameState.phase !== 'IDLE') return addFloatingText(boat.x, boat.y - 34, 'Önce avı tamamla', '#fcd34d');
    // Limanların türü vardır, sürülerin yoktur.
    if (target.type) return void (getServicePort() === target ? openPortShop(target) : planVoyage(target));
    const distance = distanceTo(target), ratio = Math.max(0, distance - ROUTE_GAP) / distance;
    const edge = { x: boat.x + (target.x - boat.x) * ratio, y: boat.y + (target.y - boat.y) * ratio };
    void planVoyage(isInsideLand(edge.x, edge.y) ? { x: target.x, y: target.y } : edge);
});
