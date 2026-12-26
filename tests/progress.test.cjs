'use strict';

const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { randomBytes } = require('node:crypto');
const { mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { test } = require('node:test');
const openDatabase = require('../server/database.cjs');
const createSessions = require('../server/sessions.cjs');
const createStorage = require('../server/storage.cjs');
const { atPort, createEngine, playerRules } = require('./game-rules.cjs');

const newKey = () => randomBytes(24).toString('hex');
const at = ({ code, token, player }) => ({ code, token, position: [player.boatX, player.boatY], angle: 0, net: [] });
const buyIce = (sea, sequence = 1) => ({ ...at(sea), sequence, type: 'buyIce', args: {} });
const isClosed = error => error.status === 410;

// TEST_DATABASE_URL verilirse gömülü veritabanı yerine o PostgreSQL sınanır.
async function openStorage(t) {
    const database = await openDatabase({ url: process.env.TEST_DATABASE_URL, directory: 'memory://' });
    t.after(() => database.close());
    return createStorage(database);
}
// Yanıtlar, ağdan gelmiş gibi motorun durumundan koparılır.
function openServer(storage) {
    const sessions = createSessions({ engine: createEngine(), storage, initialState: now => playerRules.initialState(now) });
    return {
        ...sessions,
        enter: async body => structuredClone(await sessions.enter(body)),
        run: (action, body) => structuredClone(sessions.run(action, body))
    };
}

test('one progress is shared by the single player sea and every room, in one open session', async t => {
    const sessions = openServer(await openStorage(t)), playerKey = newKey();
    const solo = await sessions.enter({ solo: true, playerKey });
    const { score } = sessions.run('command', buyIce(solo)).player;
    assert.ok(score < solo.player.score);

    const room = await sessions.enter({ create: true, name: 'Poyraz', playerKey });
    assert.equal(room.player.score, score);
    assert.throws(() => sessions.run('sync', at(solo)), isClosed, 'the first session is closed');
    const friend = await sessions.enter({ code: room.code, name: 'Lodos', playerKey: newKey() });
    assert.equal(friend.player.score, solo.player.score, 'progress is personal');
    await assert.rejects(sessions.enter({ code: room.code, name: 'LODOS', playerKey }), { status: 409 });
    assert.equal(sessions.run('sync', at(room)).count, 2, 'a refused entry keeps the open session');

    // Aynı anda gelen iki girişten yalnızca biri açık kalır.
    const entries = await Promise.all([sessions.enter({ solo: true, playerKey }), sessions.enter({ solo: true, playerKey })]);
    assert.throws(() => sessions.run('sync', at(entries[0])), isClosed);
    assert.equal(sessions.run('sync', at(entries[1])).player.score, score);

    await sessions.reset({ playerKey });
    assert.throws(() => sessions.run('sync', at(entries[1])), isClosed);
    assert.equal((await sessions.enter({ solo: true, playerKey })).player.score, solo.player.score);
});

test('regions opened in a room survive reconnecting and a server restart, and close when the room empties', async t => {
    const storage = await openStorage(t), noviceKey = newKey(), veteranKey = newKey(), [boatX, boatY] = atPort('northeast');
    const progress = { ...playerRules.initialState(Date.now()), boatX, boatY };
    await storage.saveProgress(await storage.signIn(noviceKey), progress, 0);
    await storage.saveProgress(await storage.signIn(veteranKey), { ...progress, captain: { ...progress.captain, xp: playerRules.captain.xpFor(14) } }, 0);
    const first = openServer(storage);
    const veteran = await first.enter({ create: true, name: 'Poyraz', playerKey: veteranKey });
    const entry = { code: veteran.code, name: 'Lodos', playerKey: noviceKey };
    const novice = await first.enter(entry);
    await first.leave(veteran);
    const again = await first.enter({ ...entry, resume: novice.token });
    assert.deepEqual([again.player.openLevel, again.player.boatX, again.player.boatY], [14, boatX, boatY]);
    await first.closeAll();

    const second = openServer(storage), back = await second.enter({ ...entry, resume: again.token });
    assert.deepEqual([back.player.openLevel, back.player.boatX, back.player.boatY], [14, boatX, boatY]);
    await second.leave(back);
    await second.maintain();
    const last = await openServer(storage).enter(entry);
    assert.deepEqual([last.player.openLevel, last.player.boatX, last.player.boatY], [1, ...atPort('harbor')]);
});

test('entering is counted once a day for each player', async t => {
    const database = await openDatabase({ url: process.env.TEST_DATABASE_URL, directory: 'memory://' });
    t.after(() => database.close());
    const storage = createStorage(database), sessions = openServer(storage), playerKey = newKey();
    for (let i = 0; i < 2; i++) await sessions.enter({ solo: true, playerKey });
    const { rows } = await database.query('SELECT day FROM player_visits WHERE player_id = $1', [await storage.signIn(playerKey)]);
    assert.equal(rows.length, 1);
});

test('a lost session resumes after a restart but cannot displace the game opened in another tab', async t => {
    const storage = await openStorage(t), old = openServer(storage), current = openServer(storage), playerKey = newKey();
    const lost = await old.enter({ create: true, name: 'Poyraz', playerKey });
    await old.closeAll();
    await assert.rejects(old.enter({ solo: true, playerKey }), { status: 503 });
    const again = { code: lost.code, name: 'Poyraz', playerKey, resume: lost.token };
    await current.enter(again);
    const resumed = await current.enter(again);
    assert.equal(current.run('sync', at(resumed)).count, 1, 'a resume whose reply was lost can be repeated');

    const other = await current.enter({ solo: true, playerKey });
    await assert.rejects(current.enter({ ...again, resume: resumed.token }), { status: 409 });
    current.run('sync', at(other));
});

test('a session left open on an old server cannot overwrite newer progress', async t => {
    const storage = await openStorage(t), old = openServer(storage), current = openServer(storage), playerKey = newKey();
    const first = await old.enter({ solo: true, playerKey });
    const second = await current.enter({ solo: true, playerKey });
    old.run('command', buyIce(first));
    await old.closeAll();
    assert.throws(() => old.run('sync', at(first)), isClosed);
    const { score } = current.run('command', buyIce(second)).player;
    await current.leave(second);
    assert.equal((await current.enter({ solo: true, playerKey })).player.score, score);
});

test('a failed write keeps the session open and is written later', async t => {
    const storage = await openStorage(t), playerKey = newKey();
    let isDown = false;
    const sessions = openServer({ ...storage, saveProgress: (...args) => isDown ? Promise.reject(new Error('down')) : storage.saveProgress(...args) });
    t.mock.method(console, 'error', () => {});
    const sea = await sessions.enter({ solo: true, playerKey });
    isDown = true;
    const { score } = sessions.run('command', buyIce(sea)).player;
    await assert.rejects(sessions.leave(sea), /down/);
    assert.equal(sessions.run('sync', at(sea)).player.score, score);
    isDown = false;
    await sessions.leave(sea);
    assert.equal((await storage.loadProgress(await storage.signIn(playerKey))).state.score, score);
});

// Gömülü veritabanı ilk açılışta diske yaklaşık bin dosya yazar; genelde birkaç saniye sürer.
const SERVER_START_LIMIT_MS = 90_000;

test('rooms and progress survive a server that stops without warning', async t => {
    const folder = mkdtempSync(join(tmpdir(), 'tekne-voli-'));
    let child, base;
    async function start() {
        child = spawn(process.execPath, [join(__dirname, '../server.cjs')], {
            env: { ...process.env, PORT: '0', HOST: '127.0.0.1', DATABASE_URL: '', DATABASE_DIR: join(folder, 'db') }, stdio: ['ignore', 'pipe', 'inherit']
        });
        let timer;
        const port = await new Promise((resolve, reject) => {
            timer = setTimeout(() => reject(new Error(`Sunucu ${SERVER_START_LIMIT_MS / 1000} saniyede açılmadı. Disk yavaş olabilir; bkz. docs/gelistirme.md, Testler.`)), SERVER_START_LIMIT_MS);
            child.once('exit', code => reject(new Error('Sunucu kapandı: ' + code)));
            child.stdout.on('data', chunk => { const match = String(chunk).match(/localhost:(\d+)/); if (match) resolve(match[1]); });
        }).finally(() => clearTimeout(timer));
        base = `http://127.0.0.1:${port}/api/`;
    }
    const stop = () => new Promise(resolve => { child.once('exit', resolve); child.kill('SIGKILL'); });
    t.after(async () => {
        if (child.exitCode === null && child.signalCode === null) await stop();
        rmSync(folder, { recursive: true, force: true });
    });
    async function post(action, body, status = 200) {
        const response = await fetch(base + action, { method: 'POST', body: JSON.stringify(body) });
        assert.equal(response.status, status, await response.clone().text());
        return response.json();
    }
    const playerKey = newKey();
    await start();
    const room = await post('room', { create: true, name: 'Poyraz', playerKey });
    const { player } = await post('command', buyIce(room));
    // Kayıt yanıttan hemen sonra arka planda yazılır.
    await new Promise(resolve => setTimeout(resolve, 500));
    await stop();
    await start();
    await post('sync', at(room), 410);
    const returned = await post('room', { code: room.code, name: 'Poyraz', playerKey });
    assert.equal(returned.player.score, player.score);
    assert.deepEqual([returned.shoalPositions, returned.stocks], [room.shoalPositions, room.stocks]);
});
