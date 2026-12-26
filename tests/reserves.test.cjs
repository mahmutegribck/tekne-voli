'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const reefRules = require('../shared/reefs.js');
const areas = require('../shared/fishing-reserves.json');
const { addPlayer, createEngine, placeBoat, square } = require('./game-rules.cjs');
const { loadGameMap } = require('../scripts/shore-distance.cjs');
const { reserveRows } = require('../scripts/generate-fishing-reserves.cjs');

const MONTH = 600_000;
const START = 2_970_000;
const isClosed = (month, id) => reefRules.closedIds(month).includes(id);
// Hilal bu ayda açık, sonraki ayda kapalıdır.
const openMonth = Array.from({ length: 3000 }, (_, i) => START + i).find(m => !isClosed(m, 'hilal') && isClosed(m + 1, 'hilal'));
const closing = (openMonth + 1) * MONTH;
const hilal = reefRules.byId.get('hilal');
const [rowY, left] = areas[0].rows[20];

function setup(rolls = []) {
    const engine = createEngine({ random: () => { assert.ok(rolls.length, 'beklenmeyen denetim'); return rolls.shift(); } });
    const room = engine.createRoom('ABC234', closing - 130_000);
    const player = addPlayer(engine, room, 'a', closing - 130_000);
    let sequence = 0;
    // Ağı atıp 15 saniye sonra, verilen anda kapatır.
    const capture = (points, now, haul = now - 15_000) => {
        const boat = { ...placeBoat(player, points.at(-1)), clock: now - 15_000 - START * MONTH };
        player.seenAt = now;
        engine.syncBoat(room, player, { ...boat, net: [] }, now - 15_000);
        engine.runCommand(room, player, { ...boat, sequence: ++sequence, type: 'cast', args: { haul } }, now - 15_000);
        return engine.captureNet(room, player, { ...boat, clock: boat.clock + 15_000, haul, points, closedAt: now }, now);
    };
    const inspect = (reserve, haul = 1, now = closing) => engine.inspectHaul(room, player,
        { position: [player.state.boatX, player.state.boatY], angle: 0, reserve, haul }, now);
    return { engine, room, player, capture, inspect };
}

test('every reserve is rolled separately and fined once from the balance the server knows', () => {
    const { inspect, player } = setup([0.7, 0.69, 0.7]);
    player.state.score = 1001;
    assert.equal(inspect('koyun-bati').caught, false);
    assert.equal(inspect('koyun-bati').caught, false);
    assert.deepEqual([inspect('hilal').caught, inspect('hilal').fine, player.state.score], [true, 250, 751]);
    assert.equal(inspect('hilal', 2).caught, false);
    for (const args of [['liman'], ['yok'], ['hilal', null]]) assert.throws(() => inspect(...args), { status: 400 });
});

test('a net in a reserve is refused until inspected, and one inspection covers one haul', () => {
    const { capture, inspect } = setup([0.9, 0.9, 0.1]);
    const now = closing - 110_000, points = square(left + 20, rowY + 20);
    assert.throws(() => capture(points, now, 1), { status: 403 });
    inspect(areas[0].id, 2, now);
    assert.throws(() => capture(points, now + 20_000, 1), { status: 403 }, 'başka avın denetimi geçmez');
    inspect(areas[0].id, 1, now + 20_000);
    capture(points, now + 40_000, 1);
    assert.throws(() => capture(points, now + 60_000, 3), { status: 403 });
    assert.equal(inspect(areas[0].id, 3, now + 60_000).caught, true);
    assert.throws(() => capture(points, now + 80_000, 3), { status: 403 }, 'yakalanan av kabul edilmez');
});

test('a closure that starts while the net is in the water applies to that haul', () => {
    const id = require('../shared/room-shoals.json').findIndex(row => row[7] === 'hilal');
    const land = (rolls, now) => {
        const { engine, room, player, capture, inspect } = setup(rolls);
        const { state } = player, [species, x, y] = room.shoals[id];
        state.netUpgrades = { sikma: { boy: 6, depth: 18, quality: 1 } };
        state.activeNet = 'sikma';
        state.boatLengthMeters = 12;
        placeBoat(player, [x, y]);
        player.seenAt = closing - 16_000;
        engine.snapshot(room, player, closing - 16_000);
        const [fx, fy] = room.stocks[id].motion.fish[0], haul = closing - 16_000;
        assert.ok(capture(square(fx, fy, 250), closing - 1000, haul).enclosed[id].length);
        if (rolls.length) inspect('hilal', haul);
        rolls.push(0.5); // tekneye alınan en iri balığın tartılması
        const request = { position: [state.boatX, state.boatY], angle: 0, clock: now - START * MONTH, closedAt: closing - 1000, portion: 0.1, sequence: 1 };
        return engine.landCatch(room, player, request, now).accepted[species] > 0;
    };
    assert.equal(land([], closing + 1000), true, 'yolda olan istek reddedilmez');
    assert.equal(land([], closing + 6000), false);
    assert.equal(land([0.9], closing + 6000), true);
    assert.equal(land([0.1], closing + 6000), false);
    const { capture } = setup();
    assert.throws(() => capture(square(hilal.x, hilal.y), closing + 6000), { status: 403 });
});

test('reserve cells match the depth of the current map', async () => {
    const { getDepthAtY } = await loadGameMap();
    for (const area of areas) assert.deepEqual(area.rows, reserveRows(area.bounds, getDepthAtY), area.id);
});
