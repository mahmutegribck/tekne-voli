import { playerRules } from './rules.js';
import { session } from '../net/session.js';

export const MARKET_PERIOD_MS = playerRules.PERIOD_MS;
// Hava, zaman diliminden hesaplanır.
export const WEATHER_PERIOD_MS = MARKET_PERIOD_MS;
const WEATHER_ICONS = {
    Güneşli: '☀️', Yağmurlu: '🌧️', Karlı: '🌨️', Rüzgarlı: '💨', Sakin: '🌊', Sisli: '🌫️', Fırtınalı: '⛈️'
};
// Bir mevsimde altı hava dilimi vardır; her biri bir kez görülür. Çift sıradakiler gece yarısından
// öğlene, tek sıradakiler öğleden gece yarısına kadar sürer. Dilimler shared/game-config.json içindedir.
// Takvim tüm oyuncular için aynı saatten ilerler: bir ay 10, bir mevsim 30 dakika.
export const MONTH_DURATION_MS = 10 * 60_000;
const MONTH_NAMES = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran',
    'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
const SEASONS = ['Kış', 'İlkbahar', 'Yaz', 'Sonbahar'].map(name => ({ name }));
// Odadaki oyuncular av yasağını sunucu saatine göre aynı anda görür.
export function gameNow() {
    return session.now();
}
export function nightLevel(now = gameNow()) {
    return roomRules.nightLevel(now);
}
// Evrelerin sırası playerRules.moonPhase ile aynıdır.
const MOON_PHASES = [
    ['🌑', 'Yeni ay'], ['🌒', 'Hilal'], ['🌓', 'İlk dördün'], ['🌔', 'Şişkin ay'],
    ['🌕', 'Dolunay'], ['🌖', 'Şişkin ay'], ['🌗', 'Son dördün'], ['🌘', 'Hilal']
].map(([icon, name]) => ({ icon, name }));
export const getMoon = (now = gameNow()) => MOON_PHASES[playerRules.moonPhase(now)];
export const isCloudy = (now = gameNow()) => playerRules.isCloudy(now);
export const cloudCover = (now = gameNow()) => playerRules.cloudCover(now);
export const moonLight = (now = gameNow()) => playerRules.moonLight(now);
export function formatGameClock(now = gameNow()) {
    const minutes = Math.floor(roomRules.gameHour(now) * 60);
    return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
}
// Oyun saati verilen saate gelene kadar geçecek süre.
export function msUntilGameHour(hour, now = gameNow()) {
    const { dayDurationMs } = roomRules;
    return (hour / 24 * dayDurationMs - now % dayDurationMs + dayDurationMs) % dayDurationMs;
}
export const isMorningMarket = (now = gameNow()) => playerRules.isMorningMarket(now);
export function getCalendar(now = gameNow()) {
    const month = Math.floor(now / MONTH_DURATION_MS) % 12;
    return { month: MONTH_NAMES[month], season: SEASONS[Math.floor(((month + 1) % 12) / 3)] };
}
export function getWeather(now = gameNow()) {
    const name = playerRules.weatherName(now);
    return { name, icon: WEATHER_ICONS[name], ...playerRules.weatherAt(now) };
}
// Sıradaki hava dilimleri. Hava saatten hesaplandığı için tahmin kesindir, odadaki herkes aynısını görür.
export function getForecast(now = gameNow(), count = 3) {
    const period = Math.floor(now / WEATHER_PERIOD_MS);
    return Array.from({ length: count }, (_, i) => {
        const startsAt = (period + i + 1) * WEATHER_PERIOD_MS, name = playerRules.weatherName(startsAt);
        return { name, icon: WEATHER_ICONS[name], startsAt };
    });
}
// 0 ile 1 arasında sis yoğunluğu ve fırtına şiddeti.
export function fogLevel(now = gameNow()) {
    return playerRules.weatherStrength('Sisli', now);
}
export function stormLevel(now = gameNow()) {
    return playerRules.weatherStrength('Fırtınalı', now);
}
// 0 ile 1 arasında yağmur ve kar yağışının gücü. Fırtınanın yağmuru stormLevel'dedir.
export function rainLevel(now = gameNow()) {
    return playerRules.weatherStrength('Yağmurlu', now);
}
export function snowLevel(now = gameNow()) {
    return playerRules.weatherStrength('Karlı', now);
}
// Karadaki kar örtüsü: 0 yok, 1 tam. Kar yağarken birikir, hava dönünce erir. Saatten hesaplandığı için
// denize sonradan giren de aynı örtüyü görür. İki süre de bir hava diliminden kısadır.
const SNOW_SETTLE_MS = 100_000, SNOW_MELT_MS = 140_000;
export function snowCover(now = gameNow()) {
    const passed = now % WEATHER_PERIOD_MS, snowedBefore = playerRules.weatherName(now - WEATHER_PERIOD_MS) === 'Karlı';
    if (playerRules.weatherName(now) === 'Karlı') return snowedBefore ? 1 : Math.min(1, passed / SNOW_SETTLE_MS);
    return snowedBefore ? Math.max(0, 1 - passed / SNOW_MELT_MS) : 0;
}
// Esen rüzgâr: { name, from, angle, force, drift }; odadaki herkes için aynıdır.
export const getWind = (now = gameNow()) => playerRules.windAt(now);
export const windAngle = (now = gameNow()) => getWind(now).angle;
// Deniz yeni havaya birden değil, bu sürede döner.
const SEA_TURN_MS = 12_000;
const windOf = name => name === 'Rüzgarlı' ? 1 : ['Sakin', 'Sisli'].includes(name) ? 0.08 : 0.45;
// Denizin rüzgârı. level: 0 sakin, 1 sert. foam: köpüklü tepelerin gücü; yalnızca fırtınada 1 olur.
// directions: dalganın yönü ve ağırlığı; hava değişirken eski yönün dalgası sönerken yenisininki belirir.
// angle: dumanın ve bayrağın yönü; eski yönden yenisine kısa yoldan döner.
export function seaWind(now = gameNow()) {
    const passed = now % WEATHER_PERIOD_MS, before = now - WEATHER_PERIOD_MS;
    const turn = Math.min(1, passed / SEA_TURN_MS), storm = stormLevel(now);
    const base = windOf(playerRules.weatherName(before)) * (1 - turn) + windOf(playerRules.weatherName(now)) * turn;
    const angle = windAngle(now), oldAngle = windAngle(before);
    // Aynı rüzgâr sürüyorsa dalga bölünmez; üst üste binen iki kat deseni koyulaştırırdı.
    const directions = turn === 1 || angle === oldAngle ? [{ angle, weight: 1 }]
        : [{ angle, weight: Math.sqrt(turn) }, { angle: oldAngle, weight: Math.sqrt(1 - turn) }];
    const change = Math.atan2(Math.sin(angle - oldAngle), Math.cos(angle - oldAngle));
    return {
        level: Math.min(1, base + storm * 0.55), foam: Math.max(storm, (base - 0.45) / 0.55 * 0.3), directions,
        angle: oldAngle + change * turn * turn * (3 - 2 * turn)
    };
}
// Fırtınadaki son şimşek ve üzerinden geçen süre (ms). Saatten hesaplanır; ışık ve gök gürültüsü aynı şimşeği izler.
const LIGHTNING_SLOT_MS = 9000, LIGHTNING_CHANCE = 0.65;
export function lastLightning(now = gameNow()) {
    if (stormLevel(now) <= 0.6) return null;
    const id = Math.floor(now / LIGHTNING_SLOT_MS), random = id * 0.6180339887 % 1;
    const age = now % LIGHTNING_SLOT_MS - random * 5000;
    return random < LIGHTNING_CHANCE && age >= 0 ? { id, age } : null;
}
export function activeSpecies(now = gameNow()) {
    return Object.keys(roomRules.speciesHours).filter(species => roomRules.speciesActivity(species, now) > 0);
}
// Bu ayın göç akınları: [{ species, area }].
export function migrationRuns(now = gameNow()) {
    return playerRules.SPECIES_KEYS.map(species => ({ species, area: playerRules.migrationArea(species, now) })).filter(({ area }) => area);
}
// Türün yıllık göç yolu, akınsız aydan sonraki ilk aydan başlayarak: [{ month, area, now }].
export function migrationRoute(species, now = gameNow()) {
    const current = Math.floor(now / MONTH_DURATION_MS), start = current - current % 12;
    const year = Array.from({ length: 12 }, (_, month) => ({
        month: MONTH_NAMES[month], now: month === current % 12, area: playerRules.migrationArea(species, (start + month) * MONTH_DURATION_MS)
    }));
    const calm = year.findIndex(({ area }) => !area);
    return [...year.slice(calm), ...year.slice(0, calm)].filter(({ area }) => area);
}
export function weatherPercent(rate) {
    const change = Math.round((rate - 1) * 100);
    return `${change > 0 ? '+' : ''}%${change}`;
}
