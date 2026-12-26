'use strict';

// Mercan resifleri: biçim, balık türleri ve aylık av yasağı. Tarayıcı ve sunucu bu dosyayı kullanır.
const reefRules = (() => {
    const MONTH_MS = 10 * 60_000;
    const TAU = Math.PI * 2;
    // Dünya koordinatları. Limana yakın resif yeni oyuncular için hep açık kalır.
    const reefs = [
        { id: 'liman', name: 'Liman Resifi', shape: 'patch', x: 38300, y: 42300, rx: 1150, ry: 2200, angle: 0.15, main: 'sardalya', second: 'lufer', alwaysOpen: true },
        { id: 'bati', name: 'Batı Sığlığı', shape: 'patch', x: 19300, y: 23600, rx: 1200, ry: 1900, angle: 0, main: 'hamsi', second: 'palamut' },
        { id: 'hilal', name: 'Hilal Atol', shape: 'crescent', x: 53500, y: 33500, rx: 2600, ry: 2600, angle: 0.5, main: 'torik', second: 'palamut', rich: true },
        { id: 'ikiz', name: 'İkiz Halka', shape: 'twin', x: 54500, y: 18500, rx: 2900, ry: 2900, angle: -0.5, main: 'palamut', second: 'torik', rich: true },
        { id: 'yildiz', name: 'Yıldız Atol', shape: 'star', x: 24500, y: 12700, rx: 2300, ry: 2300, angle: 0.3, main: 'lufer', second: 'palamut', rich: true },
        { id: 'parcali', name: 'Parçalı Atol', shape: 'broken', x: 5600, y: 45500, rx: 2500, ry: 2500, angle: 0.2, main: 'sardalya', second: 'palamut', rich: true },
        { id: 'sarmal', name: 'Sarmal Resif', shape: 'spiral', x: 30500, y: 57200, rx: 2600, ry: 2600, angle: 0, main: 'hamsi', second: 'lufer', rich: true }
    ];
    const byId = new Map(reefs.map(reef => [reef.id, reef]));

    // Resifin kendi ekseninde, kenarı 1 olan konum.
    function local(reef, x, y) {
        const cos = Math.cos(reef.angle), sin = Math.sin(reef.angle);
        const dx = x - reef.x, dy = y - reef.y;
        return [(dx * cos + dy * sin) / reef.rx, (dy * cos - dx * sin) / reef.ry];
    }

    const ring = (distance, radius, width) => 1 - Math.abs(distance - radius) / width;
    const shapes = {
        patch: (x, y, r) => 1.05 - r,
        // Güneye açılan, uçlara doğru incelen yay
        crescent: (x, y, r, a) => {
            const open = Math.abs(Math.atan2(Math.sin(a - Math.PI / 2), Math.cos(a - Math.PI / 2)));
            return ring(r, 0.72, 0.06 + 0.24 * Math.min(1, Math.max(0, open - 0.65) / 1.3)) - (open < 0.65 ? 1 : 0);
        },
        twin: (x, y) => Math.max(ring(Math.hypot(x + 0.47, y), 0.36, 0.15), ring(Math.hypot(x - 0.49, y), 0.29, 0.14)),
        star: (x, y, r, a) => ring(r, 0.64 + 0.2 * Math.cos(5 * a), 0.18),
        // Altı ada, aralarında tekne geçitleri
        broken: (x, y, r, a) => ring(r, 0.74, 0.24) - Math.max(0, 0.2 - Math.cos(6 * a)) * 1.6,
        spiral: (x, y, r, a) => {
            let best = -1;
            for (let turn = 0; turn < 3; turn++) {
                const t = (a + Math.PI) / TAU + turn;
                if (t <= 2.25) best = Math.max(best, ring(r, 0.1 + 0.37 * t, 0.12));
            }
            return best;
        }
    };

    // Mercan yoğunluğu: 0 mercansız, 1 en sık.
    function coral(reef, x, y) {
        const [u, v] = local(reef, x, y);
        const r = Math.hypot(u, v);
        if (r > 1.25) return 0;
        const rough = Math.sin(x * 0.0047 + y * 0.0031) * 0.09 + Math.sin(y * 0.0113 - x * 0.0083) * 0.06;
        return Math.max(0, Math.min(1, shapes[reef.shape](u, v, r, Math.atan2(v, u)) + rough));
    }

    function smooth(value) {
        const t = Math.max(0, Math.min(1, value));
        return t * t * (3 - 2 * t);
    }

    // Resif tabanı deniz dibini yükseltir: göl 7, mercan sırtı 4 kulaç. Zaten sığ olan yer değişmez.
    function depth(x, y, seaDepth) {
        for (const reef of reefs) {
            const reach = Math.max(reef.rx, reef.ry) * 1.5;
            if (Math.abs(x - reef.x) > reach || Math.abs(y - reef.y) > reach) continue;
            const r = Math.hypot(...local(reef, x, y));
            if (r >= 1.5) continue;
            const base = seaDepth + (Math.min(seaDepth, 7) - seaDepth) * smooth((1.5 - r) / 0.55);
            return base + (Math.min(base, 4) - base) * smooth(coral(reef, x, y) * 2);
        }
        return seaDepth;
    }

    function at(x, y) {
        return reefs.find(reef => Math.hypot(...local(reef, x, y)) <= 1.1) ?? null;
    }

    // Beş sürü: üçü ana türden, ikisi ikinci türden. Merkezler resifin içinde kalır.
    function schools(reef) {
        return [reef.main, reef.second, reef.main, reef.second, reef.main].map((species, index) => {
            const angle = index * TAU / 5 + 0.4;
            const u = Math.cos(angle) * 0.5 * reef.rx, v = Math.sin(angle) * 0.5 * reef.ry;
            const cos = Math.cos(reef.angle), sin = Math.sin(reef.angle);
            return { species, x: Math.round(reef.x + u * cos - v * sin), y: Math.round(reef.y + u * sin + v * cos) };
        });
    }

    // Uzak atollerde iki çekilişin büyüğü geçerlidir.
    function drawSize(id, species, draw) {
        return byId.get(id)?.rich ? Math.max(draw(species), draw(species)) : draw(species);
    }

    function monthIndex(now) {
        return Math.floor(now / MONTH_MS);
    }

    // Ay numarasından üretilen rastgele seçim: bütün oyuncular ve sunucular aynı sonucu bulur.
    function closedIds(month) {
        let seed = month % 2147483647;
        const next = limit => {
            seed = (seed * 48271 + 1) % 2147483647;
            return Math.floor(seed / 2147483647 * limit);
        };
        next(1); next(1); next(1);
        const pool = reefs.filter(reef => !reef.alwaysOpen).map(reef => reef.id);
        const count = [0, 1, 1, 2, 2][next(5)];
        return Array.from({ length: count }, () => pool.splice(next(pool.length), 1)[0]);
    }

    function isClosed(id, now) {
        return closedIds(monthIndex(now)).includes(id);
    }

    // Yeni ayda sürü en az yarısına, yasaktan çıkan resifte tamamına toparlanır.
    function recoveredStock(id, initial, amount, month) {
        const target = closedIds(month - 1).includes(id) ? initial : Math.ceil(initial / 2);
        return Math.max(amount, target);
    }

    return { reefs, byId, local, coral, depth, at, schools, drawSize, monthIndex, closedIds, isClosed, recoveredStock };
})();

if (typeof module === 'object') module.exports = reefRules;
