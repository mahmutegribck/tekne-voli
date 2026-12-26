'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const roomRules = require('../shared/room-rules.js');
const reefRules = require('../shared/reefs.js');
const shoals = require('../shared/room-shoals.json');
const shoalSpots = require('../shared/shoal-spots.json');
const { loadGameMap } = require('../scripts/shore-distance.cjs');
const { addPlayer, createEngine, placeBoat, playerRules } = require('./game-rules.cjs');
const engine = createEngine();
const MONTH = 600_000, YEAR = 1_800_000_000_000 - 1_800_000_000_000 % (12 * MONTH);
const migrants = shoals.flatMap((row, id) => roomRules.isMigratory(shoals, id) ? [id] : []);

// Akındaki türün göçmenleri, bölgeye en yakın noktalarda toplanmış olmalı.
function checkRuns(places, now) {
    for (const species of Object.keys(shoalSpots)) {
        const area = playerRules.migrationArea(species, now), ids = migrants.filter(id => shoals[id][0] === species);
        if (!area) continue;
        const distance = ([x, y]) => Math.hypot(x - area.x, y - area.y);
        // En çok, göçmen olmayan sürülerin tuttuğu noktalar kadar uzağa taşarlar.
        const others = shoals.filter((row, id) => row[0] === species && movable[id]).length - ids.length;
        const limit = shoalSpots[species].map(distance).sort((a, b) => a - b)[ids.length + others + 1];
        for (const id of ids) assert.ok(distance(places[id]) <= limit, `${species} ${area.key} ${id}`);
    }
}

const place = ([, x, y, , , roam]) => [x, y, roam];
const movable = shoals.map(row => roomRules.isMovableShoal(row));
const isSpot = (species, position) => shoalSpots[species].some(spot => String(spot) === String(position));

// Taşınan sürüler havuzdan, birbirinden farklı yerlerde; resif, koruma alanı ve liman sürüleri yerinde olmalı.
function checkPlaces(places) {
    for (const [id, position] of places.entries()) {
        if (movable[id]) assert.ok(isSpot(shoals[id][0], position), `${id}: ${position}`);
        else assert.deepEqual(position, place(shoals[id]));
    }
    const keys = places.map((position, id) => `${shoals[id][0]} ${position}`);
    assert.equal(new Set(keys).size, keys.length);
}

test('every species has far more clear spots than schools, away from reefs and the harbor', () => {
    const zone = roomRules.predatorFreeZone;
    for (const [species, spots] of Object.entries(shoalSpots)) {
        assert.ok(spots.length >= 2 * shoals.filter((row, id) => row[0] === species && movable[id]).length, species);
        for (const [x, y, roam] of spots) {
            assert.ok(roam >= 450 && roam <= 1500);
            assert.equal(reefRules.at(x, y), null);
            assert.ok(Math.hypot(x - zone.x, y - zone.y) > zone.radius);
        }
    }
});

test('fish cannot reach the shore or the offshore rocks from any place a school can take', async () => {
    const { roamRadius } = await loadGameMap();
    for (const [species, spots] of Object.entries(shoalSpots)) {
        const spread = Math.max(...shoals.filter((row, id) => row[0] === species && movable[id]).map(row => row[4]));
        for (const [x, y, roam] of spots) assert.ok(roam <= roamRadius(x, y, spread), `${species}: ${x} ${y}`);
    }
    for (const [id, [species, x, y, , spread, roam]] of shoals.entries()) {
        if (!movable[id]) assert.ok(roam <= roamRadius(x, y, spread), `${id} ${species}: ${x} ${y}`);
    }
});

test('each new sea places its schools differently and keeps a school next to the harbor', () => {
    const [first, second] = ['ABC234', 'ABC235'].map(code => engine.createRoom(code, 1_800_000_000_000).shoals.map(place));
    checkPlaces(first);
    checkPlaces(second);
    assert.ok(first.filter((position, id) => String(position) !== String(second[id])).length > 60);
    assert.ok(shoals.some((row, id) => !movable[id] && row[0] === 'sardalya' && Math.hypot(row[1] - 47485, row[2] - 47121) < 1000));
});

test('exhausted schools return at a new spot while thinned out ones refill in place', () => {
    const room = engine.createRoom('ABC234', Date.now());
    const player = addPlayer(engine, room, 't', Date.now());
    const before = room.shoals.map(place);
    const ids = shoals.flatMap((row, id) => row[0] === 'hamsi' ? [id] : []);
    const thinned = ids.find(id => movable[id]);
    for (const id of ids) {
        const amount = id === thinned ? 5 : 0;
        Object.assign(room.stocks[id], { amount, fish: roomRules.distributeStock(amount) });
    }
    const now = Date.now(), data = engine.snapshot(room, player, now);
    checkPlaces(data.shoalPositions);
    for (const [id, position] of data.shoalPositions.entries()) {
        const moves = shoals[id][0] === 'hamsi' && movable[id] && id !== thinned;
        assert.equal(String(position) !== String(before[id]), moves, String(id));
        if (moves) assert.ok(Math.hypot(data.motion[id].fish[0][0] - position[0], data.motion[id].fish[0][1] - position[1]) < 2000);
    }
    const next = engine.snapshot(room, player, now, { knownRevision: data.stockRevision });
    assert.equal(next.shoalPositions, undefined, 'known positions are not sent again');
});

test('migrating schools follow their species each month but never leave a boat nearby', () => {
    const at = month => YEAR + month * MONTH + 1000;
    const room = engine.createRoom('ABC234', at(7)), player = addPlayer(engine, room, 't', at(7));
    checkRuns(room.shoals.map(place), at(7));
    const near = migrants.find(id => shoals[id][0] === 'sardalya'), far = migrants.find(id => shoals[id][0] === 'palamut');
    const visit = (position, now) => {
        player.seenAt = now;
        player.boat = { ...placeBoat(player, position), net: [], predators: [] };
        engine.snapshot(room, player, now);
        return room.shoals.map(place);
    };
    const before = room.shoals.map(place), stay = before[near].slice(0, 2);
    room.stocks[far].amount = 5;
    const moved = visit(stay, at(8));
    assert.deepEqual(moved[near], before[near], 'teknenin yanındaki sürü bekler');
    assert.notDeepEqual(moved[far], before[far]);
    assert.equal(room.stocks[far].amount, room.shoals[far][3], 'akına gelen sürü tamdır');
    checkRuns(visit([1000, 1000], at(8)), at(8));
    // Akın bitince kalan balığıyla dağılır.
    room.stocks[near].amount = 7;
    const gathered = room.shoals.map(place), scattered = visit([1000, 1000], at(9));
    checkPlaces(scattered);
    assert.notDeepEqual(scattered[near], gathered[near]);
    assert.equal(room.stocks[near].amount, 7);
    assert.deepEqual(visit([1000, 1000], at(9)), scattered, 'aynı ay içinde yeniden taşınmaz');
});
