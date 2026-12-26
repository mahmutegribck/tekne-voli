'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const isOpenWater = require('./open-water.cjs');
const { addPlayer, atPort, config, createEngine, placeBoat, playerRules, square } = require('./game-rules.cjs');
const { loadDepthGrid } = require('../server/depth-grid.cjs');
const roomRules = require('../shared/room-rules.js');
const { loadGameMap } = require('../scripts/shore-distance.cjs');

const START = 1_800_000_000_000;
// En ağır ağın bile toplanmasına yeten süre.
const PULL_MS = 20_000;

function setup(names = ['a'], options = {}) {
    const engine = createEngine(options), room = engine.createRoom('ABC234', START), clock = { now: START };
    const crew = names.map(name => {
        const player = addPlayer(engine, room, name, START);
        let sequence = 0;
        const body = fields => ({ position: [player.state.boatX, player.state.boatY], angle: 0, clock: clock.now - START, ...fields });
        return {
            player, state: player.state,
            sync: (fields = {}) => engine.syncBoat(room, player, body({ net: [], ...fields }), clock.now),
            command: (type, args, fields = {}) => engine.runCommand(room, player, body({ sequence: ++sequence, type, args, ...fields }), clock.now),
            capture: fields => engine.captureNet(room, player, body(fields), clock.now),
            land: fields => engine.landCatch(room, player, body({ sequence: ++sequence, portion: 1, ...fields }), clock.now)
        };
    });
    // Bütün tekneleri aynı sürünün başına, büyük bir palamut ağıyla getirir.
    function gather() {
        const id = room.shoals.findIndex(row => row[0] === 'palamut' && isOpenWater(row) && row[3] > 100);
        for (const { player, state } of crew) {
            Object.assign(state, { netUpgrades: { palamut: { boy: 6, depth: 18, quality: 1 } }, activeNet: 'palamut', boatLengthMeters: 12, highestOwnedBoatLength: 12 });
            placeBoat(player, room.shoals[id].slice(1, 3));
        }
        for (const { sync } of crew) sync();
        const [x, y] = room.stocks[id].motion.fish[0], points = square(x, y, 250);
        for (const { player, sync } of crew) { placeBoat(player, points.at(-1)); sync(); }
        return { id, points };
    }
    const pass = ms => { clock.now += ms; for (const { player } of crew) player.seenAt = clock.now; };
    return { engine, room, crew, clock, gather, pass };
}

test('a boat cannot jump, cross land inside or sail without fuel, and distance costs fuel', () => {
    const { crew: [{ state, sync }], pass } = setup();
    const start = [state.boatX, state.boatY], speed = playerRules.maxSpeed(state);
    sync();
    assert.equal(sync({ position: [start[0] - 5000, start[1]] }).corrected, true);
    assert.deepEqual([state.boatX, state.boatY, state.fuel], [...start, 100]);
    pass(1000);
    assert.equal(sync({ position: [start[0] - speed, start[1]] }).corrected, undefined);
    assert.ok(state.fuel < 100 && state.fuel > 99.5);
    // Trakya'nın içi: iki tarafı da kara.
    const depthAt = loadDepthGrid();
    let inland;
    for (let x = 1000; !inland; x += 500) for (let y = 1000; y < 61000 && !inland; y += 500) {
        if ([-400, 0, 400].every(dx => [-400, 0, 400].every(dy => depthAt(x + dx, y + dy) === 0))) inland = [x, y];
    }
    Object.assign(state, { boatX: inland[0] - 300, boatY: inland[1] });
    pass(5000);
    assert.equal(sync({ position: inland }).corrected, true);
    Object.assign(state, { boatX: start[0], boatY: start[1], fuel: 0 });
    pass(1000);
    assert.equal(sync({ position: [start[0] - 100, start[1]] }).corrected, true);
});

test('only a paid voyage may sail faster than the free speed', () => {
    const { crew: [{ player, state, sync, command }], pass } = setup();
    const harbor = atPort('harbor'), ice = atPort('ice'), { speed, freeSpeed } = config.fastTravel;
    const distance = Math.hypot(ice[0] - harbor[0], ice[1] - harbor[1]);
    // Bir saniyede, buz iskelesine doğru verilen katla gidilen yol.
    const sail = times => {
        const part = playerRules.maxSpeed(state) * times / distance;
        pass(1000);
        return sync({ position: [state.boatX + (ice[0] - harbor[0]) * part, state.boatY + (ice[1] - harbor[1]) * part] }).corrected;
    };
    sync();
    assert.equal(sail(freeSpeed), undefined);
    assert.equal(sail(speed), true);
    placeBoat(player, harbor);
    command('fastTravel', { port: 'ice', route: [ice] });
    assert.equal(sail(speed), undefined);
    // Ödenen yol bitince sınır geri gelir.
    placeBoat(player, harbor);
    assert.equal(sail(speed), undefined);
    placeBoat(player, harbor);
    player.track.budgetMs = 0; // birikmiş süre payı sonucu etkilemesin
    assert.equal(sail(speed), true);
    // Yarıda bırakılan yolculuğun kalan yolu da kullanılamaz.
    placeBoat(player, harbor);
    command('fastTravel', { port: 'ice', route: [ice] });
    command('endFastTravel');
    player.track.budgetMs = 0;
    assert.equal(sail(speed), true);
    // Beklemek, uzağa tek seferde atlayacak kadar süre biriktirmez.
    placeBoat(player, harbor);
    for (let i = 0; i < 60; i++) { pass(1000); sync(); }
    assert.equal(sail(freeSpeed * 10), true);
});

test('a command needs its port, uses the prices of the server and runs once per sequence', () => {
    const { crew: [{ player, state, command }] } = setup();
    state.fishCargo.palamut = 100;
    assert.throws(() => command('sell', { expected: 1 }), { status: 409 });
    placeBoat(player, atPort('hall'));
    assert.throws(() => command('sell', { expected: 1e9 }), { status: 409 }, 'fiyat düşmüşse sorulmadan satılmaz');
    const { total } = command('sell', { expected: 1 }, { sequence: 10 });
    assert.ok(total > 100 * 100 && total < 100 * 400);
    const { score } = state;
    state.fishCargo.palamut = 100;
    assert.equal(command('sell', { expected: 1 }, { sequence: 10 }).total, total);
    assert.deepEqual([state.score, state.fishCargo.palamut], [score, 100]);
    assert.throws(() => command('sell', { expected: 1 }, { sequence: 9 }), { status: 400 });
    for (const type of ['constructor', '__proto__', 'yok', null]) assert.throws(() => command(type, {}, { sequence: 11 }), { status: 400 });
    placeBoat(player, atPort('yard'));
    state.score = config.boats[9].price - 1;
    assert.throws(() => command('buyBoat', { length: 9 }, { sequence: 11 }), /Bakiye/);
    for (const length of [18, '9', { toString: 1 }]) assert.throws(() => command('buyBoat', { length }, { sequence: 11 }), { status: 409 });
});

test('a catch comes only from fish the server found in the net, once, and goes into the hold', () => {
    const { room, crew: [first, second], clock, gather, pass } = setup(['a', 'b']);
    first.state.pingerLevel = second.state.pingerLevel = 3; // yunusların yediği balık sayımı bozmasın
    const { id, points } = gather(), haul = clock.now;
    assert.throws(() => first.capture({ haul, points, closedAt: clock.now }), { status: 400 }, 'ağ atılmadı');
    first.command('cast', { haul });
    second.command('cast', { haul });
    assert.throws(() => first.capture({ haul, points, closedAt: clock.now }), { status: 400 }, 'bu kadar hızlı çevrilemez');
    pass(15_000);
    first.sync({ net: points });
    const closedAt = clock.now;
    assert.throws(() => first.capture({ haul, points: square(...points[0], 500), closedAt }), { status: 400 }, 'ağın boyu yetmez');
    const { enclosed } = first.capture({ haul, points, closedAt });
    second.capture({ haul, points, closedAt });
    const before = room.stocks[id].amount, inNet = enclosed[id].reduce((sum, index) => sum + room.stocks[id].fish[index], 0);
    assert.ok(inNet > 0);
    pass(PULL_MS);
    assert.deepEqual(second.land({ closedAt: closedAt - 1 }).accepted, {}, 'başka bir ağ');
    const landed = first.land({ closedAt, sequence: 50, accepted: { palamut: 1e6 } });
    const { palamut } = landed.accepted;
    assert.ok(palamut > 0 && palamut <= inNet);
    assert.deepEqual([first.state.fishCargo.palamut, first.state.totalPairs, first.state.logbook.hauls], [palamut, palamut, 1]);
    assert.equal(first.land({ closedAt, sequence: 50 }).accepted.palamut, palamut);
    assert.deepEqual(first.land({ closedAt, sequence: 51 }).accepted, {}, 'aynı ağ iki kez toplanmaz');
    assert.equal(first.state.fishCargo.palamut, palamut);
    const both = palamut + (second.land({ closedAt }).accepted.palamut ?? 0);
    assert.ok(both <= inNet, 'iki ağ aynı balığı alamaz');
    if (room.stocks[id].amount) assert.equal(room.stocks[id].amount, before - both);
});

test('a room keeps a closed net through a long pause, as solo play does', () => {
    const { crew: [{ command, capture, land, player, state }], clock, gather, pass } = setup();
    state.pingerLevel = 3; // yunus zararı sonucu etkilemesin
    const { points } = gather(), haul = clock.now;
    command('cast', { haul });
    pass(15_000);
    const closedAt = clock.now;
    capture({ haul, points, closedAt });
    // Yanıtı kaybolan kapatma isteği yinelenince aynı balıklar ağdadır.
    const { enclosed } = player.netCapture;
    pass(4000);
    assert.deepEqual(capture({ haul, points, closedAt }).enclosed, enclosed);
    pass(10 * 60_000);
    assert.ok(land({ closedAt }).accepted.palamut > 0);
});

test('a net pulled faster than possible lands nothing, however the game clock is reported', () => {
    for (const [wait, clockAhead] of [[1500, 0], [1500, 60_000], [PULL_MS, -PULL_MS]]) {
        const { crew: [{ command, capture, land, state }], clock, gather, pass } = setup();
        const { points } = gather(), haul = clock.now;
        command('cast', { haul });
        pass(15_000);
        const closedAt = clock.now;
        capture({ haul, points, closedAt });
        pass(wait);
        const result = land({ closedAt, clock: clock.now - START + clockAhead });
        assert.deepEqual([result.accepted, result.report, state.fishCargo.palamut], [{}, null, 0]);
    }
});

// Deniz, balıklar ve ısırıklar her çalıştırmada aynı olsun diye rastgele sayılar sabit tohumdan gelir.
function seedRandom(t, seed = 42) {
    t.mock.method(Math, 'random', () => (seed = seed * 48271 % 2147483647) / 2147483647);
}

// Teknenin ağını, bir yunus grubunun gezdiği yerde çevirir.
function meetDolphins(options) {
    const game = setup(['a', 'b'], options), { room, clock, crew: [{ player, sync, state }, other] } = game;
    const packs = roomRules.roomPacks(room.code, room.shoals, START / 600_000);
    const id = packs.findIndex(({ shoalId }) => {
        const shoal = room.shoals[shoalId], school = roomRules.schoolPosition(shoal, shoalId, START);
        const isNear = [0, 5000, 10_000, 15_000].every(ms => {
            const pack = roomRules.roomPackPosition(shoal, shoalId, (START + ms) / 1000, roomRules.predatorPacks.yunus.roamSpeed);
            return Math.hypot(pack.x - school.x, pack.y - school.y) < 600;
        });
        return isNear && ['palamut', 'lufer'].includes(shoal[0]) && isOpenWater(shoal);
    });
    // Sürüler rastgele dağılır; ağın menzilinde grup yoksa yeni bir deniz kurulur.
    if (id < 0) return meetDolphins(options);
    const { shoalId } = packs[id], [key, x, y] = room.shoals[shoalId];
    // Yunuslar 300'den çok balık yiyebilir. Küçük sürüden geriye kalan görünmez olup silinir ve yenen miktar ölçülemez.
    room.stocks[shoalId] = { amount: 2000, fish: roomRules.distributeStock(2000) };
    Object.assign(state, { netUpgrades: { [key]: { boy: 6, depth: 18, quality: 1 } }, activeNet: key, boatLengthMeters: 12, highestOwnedBoatLength: 12 });
    placeBoat(player, [x, y]);
    other.sync();
    sync();
    const [fx, fy] = room.stocks[shoalId].motion.fish[0], points = square(fx, fy, 250);
    placeBoat(player, points.at(-1));
    sync({ net: [points.at(-1)] });
    // Balıklar tekneden kaçar; ağ kapanırken içinde olmaları için ortasına geri konur.
    const herd = () => { for (const fish of room.stocks[shoalId].motion.fish) fish.splice(0, 4, fx, fy, 0, 0); };
    return { ...game, id, shoalId, key, points, herd, haul: clock.now };
}

test('dolphins attack by the decision of the server and a client cannot hide it', t => {
    seedRandom(t);
    for (const hide of [false, true]) {
        const { crew: [first, second], room, clock, pass, id, shoalId, points, herd, haul } = meetDolphins();
        first.command('cast', { haul });
        for (let i = 0; i < 15; i++) {
            pass(1000);
            first.sync({ deploying: true, net: hide ? [points.at(-1)] : points, predators: [], tears: [], bites: [] });
        }
        if (!hide) {
            assert.ok(first.player.attack.packs.some(pack => pack.id === id));
            assert.ok(second.sync().players[0].predators.some(([pack]) => pack === id));
        }
        herd();
        const closedAt = clock.now, { attack } = first.capture({ haul, points, closedAt });
        assert.ok(attack.packs.some(pack => pack.id === id));
        const before = room.stocks[shoalId].amount;
        for (let i = 0; i < PULL_MS / 1000; i++) { pass(1000); first.sync({ net: points }); }
        const { damage, eaten } = first.player.attack, units = eaten.reduce((sum, row) => sum + row[2], 0);
        assert.ok(damage > 0 && units > 5, `${damage} ${units}`);
        const result = first.land({ closedAt, damage: 0, eaten: [] });
        assert.ok(result.report.damage >= damage && Object.values(result.report.eaten).reduce((a, b) => a + b, 0) >= units);
        assert.ok(room.stocks[shoalId].amount <= before - units);
        first.command('cast', { haul: clock.now });
        pass(5000);
        first.sync({ net: points });
        assert.ok(!first.player.attack?.packs.some(pack => pack.id === id), 'doyan grup hemen yeniden saldırmaz');
    }
});

test('an abandoned net still costs the fish the dolphins ate, and a torn one lands nothing', t => {
    seedRandom(t);
    const { crew: [first], room, clock, pass, shoalId, points, herd, haul } = meetDolphins();
    const cast = haulId => {
        first.command('cast', { haul: haulId });
        pass(15_000);
        first.sync({ net: points });
        herd();
        const closedAt = clock.now;
        first.capture({ haul: haulId, points, closedAt });
        pass(15_000);
        first.sync({ net: points });
        return closedAt;
    };
    cast(haul);
    const before = room.stocks[shoalId].fish.slice(), eaten = first.player.attack.eaten.filter(([id]) => id === shoalId);
    assert.ok(eaten.length);
    first.sync({ net: [] });
    for (const [, index, units] of eaten) assert.equal(room.stocks[shoalId].fish[index], before[index] - units);
    first.player.fedPacks = {};
    const closedAt = cast(clock.now);
    first.player.attack ??= { haul: 1, packs: [], hunger: {}, eaten: [], tears: [] };
    first.player.attack.damage = 100;
    const result = first.land({ closedAt });
    assert.deepEqual([result.torn, result.accepted, result.report], [true, {}, null]);
});

test('a dolphin pinger at its last level keeps every pack away', t => {
    seedRandom(t);
    const { crew: [first], pass, points, haul } = meetDolphins();
    first.state.pingerLevel = config.parts.pinger.max;
    first.command('cast', { haul });
    pass(15_000);
    first.sync({ net: points });
    assert.equal(first.player.attack, null);
});

test('the depth table of the servers matches the current map', async () => {
    const { getDepthAtY } = await loadGameMap(), depthAt = loadDepthGrid();
    for (let x = 50; x < 60_000; x += 700) for (let y = 50; y < 61_815; y += 700) {
        assert.equal(depthAt(x, y), Math.min(255, getDepthAtY(y, x)), `${x} ${y}`);
    }
});

test('cargo waits while the player is away and spoils only during play', () => {
    const engine = createEngine(), room = engine.createRoom('ABC234', START);
    const state = playerRules.initialState(START - 3_600_000);
    Object.assign(state, { fishCargo: { ...state.fishCargo, sardalya: 10 }, iceRemainingMs: 60_000 });
    const player = engine.addPlayer(room, 'a', { id: 'a', name: 'a' }, START, state);
    const cargo = () => [state.cargoFreshness.sardalya, state.iceRemainingMs];
    let now = START;
    const sync = (ms, fields = {}) => engine.runAction(room, player, 'sync',
        { position: [state.boatX, state.boatY], angle: 0, clock: 0, net: [], ...fields }, now += ms);
    assert.deepEqual(cargo(), [1, 60_000], 'the hour before entering does not count');
    sync(8000, { away: true });
    sync(300_000);
    assert.deepEqual(cargo(), [1, 60_000], 'neither a background tab nor a frozen page counts');
    for (let i = 0; i < 20; i++) sync(5000);
    assert.equal(state.iceRemainingMs, 0);
    assert.ok(state.cargoFreshness.sardalya < 0.95);
});
