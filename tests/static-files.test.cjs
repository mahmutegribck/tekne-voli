'use strict';

const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { readdirSync, readFileSync } = require('node:fs');
const { request } = require('node:http');
const { join } = require('node:path');
const { after, before, test } = require('node:test');

const root = join(__dirname, '..');
const client = join(root, 'client');
let child, port;

before(async () => {
    child = spawn(process.execPath, ['server.cjs'], {
        cwd: root,
        env: { ...process.env, PORT: '0', HOST: '127.0.0.1', DATABASE_DIR: 'memory://' },
        stdio: ['ignore', 'pipe', 'ignore']
    });
    port = await new Promise((resolve, reject) => {
        child.once('error', reject);
        child.once('exit', code => reject(new Error('Sunucu kapandı: ' + code)));
        child.stdout.on('data', chunk => {
            const match = String(chunk).match(/localhost:(\d+)/);
            if (match) resolve(match[1]);
        });
    });
});
after(() => child.kill());

// fetch, ../ içeren yolları göndermeden önce sadeleştirir; bu yüzden http.request kullanılır.
function get(path) {
    return new Promise((resolve, reject) => {
        const req = request({ host: '127.0.0.1', port, path, timeout: 10000 }, response => {
            const chunks = [];
            response.on('data', chunk => chunks.push(chunk));
            response.on('end', () => resolve({
                status: response.statusCode, type: response.headers['content-type'], body: Buffer.concat(chunks)
            }));
        });
        req.on('timeout', () => req.destroy(new Error('Zaman aşımı: ' + path)));
        req.on('error', reject);
        req.end();
    });
}

test('every local file linked from index.html is served', async () => {
    const html = readFileSync(join(client, 'index.html'), 'utf8');
    const links = [...html.matchAll(/<(?:script|link)\b[^>]*?\s(?:src|href)="([^"]+)"/g)].map(match => match[1])
        .filter(link => !/^(?:[a-z]+:|\/\/)/i.test(link));
    assert.ok(links.includes('src/main.js'));
    for (const link of links) assert.equal((await get('/' + link)).status, 200, link);
});

test('every image, font, style sheet and shared file is served unchanged with its type', async () => {
    const groups = [
        ['client/assets/images', '/assets/images/', /./],
        ['client/assets/fonts', '/assets/fonts/', /\.woff2$/],
        ['client/assets/css', '/assets/css/', /./],
        ['client/styles', '/styles/', /./],
        ['shared', '/', /\.js$/],
        ['shared', '/shared/', /\.json$/]
    ];
    const types = { js: 'text/javascript', css: 'text/css', json: 'application/json', webp: 'image/webp', woff2: 'font/woff2' };
    for (const [folder, url, pattern] of groups) {
        const names = readdirSync(join(root, folder)).filter(name => pattern.test(name));
        assert.ok(names.length, folder);
        for (const name of names) {
            const { status, type, body } = await get(url + name);
            assert.equal(status, 200, url + name);
            assert.equal(type.split(';')[0], types[name.split('.').pop()], url + name);
            assert.ok(body.equals(readFileSync(join(root, folder, name))), url + name);
        }
    }
});

test('the health check answers once the game is ready', async () => {
    assert.equal((await get('/health')).status, 200);
});

test('files outside the public folders are not served', async () => {
    for (const path of [
        '/../package.json', '/assets/../../package.json', '/%2e%2e/package.json', '/assets/..%2f..%2fpackage.json',
        '/package.json', '/server/index.cjs', '/data/db/PG_VERSION', '/server/schema.sql', '/tailwind.config.cjs'
    ]) assert.equal((await get(path)).status, 404, path);
});
