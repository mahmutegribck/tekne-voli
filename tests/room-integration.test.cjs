'use strict';
const { after, before, test } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { randomBytes } = require('node:crypto');
const { join } = require('node:path');
const { isNearby } = require('./game-rules.cjs');

// Boş bir portta kendi sunucusunu açar; başka bir sunucuyu sınamak için TEST_BASE_URL verilir.
let base = process.env.TEST_BASE_URL, server;
before(async () => {
    if (base) return;
    server = spawn(process.execPath, [join(__dirname, '../server.cjs')], {
        env: { ...process.env, PORT: '0', HOST: '127.0.0.1', DATABASE_DIR: 'memory://' }, stdio: ['ignore', 'pipe', 'inherit']
    });
    base = await new Promise((resolve, reject) => {
        let output = '';
        server.stdout.on('data', chunk => {
            output += chunk;
            const port = output.match(/localhost:(\d+)\s/)?.[1];
            if (port) resolve(`http://127.0.0.1:${port}`);
        });
        server.on('error', reject);
        server.on('exit', code => reject(new Error(`Sunucu açılmadı (çıkış kodu ${code})`)));
    });
}, { timeout: 10000 });
after(() => server?.kill());

const newKey = () => randomBytes(24).toString('hex');
// Anahtar verilmezse her giriş başka bir oyuncudur.
async function post(action, body, status = 200) {
    if (action === 'room') body = { playerKey: newKey(), ...body };
    const response = await fetch(`${base}/api/${action}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(10000)
    });
    assert.equal(response.status, status, await response.clone().text());
    return response.json();
}
const session = room => ({ code: room.code, token: room.token });
// Yeni oyuncu limandadır; istekler teknenin yerini de taşır.
const boatOf = ({ player }) => ({ position: [player.boatX, player.boatY], angle: 0, net: [] });

test('malformed request targets return 400 and the server stays available', async () => {
    const { request } = require('node:http');
    const result = await new Promise((resolve, reject) => {
        const req = request(new URL(base), { path: '//[', timeout: 10000 }, response => {
            let body = '';
            response.setEncoding('utf8');
            response.on('data', chunk => { body += chunk; });
            response.on('end', () => resolve({ status: response.statusCode, body }));
        });
        req.on('error', reject);
        req.on('timeout', () => req.destroy(new Error('Request timed out')));
        req.end();
    });
    assert.equal(result.status, 400);
    assert.equal(typeof JSON.parse(result.body).error, 'string');
    const room = await post('room', { create: true, name: 'Recovery test' });
    await post('leave', session(room));
});

test('room creation and joining require a boat name', async () => {
    const room = await post('room', { create: true, name: 'Room host' });
    try {
        for (const name of [undefined, '   ', '\u00a0\t', 123]) {
            await post('room', { create: true, name }, 400);
            await post('room', { code: room.code, name }, 400);
        }
    } finally {
        await post('leave', session(room));
    }
});

test('nearby motion keeps school indices and omits distant animation data', async () => {
    const room = await post('room', { create: true, name: 'Nearby test' });
    try {
        const { boatX, boatY } = room.player;
        const nearby = await post('sync', { ...session(room), ...boatOf(room) });
        assert.deepEqual(nearby.motion.map(Boolean), room.shoals.map(shoal => isNearby([boatX, boatY], shoal)));
        assert.ok(nearby.motion.some(Boolean));
        assert.ok(JSON.stringify(nearby.motion).length < JSON.stringify(room.motion).length / 2);
        assert.deepEqual(nearby.stocks, room.stocks);
    } finally {
        await post('leave', session(room));
    }
});

test('a boat name is unique in each room and progress returns only to the browser that made it', async () => {
    const playerKey = newKey();
    await post('room', { create: true, name: 'IŞIK', playerKey: 'kısa' }, 400);
    const first = await post('room', { create: true, name: 'IŞIK', playerKey });
    const other = await post('room', { create: true, name: 'ışık' });
    let activeOther = other;
    try {
        const { score } = first.player;
        const duplicate = await post('room', { code: first.code, name: ' ışık ' }, 409);
        assert.match(duplicate.error, /zaten kullanılıyor/);
        const forged = { score: 1e9, player: { score: 1e9 }, progress: '{"boatLengthMeters":18,"score":1000000000}', progressRevision: 9 };
        const ice = { ...session(first), ...boatOf(first), ...forged, type: 'buyIce', args: {}, sequence: 1 };
        const { cost, player } = await post('command', ice);
        assert.equal(player.score, score - cost);
        assert.equal((await post('command', ice)).player.score, score - cost, 'a repeated request is not charged twice');
        await post('command', { ...ice, sequence: 2, type: 'sell', args: { expected: 1 } }, 409);
        await post('leave', { ...session(first), ...forged });
        const impostor = await post('room', { code: first.code, name: 'ışık' });
        assert.equal(impostor.player.score, score, 'knowing the name does not give the progress');
        await post('leave', session(impostor));
        const abandoned = await post('room', { code: first.code, name: 'ışık', playerKey });
        const returned = await post('room', { code: first.code, name: 'Yeni ad', playerKey });
        await post('sync', { ...session(abandoned), ...boatOf(abandoned) }, 410);
        assert.deepEqual([returned.player.score, returned.player.boatLengthMeters], [score - cost, 8]);
        await post('reset', { playerKey });
        await post('sync', { ...session(returned), ...boatOf(returned) }, 410);
        const reset = await post('room', { code: first.code, name: 'ışık', playerKey });
        assert.equal(reset.player.score, score);
        assert.deepEqual(reset.fishStocks, returned.fishStocks);
        await post('leave', session(reset));
        await post('leave', session(other));
        activeOther = null;
        activeOther = await post('room', { code: other.code, name: 'ışık' });
        assert.equal(activeOther.player.score, score);
    } finally {
        if (activeOther) await post('leave', session(activeOther));
    }
});

test('two players share moving fish, see each other and cannot forge their boats', async () => {
    const first = await post('room', { create: true, name: 'Motion test A' });
    const second = await post('room', { code: first.code, name: 'Motion test B' });
    try {
        assert.deepEqual(first.shoals, second.shoals);
        const reserveShoals = first.shoals.filter(row => row[6] === true);
        assert.equal(reserveShoals.length, 3);
        for (const [species, , , amount] of reserveShoals) {
            assert.ok(species === 'lufer' ? amount >= 5000 && amount <= 10000 : species === 'torik' && amount >= 500 && amount <= 600);
        }
        const boat = boatOf(first), [x, y] = boat.position;
        const forged = { length: 18, lampLevel: 3, paint: 'mavi', netSpecies: ['torik'] };
        for (const position of [null, ['1', 2], [-1, 5], [1, 2, 3]]) await post('sync', { ...session(first), ...boat, position }, 400);
        const a = await post('sync', { ...session(first), ...boat, ...forged });
        const b = await post('sync', { ...session(second), ...boat });
        const [peer] = b.players;
        assert.deepEqual([b.count, b.players.length], [2, 1]);
        assert.deepEqual([peer.length, peer.lampLevel, peer.paint, peer.netSpecies], [8, 0, null, ['sardalya']]);
        const id = a.motion.findIndex(Boolean);
        for (let i = 0; i < 24; i++) {
            const before = a.motion[id].fish[i], after = b.motion[id].fish[i];
            assert.ok(Math.hypot(after[0]-before[0], after[1]-before[1]) < 100, 'peer sees the same continuing trajectory');
        }
        const jump = await post('sync', { ...session(first), ...boat, position: [x - 9000, y] });
        assert.deepEqual([jump.corrected, jump.player.boatX, jump.player.fuel], [true, x, a.player.fuel]);
        assert.deepEqual((await post('sync', { ...session(second), ...boat })).players[0].position, [x, y]);
        const points = [[x-9, y-9], [x+9, y-9], [x, y]];
        await post('capture', { ...session(first), ...boat, haul: 1, points, closedAt: Date.now() }, 400);
        const claimed = await post('catch', { ...session(first), ...boat, sequence: 1, portion: 1, claims: [[id, 1000]], closedAt: 1 });
        assert.deepEqual([claimed.accepted, claimed.report], [{}, null], 'a catch requires a net closed on the server');
    } finally {
        await post('leave', session(first));
        await post('leave', session(second));
    }
});

test('net damage and the lamp are shared with peers, and a client cannot start an attack itself', async () => {
    const first = await post('room', { create: true, name: 'Predator test A' });
    const second = await post('room', { code: first.code, name: 'Predator test B' });
    try {
        const boat = boatOf(first), [x, y] = boat.position, points = [[x-9, y-9], [x+9, y-9], [x, y]];
        const pack = [3, [[x, y, 1.5], [x + 20, y, 1]]];
        await post('sync', { ...session(first), ...boat, net: points, predators: [pack], tears: [2, 99], bites: [[1, x, y, 1]] });
        const peer = await post('sync', { ...session(second), ...boat, predators: [pack] });
        assert.deepEqual([peer.attack, peer.players[0].predators], [null, []]);
        assert.deepEqual([peer.players[0].tears, peer.players[0].bites], [[2], [[1, x, y, 1]]]);
        for (const [sent, seen] of [[true, true], [false, false], ['yes', null], [undefined, null]]) {
            await post('sync', { ...session(first), ...boat, lamp: sent });
            assert.equal((await post('sync', { ...session(second), ...boat })).players[0].lamp, seen);
        }
    } finally {
        await post('leave', session(first));
        await post('leave', session(second));
    }
});

test('a patrol fine comes from the balance the server knows', async () => {
    const room = await post('room', { create: true, name: 'Patrol test' });
    try {
        const { score } = room.player;
        await post('patrol', { ...session(room), ...boatOf(room), reserve: 'yok', haul: 1 }, 400);
        const request = { ...session(room), ...boatOf(room), reserve: 'koyun-bati', haul: 1, balance: 0 };
        const { caught, fine, player } = await post('patrol', request);
        assert.deepEqual([fine, player.score], caught ? [score / 4, score * 3 / 4] : [0, score]);
        const again = await post('patrol', request);
        assert.deepEqual([again.caught, again.fine, again.player.score], [caught, fine, player.score]);
    } finally {
        await post('leave', session(room));
    }
});

test('a single player sea needs a player key and cannot be joined', async () => {
    await post('room', { solo: true, playerKey: null }, 400);
    const sea = await post('room', { solo: true });
    assert.match(sea.code, /^1/);
    await post('room', { code: sea.code, name: 'Davetsiz' }, 404);
    await post('leave', session(sea));
});
