'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const openDatabase = require('../server/database.cjs');
const createAccounts = require('../server/accounts.cjs');
const createStorage = require('../server/storage.cjs');

const newKey = () => randomBytes(24).toString('hex');
const home = { address: '10.0.0.1', secure: true };

async function setup(t) {
    const database = await openDatabase({ url: process.env.TEST_DATABASE_URL, directory: 'memory://' });
    t.after(() => database.close());
    const storage = createStorage(database), accounts = createAccounts({ storage });
    const username = `reis_${randomBytes(6).toString('hex')}`;
    return { storage, username, run: (action, playerKey, fields, client = home) => accounts.run(action, { playerKey, ...fields }, client) };
}

test('an account keeps the guest progress, opens it on another device and gives the guest back on logout', async t => {
    const { storage, username, run } = await setup(t), phone = newKey(), laptop = newKey(), password = 'gizli parola';
    const player = await storage.signIn(phone), laptopGuest = await storage.signIn(laptop);
    await run('register', phone, { username: ` ${username.toUpperCase()} `, password });
    assert.equal(await storage.signIn(phone), player, 'hesap açmak ilerlemeyi değiştirmez');
    await assert.rejects(run('register', phone, { username: `${username}2`, password }), { status: 409 });
    await assert.rejects(run('register', laptop, { username, password }), { status: 409 });
    assert.equal(await storage.signIn(laptop), laptopGuest);

    await assert.rejects(run('login', laptop, { username, password: 'yanlış parola' }), { status: 401 });
    await assert.rejects(run('login', laptop, { username: `${username}x`, password }), { status: 401 });
    assert.deepEqual(await run('account', laptop), { username: null });
    await run('login', laptop, { username, password });
    assert.deepEqual([await storage.signIn(laptop), await run('account', laptop)], [player, { username }]);
    await run('logout', laptop);
    assert.equal(await storage.signIn(laptop), laptopGuest);
    await run('logout', phone);
    assert.notEqual(await storage.signIn(phone), player, 'hesaptan çıkan tarayıcı ona parolasız ulaşamaz');
});

test('passwords need a secure connection and guessing is limited for each address and each name', async t => {
    const { username, run } = await setup(t), key = newKey(), password = 'gizli parola';
    await assert.rejects(run('login', key, { username, password }, { address: 'a', secure: false }), { status: 403 });
    for (const bad of [{ username: 'ab' }, { username: 'çağrı' }, { password: 'kısa' }, { password: 'x'.repeat(73) }, { password: 12345678 }]) {
        await assert.rejects(run('register', key, { username, password, ...bad }), { status: 400 });
    }
    // Adres değiştirmek aynı hesaba daha çok deneme hakkı vermez.
    const results = await Promise.allSettled(Array.from({ length: 21 }, (_, i) => run('login', key, { username, password }, { address: `b${i}`, secure: true })));
    assert.deepEqual(results.map(({ reason }) => reason.status), [...Array(20).fill(401), 429]);
});
