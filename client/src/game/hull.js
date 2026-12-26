// Gövdenin çarpması ve yıpranması. Çarpma burada bulunur, hasar toplamı oturuma bildirilir; yıpranmayı oturum tutar
// (shared/player-rules.js, wearBoat).
import { boat } from '../core/entities.js';
import { sfx } from '../core/sound.js';
import { gameState, playerState } from '../core/state.js';
import { addFloatingText } from './fishing.js';
import { isHarborObstruction, isInsideLand } from './geo.js';
import { announce } from './notices.js';
import { hullContact } from './rocks.js';
import { playerRules } from './rules.js';

const { wear: WEAR } = playerRules.config;
export const getHullCondition = (length = playerState.boatLengthMeters) => Math.round(100 - playerRules.wearOf(playerState, length));
// 'good', 'worn' (yavaşlar) ya da 'bad'
export function getHullLevel(length = playerState.boatLengthMeters) {
    const wear = playerRules.wearOf(playerState, length);
    return wear >= WEAR.critical ? 'bad' : wear > WEAR.safe ? 'worn' : 'good';
}

// Bundan yavaş temas yalnızca sürtünmedir.
const MIN_IMPACT = 0.3;
const POWER_SECONDS = 1.5;
let recoilX = 0, recoilY = 0;
let power = 1;
let warned = { length: 0, level: 'good' };

// Çarpmadan sonra tekne yeniden yol alana kadar gücünün payı.
export const enginePower = () => power;

export function resetHull() {
    recoilX = recoilY = 0;
    power = 1;
    warned = { length: playerState.boatLengthMeters, level: getHullLevel() };
    gameState.impactTotal = 0;
    gameState.impact = null;
}

const HIT_TEXTS = { rock: 'Taşa bindirdik!', coral: 'Mercan başına çarptık!', shore: 'Karaya vurduk!' };

// ratio: engele doğru hızın azami hıza oranı; (nx, ny) engelden tekneye bakar, (x, y) temas noktasıdır.
function strike(kind, ratio, nx, ny, x, y) {
    if (ratio < MIN_IMPACT || playerRules.isSheltered(boat.x, boat.y)) return;
    const damage = WEAR[kind] * Math.min(1, ratio) ** 2;
    gameState.impactTotal += damage;
    gameState.impact = { x, y, nx, ny, kind, strength: Math.min(1, ratio), startedAt: performance.now() };
    recoilX = nx * (50 + 130 * ratio);
    recoilY = ny * (50 + 130 * ratio);
    power = 0;
    boat.speed = 0;
    sfx.crash(ratio);
    const felt = damage * (1 - playerRules.hullProtection(playerState.platingLevel));
    addFloatingText(boat.x, boat.y - 44, `${HIT_TEXTS[kind]} Gövde −%${Math.max(1, Math.round(felt))}`, '#fca5a5', 2.6);
}

const isFree = (x, y) => !isInsideLand(x, y) && !isHarborObstruction(x, y);

export function strikeShore() {
    const nx = -Math.cos(boat.angle), ny = -Math.sin(boat.angle);
    strike('shore', boat.speed / boat.maxSpeed, nx, ny, boat.x - nx * 30, boat.y - ny * 30);
}

// Taşa giren gövdeyi dışarı iter. Temas varsa true; dümen kaptandaysa (steered) hızına göre hasar da verir.
export function collideWithRocks(previousX, previousY, steered) {
    const contact = hullContact(boat.x, boat.y, boat.angle, playerState.boatLengthMeters);
    if (!contact) return false;
    const { rock, depth, nx, ny } = contact;
    const approach = -(Math.cos(boat.angle) * nx + Math.sin(boat.angle) * ny) * boat.speed;
    const x = boat.x + nx * depth, y = boat.y + ny * depth;
    [boat.x, boat.y] = isFree(x, y) ? [x, y] : [previousX, previousY];
    if (steered) strike(rock.kind, approach / boat.maxSpeed, nx, ny, rock.x + nx * rock.radius, rock.y + ny * rock.radius);
    return true;
}

// Engele dayanan tekne yol biriktirmez; engel boyunca yavaşça kayabilir ve hasar almaz.
export function slowAgainstObstacle(previousX, previousY, dt) {
    const moved = Math.hypot(boat.x - previousX, boat.y - previousY);
    if (moved < boat.speed * dt * 0.5) boat.speed = Math.min(boat.speed, boat.maxSpeed * (MIN_IMPACT - 0.05));
}

export function updateHull(dt) {
    power = Math.min(1, power + dt / POWER_SECONDS);
    if (Math.hypot(recoilX, recoilY) > 2) {
        const x = boat.x + recoilX * dt, y = boat.y + recoilY * dt;
        if (isFree(x, y) && !hullContact(x, y, boat.angle, playerState.boatLengthMeters)) {
            boat.x = x;
            boat.y = y;
        }
        const fade = Math.exp(-3.5 * dt);
        recoilX *= fade;
        recoilY *= fade;
    }
    const level = getHullLevel(), length = playerState.boatLengthMeters;
    if (level === warned.level && length === warned.length) return;
    const worse = length === warned.length && level !== 'good' && warned.level !== 'bad';
    warned = { length, level };
    if (worse) {
        const text = level === 'bad' ? 'Gövde su alıyor! Hemen tersaneye git' : 'Gövde yıprandı, tekne yavaşlıyor · Tersanede onart';
        announce('hull', () => getHullLevel() === level ? text : null, { color: level === 'bad' ? '#f87171' : '#fdba74', urgent: true });
    }
}
