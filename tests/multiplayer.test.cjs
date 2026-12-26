const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');

function harness() {
    const elements = new Map();
    const pending = [];
    const timers = [];
    const stocks = [];
    const delays = [];
    const view = { current: [0, 0, 100, 100] };
    const element = id => {
        if (!elements.has(id)) elements.set(id, { textContent: '', classList: { remove() {}, add() {} }, addEventListener() {} });
        return elements.get(id);
    };
    const context = {
        document: { hidden: false, addEventListener() {}, getElementById: element, baseURI: 'http://localhost:3000/' },
        window: { addEventListener() {} }, navigator: { sendBeacon() {} }, location: { reload() {} },
        URL, AbortSignal, Date, Map, Math, Number, Error,
        setTimeout: (callback, delay) => { delays.push(delay); return timers.push(callback); },
        clearTimeout: id => { timers.splice(id - 1, 1); },
        fetch: async url => url.endsWith('/api/room')
            ? { ok: true, json: async () => ({ code: String(pending.length), token: 'test' }) }
            : new Promise(resolve => pending.push(resolve))
    };
    vm.createContext(context);
    // Her test kendi sahte tarayıcısını kullansın diye modül betik olarak çalıştırılır.
    const source = ['session-link.js', 'multiplayer.js']
        .map(name => fs.readFileSync(path.join(__dirname, '../client/src/net', name), 'utf8').replace(/^import .*$/gm, '').replace(/^export /gm, '')).join('\n');
    vm.runInContext(source + '\nglobalThis.mp = multiplayer;', context);
    // İstekler sıraya alındığı için gönderilmeleri bir adım sonradır.
    const enter = async () => { await context.mp.enter({}, () => {}, () => ({}), data => stocks.push(data.stocks), () => view.current); await flush(); };
    return { context, pending, timers, stocks, delays, view, enter };
}

const flush = () => new Promise(setImmediate);

test('a delayed previous session response cannot update stocks or start another polling loop', async () => {
    const h = harness();
    await h.enter();
    await h.enter();
    h.pending[0]({ ok: true, json: async () => ({ players: [], count: 99, stocks: 'stale' }) });
    await flush();
    assert.deepEqual(h.stocks, []);
    assert.equal(h.timers.length, 0);
    h.pending[1]({ ok: true, json: async () => ({ players: [], count: 1, stocks: 'current' }) });
    await flush();
    assert.deepEqual(h.stocks, ['current']);
    assert.equal(h.timers.length, 1);
});

test('polling slows behind a shop after reporting the stop and resumes at once without a second loop', async () => {
    const h = harness();
    const answer = async () => {
        await flush();
        h.pending.at(-1)({ ok: true, json: async () => ({ players: [], count: 1 }) });
        await flush();
    };
    await h.enter();
    h.view.current = null;
    h.context.mp.update(0.02);
    assert.equal(h.timers.length, 0, 'the pending request is not duplicated');
    await answer();
    assert.equal(h.delays.at(-1), 350);
    h.timers.shift()();
    await answer();
    assert.equal(h.delays.at(-1), 1500);
    h.view.current = [0, 0, 100, 100];
    h.context.mp.update(0.02);
    assert.equal(h.timers.length, 1);
    assert.equal(h.delays.at(-1), 0);
    h.timers.shift()();
    await answer();
    assert.equal(h.delays.at(-1), 350);
    h.context.document.hidden = true;
    h.timers.shift()();
    await answer();
    assert.equal(h.delays.at(-1), 8000);
});

test('requests leave one at a time and a command whose reply was lost is repeated unchanged', async () => {
    const h = harness(), sent = [];
    const { fetch } = h.context;
    h.context.fetch = (url, options) => { sent.push([url.split('/api/')[1], options.body]); return fetch(url); };
    await h.enter();
    const result = h.context.mp.command('sell', { expected: 5 });
    await flush();
    assert.deepEqual(sent.map(([action]) => action), ['room', 'sync'], 'the command waits for the pending position');
    h.context.fetch = async (url, options) => {
        sent.push([url.split('/api/')[1], options.body]);
        if (sent.length === 3) throw new Error('timeout');
        return { ok: true, json: async () => ({ total: 5 }) };
    };
    h.pending[0]({ ok: true, json: async () => ({ players: [], count: 1 }) });
    assert.equal((await result).total, 5);
    assert.equal(sent[2][0], 'command');
    assert.deepEqual(sent[3], sent[2]);
});

test('a delayed previous session failure cannot restart polling', async () => {
    const h = harness();
    await h.enter();
    await h.enter();
    h.pending[0]({ ok: false, status: 410, json: async () => ({ error: 'expired' }) });
    await flush();
    assert.equal(h.timers.length, 0);
    assert.deepEqual(h.stocks, []);
});

test('an expired session re-enters the same room until the server answers and stops when refused', async () => {
    const h = harness(), entries = [], joins = [];
    const reply = (status, data) => ({ ok: status === 200, status, json: async () => data });
    const answers = [reply(200, { code: 'ROOM', token: 'a' }), reply(503, {}), reply(200, { code: 'ROOM', token: 'b' }), reply(409, { error: 'Dolu.' })];
    const { fetch } = h.context;
    h.context.fetch = async (url, options) => {
        if (!url.endsWith('/api/room')) return fetch(url);
        entries.push(JSON.parse(options.body));
        return answers.shift();
    };
    const tick = async () => { h.timers.shift()(); await flush(); };
    await h.context.mp.enter({ create: true, name: 'Poyraz' }, (room, resumed) => joins.push([room.token, resumed]), () => ({}), () => {});
    await flush();
    h.pending[0](reply(410, {}));
    await flush();
    await tick();
    await tick();
    assert.deepEqual(joins, [['a', false], ['b', true]]);
    assert.deepEqual(entries[2], { create: false, name: 'Poyraz', code: 'ROOM', resume: 'a' });
    h.pending[1](reply(410, {}));
    await flush();
    await tick();
    assert.equal(entries[3].resume, 'b');
    assert.equal(h.timers.length, 0);
    assert.match(h.context.mp.status, /^Dolu\./);
});

test('null and array server payloads produce an actionable response error', async () => {
    for (const payload of [null, []]) {
        const h = harness();
        h.context.fetch = async () => ({ ok: true, json: async () => payload });
        await assert.rejects(h.enter(), /geçerli bir yanıt/);
    }
});

test('remote boats keep moving between position packets with bounded prediction', async () => {
    const h = harness();
    let now = 1000;
    h.context.Date = { now: () => now };
    const frame = x => ({
        ok: true,
        json: async () => ({ players: [{ id: 'peer', position: [x, 0], angle: 0, updatedAt: now }], count: 2, serverTime: now })
    });
    await h.enter();
    h.pending[0](frame(0));
    await flush();
    now = 1400;
    h.timers.shift()();
    await flush();
    h.pending[1](frame(40));
    await flush();
    const [peer] = h.context.mp.players;
    for (let i = 0; i < 25; i++) {
        now += 20;
        h.context.mp.update(0.02);
    }
    assert.ok(peer.x > 40 && peer.x < 90);
    for (let i = 0; i < 100; i++) {
        now += 20;
        h.context.mp.update(0.02);
    }
    assert.ok(Math.abs(peer.x - 105) < 0.001);
});
