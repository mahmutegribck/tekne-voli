'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { config, playerRules } = require('./game-rules.cjs');

const { ORDER_PORTS, orderOffers, orderSlot, orderSlotEnd } = playerRules;
const DAY = 600_000, midnight = 1800000000000;
const at = hour => midnight + hour / 24 * DAY;
const state = playerRules.initialState(midnight);
state.netUpgrades.palamut = state.netUpgrades.sardalya;

test('order offers start at 08:00 and 20:00 and stay the same during their slot', () => {
    assert.equal(orderSlot(at(8)), orderSlot(at(19.9)));
    assert.equal(orderSlot(at(20)), orderSlot(at(8)) + 1);
    assert.equal(orderSlotEnd(orderSlot(at(9))), at(20));
    assert.deepEqual(orderOffers(state, at(8)), orderOffers(state, at(19)));
    assert.notDeepEqual(orderOffers(state, at(8)), orderOffers(state, at(20)));
});

test('every offer fits the boat, goes to a different port, leaves time to deliver and is taken once', () => {
    for (let i = 0; i < 400; i++) {
        const now = at(8) + i * DAY / 2;
        const offers = orderOffers(state, now);
        assert.equal(offers.length, 3);
        assert.equal(new Set(offers.map(offer => offer.port)).size, 3);
        assert.equal(offers[0].deadline, orderSlotEnd(orderSlot(now)));
        for (const { species, quantity, port, deadline } of offers) {
            assert.ok(ORDER_PORTS.includes(port) && Number.isSafeInteger(quantity) && quantity > 0);
            assert.ok(quantity * config.species[species].load <= playerRules.cargoCapacity(state));
            assert.ok(deadline - now >= DAY / 2);
        }
    }
    const player = structuredClone(state), now = at(9), [offer] = orderOffers(player, now);
    playerRules.runCommand(player, 'acceptOrder', { id: offer.id }, now);
    assert.deepEqual(player.orders, [offer]);
    assert.throws(() => playerRules.runCommand(player, 'acceptOrder', { id: offer.id }, now), { status: 409 });
    playerRules.advance(player, offer.deadline);
    assert.deepEqual([player.orders, player.logbook.missedOrders], [[], 1]);
});

test('the logbook counts hauls by conditions and awards each achievement once', () => {
    const player = playerRules.initialState(midnight), book = player.logbook;
    const night = Array.from({ length: 200 }, (_, i) => midnight + i * DAY)
        .find(now => !['Sisli', 'Fırtınalı'].includes(playerRules.weatherName(now)) && playerRules.moonPhase(now) === 2);
    const day = night + DAY / 2;
    const rewards = ids => playerRules.ACHIEVEMENTS.filter(({ id }) => ids.includes(id)).reduce((sum, { reward }) => sum + reward, 0);
    // Günlük görev ödülleri captain testinde sınanır.
    Object.assign(player.captain, { day: playerRules.captain.dayIndex(day), tasks: [] });
    const first = playerRules.storeHaul(player, { palamut: 100, lufer: 0 }, day, day, true);
    assert.deepEqual([first, book.nightHauls], [['ilkav'], 0]);
    assert.deepEqual(playerRules.storeHaul(player, { palamut: 60 }, night, night, false), ['gece']);
    assert.deepEqual([book.hauls, book.nightHauls, book.darkHauls, book.biggestLoad, book.best], [2, 1, 1, 100, { palamut: 100 }]);
    const { captain } = playerRules, reached = captain.levelOf(player.captain.xp);
    const levelRewards = Array.from({ length: reached - 1 }, (_, i) => (i + 2) * config.captain.levelReward).reduce((sum, reward) => sum + reward, 0);
    assert.equal(player.score, config.startingBalance + rewards(['ilkav', 'gece']) + levelRewards);
    assert.deepEqual(playerRules.claimAchievements(player), []);
    const nights = Array.from({ length: 200 }, (_, i) => midnight + i * DAY);
    const newMoon = nights.find(now => playerRules.moonPhase(now) === 0), clearFull = nights.find(now => playerRules.moonLight(now) > 0.9);
    const cloudyFull = nights.find(now => playerRules.moonPhase(now) === 4 && playerRules.isCloudy(now) && playerRules.isCloudy(now - 1));
    const earns = (now, lamp, id) => playerRules.storeHaul(playerRules.initialState(now), { palamut: 1 }, now, now, lamp).includes(id);
    assert.deepEqual([earns(newMoon, false, 'zifiri'), earns(newMoon, true, 'zifiri'), earns(night, false, 'zifiri')], [true, false, false]);
    assert.deepEqual([earns(clearFull, true, 'mehtap'), earns(cloudyFull, true, 'mehtap'), earns(clearFull + DAY / 2, true, 'mehtap')], [true, false, false]);
});
