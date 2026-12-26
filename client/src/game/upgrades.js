// Tekne, makine, ağ ve ambar değerlerinin gösterimi. Hesaplar shared/player-rules.js içindedir.
import { net } from '../core/entities.js';
import { gameState, playerState } from '../core/state.js';
import { getWeather } from './calendar.js';
import { sendCommand } from './commands.js';
import { boatModels, ENGINE_CATALOG, getNetLengthKulac, KULAC_PER_BOY, PIXELS_PER_KULAC, SPECIES_CONFIG } from './config.js';
import { playerRules } from './rules.js';
import { leaveHarborObstruction } from './save.js';
import { formatKg } from './units.js';
import { FAST_TRAVEL_UNITS_PER_MILE } from './world.js';

// Harita birimiyle sonar menzili: ilk seviye dört boy ağ uzunluğudur, her seviye yaklaşık 0,62 mil ekler.
const SONAR_RANGE_STEP = 618;
export function getSonarRange(level = playerState.sonarLevel) { return 4 * KULAC_PER_BOY * PIXELS_PER_KULAC + (level - 1) * SONAR_RANGE_STEP; }

// Sonar seviyesi menzilin yanında tarama hızını ve görüntü netliğini de artırır.
export function getSonarSweepSeconds(level = playerState.sonarLevel) { return 2.6 - (level - 1) * 0.3; }
export function getSonarClarity(level = playerState.sonarLevel) { return 0.4 + (level - 1) * 0.15; }

export const getEngineBoatClass = playerRules.engineClass;
export const getNetDepthLimit = playerRules.netDepthLimit;
export const crewCatchProtection = (level = playerState.crewLevel) => playerRules.crewProtection(level);
export const effectiveNetGap = gap => playerRules.effectiveGap(playerState, gap);
export const netFitsBoat = (key, length) => playerRules.netFits(playerState, key, length);
export const getInstalledEngine = length => playerRules.installedEngine(playerState, length);
export const getEngineMaxSpeed = () => playerRules.maxSpeed(playerState);
export const getEngineTopSpeedKnots = (engine, length = playerState.boatLengthMeters) => playerRules.topSpeedKnots(engine, length);
export const getCargoCapacity = (length, level) => playerRules.cargoCapacity(playerState, length, level);
export const getCargoLoad = () => playerRules.cargoLoad(playerState);
export const getFishCapacityCost = species => SPECIES_CONFIG[species].load;
export const canBuyBoat = length => length <= playerRules.MAX_BOAT_LENGTH && length === playerState.highestOwnedBoatLength + 1;
export const getBoatName = length => playerState.boatNames[length] ?? boatModels[length].name;

export function getRequiredBoatEngine(length) {
    const { minTier } = getEngineBoatClass(length);
    return minTier > playerState.highestEngineTier ? ENGINE_CATALOG[minTier] : null;
}

export function recalculateCapacity() {
    gameState.maxCatchPerHaul = playerRules.catchLimit(playerState);
}

// Sakin havada tam gazla bir mil için yakılan mazot; seyirdeki yakıt ve hız kurallarından hesaplanır.
export function getLitersPerMile(engine = getInstalledEngine(), propellerLevel = playerState.propellerLevel) {
    return playerRules.fuelPerSecond(playerState, 1, 1, engine) * FAST_TRAVEL_UNITS_PER_MILE
        / playerRules.maxSpeed(playerState, engine, propellerLevel);
}

export const getFuelBurnPerSecond = (speedRatio, weather = getWeather()) => playerRules.fuelPerSecond(playerState, speedRatio, weather.fuelRate);

export function updateNetLength() {
    net.maxLength = getNetLengthKulac(playerState.activeNet) * PIXELS_PER_KULAC;
}

// Limanım ve Tersane aynı yoldan tekne değiştirir.
export async function switchBoat(length) {
    const result = await sendCommand('switchBoat', { length });
    if (result && !result.error) leaveHarborObstruction();
    return result;
}

export function formatFishAmount(species, amount) {
    return `${amount.toLocaleString('tr-TR')} ${SPECIES_CONFIG[species].unit}`;
}

export const formatFishWeight = (species, amount) => formatKg(amount * getFishCapacityCost(species));
