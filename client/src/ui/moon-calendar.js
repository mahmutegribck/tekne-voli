import { formatMarketTime } from '../game/economy.js';
import { gameNow, getMoon, getWeather, moonLight } from '../game/calendar.js';

const NIGHTS = 8;
const HOUR_MS = roomRules.dayDurationMs / 24;
const moonNights = document.getElementById('moonNights');

function describe(time) {
    const { icon, name } = getWeather(time), light = moonLight(time);
    return `${icon} ${name}, ${light > 0.6 ? 'aydınlık' : light < 0.3 ? 'karanlık' : 'loş'}`;
}

// Gece 18.00'de başlar, 07.00'de biter; hava gece yarısı değişir.
export function renderMoonCalendar() {
    const now = gameNow(), day = roomRules.dayDurationMs;
    const first = Math.ceil((now - 7 * HOUR_MS) / day);
    moonNights.replaceChildren(...Array.from({ length: NIGHTS }, (_, index) => {
        const midnight = (first + index) * day, start = midnight - 6 * HOUR_MS;
        const moon = getMoon(midnight);
        const row = document.createElement('li');
        row.innerHTML = '<span aria-hidden="true"></span><div><b></b><small></small><small></small></div><em></em>';
        row.querySelector('span').textContent = moon.icon;
        row.querySelector('b').textContent = index ? moon.name : `Bu gece · ${moon.name}`;
        const [evening, morning] = row.querySelectorAll('small');
        evening.textContent = `Akşam: ${describe(midnight - 3 * HOUR_MS)}`;
        morning.textContent = `Gece yarısından sonra: ${describe(midnight + 3 * HOUR_MS)}`;
        row.querySelector('em').textContent = start > now ? `${formatMarketTime(start - now)} sonra` : 'Şimdi';
        if (!index) row.setAttribute('aria-current', 'true');
        return row;
    }));
}
