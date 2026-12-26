// Kaptanın seviyesi, günlük görevleri ve iri balıkları: gösterim ve duyurular. Puanı ve ödülü oturum verir
// (shared/captain-rules.js); burada iki durum karşılaştırılıp yeni olan duyurulur.
import { boat } from '../core/entities.js';
import { sfx } from '../core/sound.js';
import { NET_TYPES } from './config.js';
import { addFloatingText } from './fishing.js';
import { announce } from './notices.js';
import { playerRules } from './rules.js';

export const captainRules = playerRules.captain;
const formatNumber = value => value.toLocaleString('tr-TR');

export const formatFishGrams = grams => grams < 1000 ? `${formatNumber(grams)} g`
    : `${(grams / 1000).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} kg`;

export const giftText = ({ money, ice }) => [money && `${formatNumber(money)} TL`, ice && `${ice} buz`].filter(Boolean).join(' + ');

// before ve after: oturumun art arda bildirdiği iki kaptan durumu.
export function announceProgress(before, after) {
    const gained = after.xp - before.xp;
    if (gained > 0) addFloatingText(boat.x, boat.y - 52, `+${formatNumber(gained)} DP`, '#a5b4fc', 3);
    const wasDone = new Set(before.day === after.day ? before.tasks.filter(captainRules.isDone).map(({ id }) => id) : []);
    const finished = after.tasks.filter(task => captainRules.isDone(task) && !wasDone.has(task.id));
    for (const task of finished) {
        announce(`task:${task.id}`, () => `✅ Görev tamam: ${captainRules.taskText(task)}`, { color: '#86efac' });
    }
    if (after.fullDays > before.fullDays) announce('fullDay', () => '🎉 Günün üç görevi de tamam, ek ödül kazandın!', { color: '#fde047', seconds: 5 });
    const from = captainRules.levelOf(before.xp), level = captainRules.levelOf(after.xp);
    if (level > from) {
        let reward = 0;
        for (let step = from + 1; step <= level; step++) reward += step * captainRules.LEVEL_REWARD;
        const title = captainRules.titleOf(level), isPromoted = title !== captainRules.titleOf(from);
        announce('level', () => `⚓ Seviye ${level}${isPromoted ? ` · Artık ${title} oldun` : ''} · +${formatNumber(reward)} TL`, { color: '#fde047', seconds: 5 });
        for (const [key, net] of Object.entries(NET_TYPES)) {
            if (net.level > from && net.level <= level) {
                announce(`net:${key}`, () => `🕸️ ${net.name} artık Balıklı Ağcısı'nda satılıyor`, { color: net.color, seconds: 5 });
            }
        }
    }
    if (finished.length || level > from) sfx.achievement();
}
