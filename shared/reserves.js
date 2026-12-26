'use strict';

// Av yasağı olan alanlar ve Sahil Güvenlik denetiminin kuralları. Tarayıcı ve sunucu bu dosyayı kullanır.
// areas: shared/fishing-reserves.json. rows, alanın sığ hücreleridir: [y, sol, sağ].
function createReserveRules({ reefRules, areas }) {
    const CELL = 50;
    // Ay dönerken yolda olan istekler reddedilmesin diye yeni yasak sunucuda bu kadar sonra aranır.
    const CLOSURE_GRACE_MS = 5000;
    const chance = 0.7;
    const fineRate = 0.25; // bakiyeden kesilen pay

    function areaAt(x, y) {
        return areas.find(({ bounds: [left, top, right, bottom], rows }) =>
            x >= left && x < right && y >= top && y < bottom
            && rows.some(([rowY, from, to]) => y >= rowY && y < rowY + CELL && x >= from && x < to)) ?? null;
    }

    // Sürekli koruma alanı ya da bu ay ava kapalı resif.
    function at(x, y, now) {
        const reef = reefRules.at(x, y);
        return reef && reefRules.isClosed(reef.id, now) ? reef : areaAt(x, y);
    }

    // Noktalardan en az birinin içinde kaldığı yasak alanlar.
    function touching(points, now) {
        return [...new Set(points.map(([x, y]) => at(x, y, now)).filter(Boolean))];
    }

    // Avın kabulü için denetlenmiş olması gereken alanların kimlikleri.
    function required(points, now) {
        const before = touching(points, now - CLOSURE_GRACE_MS);
        return touching(points, now).filter(reserve => before.includes(reserve)).map(reserve => reserve.id);
    }

    const has = id => areas.some(area => area.id === id) || reefRules.reefs.some(reef => reef.id === id && !reef.alwaysOpen);
    const fine = balance => Math.round(Math.max(0, balance) * fineRate);

    return { CELL, chance, fineRate, touching, required, has, fine };
}

if (typeof module === 'object') module.exports = createReserveRules;
