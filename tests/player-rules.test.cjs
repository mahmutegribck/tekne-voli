'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadDepthGrid } = require('../server/depth-grid.cjs');
const { config, playerRules } = require('./game-rules.cjs');

const START = 1_800_000_000_000;
const depthAt = loadDepthGrid();
const SPECIES = Object.keys(config.species), NETS = Object.keys(config.nets);
const COMMANDS = [
    () => ['sell', { expected: 1 }], () => ['buyIce', {}], pick => ['coop', { species: pick(SPECIES), expected: 1 }], () => ['refuel', {}], () => ['rescue', {}],
    pick => { const { key, x, y } = pick(config.ports); return ['fastTravel', { port: key, route: [[x, y]] }]; }, (pick, state) => ['buyBoat', { length: state.highestOwnedBoatLength + 1 }],
    pick => ['switchBoat', { length: pick([8, 9, 10, 12, 18]) }], pick => ['paintBoat', { length: 8, paint: pick([null, 'mavi', 'sari', 'yok']) }],
    pick => ['renameBoat', { length: 8, name: pick(['  <b>Çağrı</b> 🐟  ', '', 'Deniz  Kızı', 'x'.repeat(30)]) }],
    (pick, state) => ['repairBoat', { length: pick([state.boatLengthMeters, 8, 18]) }],
    (pick, state, now) => ['takeTow', { id: playerRules.distressCall(state, now)?.id ?? 1 }], () => ['deliverTow', {}], () => ['claimGift', {}],
    pick => ['upgradePart', { kind: pick(['engine', 'tank', 'sonar', 'yok', ...Object.keys(config.parts)]) }],
    pick => ['buyNet', { key: pick(NETS) }], pick => ['equipNet', { key: pick(NETS) }],
    (pick, state) => { const key = pick(NETS), stat = pick(['boy', 'depth', 'quality']); return ['upgradeNet', { key, stat, value: state.netUpgrades[key]?.[stat] ?? 3 }]; },
    (pick, state, now) => ['acceptOrder', { id: pick(playerRules.orderOffers(state, now))?.id ?? 'yok' }], (pick, state) => ['deliverOrder', { id: pick(state.orders)?.id ?? 'yok' }],
    () => ['yok', {}]
];

function seeded(seed) {
    const random = () => (seed = seed * 48271 % 2147483647) / 2147483647;
    return { random, pick: list => list[Math.floor(random() * list.length)] };
}
const attempt = run => {
    try { return run() ?? null; } catch (error) {
        if (!error.status) throw error;
        return [error.message, error.status];
    }
};

// Hiçbir işlem parayı, mazotu ya da yükü sınırının dışına çıkarmamalı.
function checkState(state, step) {
    assert.ok(Number.isSafeInteger(state.score) && state.score >= 0, `${step} bakiye: ${state.score}`);
    assert.ok(state.fuel >= 0 && state.fuel <= state.fuelCapacity, `${step} mazot: ${state.fuel}`);
    assert.ok(playerRules.cargoLoad(state) <= playerRules.cargoCapacity(state), `${step} ambar`);
    for (const key of SPECIES) {
        assert.ok(Number.isInteger(state.fishCargo[key]) && state.fishCargo[key] >= 0, `${step} ${key}: ${state.fishCargo[key]}`);
        assert.ok(state.cargoFreshness[key] >= 0.4 && state.cargoFreshness[key] <= 1, `${step} ${key} tazelik`);
    }
    for (const wear of Object.values(state.boatWear)) assert.ok(wear >= 0 && wear <= 100, `${step} yıpranma: ${wear}`);
    assert.ok(state.activeNet === null || playerRules.netFits(state, state.activeNet), `${step} ağ`);
}

test('random play keeps money, fuel and cargo within limits and a refused command changes nothing', () => {
    const succeeded = new Set();
    for (let seed = 1; seed <= 360; seed++) {
        const { random, pick } = seeded(seed), port = config.ports[(seed + Math.floor(seed / 12)) % config.ports.length], track = {};
        let now = START + seed * 7_777_777;
        // Her üçüncü oyuncu, çağrı gelen bir fırtınada yardım bekleyen teknenin yanında başlar.
        while (seed % 3 === 0 && !playerRules.distressCall(playerRules.initialState(now), now)) now += 30_000;
        const state = playerRules.initialState(now), call = playerRules.distressCall(state, now);
        const length = pick([8, 9, 12, 15]), [x, y] = call ? [call.x + 100, call.y] : [port.x, port.y];
        Object.assign(state, {
            score: pick([500, 200_000, 30_000_000]), boatX: x, boatY: y, fuel: pick([0, 40.5, 100]), highestEngineTier: pick([0, 1, 3]),
            boatLengthMeters: length, highestOwnedBoatLength: length, boatWear: { 8: 40.25 },
            tow: !call && seed % 5 === 0 ? { id: 1, length: 9, pay: 31_400, deadline: now + 200_000 } : null,
            orders: [{ id: '1-0', port: port.key, species: 'palamut', quantity: 5, bonus: 0.45, deadline: now + 200_000 }]
        });
        if (seed % 2) state.captain.xp = playerRules.captain.xpFor(config.captain.maxLevel); // ağların seviye kilidi açık
        for (const key of SPECIES) { state.fishCargo[key] = Math.floor(random() * (config.species[key].load < 20 ? 60 : 25)); state.cargoFreshness[key] = 0.4 + random() * 0.6; }
        for (let i = 0; i < 60; i++) {
            Object.assign(state, { boatX: x, boatY: y }); // yardım çağrısı tekneyi başka limana taşır
            const [type, args] = pick(COMMANDS)(pick, state, now), before = structuredClone(state), step = `${seed}/${i} ${type}`;
            const result = attempt(() => playerRules.runCommand(state, type, args, now, depthAt));
            if (Array.isArray(result)) assert.deepEqual(state, before, step);
            else succeeded.add(type);
            checkState(state, step);
            now += Math.floor(random() * 5000);
            playerRules.advance(state, now);
            playerRules.moveBoat(state, track, [x + (random() - 0.5) * 60, y + (random() - 0.5) * 60], 0.5, now, depthAt);
            playerRules.wearBoat(state, track, { clock: null, impact: i * 7 }, now);
            checkState(state, `${step} seyir`);
        }
    }
    const types = COMMANDS.map(command => command(list => list[0], playerRules.initialState(START), START)[0]).filter(type => type !== 'yok');
    assert.deepEqual([...succeeded].sort(), types.sort(), 'her komut en az bir kez başarılı olmalı');
});

test('the current carries an idle boat for free and changes the fuel a trip needs', () => {
    const now = Array.from({ length: 50 }, (_, i) => START + i * playerRules.PERIOD_MS + 60_000).find(time => playerRules.weatherName(time) === 'Sakin');
    const x = 17000, y = 19000, flow = playerRules.currentAt(x, y);
    assert.ok(flow.y > 30);
    // Bir saniye boyunca suya göre throttle hızıyla giden ya da duran tekne; yön 1 akıntıyla, -1 akıntıya karşı.
    const sail = (throttle, direction, fuel = 50) => {
        const state = Object.assign(playerRules.initialState(now), { boatX: x, boatY: y, fuel }), track = {};
        playerRules.moveBoat(state, track, [x, y], 0, now, depthAt);
        const distance = playerRules.maxSpeed(state) * throttle * direction + flow.y;
        const accepted = playerRules.moveBoat(state, track, [x, y + distance], 0, now + 1000, depthAt);
        return { accepted, perUnit: (fuel - state.fuel) / Math.abs(distance), used: fuel - state.fuel };
    };
    assert.ok(sail(0, 1).used < 0.001);
    assert.ok(Math.abs(sail(1, 1).used - sail(1, -1).used) < 0.01, 'aynı sürede aynı mazot yanar');
    assert.ok(sail(1, -1).perUnit > sail(1, 1).perUnit * 1.4);
    // Mazotsuz tekne sürüklenir ama motorla gidemez.
    assert.equal(sail(0, 1, 0).accepted, true);
    assert.equal(sail(1, 1, 0).accepted, false);
});

test('a heavy boat is slower, glides the promised distance and may do so on an empty tank', () => {
    const now = START, { x, y } = config.ports.find(({ key }) => key === 'southeast');
    const boat = kilos => Object.assign(playerRules.initialState(now), { boatX: x, boatY: y, openLevel: config.captain.maxLevel,
        boatLengthMeters: 18, highestEngineTier: 5, fishCargo: { ...playerRules.initialState(now).fishCargo, palamut: kilos } });
    const empty = boat(0), full = boat(playerRules.cargoCapacity(boat(0)));
    assert.ok(playerRules.maxSpeed(full) < playerRules.maxSpeed(empty));
    const after = (state, fps) => Array.from({ length: fps }).reduce(speed => playerRules.nextSpeed(state, speed, 100, 1 / fps), 0);
    assert.ok(after(full, 60) < after(empty, 60));
    assert.ok(Math.abs(after(full, 60) - after(full, 30)) < 1e-9, 'kare hızı hızlanmayı değiştirmez');
    // Tam yolda mazotu biten en ağır tekne süzülürken sunucu onu geri çekmemeli.
    const track = {};
    let time = now, east = x, speed = playerRules.maxSpeed(full);
    full.fuel = 0.01;
    playerRules.moveBoat(full, track, [east, y], 0, time, depthAt);
    const promised = speed * playerRules.glideSeconds(full);
    while (speed > 0) {
        for (let i = 0; i < 12; i++) { speed = playerRules.nextSpeed(full, speed, 0, 1 / 60); east += speed / 60; }
        time += 200;
        assert.equal(playerRules.moveBoat(full, track, [east, y], 0, time, depthAt), true);
    }
    assert.equal(full.fuel, 0);
    assert.ok(Math.abs(east - x - promised) < promised * 0.03);
});

test('a windy sea carries an idle boat for free, but only the way the wind blows', () => {
    const now = Array.from({ length: 50 }, (_, i) => START + i * playerRules.PERIOD_MS + 60_000).find(time => playerRules.weatherName(time) === 'Rüzgarlı');
    const { angle, drift } = playerRules.windAt(now), x = 48000, y = 38000;
    assert.ok(drift > 0);
    const used = (distance, heading, [startX, startY] = [x, y], autopilot = false) => {
        const state = Object.assign(playerRules.initialState(now), { boatX: startX, boatY: startY, fuel: 50 }), track = {};
        playerRules.moveBoat(state, track, [startX, startY], 0, now, depthAt);
        assert.ok(playerRules.moveBoat(state, track, [startX + Math.cos(heading) * distance, startY + Math.sin(heading) * distance], 0, now + 1000, depthAt, autopilot));
        return 50 - state.fuel;
    };
    assert.ok(used(drift, angle) < 0.001);
    assert.ok(used(drift, angle + Math.PI) > 0.001);
    // Rüzgâr liman çevresinde itmez; orada giden tekne mazot yakar.
    const harbor = config.ports.find(({ key }) => key === 'harbor');
    assert.ok(used(drift, angle, [harbor.x, harbor.y]) > 0.001);
    // Otomatik seyir rüzgârı dengeler: yön mazotu değiştirmez.
    assert.ok(Math.abs(used(100, angle, [x, y], true) - used(100, angle + Math.PI, [x, y], true)) < 1e-9);
});

test('Fast travel charges only for a sea route that the fuel in the tank can cover', () => {
    const now = START, harbor = config.ports.find(({ key }) => key === 'harbor'), ice = config.ports.find(({ key }) => key === 'ice');
    const travel = (route, fuel = 100, port = 'ice') => {
        const state = Object.assign(playerRules.initialState(now), { fuel });
        const result = attempt(() => playerRules.runCommand(state, 'fastTravel', { port, route }, now, depthAt));
        return { result, paid: config.startingBalance - state.score };
    };
    const invalid = ['Rota doğrulanamadı.', 400], direct = [[ice.x, ice.y]];
    const { result, paid } = travel(direct);
    assert.ok(result.fee > 0);
    assert.equal(paid, result.fee);
    assert.match(travel(direct, 1).result[0], /^Mazot yetmez/);
    assert.equal(travel(direct, 1).paid, 0);
    // Uzun yoldan dolaşan rota, kuş uçuşu mesafeye yeten mazotla kabul edilmez.
    assert.match(travel([[harbor.x, harbor.y - 20_000], ...direct], 10).result[0], /^Mazot yetmez/);
    for (const route of [undefined, [], [[harbor.x, harbor.y]], [['x', 1], ...direct], [[harbor.x, 61_000], ...direct]]) {
        assert.deepEqual(travel(route, 400), { result: invalid, paid: 0 });
    }
});
