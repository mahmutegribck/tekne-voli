import { KULAC_PER_BOY } from './config.js';

// Ambar ve av kg, derinlik kulaç, harita mesafesi mil (world.js, formatMiles) ile yazılır.
// Ağ haritada gerçeğinden büyük çizilir; mille çelişmemesi için uzunluğu ve açıklığı kulaç değil boy ile yazılır.
const format = (value, unit) => `${Math.round(value).toLocaleString('tr-TR')} ${unit}`;
export const formatKg = value => format(value, 'kg');
export const formatKulac = value => format(value, 'kulaç');
export const formatBoy = (kulac, digits = 0) => `${(kulac / KULAC_PER_BOY).toLocaleString('tr-TR', { minimumFractionDigits: digits, maximumFractionDigits: digits })} boy`;
// Sıkma ağı yazan derinliğin tamamında balık tutmaz; tuttuğu derinlik ayrıca yazılır.
export function formatNetDepth(key, depth) {
    const captureDepth = fishingService.captureDepth(key, depth);
    return `${formatKulac(depth)} derinlik${captureDepth < depth ? ` · ${captureDepth} kulaca kadar tutar` : ''}`;
}
