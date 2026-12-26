import { playerRules } from './rules.js';

const { config } = playerRules;
export const VECTOR_SCALE = 5;
// Oyun haritası için mesafe ölçeği; ücret gösterilen mesafe üzerinden hesaplanır.
export const FAST_TRAVEL_UNITS_PER_MILE = config.fastTravel.unitsPerMile;
// Haritadaki bütün mesafeler (rota, sonar, fener, yunus) aynı mil ölçeğiyle yazılır.
export const formatMiles = (units, digits = 2) => `${(units / FAST_TRAVEL_UNITS_PER_MILE).toLocaleString('tr-TR', { minimumFractionDigits: digits, maximumFractionDigits: digits })} mil`;
const vecDataInit = window.MARMARA_VECTOR_DATA || null;
export const worldWidth = (vecDataInit ? vecDataInit.worldW : 12000) * VECTOR_SCALE;
export const worldHeight = (vecDataInit ? vecDataInit.worldH : 10215) * VECTOR_SCALE;
export const FUEL_PRICE_PER_LITER = config.fuelPrice;
export const PORT_RADIUS = config.portRadius;

// Limanların adı, yeri, türü ve hizmetleri sunucuyla ortak config.ports içindedir. shore iskelenin karaya
// bağlandığı noktadır; kıyısı olmayan limanlar yüzer istasyondur.
export const SERVICE_PORTS = config.ports.map(port => {
    const [shoreX, shoreY] = port.shore ?? [port.x, port.y];
    return { ...port, shoreX, shoreY, floating: !port.shore };
});
export const MARKET_PORTS = SERVICE_PORTS.filter(port => port.type === 'market');
const portOfType = type => SERVICE_PORTS.find(port => port.type === type);
export const ICE_PORT = portOfType('ice');
export const NET_PORT = portOfType('nets');
export const YARD_PORT = portOfType('yard');
export const HARBOR_PORT = portOfType('harbor');
// Rıhtım Tuzla kıyısı boyunca uzanır, liman girişi açık denize bakar.
export const HARBOR_ANGLE = -40 * Math.PI / 180;
export const HARBOR_SHORE_COS = Math.cos(HARBOR_ANGLE);
export const HARBOR_SHORE_SIN = Math.sin(HARBOR_ANGLE);
export const HARBOR_PIER_X = 415;
export const HARBOR_PIER_HALF_WIDTH = 28;
// Liman çizimi ve tekne çarpışmaları aynı rıhtım ölçülerini kullanır.
export const HARBOR_QUAY = [-655, -165, 1310, 275];
export const HARBOR_BREAKWATERS = [
    [-655, 80, 88, 852], [567, 80, 88, 852],
    [-567, 844, 302, 88], [265, 844, 302, 88]
];
export const HARBOR_PIERS = [-HARBOR_PIER_X, HARBOR_PIER_X].map(x =>
    [x - HARBOR_PIER_HALF_WIDTH, 100, HARBOR_PIER_HALF_WIDTH * 2, 640]);
export const HARBOR_SOLIDS = [HARBOR_QUAY, ...HARBOR_BREAKWATERS, ...HARBOR_PIERS];
