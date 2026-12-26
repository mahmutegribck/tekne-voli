import { boat } from '../core/entities.js';
import { sfx } from '../core/sound.js';
import { addFloatingText } from './fishing.js';
import { playerRules } from './rules.js';

export const { ACHIEVEMENTS } = playerRules;

// Ödülü oturum verir; burada yalnızca duyurulur.
export function showAchievements(ids = []) {
    for (const [index, id] of ids.entries()) {
        const { icon, name, reward } = ACHIEVEMENTS.find(entry => entry.id === id);
        addFloatingText(boat.x, boat.y - 72 - index * 18, `${icon} Başarım: ${name} · +${reward.toLocaleString('tr-TR')} TL`, '#fde047', 5);
    }
    if (ids.length) sfx.achievement();
}
