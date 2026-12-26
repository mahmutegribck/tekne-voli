'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const vm = require('node:vm');
const rules = require('../shared/room-rules.js');

// VM içinde çalıştırılacak modül parçası: [start, end) arasını alır, export sözcüklerini atar.
function moduleSlice(file, start, end) {
    const source = readFileSync(join(__dirname, '../client/src', file), 'utf8').replace(/^export /gm, '');
    const from = source.indexOf(start), to = source.indexOf(end, from);
    assert.ok(from >= 0 && to > from, `${file}: ${start}`);
    return source.slice(from, to);
}

function fixture(overrides = {}) {
    return { x: 100, y: 100, vx: 0, vy: 0, offsetX: 0, offsetY: 0, typeKey: 'palamut', maxSp: 80, ...overrides };
}
test('shared movement preserves the original solo forces, velocity and speed limit', () => {
    // Recorded from the solo game at 148dd39, before the shared physics refactor.
    for (const { species, amount, deploying, expected } of require('./solo-motion-baseline.json')) {
        const school = { x: 125, y: 83, sizeRatio: 0.4, totalPairs: amount };
        const fish = fixture({ typeKey: species, vx: 35, vy: -6 });
        for (let step = 0; step < 100; step++)
            rules.stepFish(fish, school, [{ position: [75, 70] }], deploying, 0.05, () => 0.73);
        for (const [i, key] of ['x', 'y', 'vx', 'vy'].entries())
            assert.ok(Math.abs(fish[key] - expected[i]) < 1e-8, `${species} ${amount} ${deploying} ${key}`);
    }
});
test('boat avoidance accelerates continuously and retains momentum after the boat leaves', () => {
    const school = { x: 100, y: 100, sizeRatio: 0.3, totalPairs: 100 };
    const fish = fixture();
    rules.stepFish(fish, school, [{ position: [80, 100] }], true, 0.05, () => 0.5);
    assert.ok(fish.vx > 0 && fish.x > 100 && fish.x < 101);
    const x = fish.x;
    rules.stepFish(fish, school, [], true, 0.05, () => 0.5);
    assert.ok(fish.x > x);
    for (let i = 0; i < 1000; i++) rules.stepFish(fish, school, [], false, 0.05, () => 0.5);
    assert.ok(Math.hypot(fish.vx, fish.vy) <= fish.maxSp + 1e-9);
});
test('net collision reflects velocity and stops segment crossings', () => {
    const fish = fixture({ x: 105, y: 100, vx: -20 });
    const net = [[100, 0], [100, 200]];
    rules.bounceNet(fish, net);
    assert.equal(fish.x, 114); assert.equal(fish.vx, 20);
    const stopped = rules.stopAtNet({ x: 110, y: 100 }, { x: 90, y: 100 }, net);
    assert.ok(stopped.x > 100);
});
const cases = [];
for (const [species, size] of [['hamsi', 30], ['sardalya', 80], ['palamut', 400], ['palamut', 25000], ['lufer', 800], ['torik', 120]]) {
    const shoal = [species, 10000, 10000, size, 90, 500], id = cases.length;
    const center = rules.schoolPosition(shoal, id, 1800000000000);
    cases.push({ shoal, id, stock: { amount: size, fish: rules.distributeStock(size) },
        times: Array.from({ length: 60 }, (_, i) => 1800000000000 + i * 50),
        boats: [{ position: [center.x - 60, center.y], deploying: true, netSpecies: [species],
            net: [[center.x + 20, center.y - 200], [center.x + 20, center.y + 200]] }] });
}
// Gece yarısı fener açık/kapalı ve fener açıkken alacakaranlık; oda sunucuları aynı sonucu vermeli.
for (const [lamp, start] of [[true, 1800000000000], [false, 1800000000000], [true, 1800000000000 + 19 / 24 * 600000]]) {
    const shoal = ['palamut', 10000, 10000, 400, 90, 500], id = cases.length;
    const center = rules.schoolPosition(shoal, id, start);
    cases.push({ shoal, id, stock: { amount: 400, fish: rules.distributeStock(400) },
        times: Array.from({ length: 60 }, (_, i) => start + i * 50),
        boats: [{ position: [center.x - 160, center.y], angle: 0.1, lamp, deploying: false, netSpecies: [], net: [] }] });
}
// Türlerin hareketli saatleri ve kırmızı fener; iki tekne birlikte.
for (const [species, hour] of [['palamut', 7], ['lufer', 23], ['lufer', 1.5], ['torik', 16.4], ['sardalya', 2], ['hamsi', 12]]) {
    const start = 1800000000000 + Math.round(hour / 24 * 600000 / 50) * 50;
    const shoal = [species, 10000, 10000, 120, 90, 500], id = cases.length;
    const center = rules.schoolPosition(shoal, id, start);
    const boat = { deploying: false, netSpecies: [], net: [] };
    cases.push({ shoal, id, stock: { amount: 120, fish: rules.distributeStock(120) },
        times: Array.from({ length: 60 }, (_, i) => start + i * 50),
        boats: [{ ...boat, position: [center.x - 110, center.y], angle: 0.1, lamp: true, lampLevel: 3 },
            { ...boat, position: [center.x + 90, center.y + 40], angle: 2, lamp: false, lampLevel: 0 }], moon: hour / 24 });
}
test('each species is active in its own hours, also across midnight', () => {
    const at = hour => 1800000000000 + hour / 24 * rules.dayDurationMs;
    for (const [species, active, calm] of [['palamut', 7, 12], ['lufer', 23, 8], ['lufer', 0.5, 3], ['torik', 18, 21], ['sardalya', 1, 6], ['hamsi', 12, 20]]) {
        assert.ok(rules.speciesActivity(species, at(active)) > 0.4, `${species} ${active}`);
        assert.equal(rules.speciesActivity(species, at(calm)), 0, `${species} ${calm}`);
    }
    for (let hour = 0; hour < 24; hour++) {
        const near = [hour, hour + 0.5].map(value => rules.speciesActivity('lufer', at(value % 24)));
        assert.ok(Math.abs(near[0] - near[1]) <= 0.51, 'activity changes gradually');
    }
});
test('active fish notice a boat later and the red lamp scares less', () => {
    const school = { x: 100, y: 100, sizeRatio: 0.3, totalPairs: 100 };
    const push = (boat, night, activity) => {
        const fish = fixture();
        rules.stepFish(fish, school, [{ angle: 0, ...boat }], false, 0.05, () => 0.5, night, activity);
        return fish.vx;
    };
    const near = { position: [-50, 100], lamp: false };
    assert.ok(push(near, 0, 0) > 0);
    assert.equal(push(near, 0, 1), 0);
    assert.ok(push({ position: [-50, 100] }, 0, 1) > 0, 'predators are noticed as before');
    const white = push({ position: [-200, 100], lamp: true, lampLevel: 2 }, 1, 0);
    const red = push({ position: [-200, 100], lamp: true, lampLevel: 3 }, 1, 0);
    assert.ok(red > 0 && red < white * 0.5);
    assert.equal(push({ position: [-420, 100], lamp: true, lampLevel: 2 }, 1, 0), 0, 'longer view does not scare farther fish');
});
test('the game day has 24 hours with dark nights and bright days', () => {
    const at = hour => 1800000000000 + hour / 24 * rules.dayDurationMs;
    assert.ok(Math.abs(rules.gameHour(at(13.5)) - 13.5) < 1e-6);
    for (const hour of [0, 3, 21, 23.9]) assert.equal(rules.nightLevel(at(hour)), 1, String(hour));
    for (const hour of [7.1, 12, 17.9]) assert.equal(rules.nightLevel(at(hour)), 0, String(hour));
    for (const hour of [6, 19]) assert.ok(rules.nightLevel(at(hour)) > 0 && rules.nightLevel(at(hour)) < 1);
});
test('at night the lamp drives fish ahead away and a dark boat gets closer unnoticed', () => {
    const school = { x: 100, y: 100, sizeRatio: 0.3, totalPairs: 100 };
    const push = (boat, night, moon) => {
        const fish = fixture();
        rules.stepFish(fish, school, [{ angle: 0, ...boat }], false, 0.05, () => 0.5, night, 0, moon);
        return fish.vx;
    };
    assert.ok(push({ position: [-200, 100], lamp: true }, 1) > 0);
    assert.equal(push({ position: [-200, 100], lamp: true }, 0), 0, 'daylight hides the beam');
    assert.equal(push({ position: [-200, 100], lamp: true, angle: Math.PI }, 1), 0, 'beam points away');
    assert.equal(push({ position: [-50, 100], lamp: false }, 1), 0);
    assert.ok(push({ position: [-50, 100], lamp: false }, 0) > 0);
    assert.equal(push({ position: [-20, 100], lamp: false }, 1, 0), 0, 'a dark night hides the boat');
    assert.ok(push({ position: [-20, 100], lamp: false }, 1, 1) > 0, 'a full moon gives the boat away');
    assert.ok(push({ position: [-50, 100] }, 1) > 0, 'threats without a lamp are unaffected');
});
test('at night a school leaves the lights of a shore village but never its own roaming area', () => {
    const start = 1800000000000, noon = start + rules.dayDurationMs / 2, light = [10000, 10000, 1200];
    const averageDistance = (shoal, from) => {
        const stock = { amount: 400, fish: rules.distributeStock(400) };
        let total = 0, count = 0;
        for (let now = from; now <= from + 90_000; now += 1000) {
            rules.advanceMotion(shoal, 3, stock, now, [], [], [], 0, [light]);
            for (const [x, y] of stock.motion.fish) {
                assert.ok(Math.hypot(x - shoal[1], y - shoal[2]) <= shoal[5] + shoal[4] + 150 + 1e-6);
                if (now > from + 40_000) { total += Math.hypot(x - light[0], y - light[1]); count++; }
            }
        }
        return total / count;
    };
    const wide = ['palamut', 10900, 10000, 400, 90, 900];
    assert.ok(averageDistance(wide, start) > 1100, 'gece ışığın kenarına çekilir');
    assert.ok(averageDistance(wide, noon) < 1000, 'gündüz kıyıda gezer');
    averageDistance(['palamut', 10300, 10000, 400, 90, 100], start);
});
test('server physics is repeatable across polling rates and pauses safely in an idle room', () => {
    for (const item of cases) {
        const a = structuredClone(item.stock), b = structuredClone(item.stock);
        for (const time of item.times) rules.advanceMotion(item.shoal, item.id, a, time, item.boats);
        for (const index of [0, 10, 20, 30, 40, 50, 59]) rules.advanceMotion(item.shoal, item.id, b, item.times[index], item.boats);
        assert.deepEqual(a.motion, b.motion);
        rules.advanceMotion(item.shoal, item.id, b, item.times.at(-1) + 600000, []);
        for (const fish of b.motion.fish) assert.ok(fish.every(Number.isFinite));
    }
});
test('net closure waits for authoritative fish IDs and prevents duplicate captures', async () => {
    const source = moduleSlice('game/fishing.js', 'async function closeNet(', 'function failNet(');
    let resolveCapture, calls = 0;
    const fish = [0, 1].map(schoolIndex => ({ school: { id: 0 }, schoolIndex, typeKey: 'palamut', x: 10, y: 10, caught: false }));
    const context = {
        gameState: { haulPending: false, fishes: fish, phase: 'DEPLOYING', netStartedAt: 100 },
        playerState: { activeNet: 'test' }, effectiveNetGap: gap => gap,
        net: { points: [{x:0,y:0}, {x:100,y:0}, {x:0,y:0}], trappedFish: [], pullProgress: 0 },
        boat: {x:0,y:0},
        fishingService: require('../shared/fishing-service.js'),
        session: { now: () => 200, capture: () => { calls++; return new Promise(resolve => { resolveCapture = resolve; }); } },
        updateUIState: () => {}, console,
        MAX_NET_GAP_KULAC: 70, NET_TYPES: {test: {species: ['palamut']}},
        sfx: {close: () => {}}, addFloatingText: () => {},
        failNet: message => { throw new Error(message); }
    };
    const close = vm.runInNewContext(source + '; closeNet', context);
    const pending = close(false);
    assert.equal(context.gameState.phase, 'PULLING');
    assert.equal(context.gameState.haulPending, true);
    await close(false);
    assert.equal(calls, 1);
    assert.equal(context.net.trappedFish.length, 0);
    resolveCapture({ enclosed: [[1]], motion: [], closedAt: 200, snag: { damage: 0, points: [] }, partner: null });
    await pending;
    assert.equal(context.gameState.haulPending, false);
    assert.equal(context.net.trappedFish.length, 1);
    assert.equal(context.net.trappedFish[0], fish[1]);
    assert.equal(fish[0].trapped, undefined);
});

test('room claims preserve solo rounding across schools and exclude fish below the net', () => {
    const fishingService = require('../shared/fishing-service.js');
    const fish = [0, 1, 2].map((id) => ({
        school: { id }, schoolIndex: 0, typeKey: 'lufer', pairs: 1, trappedDepth: id === 2 ? 15 : 5
    }));
    const plan = fishingService.planHaul({
        fish, targets: ['lufer'], gap: 40, depth: 10, catchLimit: 20, freeCargo: 20, capacityCost: () => 1
    });
    assert.equal(plan.haul.lufer, 1);
    assert.equal(plan.depthLost.lufer, 0.6);
    assert.deepEqual(fishingService.claimsBySchool(fishingService.landedShares(plan)), [[0, 1, [[0, 1]]]]);
});

test('purse seine catches all target species through half depth rounded up', () => {
    const service = require('../shared/fishing-service.js');
    const targets = ['palamut', 'lufer', 'torik', 'sardalya', 'hamsi'];
    const fish = targets.flatMap((typeKey, id) => [8, 9].map((trappedDepth, schoolIndex) => ({
        typeKey, trappedDepth, school: { id }, schoolIndex, pairs: 4
    })));
    const plan = service.planHaul({
        fish, targets, netType: 'sikma', gap: 0, depth: 15, catchLimit: 100, freeCargo: 100, capacityCost: () => 1
    });
    for (const species of targets) {
        assert.equal(plan.haul[species], 4);
        assert.equal(plan.depthLost[species], 4);
    }
    assert.deepEqual(service.claimsBySchool(service.landedShares(plan)), targets.map((_, id) => [id, 4, [[0, 4]]]));
});

test('haul boundaries never create fish or negative catches', () => {
    const service = require('../shared/fishing-service.js');
    const fish = [{ typeKey: 'lufer', pairs: 10, trappedDepth: 5, school: { id: 0 }, schoolIndex: 0 }];
    const options = { fish, targets: ['lufer'], depth: 10, catchLimit: 20, freeCargo: 20, capacityCost: () => 1 };
    const open = service.planHaul({ ...options, gap: 150 });
    assert.equal(open.haul.lufer, 0);
    assert.equal(open.gapLost.lufer, 10);
    assert.deepEqual(service.claimsBySchool(service.landedShares(open)), []);
    const closed = service.planHaul({ ...options, gap: -10 });
    assert.equal(closed.haul.lufer, 10);
    for (const limits of [{ freeCargo: -5 }, { catchLimit: -5 }]) {
        const full = service.planHaul({ ...options, ...limits, gap: 0 });
        assert.equal(full.haul.lufer, 0);
        assert.deepEqual(service.claimsBySchool(service.landedShares(full)), []);
    }
});

test('a partial haul empties fish groups and preserves the unlanded stock', () => {
    const service = require('../shared/fishing-service.js');
    const school = { id: 0 };
    const fish = Array.from({ length: 10 }, (_, schoolIndex) => ({
        typeKey: 'sardalya', pairs: 3, school, schoolIndex
    }));
    const plan = service.planHaul({
        fish, targets: ['sardalya'], gap: 0, depth: 8, catchLimit: 20, freeCargo: 20, capacityCost: () => 1
    });
    assert.equal(plan.haul.sardalya, 20);
    const shares = service.landedShares(plan);
    const remaining = fish.map(entry => entry.pairs - (shares.get(entry) ?? 0));
    assert.deepEqual(remaining, [0, 0, 0, 0, 0, 0, 1, 3, 3, 3]);
    assert.deepEqual(service.claimsBySchool(service.landedShares(plan)), [[0, 20, [[0, 3], [1, 3], [2, 3], [3, 3], [4, 3], [5, 3], [6, 2]]]]);
});

test('a small net gap retains a single crate when there is room aboard', () => {
    const service = require('../shared/fishing-service.js');
    const fish = { typeKey: 'sardalya', pairs: 1, school: { id: 0 }, schoolIndex: 0 };
    const options = { fish: [fish], targets: ['sardalya'], depth: 8, catchLimit: 1, freeCargo: 1, capacityCost: () => 1 };
    const plan = service.planHaul({ ...options, gap: 1 });
    assert.equal(plan.haul.sardalya, 1);
    assert.deepEqual(service.claimsBySchool(service.landedShares(plan)), [[0, 1, [[0, 1]]]]);
    assert.equal(service.planHaul({ ...options, gap: 60 }).haul.sardalya, 0);
    assert.equal(service.planHaul({ ...options, gap: 1, freeCargo: 0 }).haul.sardalya, 0);
});

test('room restocking restores only a species below half of its opening stock', () => {
    const shoals = Array.from({ length: 25 }, () => ['sardalya', 0, 0, 200]);
    shoals.push(['hamsi', 0, 0, 100]);
    const amounts = [...Array(12).fill(0), 100, ...Array(12).fill(200), 60];
    const motion = {};
    const stocks = amounts.map(amount => ({ amount, fish: rules.distributeStock(amount), motion }));
    assert.equal(rules.restockShoals(shoals, stocks), 0);

    stocks[12].amount--;
    assert.equal(rules.restockShoals(shoals, stocks), 13);
    assert.equal(stocks.slice(0, 25).reduce((sum, stock) => sum + stock.amount, 0), 5000);
    assert.deepEqual(stocks[12].fish, rules.distributeStock(200));
    assert.equal(stocks[12].motion, null);
    assert.equal(stocks[13].motion, motion);
    assert.equal(stocks[25].amount, 60);
    assert.equal(rules.restockShoals(shoals, stocks), 0);
});

test('the game asks before every reserve and applies the inspection result of the session', async () => {
    const source = moduleSlice('game/fishing.js', 'function triggerAction()', 'async function closeNet');
    let touched = [{ id: 'a' }], warning = null, answer = { caught: false, fine: 0 };
    const requests = [];
    const lose = () => { context.gameState.phase = 'IDLE'; };
    const context = {
        inspectedReserves: new Set(), boat: { x: 10, y: 20 }, HAUL_REJECTED: '', console: { error() {} },
        reserveRules: { touching: () => touched, fine: () => 3750 },
        gameState: { phase: 'IDLE', coastGuardVisit: null, patrolPending: false }, gameNow: () => 0,
        session: { now: () => 5, inspect: async request => { requests.push(request); if (!answer) throw new Error('x'); context.playerState.score -= answer.fine; return answer; }, command: async () => ({}) },
        playerState: { score: 15001, activeNet: 'lufer', fuel: 10 },
        playerRules: { castProblem: () => null }, net: { points: [] }, resetNetDamage() {}, sfx: { deploy() {} },
        performance: { now: () => 100 }, catchReport: { classList: { add() {} } },
        openReserveWarning: options => { warning = options; }, failNet: lose, updateUIState() {}, updateHud() {}
    };
    const { cast, enter } = vm.runInNewContext(source + '({ cast: triggerAction, enter: warnOnReserve })', context);
    cast();
    assert.equal(warning.fine, 3750);
    assert.deepEqual([context.gameState.phase, requests.length], ['IDLE', 0]);
    const cleared = warning.onConfirm();
    assert.equal(context.gameState.patrolPending, true);
    await cleared;
    assert.deepEqual({ ...requests[0] }, { reserve: 'a', haul: 5 });
    assert.deepEqual([context.gameState.phase, context.gameState.patrolPending, context.playerState.score], ['DEPLOYING', false, 15001]);

    // Aynı alan bir daha sorulmaz, başka alan sorulur; ağ toplanırken başlayan yasak da sorulur.
    assert.equal(enter(), false);
    touched = [{ id: 'a' }, { id: 'b' }];
    assert.equal(enter(), true);
    assert.equal(warning.netInWater, true);
    await warning.onConfirm();
    assert.equal(enter(), false);
    Object.assign(context.gameState, { phase: 'PULLING', haul: { points: [[1, 1]] } });
    touched = [{ id: 'c' }];
    assert.equal(enter(), true);
    warning.onCancel();
    assert.deepEqual([context.gameState.phase, context.playerState.score, requests.length], ['IDLE', 15001, 2]);

    cast();
    answer = { caught: true, fine: 3750 };
    await warning.onConfirm();
    assert.deepEqual([context.gameState.phase, context.playerState.score], ['IDLE', 11251]);

    cast();
    answer = null;
    await warning.onConfirm();
    assert.deepEqual([context.gameState.phase, context.gameState.patrolPending, context.playerState.score], ['IDLE', false, 11251]);
});

test('room fish render between server frames without snapping and ignore late packets', () => {
    const state = moduleSlice('game/shoals.js', 'const EXTRAPOLATION_MS', 'function initShoals');
    const motion = moduleSlice('game/shoals.js', 'function applyMotion(', 'function applyStocks(');
    const fish = { school: { id: 0 }, schoolIndex: 0, x: 0, y: 0 };
    const render = vm.runInNewContext(state + motion + '({ applyMotion, updateFish })', { gameState: { fishes: [fish] }, session: { renderDelayMs: 650 } });
    render.applyMotion([{ time: 1000, fish: [[0, 0, 100, 0]] }], true);
    render.applyMotion([{ time: 1500, fish: [[50, 0, 100, 0]] }]);
    render.applyMotion([{ time: 1300, fish: [[-1000, 0, 0, 0]] }]);
    render.updateFish(1650, 0.02);
    for (let now = 1670; now <= 2150; now += 20) {
        const before = fish.x;
        render.updateFish(now, 0.02);
        assert.ok(fish.x > before && fish.x - before <= 2.001);
    }
    assert.ok(fish.x > 40 && fish.x < 50);
    fish.trapped = true;
    const held = fish.x;
    render.updateFish(2170, 0.02);
    assert.equal(fish.x, held);
});

test('a relocated school appears at its new place instead of streaking across the map', () => {
    const state = moduleSlice('game/shoals.js', 'const EXTRAPOLATION_MS', 'function initShoals');
    const motion = moduleSlice('game/shoals.js', 'function applyMotion(', 'function applyStocks(');
    const fish = { school: { id: 0 }, schoolIndex: 0, x: 0, y: 0 };
    const render = vm.runInNewContext(state + motion + '({ applyMotion, updateFish })',
        { gameState: { fishes: [fish] }, session: { renderDelayMs: 650 } });
    render.applyMotion([{ time: 1000, fish: [[0, 0, 0, 0]] }], true);
    render.applyMotion([{ time: 1500, fish: [[9000, 4000, 0, 0]] }]);
    render.updateFish(1700, 0.02);
    assert.deepEqual([fish.x, fish.y], [9000, 4000]);
});
