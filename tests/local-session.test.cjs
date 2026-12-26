'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');

const isOpenWater = require('./open-water.cjs');
const { addPlayer, createEngine, isNearby, placeBoat, playerRules, square } = require('./game-rules.cjs');
// İstemci modülleri bunları klasik betiklerden gelen genel adlar olarak kullanır.
Object.assign(globalThis, {
    roomRules: require('../shared/room-rules.js'), reefRules: require('../shared/reefs.js'),
    fishingService: require('../shared/fishing-service.js'), fishSchoolSizes: require('../shared/fish-school-sizes.js'),
    createRoomEngine: require('../shared/room-engine.js'), createReserveRules: require('../shared/reserves.js'),
    createPlayerRules: require('../shared/player-rules.js'), createDolphinRules: require('../shared/dolphin-rules.js'),
    createAuctionRules: require('../shared/auction-rules.js'), createCaptainRules: require('../shared/captain-rules.js')
});

test('the sea run in the browser sails, captures and lands fish through the same engine as rooms, even after a long pause', async () => {
    const { localSession } = await import('../client/src/net/local-session.js');
    const saved = playerRules.initialState(Date.now());
    saved.captain.xp = playerRules.captain.xpFor(30); // bütün bölgeler açık
    Object.assign(saved, {
        score: 777, pingerLevel: 3, netUpgrades: { palamut: { boy: 6, depth: 18, quality: 1 } }, activeNet: 'palamut',
        boatLengthMeters: 12, highestOwnedBoatLength: 12, boatX: 30000, boatY: 20000,
        fuelCapacity: 400, fuel: 400 // rastgele seçilen en uzun yola da yeter
    });
    let room, latest;
    const boat = { position: [30000, 20000], angle: 0, net: [] }, opened = Date.now();
    await localSession.enter({ state: saved, depthAt: () => 20 }, joined => { room = joined; }, () => ({ ...boat, clock: Date.now() - opened }), data => { latest = { ...latest, ...data }; });
    assert.equal(room.player.score, 777);
    assert.match(localSession.code, /^[A-Z2-9]{6}$/);
    assert.deepEqual([latest.players, latest.count], [[], 1]);
    // Oyunun kopyası motorun durumundan bağımsızdır; tahminler kurallara karışmaz.
    latest.player.orders.push('yerel');
    assert.deepEqual(saved.orders, []);

    // Yolda ay dönerse göçmen sürü başka yere taşınır; test yerinde kalan bir sürüye gider.
    const id = room.shoals.findIndex((row, index) => row[0] === 'palamut' && !globalThis.roomRules.isMigratory(room.shoals, index) && isOpenWater(row) && row[3] > 60 && room.fishStocks[index][0] > 1);
    const realNow = Date.now;
    let now = realNow() + 100;
    Date.now = () => now;
    // Sunucunun hız sınırına uyarak hedefe gider.
    const sail = target => {
        for (let i = 0; i < 1000; i++) {
            const [x, y] = boat.position, dx = target[0] - x, dy = target[1] - y, distance = Math.hypot(dx, dy);
            const step = Math.min(1, 500 / distance);
            boat.position = [x + dx * step, y + dy * step];
            now += 1000;
            localSession.update();
            assert.ok(!latest.corrected);
            if (step === 1) return;
        }
    };
    try {
        // Uzaktaki sürü durur, tekne yaklaşınca hesaplanmaya başlar.
        const far = room.shoals.findIndex(([, sx, sy]) => Math.hypot(sx - room.shoals[id][1], sy - room.shoals[id][2]) > 8000);
        sail(room.shoals[far].slice(1, 3));
        assert.equal(latest.motion[id], null);
        sail(room.shoals[id].slice(1, 3));
        now += 50;
        localSession.update();
        const [x, y] = latest.motion[id].fish[0], points = square(x, y, 250);
        sail(points[0]);
        const haul = now;
        await localSession.command('cast', { haul });
        now += 15_000;
        const { enclosed } = await localSession.capture({ haul, points, closedAt: now });
        assert.ok(enclosed[id].length);
        const closedAt = now;
        now += 60 * 60_000;
        // Bu testte yunus zararı değil, uzun bekleyiş sınanır; kovucu bu yüzden azami seviyededir.
        const landed = await localSession.land({ closedAt, portion: 1 });
        assert.ok(landed.accepted.palamut > 0);
        assert.deepEqual(landed.report.fish.map(({ species, grams }) => [species, grams]), [['palamut', latest.player.captain.records.palamut]]);
        assert.equal(latest.player.fishCargo.palamut, landed.accepted.palamut);
        await assert.rejects(localSession.capture({ haul, points: [], closedAt: now }), /doğrulanamadı/);
    } finally {
        Date.now = realNow;
    }
    assert.equal(saved.logbook.hauls, 1);
});

test('snapshots given to the game do not change while the engine keeps moving fish', () => {
    const engine = createEngine();
    const now = 1_800_000_000_000;
    const room = engine.createRoom('ABC234', now);
    const player = addPlayer(engine, room, 'a', now);
    const first = engine.snapshot(room, player, now), copy = structuredClone(first.motion);
    for (let step = 1; step <= 40; step++) engine.snapshot(room, player, now + step * 50);
    assert.deepEqual(first.motion, copy);
});

test('a room moves only the shoals near its boats, and all of them while a player is joining', () => {
    const engine = createEngine();
    let now = 1_800_000_000_000;
    const room = engine.createRoom('ABC234', now);
    const [first, second] = ['a', 'b'].map(id => addPlayer(engine, room, id, now));
    const moving = () => room.stocks.map(stock => Boolean(stock.motion));
    const near = (...points) => room.shoals.map(shoal => points.some(point => isNearby(point, shoal)));
    const sync = (player, position) => {
        now += 50;
        first.seenAt = second.seenAt = now;
        return engine.syncBoat(room, player, { ...placeBoat(player, position), net: [] }, now);
    };
    const home = room.shoals[0].slice(1, 3);
    const away = room.shoals.find(([, x, y]) => Math.hypot(home[0] - x, home[1] - y) > 15000).slice(1, 3);
    sync(first, home);
    assert.ok(moving().every(Boolean), 'the second player has no boat yet');
    const seen = sync(second, away);
    assert.deepEqual(moving(), near(home, away));
    assert.deepEqual(seen.motion.map(Boolean), near(away));
    assert.ok(moving().includes(false));
    // Uzağa giden tekne, oradaki sürüleri aynı yanıtta görür.
    assert.deepEqual(sync(second, home).motion.map(Boolean), near(home));
});
