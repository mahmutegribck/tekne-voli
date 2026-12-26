'use strict';

// Her türde sürülerin %85'i yaygın, %15'i yaygın aralığın dışındadır.
const fishSchoolSizes = (() => {
    const rules = {
        sardalya: { min: 10, max: 200, commonMin: 30, commonMax: 80 },
        hamsi: { min: 5, max: 150, commonMin: 10, commonMax: 80 },
        lufer: { min: 20, max: 1000, commonMin: 50, commonMax: 200 },
        palamut: { min: 10, max: 5000, commonMin: 50, commonMax: 500 },
        torik: { min: 5, max: 250, commonMin: 10, commonMax: 50 }
    };
    const minimumVisibleStock = { sardalya: 5, hamsi: 5, lufer: 20, palamut: 10, torik: 5 };
    function isVisible(species, amount) {
        return amount >= minimumVisibleStock[species];
    }
    function draw(species, random = Math.random) {
        const rule = rules[species];
        if (!rule) throw new Error('Bilinmeyen balık türü');
        if (random() < 0.85) return rule.commonMin + Math.floor(random() * (rule.commonMax - rule.commonMin + 1));
        const below = rule.commonMin - rule.min;
        const above = rule.max - rule.commonMax;
        const index = Math.floor(random() * (below + above));
        return index < below ? rule.min + index : rule.commonMax + 1 + index - below;
    }
    return { rules, draw, isVisible };
})();

if (typeof module === 'object') module.exports = fishSchoolSizes;
