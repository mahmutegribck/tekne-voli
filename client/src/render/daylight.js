// Güneşin saate göre ışığı: gölgelerin yönü ve boyu, gün doğumu ve batımının sıcak rengi. Yalnızca görüntüdür.
import { cloudCover, nightLevel } from '../game/calendar.js';
import { smooth01 } from '../game/geo.js';

const SUNRISE = 5.3, SUNSET = 19.7;
const MAX_STRETCH = 3.4;

// Her karenin başında updateDaylight ile yenilenir.
// sunset: gün doğumu ve batımının gücü (0-1). stretch: gölgenin öğlene göre boyu (1 = öğlen ve gece).
// x, y: gölgenin ekrandaki yönü; uzunluğu stretch kadardır.
export const daylight = { sunset: 0, stretch: 1, x: 0.6, y: 0.8 };

export function updateDaylight(now) {
    const hour = roomRules.gameHour(now), clouds = cloudCover(now);
    daylight.sunset = smooth01(1 - Math.min(Math.abs(hour - 18.3) / 2.7, Math.abs(hour - 6.3) / 1.6)) * (1 - 0.72 * clouds);
    // Alçalan güneş gölgeyi uzatır; bulut ve gece uzamayı siler.
    const height = Math.sin(Math.PI * Math.max(0, Math.min(1, (hour - SUNRISE) / (SUNSET - SUNRISE))));
    const longest = Math.min(MAX_STRETCH, 1 / Math.max(0.01, height));
    daylight.stretch = 1 + (longest - 1) * (1 - nightLevel(now)) * (1 - 0.7 * clouds);
    // Görsellerin ışığı sol üsttendir. Güneş alçaldıkça sola iner, gölge sağa yatar; yön bu yüzden hiç sola dönmez.
    const angle = 0.93 - 0.44 * (daylight.stretch - 1) / (MAX_STRETCH - 1);
    daylight.x = Math.cos(angle) * daylight.stretch;
    daylight.y = Math.sin(angle) * daylight.stretch;
}

// Ekrandaki gölge yönünü, döndürülmüş ya da aynalanmış bir çizimin kendi eksenlerine çevirir.
export function localShadow(context) {
    const { a, b, c, d } = context.getTransform(), size = Math.hypot(a, b);
    return [(a * daylight.x + b * daylight.y) / size, (c * daylight.x + d * daylight.y) / size];
}

export const boxCorners = ([x, y, width, height]) => [[x, y], [x + width, y], [x + width, y + height], [x, y + height]];

// Dışbükey bir cismin (dx, dy) boyunca süpürdüğü alanı yola ekler. Bütün parçalar aynı yönde döner;
// üst üste binen gölgeler tek dolguda birleşir ve koyulaşmaz.
export function addShadow(path, corners, dx, dy) {
    const add = points => {
        let area = 0;
        for (let i = 0; i < points.length; i++) {
            const [x1, y1] = points[i], [x2, y2] = points[(i + 1) % points.length];
            area += x1 * y2 - x2 * y1;
        }
        const ordered = area < 0 ? points.toReversed() : points;
        path.moveTo(...ordered[0]);
        for (let i = 1; i < ordered.length; i++) path.lineTo(...ordered[i]);
        path.closePath();
    };
    const moved = corners.map(([x, y]) => [x + dx, y + dy]);
    add(corners);
    add(moved);
    corners.forEach((corner, i) => {
        const next = (i + 1) % corners.length;
        add([corner, corners[next], moved[next], moved[i]]);
    });
}

// Çizilmiş bir yüzeyi alçak güneşin rengine boyar. paint verilen bağlamda alanı doldurur.
export const WARM_COLOR = '#ff8a35';
export function warmSurface(context, paint) {
    if (daylight.sunset <= 0.01) return;
    context.save();
    context.fillStyle = WARM_COLOR;
    context.globalAlpha = daylight.sunset * 0.3;
    context.globalCompositeOperation = 'soft-light';
    paint();
    // Mavi ve yeşili kısan ikinci kat, soluk zeminlerin de altın rengine dönmesini sağlar.
    context.fillStyle = '#f2bd94';
    context.globalAlpha = daylight.sunset * 0.75;
    context.globalCompositeOperation = 'multiply';
    paint();
    context.restore();
}
