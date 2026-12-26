// Odadaki hazır işaretler: arkadaşının iletisini teknesinin üstünde ve yönüyle birlikte duyuru olarak gösterir.
import { boat } from '../core/entities.js';
import { sfx } from '../core/sound.js';
import { sendCommand } from './commands.js';
import { addFloatingText } from './fishing.js';
import { compassHeading } from './navigation.js';
import { announce } from './notices.js';
import { playerRules } from './rules.js';
import { formatMiles } from './world.js';
import { session } from '../net/session.js';

export const SIGNAL_TEXTS = playerRules.config.signals.texts;
const NEAR_DISTANCE = 600;
const shownAt = new Map(); // oyuncu kimliği -> gösterilen son işaretin zamanı

export function updateSignals() {
    for (const { id, name, x, y, signal } of session.players) {
        if (!signal || shownAt.get(id) === signal.at) continue;
        shownAt.set(id, signal.at);
        const text = SIGNAL_TEXTS[signal.id], distance = Math.hypot(x - boat.x, y - boat.y);
        sfx.radio();
        addFloatingText(x, y - 40, text, '#a5f3fc', 4);
        const place = distance > NEAR_DISTANCE ? ` · ${compassHeading(x - boat.x, y - boat.y)[0]} ${formatMiles(distance, 1)}` : '';
        announce(`signal:${id}`, () => `${name}: ${text}${place}`, { color: '#a5f3fc', seconds: 5 });
    }
}

// Reddedilirse nedenini tekne üstünde yazar.
export async function sendSignal(id) {
    const result = await sendCommand('signal', { id });
    if (!result) return;
    if (result.error) addFloatingText(boat.x, boat.y - 34, result.error, '#fcd34d');
    else addFloatingText(boat.x, boat.y - 40, SIGNAL_TEXTS[id], '#a5f3fc', 4);
}
