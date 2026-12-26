'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { addPlayer, atPort, config, createEngine, placeBoat, playerRules } = require('./game-rules.cjs');
const { loadDepthGrid } = require('../server/depth-grid.cjs');

const { captain } = playerRules, { regions, ports } = config;
const START = 1_800_000_000_000, depthAt = loadDepthGrid(), CELL = 100;
const regionOf = key => captain.regionAt(...atPort(key));

// Limanım'dan verilen seviyede denizden varılan hücreler.
function reachable(level) {
    const [startX, startY] = atPort('harbor').map(value => Math.floor(value / CELL));
    const id = (x, y) => y * 1000 + x, seen = new Set([id(startX, startY)]), queue = [[startX, startY]];
    while (queue.length) {
        const [x, y] = queue.pop();
        for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
            const cx = (nx + 0.5) * CELL, cy = (ny + 0.5) * CELL;
            if (seen.has(id(nx, ny)) || !depthAt(cx, cy) || !captain.isOpenAt(level, cx, cy)) continue;
            seen.add(id(nx, ny));
            queue.push([nx, ny]);
        }
    }
    return ([x, y]) => [-2, -1, 0, 1, 2].some(dx => [-2, -1, 0, 1, 2].some(dy => seen.has(id(Math.floor(x / CELL) + dx, Math.floor(y / CELL) + dy))));
}

test('at every level all open ports can be reached by sea, and enough of them give orders', () => {
    for (const { level } of regions) {
        const canReach = reachable(level), open = ports.filter(({ x, y }) => captain.isOpenAt(level, x, y));
        for (const { key, x, y } of open) assert.ok(canReach([x, y]), `${level}. seviye: ${key}`);
        assert.ok(open.filter(({ type }) => type !== 'harbor').length >= 3);
        assert.ok(config.distress.spots.some(spot => captain.isOpenAt(level, ...spot) && canReach(spot)), `${level}. seviye: imdat`);
    }
});

test('a boat cannot enter a closed region by sailing, fast travel or casting, but may leave one', () => {
    const engine = createEngine(), room = engine.createRoom('ABC234', START), player = addPlayer(engine, room, 'a', START, 1);
    const { state } = player, border = regions.find(({ id }) => id === 'hilal').rects[0][3];
    let now = START, sequence = 0;
    const sync = position => engine.syncBoat(room, player, { position, angle: 0, net: [] }, now += 1000);
    const command = (type, args) => engine.runCommand(room, player, { position: [state.boatX, state.boatY], angle: 0, sequence: ++sequence, type, args }, now);
    placeBoat(player, [52000, border + 50]);
    sync([52000, border + 50]);
    assert.equal(sync([52000, border - 50]).corrected, true);
    assert.equal(state.boatY, border + 50);
    const northeast = atPort('northeast');
    assert.throws(() => command('fastTravel', { port: 'northeast', route: [northeast] }), /14\. seviyede açılır/);
    assert.throws(() => command('fastTravel', { port: 'east', route: [[52000, border - 2000], atPort('east')] }), /kapalı bir bölgeden/);
    // Bölge, tekne içindeyken kapanırsa: orada ilerler, avlanamaz, çıkınca geri giremez.
    placeBoat(player, [52000, border - 100]);
    assert.equal(sync([52000, border - 50]).corrected, undefined);
    assert.throws(() => command('cast', { haul: now }), /kapalı/);
    assert.equal(sync([52000, border + 50]).corrected, undefined);
    assert.equal(sync([52000, border - 50]).corrected, true);
});

test('a distress call stays where it is when a region opens during the storm', () => {
    const { PERIOD_MS } = playerRules;
    for (let start = Math.ceil(START / PERIOD_MS) * PERIOD_MS, storms = 0; storms < 6; start += PERIOD_MS) {
        if (playerRules.weatherName(start) !== 'Fırtınalı') continue;
        storms++;
        const engine = createEngine(), room = engine.createRoom('ABC234', start), now = start + 60_000;
        const novice = addPlayer(engine, room, 'a', start, 1), call = playerRules.distressCall(novice.state, now);
        const veteran = addPlayer(engine, room, 'b', now, 14);
        assert.equal(novice.state.openLevel, 14);
        assert.deepEqual(playerRules.distressCall(novice.state, now), call);
        assert.deepEqual(playerRules.distressCall(veteran.state, now), call);
    }
});

test('the highest level in the room opens regions for everyone until the room is empty', () => {
    const engine = createEngine(), room = engine.createRoom('ABC234', START);
    const novice = addPlayer(engine, room, 'a', START, 1);
    assert.equal(novice.state.openLevel, 1);
    addPlayer(engine, room, 'b', START, 14);
    assert.equal(novice.state.openLevel, 14);
    // Sipariş yine kendi seviyesindeki limanlardan gelir; yalnız kalınca teslim edilemez kalmaz.
    for (let i = 0; i < 200; i++) {
        for (const { port } of playerRules.orderOffers(novice.state, START + i * 300_000)) assert.equal(regionOf(port).level, 1, port);
    }
    engine.removePlayer(room, 'b', START);
    engine.snapshot(room, novice, START);
    assert.deepEqual([room.openLevel, novice.state.openLevel], [14, 14]);
    engine.removePlayer(room, 'a', START);
    assert.equal(room.openLevel, 1);
    // Kapalı bölgede kaydedilen tekne limandan başlar.
    Object.assign(novice.state, { boatX: atPort('northeast')[0], boatY: atPort('northeast')[1] });
    const next = engine.addPlayer(engine.createRoom('ABC235', START), 'a', { id: 'a', name: 'a' }, START, novice.state);
    assert.deepEqual([next.state.boatX, next.state.boatY], atPort('harbor'));
});

test('the open sea keeps enough schools of each species and refills when it is fished out', () => {
    for (const level of [1, 3, 10]) {
        const engine = createEngine(), room = engine.createRoom('ABC234', START), player = addPlayer(engine, room, 'a', START, level);
        const openIds = species => [...room.shoals.keys()].filter(id => room.shoals[id][0] === species && captain.isOpenAt(level, room.shoals[id][1], room.shoals[id][2]));
        engine.snapshot(room, player, START);
        for (const species of playerRules.SPECIES_KEYS) {
            const ids = openIds(species);
            assert.ok(ids.length >= 3, `${level}. seviye ${species}: ${ids.length}`);
            for (const id of ids) { room.stocks[id].amount = 0; room.stocks[id].fish.fill(0); }
        }
        engine.snapshot(room, player, START + 1000);
        for (const species of playerRules.SPECIES_KEYS) {
            const alive = openIds(species).filter(id => room.stocks[id].amount > 0);
            assert.ok(alive.length >= 3, `${level}. seviye ${species} yenilenmedi`);
        }
    }
});
