// Teknenin hareketi: çekilme, otomatik seyir ve elle sürüş. Yakıt burada yalnızca tahmin edilir; oturum
// gidilen yoldan kendisi hesaplar ve kabul etmediği hareketi geri alır.
import { centerOnBoat, MAX_ZOOM, setZoom, updateReturnBoatButton } from '../core/camera.js';
import { boat, joystick, mapPan, net, rescueBoat } from '../core/entities.js';
import { gameState, playerState } from '../core/state.js';
import { getWind, stormLevel } from './calendar.js';
import { boatModels } from './config.js';
import { playerRules } from './rules.js';
import { addFloatingText } from './fishing.js';
import { isHarborObstruction, isInsideLand, keepInWater } from './geo.js';
import { collideWithRocks, enginePower, slowAgainstObstacle, strikeShore, updateHull } from './hull.js';
import { hullContact } from './rocks.js';
import { canSailTo, isPathOpen, keepInOpenRegion } from './regions.js';
import { getFuelBurnPerSecond } from './upgrades.js';
import { announce } from './notices.js';
import { arriveVoyage, cancelVoyage } from './voyage.js';
import { HARBOR_PORT, worldHeight, worldWidth } from './world.js';
import { updateHud, updateUIState } from '../ui/hud.js';

let lastFuelWarnTime = 0;
// Rotanın sonuna süzülerek yaklaşırken verilen gaz; tekne varıştan hemen önce sürünmesin diyedir.
const APPROACH_THROTTLE = 0.12;
const TURN_RATE = 10;
const { turnLoss: TURN_LOSS } = playerRules.config.handling;
let stormWarned = false;
let windWarned = false;
let currentWarned = false;

// Tekneyi suyla birlikte kaydırır; karaya, iskeleye, taşa veya kapalı bölgeye sürüklemez.
function shiftBoat(dx, dy) {
    const x = boat.x + dx, y = boat.y + dy;
    if (!canSailTo(x, y) || isInsideLand(x, y) || isHarborObstruction(x, y) || hullContact(x, y, boat.angle, playerState.boatLengthMeters)) return false;
    boat.x = x;
    boat.y = y;
    return true;
}

const COMPASS = [['→', 'Doğuya'], ['↘', 'Güneydoğuya'], ['↓', 'Güneye'], ['↙', 'Güneybatıya'],
    ['←', 'Batıya'], ['↖', 'Kuzeybatıya'], ['↑', 'Kuzeye'], ['↗', 'Kuzeydoğuya']];
// (x, y) doğrultusunun oku ve yönü.
export const compassHeading = (x, y) => COMPASS[Math.round(Math.atan2(y, x) / (Math.PI / 4) + 8) % 8];
const toKnots = speed => speed / playerRules.config.starterBoatSpeed * 8.5;
// Teknenin sudaki hızı. Hızlı gidiş zamanı hızlandırır; göstergede teknenin kendi seyir hızı kalır.
export const getBoatKnots = () => toKnots(gameState.fastVoyage && gameState.autopilotTarget ? boat.maxSpeed : boat.speed);
// Teknenin bulunduğu yerdeki akıntı; yoksa null.
export function getCurrent() {
    const { x, y } = playerRules.currentAt(boat.x, boat.y), speed = Math.hypot(x, y);
    if (speed < 3) return null;
    const [arrow, heading] = compassHeading(x, y);
    return { arrow, heading, knots: toKnots(speed) };
}

// Akıntı tekneyi ve denizdeki ağı birlikte taşır. Otomatik seyirde kaptan yana kaymayı dengeler; akıntının yalnızca
// gidiş yönündeki payı tekneyi hızlandırır ya da yavaşlatır.
function driftInCurrent(dt) {
    const current = getCurrent();
    if (current && !currentWarned) {
        announce('current', () => {
            const now = getCurrent();
            return now && `Boğaz akıntısı ${now.arrow} ${now.heading} sürüklüyor`;
        }, { color: '#a5f3fc', lesson: true });
    }
    currentWarned = current !== null;
    const flow = playerRules.currentAt(boat.x, boat.y);
    if (gameState.autopilotTarget) {
        if (boat.speed < 1) return;
        const cos = Math.cos(boat.angle), sin = Math.sin(boat.angle), along = flow.x * cos + flow.y * sin;
        shiftBoat(cos * along * dt, sin * along * dt);
    } else if ((flow.x || flow.y) && shiftBoat(flow.x * dt, flow.y * dt)) {
        for (const point of net.points) {
            point.x += flow.x * dt;
            point.y += flow.y * dt;
        }
    }
}

// Teknenin bulunduğu yerdeki rüzgâr. drifting: tekneyi sürüklüyor; liman çevresinde, otomatik seyirde ve ağ toplarken sürüklemez.
export function getBoatWind() {
    const wind = getWind(), [arrow, heading] = compassHeading(Math.cos(wind.angle), Math.sin(wind.angle));
    return { ...wind, arrow, heading, drifting: wind.drift > 0 && !gameState.autopilotTarget && gameState.phase !== 'PULLING'
        && !playerRules.isSheltered(boat.x, boat.y) };
}

// Sert rüzgâr ve fırtına tekneyi estiği yöne sürükler; fırtına gövdeyi de yıpratır. Otomatik seyir rüzgârı dengeler ama
// yıpranmayı önlemez; liman çevresi ikisinden de korunur.
function driftInWind(dt) {
    const { drift, angle, drifting } = getBoatWind();
    if (drift === 0) stormWarned = windWarned = false;
    if (drift === 0 || playerRules.isSheltered(boat.x, boat.y)) return;
    if (stormLevel() === 0) {
        if (drifting && !windWarned) {
            windWarned = true;
            announce('wind', () => {
                const now = getBoatWind();
                return now.drifting && stormLevel() === 0 ? `${now.name} ${now.arrow} ${now.heading} sürüklüyor` : null;
            }, { color: '#bae6fd', lesson: true });
        }
    } else if (!stormWarned) {
        stormWarned = true;
        announce('storm', () => {
            if (stormLevel() === 0 || playerRules.isSheltered(boat.x, boat.y)) return null;
            return getBoatWind().drifting ? 'Fırtına! Tekne sürükleniyor ve yıpranıyor' : 'Fırtına! Tekne yıpranıyor';
        }, { color: '#fcd34d', urgent: true });
    }
    if (drifting) shiftBoat(Math.cos(angle) * drift * dt, Math.sin(angle) * drift * dt);
}

// Teknenin suya göre hızı. Çekilirken ve hızlı gidişte boat.speed kullanılmaz; o zaman sınır yoktur.
export const getWaterSpeed = () => gameState.isTowing || gameState.fastVoyage && gameState.autopilotTarget ? Infinity : boat.speed;

// Odadaki teknenin suya göre hızı; sunucu yalnızca yerini bildirdiği için akıntı ve rüzgâr hareketinden çıkarılır.
// Ağ toplayan ve otomatik giden tekneyi rüzgâr sürüklemez; hangisi olduğu bilinmediğinden küçük olan alınır.
export function getPlayerWaterSpeed({ x, y, vx, vy }) {
    const flow = playerRules.currentAt(x, y), { angle, drift } = getWind();
    const ownX = vx - flow.x, ownY = vy - flow.y, speed = Math.hypot(ownX, ownY);
    if (drift === 0 || playerRules.isSheltered(x, y)) return speed;
    return Math.min(speed, Math.hypot(ownX - Math.cos(angle) * drift, ownY - Math.sin(angle) * drift));
}

export function updateBoat(dt) {
    boat.throttle = 0;
    if (gameState.isTowing) towBoat(dt);
    else if (gameState.phase === 'PULLING') {
        boat.speed = 0;
        gameState.autopilotTarget = null;
    } else if (gameState.fastVoyage && gameState.autopilotTarget) followFastVoyage(dt);
    else sailBoat(dt);
    updateHull(dt);
}

function towBoat(dt) {
    const targetX = HARBOR_PORT.x;
    const targetY = HARBOR_PORT.y;
    const dx = targetX - boat.x;
    const dy = targetY - boat.y;
    const dist = Math.hypot(dx, dy);

    if (dist > 14) {
        const towSpeed = 240;
        const step = Math.min(dist, towSpeed * dt);
        boat.x += (dx / dist) * step;
        boat.y += (dy / dist) * step;
        boat.angle = Math.atan2(dy, dx);

        rescueBoat.x = boat.x + (dx / dist) * 52;
        rescueBoat.y = boat.y + (dy / dist) * 52;
        rescueBoat.angle = Math.atan2(dy, dx);
    } else {
        boat.x = targetX;
        boat.y = targetY;
        boat.speed = 0;
        gameState.isTowing = false;
        rescueBoat.active = false;
        updateHud();
        updateUIState();
    }
}

function followFastVoyage(dt) {
    if (joystick.active) {
        cancelVoyage();
        boat.speed = 0;
        return;
    }
    const fuelPerUnit = getFuelBurnPerSecond(1) / boat.maxSpeed;
    let remaining = Math.min(gameState.fastVoyage.speed * dt, playerState.fuel / fuelPerUnit);
    while (remaining > 0 && gameState.autopilotTarget) {
        const dx = gameState.autopilotTarget.x - boat.x, dy = gameState.autopilotTarget.y - boat.y;
        const distance = Math.hypot(dx, dy), step = Math.min(remaining, distance);
        if (distance > 0) { boat.angle = Math.atan2(dy, dx); boat.x += dx / distance * step; boat.y += dy / distance * step; }
        remaining -= step;
        playerState.fuel = Math.max(0, playerState.fuel - step * fuelPerUnit);
        if (distance <= step) {
            gameState.voyageRoute.shift(); gameState.autopilotTarget = gameState.voyageRoute[0] || null;
            if (!gameState.autopilotTarget) {
                boat.speed = 0;
                setZoom(MAX_ZOOM);
                centerOnBoat();
                updateReturnBoatButton();
                arriveVoyage();
            }
        }
    }
    if (playerState.fuel <= 1e-9 && gameState.autopilotTarget) {
        playerState.fuel = 0;
        boat.speed = 0;
        cancelVoyage('Mazot bitti! Yardımcı çağır');
        updateUIState();
    }
}

function warnFuel(text, color, gapMs) {
    const now = performance.now();
    if (now - lastFuelWarnTime <= gapMs) return;
    lastFuelWarnTime = now;
    addFloatingText(boat.x, boat.y - 34, text, color);
}

// Tekneyi istenen yöne çevirir. Keskin dönüş yol kaybettirir, geniş kavis ettirmez; yüklü tekne daha geç döner.
function steer(targetAngle, dt) {
    const diff = Math.atan2(Math.sin(targetAngle - boat.angle), Math.cos(targetAngle - boat.angle));
    const rate = TURN_RATE * boatModels[playerState.boatLengthMeters].turn / playerRules.loadInertia(playerState);
    const turned = diff * Math.min(1, dt * rate);
    boat.angle += turned;
    boat.speed *= Math.exp(-TURN_LOSS * Math.abs(turned) * (1 - Math.cos(diff)) / 2);
}

// Mazot sudaki hıza göre yanar; oturum da aynı yolu gidilen mesafeden hesaplar.
function burnFuel(dt) {
    if (boat.speed <= 0 || playerState.fuel <= 0) return;
    playerState.fuel = Math.max(0, playerState.fuel - getFuelBurnPerSecond(Math.min(1, boat.speed / boat.maxSpeed)) * dt);
    if (playerState.fuel > 0) return;
    // Rota kapanınca uyarı yinelenmez; "Mazot kritik" yazısının bekleme süresine takılmadan yazılır.
    if (gameState.autopilotTarget) cancelVoyage('Mazot bitti! Yardımcı çağır');
    else warnFuel('Mazot bitti! Yardımcı çağır', '#f87171', 3000);
    updateUIState();
}

function sailBoat(dt) {
    let inputX = joystick.dx;
    let inputY = joystick.dy;
    let approaching = false, headCurrent = 0;
    if (joystick.active && gameState.autopilotTarget) cancelVoyage();
    if (!joystick.active && gameState.autopilotTarget && !gameState.fastTravelPending) {
        const dx = gameState.autopilotTarget.x - boat.x;
        const dy = gameState.autopilotTarget.y - boat.y;
        if (Math.hypot(dx, dy) < 20) { gameState.voyageRoute.shift(); gameState.autopilotTarget = gameState.voyageRoute[0] || null; if (!gameState.autopilotTarget) arriveVoyage(); }
        else {
            const distance = Math.hypot(dx, dy);
            inputX = dx / distance;
            inputY = dy / distance;
            const flow = playerRules.currentAt(boat.x, boat.y), along = flow.x * inputX + flow.y * inputY;
            headCurrent = Math.max(0, -along);
            const remaining = gameState.voyageRoute.reduce((sum, point, i, route) => i ? sum + Math.hypot(point.x - route[i - 1].x, point.y - route[i - 1].y) : sum, distance);
            // Kalan rotayı süzülerek alabilecek tekne gazı keser ve varış noktasını aşmaz.
            approaching = (boat.speed + along) * playerRules.glideSeconds(playerState) >= remaining;
        }
    }
    const mag = Math.hypot(inputX, inputY);
    if (mag > 0.08 && playerState.fuel > 0) {
        if (joystick.active && !mapPan.active) gameState.cameraFollow = true;
        steer(Math.atan2(inputY, inputX), dt);
        const power = enginePower();
        // Yaklaşırken karşı akıntıyı yenecek gaz da verilir; yoksa tekne varışın önünde asılı kalır.
        boat.throttle = approaching ? Math.min(power, APPROACH_THROTTLE * power + headCurrent / boat.maxSpeed) : Math.min(1, mag) * power;
        if (playerState.fuel <= playerState.fuelCapacity * 0.15) warnFuel('Mazot kritik! Kıyıdaki iskeleye dön', '#fb923c', 4000);
    } else if (mag > 0.08) warnFuel('Mazot bitti! Yardımcı çağır', '#f87171', 3000);
    boat.speed = playerRules.nextSpeed(playerState, boat.speed, boat.maxSpeed * boat.throttle, dt);
    burnFuel(dt);

    const previousX = boat.x;
    const previousY = boat.y;
    boat.x += Math.cos(boat.angle) * boat.speed * dt;
    boat.y += Math.sin(boat.angle) * boat.speed * dt;
    boat.x = Math.max(30, Math.min(worldWidth - 30, boat.x));
    boat.y = Math.max(30, Math.min(worldHeight - 30, boat.y));
    // Rotaya dönerken sınıra değen tekne yoluna devam eder; yol ancak bölge sonradan kapandıysa kesilir.
    if (keepInOpenRegion(previousX, previousY) && gameState.autopilotTarget && !isPathOpen(boat, gameState.autopilotTarget)) {
        cancelVoyage('Rota kapalı bölgenin sınırında durduruldu');
    }
    if (isHarborObstruction(boat.x, boat.y)) {
        boat.x = previousX;
        boat.y = previousY;
        boat.speed = 0;
        if (gameState.autopilotTarget) cancelVoyage('Rota limandaki engelde durduruldu');
    } else if (keepInWater(boat, previousX, previousY)) {
        if (gameState.autopilotTarget) cancelVoyage('Rota kıyıda durduruldu');
        else strikeShore();
    } else if (collideWithRocks(previousX, previousY, !gameState.autopilotTarget) && gameState.autopilotTarget) {
        cancelVoyage('Rota taşlıkta durduruldu');
    }
    slowAgainstObstacle(previousX, previousY, dt);
    driftInCurrent(dt);
    driftInWind(dt);
}
