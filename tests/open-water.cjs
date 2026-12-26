'use strict';
const reefRules = require('../shared/reefs.js');
const areas = require('../shared/fishing-reserves.json');

// Sürünün çevresine atılan ağ hiçbir ayda yasak alana değmez; denetimle ilgisiz testler bu sürüleri kullanır.
module.exports = ([, x, y, , spread, roam = 100]) => {
    const reach = roam + spread + 700;
    return reefRules.reefs.every(reef => Math.hypot(x - reef.x, y - reef.y) > Math.max(reef.rx, reef.ry) * 1.1 + reach)
        && areas.every(({ bounds: [left, top, right, bottom] }) => x < left - reach || x > right + reach || y < top - reach || y > bottom + reach);
};
