// Fırtına yaklaşırken uyarır; kaptan limana dönmeye ya da açıkta kalmaya zamanında karar verir.
import { boat } from '../core/entities.js';
import { sfx } from '../core/sound.js';
import { gameNow, getForecast } from './calendar.js';
import { formatMarketTime } from './economy.js';
import { announce } from './notices.js';
import { playerRules } from './rules.js';

// Fırtınaya kalan süre bu sınırların altına inince birer kez uyarılır.
const WARN_MS = [120_000, 30_000];
let warned = { startsAt: 0, stage: 0 };

export const STORM_NOTICE_MS = WARN_MS[0];

export function updateForecast() {
    const now = gameNow(), [next] = getForecast(now, 1);
    if (next.name !== 'Fırtınalı') return;
    if (warned.startsAt !== next.startsAt) warned = { startsAt: next.startsAt, stage: 0 };
    const left = next.startsAt - now, stage = WARN_MS.filter(limit => left <= limit).length;
    if (stage <= warned.stage) return;
    warned.stage = stage;
    sfx.radio();
    announce('storm', () => {
        const remaining = next.startsAt - gameNow();
        if (remaining <= 0) return null;
        const advice = playerRules.isSheltered(boat.x, boat.y) ? 'liman çevresi güvenli' : 'limana dön ya da hazırlan';
        return `⛈️ Fırtınaya ${formatMarketTime(remaining)} · ${advice}`;
    }, { color: '#fcd34d', seconds: 5, urgent: true });
}
