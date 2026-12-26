'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fishingService = require('../shared/fishing-service.js');
const roomRules = require('../shared/room-rules.js');
const shoals = require('../shared/room-shoals.json');
const { dolphinRules } = require('./game-rules.cjs');

test('total damage and appetite grow with the pack, but less than proportionally', () => {
    for (const bite of [count => dolphinRules.biteDamage(count, 1), dolphinRules.biteAppetite]) {
        for (let count = 1; count < 12; count++) {
            const total = count * bite(count), next = (count + 1) * bite(count + 1);
            assert.ok(next > total && next / total < (count + 1) / count, String(count));
        }
    }
});

test('an undamaged net keeps the normal gap and a torn one only loses more', () => {
    const gapWithDamage = (gap, damage) => fishingService.gapWithDamage(gap, damage);
    assert.equal(gapWithDamage(12, 0), 12);
    assert.equal(gapWithDamage(0, 100), 60);
    assert.equal(gapWithDamage(100, 50), 100);
    assert.ok(gapWithDamage(12, 40) > gapWithDamage(12, 20));
});

test('every client derives the same packs from the room code and keeps them in the clear roam area', () => {
    const packs = roomRules.roomPacks('ABC234', shoals, 100);
    assert.deepEqual(packs, roomRules.roomPacks('ABC234', shoals, 100));
    assert.notDeepEqual(packs, roomRules.roomPacks('ABC235', shoals, 100));
    assert.equal(new Set(packs.map(pack => pack.shoalId)).size, packs.length);
    const zone = roomRules.predatorFreeZone;
    for (const { type, shoalId, count } of packs) {
        const { minGroup, maxGroup, roamSpeed, spacing } = roomRules.predatorPacks[type];
        assert.ok(count >= minGroup && count <= maxGroup);
        const shoal = shoals[shoalId], packRadius = spacing * Math.sqrt(maxGroup - 1);
        assert.ok(Math.hypot(shoal[1] - zone.x, shoal[2] - zone.y) > zone.radius);
        for (let seconds = 1.8e9; seconds < 1.8e9 + 2000; seconds += 5) {
            const at = roomRules.roomPackPosition(shoal, shoalId, seconds, roamSpeed);
            assert.ok(Math.hypot(at.x - shoal[1], at.y - shoal[2]) + packRadius <= shoal[4] + shoal[5] + 165);
            const next = roomRules.roomPackPosition(shoal, shoalId, seconds + 0.01, roamSpeed);
            const dx = next.x - at.x, dy = next.y - at.y;
            assert.ok(Math.hypot(dx, dy) / 0.01 <= roamSpeed * 1.3);
            if (Math.hypot(dx, dy) > 0.05) assert.ok(Math.cos(Math.atan2(dy, dx) - at.angle) > 0.99);
        }
    }
});

test('packs keep their type and size but visit other shoals each month', () => {
    const months = Array.from({ length: 12 }, (_, i) => roomRules.roomPacks('ABC234', shoals, 2_970_000 + i));
    for (const packs of months) {
        assert.deepEqual(packs.map(({ type, count }) => [type, count]), months[0].map(({ type, count }) => [type, count]));
    }
    for (let id = 0; id < months[0].length; id++) {
        assert.ok(new Set(months.map(packs => packs[id].shoalId)).size >= 8, `pack ${id}`);
    }
});

// Avcının sürünün üstünden geçtiği anı bulur.
const NOW = 1_800_000_000_000;
const encounters = ['palamut', 'sardalya', 'lufer', 'torik', 'hamsi'].flatMap(species => {
    const id = shoals.findIndex(shoal => shoal[0] === species && shoal[5] >= 300);
    const type = 'yunus';
    const packs = [{ type, shoalId: id, count: roomRules.predatorPacks[type].maxGroup }];
    for (let time = NOW; time < NOW + 3_600_000; time += 1000) {
        const school = roomRules.schoolPosition(shoals[id], id, time);
        const pack = roomRules.roomPackPosition(shoals[id], id, time / 1000, roomRules.predatorPacks[type].roamSpeed);
        if (Math.hypot(pack.x - school.x, pack.y - school.y) < 90) {
            return [{ shoal: shoals[id], id, stock: { amount: shoals[id][3], fish: roomRules.distributeStock(shoals[id][3]) },
                times: Array.from({ length: 60 }, (_, i) => time + i * 50), boats: [], shoals, packs }];
        }
    }
    return [];
});

test('room fish swim away from a roaming pack', () => {
    assert.ok(encounters.length >= 3);
    for (const { shoal, id, stock, times, packs } of encounters) {
        const nearest = usedPacks => {
            const copy = structuredClone(stock);
            for (const time of times) roomRules.advanceMotion(shoal, id, copy, time, [], shoals, usedPacks);
            const threats = roomRules.packThreats(shoal, roomRules.schoolPosition(shoal, id, times.at(-1)), shoals, packs, times.at(-1));
            assert.ok(threats.length > 0);
            const fish = copy.motion.fish.filter((_, index) => stock.fish[index] > 0);
            return fish.reduce((sum, [x, y]) =>
                sum + Math.min(...threats.map(({ position }) => Math.hypot(position[0] - x, position[1] - y))), 0) / fish.length;
        };
        assert.ok(nearest(packs) > nearest([]) + 10, shoal[0]);
    }
});

const damageCases = [
    [[1, 2, 2, 0, 9, 10, -1, 1.5, '3'], [[1, 5, 6, 0], [2, 5, 6.5, 1]], 10], [null, 'x', 5], [{ a: 1 }, { b: [1, 2, 3, 0] }, 5],
    [[1], [[1, 5, 6], [1.5, 5, 6, 0], [1, 70000, 6, 0], [1, 5, -1, 0], [1, 5, 6, 2], [3, null, 6, 0], [4, 5, 6, 1]], 0]
];

test('shared net damage drops malformed tears and bites', () => {
    assert.deepEqual(roomRules.netDamage(...damageCases[0]), { tears: [1, 2, 9], bites: [[1, 5, 6, 0], [2, 5, 6.5, 1]] });
    for (const damage of damageCases.slice(1)) assert.deepEqual(roomRules.netDamage(...damage), { tears: [], bites: [] });
});

const row = [100, 200, 1.5];
const claimCases = [
    [[[1, [row, row]], [2, [row]]], []], [[[1, [row]], [2, [row]]], [1]], [[[1, [row]], [1, [row]]], []],
    [[[64, [row]], [-1, [row]], ['1', [row]], [1.5, [row]], [3, []], [4, Array(8).fill(row)], [5, [[1, 2]]],
        [6, [[70000, 1, 1]]], [7, [[1, null, 1]]], [8, [row]]], []],
    [[[6, [[70000, 1, 1]]], [7, [[1, '2', 1]]], [8, [row], 1], [9, [row]]], []],
    [null, []], ['x', []], [{ a: [1, [row]] }, []], [Array.from({ length: 12 }, (_, id) => [id, [row]]), []]
];
const shareCases = [
    [[0, 1, 2], 5, [[0, 2], [2, 9]]], [[1], 100, null], [[0, 1], 3, [[5, 3]]], [[0, 1, 2], 4, [[0, -1], [1, 4], 'x']], [[], 5, null]
];
const freshStock = () => ({ amount: 9, fish: [3, 3, 3] });

test('a predator pack attacks one net at a time and malformed claims are ignored', () => {
    const ids = claimCases.map(([value, taken]) => roomRules.claimPredators(value, taken).map(([id]) => id));
    assert.deepEqual(ids, [[1, 2], [2], [1], [], [9], [], [], [], [0, 1, 2, 3, 4, 5, 6, 7]]);
});

test('eaten and landed shares never take more than each fish group holds', () => {
    for (const [indices, amount, shares] of shareCases) {
        const stock = freshStock();
        const taken = roomRules.takeShares(stock, indices, amount, shares);
        assert.ok(taken <= amount && stock.fish.every(units => units >= 0));
        assert.equal(stock.amount, 9 - taken);
        assert.equal(stock.fish.reduce((sum, units) => sum + units), stock.amount);
    }
});
