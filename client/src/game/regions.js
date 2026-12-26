// Seviyeyle açılan deniz bölgeleri. Kural shared/captain-rules.js içindedir, sunucu da uygular; burada tekne sınırda
// durdurulur ve bölgeler duyurulur.
import { boat } from '../core/entities.js';
import { gameState, playerState } from '../core/state.js';
import { captainRules } from './captain.js';
import { addFloatingText } from './fishing.js';
import { announce } from './notices.js';

const BLOCKED_NOTICE_MS = 3000;
let blockedAt = -Infinity;

export const isOpenAt = ({ x, y }) => captainRules.isOpenAt(playerState.openLevel, x, y);
export const canSailTo = (x, y, from = boat) => captainRules.canSail(playerState.openLevel, from.x, from.y, x, y);
export const lockText = ({ x, y }) => {
    const { name, level } = captainRules.regionAt(x, y);
    return `🔒 ${name} ${level}. seviyede açılır`;
};

// from ile to arasındaki düz yol açık denizde mi?
export function isPathOpen(from, to) {
    const steps = Math.max(1, Math.ceil(Math.hypot(to.x - from.x, to.y - from.y) / 100));
    for (let i = 1; i <= steps; i++) {
        if (!canSailTo(from.x + (to.x - from.x) * i / steps, from.y + (to.y - from.y) * i / steps, from)) return false;
    }
    return true;
}

// Tekneyi kapalı bölgenin sınırında tutar; sınır boyunca kayabilir. Yolu kesildiyse true döner.
export function keepInOpenRegion(previousX, previousY) {
    const { x, y } = boat, from = { x: previousX, y: previousY };
    if (canSailTo(x, y, from)) return false;
    if (canSailTo(x, previousY, from)) boat.y = previousY;
    else if (canSailTo(previousX, y, from)) boat.x = previousX;
    else Object.assign(boat, from);
    const now = performance.now();
    // Otomatik seyirde rotaya dönen tekne sınıra değebilir; uyarı yalnızca kaptan içindir.
    if (!gameState.autopilotTarget && now - blockedAt > BLOCKED_NOTICE_MS) {
        blockedAt = now;
        addFloatingText(boat.x, boat.y - 34, lockText({ x, y }), '#fcd34d', 3);
    }
    return true;
}

// Seviye atlayınca ya da odaya daha deneyimli biri girince bölge açılır; oyuncu başka bir denize geçince yeniden kapanabilir.
export function announceRegions(before, after) {
    const changed = captainRules.regions.filter(({ level }) => level > Math.min(before, after) && level <= Math.max(before, after));
    if (!changed.length) return;
    const names = changed.map(({ name }) => name).join(', ');
    announce('regions', () => after > before ? `🗺️ Yeni bölge açıldı: ${names}` : `🔒 Bölge kapandı: ${names}`,
        { color: after > before ? '#a7f3d0' : '#fcd34d', seconds: 6 });
}
