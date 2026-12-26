'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const reefs = require('../shared/reefs.js');
const rules = require('../shared/room-rules.js');
const shoals = require('../shared/room-shoals.json');

const START = 2_970_000;
const months = Array.from({ length: 3000 }, (_, i) => START + i);

test('monthly reef closures are repeatable, varied and never close the harbor reef', () => {
    const counts = {}, closed = {};
    for (const month of months) {
        const ids = reefs.closedIds(month);
        assert.deepEqual(ids, reefs.closedIds(month));
        assert.equal(new Set(ids).size, ids.length);
        counts[ids.length] = (counts[ids.length] ?? 0) + 1;
        for (const id of ids) closed[id] = (closed[id] ?? 0) + 1;
    }
    assert.deepEqual(Object.keys(counts), ['0', '1', '2']);
    assert.equal(closed.liman, undefined);
    // Beklenen pay 1.2 / 6 = %20
    for (const { id, alwaysOpen } of reefs.reefs) {
        if (!alwaysOpen) assert.ok(closed[id] > 450 && closed[id] < 750, `${id}: ${closed[id]}`);
    }
});

test('a closure starts and ends exactly with the game month', () => {
    const month = months.find(m => reefs.closedIds(m).length && !reefs.closedIds(m + 1).includes(reefs.closedIds(m)[0]));
    const [id] = reefs.closedIds(month);
    assert.equal(reefs.isClosed(id, month * 600_000), true);
    assert.equal(reefs.isClosed(id, (month + 1) * 600_000 - 1), true);
    assert.equal(reefs.isClosed(id, (month + 1) * 600_000), false);
});

test('each reef has its own shape and fish, and rooms carry the same five schools', () => {
    assert.equal(new Set(reefs.reefs.filter(reef => reef.rich).map(reef => reef.shape)).size, 5);
    assert.equal(new Set(reefs.reefs.map(reef => `${reef.main}/${reef.second}`)).size, reefs.reefs.length);
    for (const reef of reefs.reefs) {
        const expected = reefs.schools(reef).map(({ species, x, y }) => `${species} ${x} ${y}`).sort();
        const actual = shoals.filter(row => row[7] === reef.id).map(([species, x, y]) => `${species} ${x} ${y}`).sort();
        assert.deepEqual(actual, expected, reef.id);
        for (const { x, y } of reefs.schools(reef)) assert.equal(reefs.at(x, y), reef);
    }
});

test('reef schools recover at the new month: half normally, fully after a closure', () => {
    const month = months.find(m => reefs.closedIds(m - 1).includes('hilal') && !reefs.closedIds(m - 1).includes('ikiz'));
    const rows = [['torik', 0, 0, 41, 40, 30, false, 'hilal'], ['palamut', 0, 0, 41, 40, 30, false, 'ikiz'],
        ['palamut', 0, 0, 41, 40, 30, false, 'ikiz'], ['palamut', 0, 0, 41, 40, 30]];
    const stocks = [0, 0, 35, 0].map(amount => ({ amount, fish: rules.distributeStock(amount), motion: {} }));
    assert.equal(rules.recoverReefShoals(rows, stocks, month - 1, reefs), 0, 'first sight only records the month');
    assert.equal(rules.recoverReefShoals(rows, stocks, month, reefs), 2);
    assert.deepEqual(stocks.map(stock => stock.amount), [41, 21, 35, 0]);
    assert.equal(stocks[0].fish.reduce((sum, n) => sum + n), 41);
    assert.equal(rules.recoverReefShoals(rows, stocks, month, reefs), 0);
});
