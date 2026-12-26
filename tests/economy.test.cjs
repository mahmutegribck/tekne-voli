'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const schoolSizes = require('../shared/fish-school-sizes.js');

const { config, playerRules } = require('./game-rules.cjs');

const STARTER_LIMIT = 1000; // başlangıç teknesi ve ağının tek av sınırı
const load = species => config.species[species].load;

// Tek sürülük avın ortalama geliri; sabit tohumlu olduğu için sonuç değişmez.
function averageHaul(species, price) {
    let seed = 42, total = 0;
    const random = () => (seed = seed * 48271 % 2147483647) / 2147483647;
    const samples = 20_000;
    for (let i = 0; i < samples; i++) {
        total += Math.min(schoolSizes.draw(species, random) * 0.88, STARTER_LIMIT / load(species)) * price;
    }
    return total / samples;
}

test('a more expensive net targets more valuable fish', () => {
    const { nets, species } = config;
    const income = Object.fromEntries(Object.entries(species).map(([key, { price }]) => [key, averageHaul(key, price)]));
    assert.ok(nets.palamut.price > nets.sardalya.price && nets.fanyali.price > nets.palamut.price);
    assert.ok(income.palamut > income.sardalya * 1.5, 'palamut net is an upgrade');
    assert.ok(income.lufer > income.sardalya * 1.5, 'lufer net is an upgrade');
    assert.ok(income.torik > income.palamut, 'fanyali net is an upgrade');
    assert.ok(income.hamsi > income.sardalya, 'sikma net adds a better crate fish');
});

test('no order for the first nets can buy a boat, even at the best price of the year', () => {
    const { MAX_UNITS, OFFER_KINDS } = playerRules;
    // En yüksek liman oranı 1,28 · karlı hava 1,25 · sabah hali 1,2. Fırtına yalnızca öğleden sonraya denk gelir.
    const bestRate = 1.28 * 1.25 * 1.2;
    const bonus = Math.max(...OFFER_KINDS.map(kind => kind.bonus));
    for (const species of ['sardalya', 'palamut', 'lufer']) {
        const payout = MAX_UNITS[species] * config.species[species].price * bestRate * (1 + bonus);
        assert.ok(payout < config.boats[9].price, `${species}: ${payout}`);
    }
});
