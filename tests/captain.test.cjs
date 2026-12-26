'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { addPlayer, config, createEngine, playerRules } = require('./game-rules.cjs');

const { captain } = playerRules;
const START = 1_800_000_000_000, DAY = 24 * 60 * 60_000;
const haulOnce = (state, now, amount = 10) => playerRules.storeHaul(state, { palamut: amount }, now, now, true);

test('each daily task pays once, the full set pays a bonus and the next day starts over', () => {
    // Üç görev grubunun bütün bileşimleri 27 günde bir döner.
    for (let day = 0; day < 27; day++) {
        const now = START + day * DAY, state = playerRules.initialState(now);
        playerRules.advance(state, now);
        const { tasks } = state.captain;
        assert.equal(new Set(tasks.map(({ id }) => id)).size, 3);
        // Koşulları denetlemeden her göreve yetecek kadar olay bildirilir.
        const everything = { load: 5000, night: true, dark: true, active: true, rough: false };
        for (let i = 0; i < 6; i++) {
            captain.onHaul(state, { palamut: 1 }, everything, 0, now, 1000);
            captain.onSale(state, true, now, 1000);
            captain.onOrder(state, { species: 'palamut', quantity: 1 }, now, 1000);
        }
        assert.ok(state.captain.tasks.every(captain.isDone), JSON.stringify(state.captain.tasks));
        assert.deepEqual([state.captain.tasksDone, state.captain.fullDays], [3, 1]);
        playerRules.advance(state, now + DAY);
        assert.ok(state.captain.tasks.every(task => task.progress === 0));
        assert.equal(state.captain.tasksDone, 3);
    }
});

test('the harbour gift is given once a day and a missed day does not reset its order', () => {
    const state = playerRules.initialState(START), claim = now => playerRules.runCommand(state, 'claimGift', {}, now);
    const first = claim(START);
    assert.equal(state.score, config.startingBalance + first.money);
    assert.throws(() => claim(START + 1000), { status: 409 });
    assert.equal(claim(START + 5 * DAY).ice, config.captain.gifts[1].ice);
    assert.equal(state.iceRemainingMs, config.captain.gifts[1].ice * config.ice.packMs);
});

test('experience that passes several levels pays every level once and stops at the last one', () => {
    const state = playerRules.initialState(START), { maxLevel, levelReward } = config.captain;
    captain.addXp(state, captain.xpFor(4));
    assert.equal(state.score, config.startingBalance + (2 + 3 + 4) * levelReward);
    captain.addXp(state, captain.xpFor(maxLevel) * 2);
    assert.equal(captain.levelInfo(state.captain).level, maxLevel);
    const paid = state.score;
    captain.addXp(state, 100_000);
    assert.equal(state.score, paid);
    assert.equal(captain.levelInfo(state.captain).next, null);
});

test('a net is sold only from its level on', () => {
    const { x, y } = config.ports.find(({ key }) => key === 'nets'), { level, price } = config.nets.palamut;
    const state = Object.assign(playerRules.initialState(START), { boatX: x, boatY: y, score: price });
    const buy = () => playerRules.runCommand(state, 'buyNet', { key: 'palamut' }, START);
    state.captain.xp = captain.xpFor(level) - 1;
    assert.throws(buy, { status: 409 });
    assert.equal(state.score, price);
    state.captain.xp++;
    buy();
    assert.equal(state.score, 0);
    assert.equal(state.activeNet, 'palamut');
});

test('the biggest fish stays within the species range, and only an improvement is a record', () => {
    const state = playerRules.initialState(START), weigh = value => captain.weighFish(state, { lufer: 100 }, () => value)[0];
    const [min, max] = config.captain.trophy.grams.lufer;
    assert.deepEqual(weigh(0), { species: 'lufer', grams: min, trophy: false, record: false });
    const before = state.score, big = weigh(0.9999);
    assert.ok(big.trophy && big.record && big.grams <= max);
    assert.ok(state.score >= before + config.captain.trophy.money);
    assert.equal(weigh(0.5).record, false);
    assert.equal(state.captain.records.lufer, big.grams);
});

test('a first haul pays experience for the catch, the new species and the achievement', () => {
    const state = playerRules.initialState(START);
    haulOnce(state, START, 100);
    const known = state.captain.xp;
    haulOnce(state, START, 100);
    assert.ok(known > state.captain.xp - known);
});

test('a horn reaches the others briefly and pressing it again at once does not restart it', () => {
    const engine = createEngine(), room = engine.createRoom('ABC234', START);
    const [a, b] = ['a', 'b'].map(id => addPlayer(engine, room, id, START));
    let sequence = 0;
    const body = player => ({ position: [player.state.boatX, player.state.boatY], angle: 0 });
    const horn = now => engine.runCommand(room, a, { ...body(a), sequence: ++sequence, type: 'horn', args: {} }, now);
    const heard = now => {
        a.seenAt = b.seenAt = now;
        return engine.syncBoat(room, b, { ...body(b), net: [] }, now).players[0].horn;
    };
    engine.syncBoat(room, a, { ...body(a), net: [] }, START);
    assert.equal(heard(START), null);
    horn(START);
    horn(START + 100);
    assert.equal(heard(START + 200), START);
    assert.equal(heard(START + config.horn.hearMs), null);
});

test('a signal reaches the others for a while, cannot be repeated at once and carries no free text', () => {
    const engine = createEngine(), room = engine.createRoom('ABC234', START);
    const [a, b] = ['a', 'b'].map(id => addPlayer(engine, room, id, START));
    let sequence = 0;
    const body = player => ({ position: [player.state.boatX, player.state.boatY], angle: 0 });
    const signal = (id, now) => engine.runCommand(room, a, { ...body(a), sequence: ++sequence, type: 'signal', args: { id } }, now);
    const seen = now => {
        a.seenAt = b.seenAt = now;
        return engine.syncBoat(room, b, { ...body(b), net: [] }, now).players[0].signal;
    };
    engine.syncBoat(room, a, { ...body(a), net: [] }, START);
    assert.equal(seen(START), null);
    signal(1, START);
    assert.deepEqual(seen(START + 100), { id: 1, at: START });
    assert.throws(() => signal(2, START + 500), { status: 429 });
    for (const id of ['merhaba', -1, 99, null]) assert.throws(() => signal(id, START + 5000), { status: 400 });
    assert.equal(seen(START + config.signals.showMs), null);
});
