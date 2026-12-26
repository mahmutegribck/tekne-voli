'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { addPlayer, atPort, config, createEngine, placeBoat, playerRules } = require('./game-rules.cjs');
const isOpenWater = require('./open-water.cjs');
const groups = require('../shared/rocks.json');
const { loadGameMap } = require('../scripts/shore-distance.cjs');

const START = 1_800_000_000_000;
const periodOf = name => {
    let now = Math.floor(START / playerRules.PERIOD_MS) * playerRules.PERIOD_MS;
    while (playerRules.weatherName(now) !== name) now += playerRules.PERIOD_MS;
    return now + playerRules.PERIOD_MS / 2;
};
const sailor = (position, fields = {}) => Object.assign(playerRules.initialState(START), { boatX: position[0], boatY: position[1] }, fields);
const OPEN_SEA = [48000, 38000];

test('a storm wears only a boat that is out at sea while the game is running', () => {
    const storm = periodOf('Fırtınalı');
    const minute = (position, now, clock = 60_000) => {
        const state = sailor(position), track = { clock: 0, clockAt: now - 15_000 };
        playerRules.wearBoat(state, track, { clock }, now);
        return playerRules.wearOf(state);
    };
    // Saat gerçekte geçenden hızlı ilerlemiş görünse de yalnızca geçen 15 saniye sayılır.
    assert.equal(minute(OPEN_SEA, storm), config.wear.stormPerMinute / 4);
    assert.equal(minute(OPEN_SEA, storm, 0), 0, 'duraklatılmış oyun');
    assert.equal(minute(atPort('harbor'), storm), 0);
    assert.equal(minute(OPEN_SEA, periodOf('Güneşli')), 0);
});

test('a repeated or lost request neither doubles nor drops the damage of a collision', () => {
    const state = sailor(OPEN_SEA), track = {};
    for (const impact of [undefined, 20, 20, 5, NaN, 32]) playerRules.wearBoat(state, track, { impact }, START);
    assert.equal(playerRules.wearOf(state), 32);
    playerRules.wearBoat(state, track, { impact: 1e9 }, START);
    assert.equal(playerRules.wearOf(state), 32 + config.wear.maxHit);
});

test('only the yard repairs a worn boat, as far as the money goes, and gives its speed back', () => {
    const repair = state => playerRules.runCommand(state, 'repairBoat', { length: 8 }, START);
    assert.throws(() => repair(sailor(OPEN_SEA, { boatWear: { 8: 80 } })), { status: 409 });
    assert.throws(() => repair(sailor(atPort('yard'))), /sağlam/);
    const state = sailor(atPort('yard'), { boatWear: { 8: 80 }, score: 1200 }), healthy = playerRules.maxSpeed(sailor(OPEN_SEA));
    assert.ok(playerRules.maxSpeed(state) < healthy * 0.8);
    assert.equal(repair(state).full, false);
    assert.deepEqual([state.score, state.boatWear[8]], [0, 80 - 1200 / config.wear.repairBase]);
    state.score = 100_000;
    assert.equal(repair(state).full, true);
    assert.deepEqual(state.boatWear, {});
    assert.equal(playerRules.maxSpeed(state), healthy);
});

test('rocks stop a hull, and routes keep clear of them', async () => {
    const { shoreDistance } = await loadGameMap();
    const { hullContact, rockOnRoute } = await import('../client/src/game/rocks.js');
    for (const { name, rocks } of groups) {
        for (const [x, y, radius] of rocks) {
            // Büyük tekne taşla kıyı ya da liman arasında sıkışmamalı.
            assert.ok(shoreDistance(x, y) > radius + 250, name);
            assert.ok(config.ports.every(port => Math.hypot(port.x - x, port.y - y) > 1000), name);
        }
    }
    const [x, y, radius] = groups[0].rocks[2];
    const contact = hullContact(x - radius - 30, y, 0, 8);
    assert.ok(contact.depth > 0 && contact.nx < -0.9, 'pruva taşa değer ve geri itilir');
    assert.equal(hullContact(x - 1200, y, 0, 18), null);
    for (const length of [8, 18]) {
        assert.equal(rockOnRoute({ x: x - 900, y }, { x: x + 900, y }, length), true);
        assert.equal(rockOnRoute({ x: x - 900, y: y - 900 }, { x: x + 900, y: y - 900 }, length), false);
    }
});

test('two boats close one ring with their nets, share its fish and both land their part', () => {
    const engine = createEngine(), start = periodOf('Güneşli'), room = engine.createRoom('ABC234', start);
    const [a, b] = ['a', 'b'].map(id => addPlayer(engine, room, id, start));
    // Sürülerin yeri ve büyüklüğü rastgeledir; açıktaki en büyük palamut sürüsü seçilir.
    const id = [...room.shoals.keys()].filter(index => room.shoals[index][0] === 'palamut' && isOpenWater(room.shoals[index]))
        .sort((p, q) => room.shoals[q][3] - room.shoals[p][3])[0];
    for (const { state } of [a, b]) {
        Object.assign(state, { boatLengthMeters: 12, highestOwnedBoatLength: 12, activeNet: 'palamut', pingerLevel: 3, netUpgrades: { palamut: { boy: 6, depth: 18, quality: 1 } } });
    }
    let now = start;
    placeBoat(a, room.shoals[id].slice(1, 3));
    placeBoat(b, room.shoals[id].slice(1, 3));
    engine.syncBoat(room, a, { position: [a.state.boatX, a.state.boatY], angle: 0, clock: 0, net: [] }, now);
    const [x, y] = engine.snapshot(room, a, now).motion[id].fish[0];
    // Aynı yerden başlayıp sürünün iki yanından dolaşan yarım halkalar.
    const half = side => Array.from({ length: 16 }, (_, i) => [x + 260 * Math.cos(i / 15 * (Math.PI - 0.1)), y + side * 260 * Math.sin(0.1 + i / 15 * (Math.PI - 0.2))]);
    const nets = [half(1), half(-1)], send = (player, net, clock) => ({ ...placeBoat(player, net.at(-1)), clock, net, deploying: true });
    for (const [i, player] of [a, b].entries()) engine.runCommand(room, player, { ...placeBoat(player, nets[i][0]), clock: 0, sequence: 1, type: 'cast', args: { haul: now + i } }, now);
    const hauls = [now, now + 1];
    now += 9000;
    a.seenAt = b.seenAt = now;
    for (const [i, player] of [a, b].entries()) engine.syncBoat(room, player, send(player, nets[i], 9000), now);
    const capture = partner => engine.captureNet(room, a, { ...send(a, nets[0], 9000), haul: hauls[0], points: nets[0], closedAt: now, partner }, now);
    assert.throws(() => capture('yok'), { status: 409 });
    const own = capture('b'), theirs = engine.syncBoat(room, b, send(b, nets[1], 9000), now).joint;
    assert.deepEqual([own.partner, theirs.partner, theirs.haul], ['b', 'a', hauls[1]]);
    const counts = [own, theirs].map(({ enclosed }) => enclosed[id].length);
    assert.ok(counts[0] + counts[1] > 0 && Math.abs(counts[0] - counts[1]) <= 1, String(counts));
    assert.ok(own.enclosed[id].every(index => !theirs.enclosed[id].includes(index)));
    // Ortağın aynı anda gönderdiği kapatma isteği ikinci bir halka açmaz.
    assert.deepEqual(engine.captureNet(room, b, { ...send(b, nets[1], 9000), haul: hauls[1], points: nets[1], closedAt: now + 5 }, now).enclosed, theirs.enclosed);
    const before = room.stocks[id].amount;
    now += 60_000;
    a.seenAt = b.seenAt = now;
    const landed = [a, b].map((player, i) => engine.landCatch(room, player, { ...send(player, nets[i], 69_000), sequence: 1, closedAt: own.closedAt, portion: 1 }, now));
    const total = landed.reduce((sum, { accepted }) => sum + (accepted.palamut ?? 0), 0);
    assert.ok(landed.every(({ accepted }) => accepted.palamut > 0));
    assert.ok(before - room.stocks[id].amount <= total);
    assert.deepEqual([a, b].map(({ state }) => [state.logbook.jointHauls, state.logbook.achievements.includes('ortak')]), [[1, true], [1, true]]);
});

test('every distress call is in open water, away from rocks', async () => {
    const { shoreDistance } = await loadGameMap();
    assert.ok(config.distress.spots.length >= 20);
    for (const [x, y] of config.distress.spots) {
        assert.ok(shoreDistance(x, y) > 500);
        assert.ok(groups.every(group => group.rocks.every(([rx, ry, radius]) => Math.hypot(rx - x, ry - y) > radius + 300)));
    }
});
