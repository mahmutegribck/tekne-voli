'use strict';

const { createServer } = require('node:http');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { randomInt, randomUUID } = require('node:crypto');
const shoals = require('./room-shoals.json');
const roomRules = require('./room-rules.js');

const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const rooms = new Map();
const roomLimit = 250;
const playerLimit = 8;
const playerTimeout = 60_000;
const roomTimeout = 10 * 60_000;
const assets = new Map([
    ['/', ['index.html', 'text/html; charset=utf-8']],
    ['/index.html', ['index.html', 'text/html; charset=utf-8']],
    ['/marmara_vector_data.js', ['marmara_vector_data.js', 'text/javascript; charset=utf-8']],
    ['/multiplayer.js', ['multiplayer.js', 'text/javascript; charset=utf-8']],
    ['/room-rules.js', ['room-rules.js', 'text/javascript; charset=utf-8']]
]);

function reply(response, status, data) {
    response.writeHead(status, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff'
    });
    response.end(JSON.stringify(data));
}

function prune(now) {
    for (const [code, room] of rooms) {
        for (const [token, player] of room.players) {
            if (now - player.seenAt > playerTimeout) room.players.delete(token);
        }
        if (!room.players.size && now - room.activeAt > roomTimeout) rooms.delete(code);
    }
}

function validPoint(point) {
    return Array.isArray(point) && point.length === 2
        && Number.isFinite(point[0]) && point[0] >= 0 && point[0] <= 60_000
        && Number.isFinite(point[1]) && point[1] >= 0 && point[1] <= 61_815;
}

function stockSnapshot(room, now) {
    const stocks = room.stocks.map((stock, index) => {
        if (stock.restockAt && stock.restockAt <= now) {
            stock.amount = shoals[index][3];
            stock.restockAt = 0;
            room.stockRevision++;
        }
        return stock.amount;
    });
    return { stocks, stockRevision: room.stockRevision };
}

function snapshot(room, player, now) {
    return {
        players: [...room.players.values()]
            .filter(other => other !== player && other.boat && now - other.seenAt < 12_000)
            .map(other => ({ id: other.id, name: other.name, ...other.boat })),
        count: [...room.players.values()].filter(other => now - other.seenAt < 12_000).length,
        ...stockSnapshot(room, now)
    };
}

async function readBody(request) {
    let body = '';
    request.setEncoding('utf8');
    for await (const chunk of request) {
        body += chunk;
        if (body.length > 32_768) throw new Error('body limit');
    }
    const data = JSON.parse(body);
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('invalid body');
    return data;
}

function addPlayer(response, body, now) {
    const name = typeof body.name === 'string' ? body.name.trim().replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 20) : '';
    const token = randomUUID();
    let code = typeof body.code === 'string' ? body.code.trim().toUpperCase() : '';
    let room = rooms.get(code);
    if (body.create === true) {
        if (rooms.size >= roomLimit) return reply(response, 503, { error: 'Oda kapasitesi dolu.' });
        do {
            code = Array.from({ length: 6 }, () => alphabet[randomInt(alphabet.length)]).join('');
        } while (rooms.has(code));
        room = {
            players: new Map(),
            activeAt: now,
            stockRevision: 0,
            stocks: shoals.map(row => ({ amount: row[3], restockAt: 0 }))
        };
        rooms.set(code, room);
    }
    if (!room) return reply(response, 404, { error: 'Oda bulunamadı.' });
    if (room.players.size >= playerLimit) return reply(response, 409, { error: 'Oda dolu.' });

    const player = { id: randomUUID(), name: name || 'Balıkçı', seenAt: now, lastCatch: null };
    room.players.set(token, player);
    room.activeAt = now;
    return reply(response, 200, { code, token, shoals, ...snapshot(room, player, now) });
}

function syncBoat(response, room, player, body, now) {
    const { position, angle, length, net } = body;
    if (!validPoint(position) || !Number.isFinite(angle) || !Number.isInteger(length)
        || length < 8 || length > 12 || !Array.isArray(net) || net.length > 100 || !net.every(validPoint)) {
        return reply(response, 400, { error: 'Tekne durumu geçersiz.' });
    }
    player.boat = { position, angle, length, net };
    return reply(response, 200, snapshot(room, player, now));
}

function validHaulNet(points, position) {
    if (!Array.isArray(points) || points.length < 3 || points.length > 112 || !points.every(validPoint)) return false;
    let perimeter = 0;
    for (let i = 0; i < points.length; i++) {
        const [x, y] = points[i];
        const [nextX, nextY] = points[(i + 1) % points.length];
        perimeter += Math.hypot(nextX - x, nextY - y);
    }
    const [endX, endY] = points.at(-1);
    return perimeter <= 2050 && Math.hypot(endX - position[0], endY - position[1]) <= 100;
}

function netContains(x, y, points) {
    let inside = false;
    for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
        const [xi, yi] = points[i];
        const [xj, yj] = points[j];
        if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
}

function enclosedFish(id, points) {
    const [, x, y, initialStock, spreadRadius] = shoals[id];
    let count = 0;
    for (let index = 0; index < roomRules.fishPerSchool; index++) {
        const offset = roomRules.fishOffset(id, index, spreadRadius);
        if (netContains(x + offset.x, y + offset.y, points)) count++;
    }
    return Math.floor(initialStock * count / roomRules.fishPerSchool);
}

function landCatch(response, room, player, body, now) {
    const { sequence, claims, position, points } = body;
    if (player.lastCatch && sequence === player.lastCatch.sequence) {
        return reply(response, 200, player.lastCatch);
    }
    if (!Number.isSafeInteger(sequence) || sequence <= (player.lastCatch?.sequence ?? 0)
        || !validPoint(position) || !player.boat || !Array.isArray(claims) || claims.length > shoals.length) {
        return reply(response, 400, { error: 'Av isteği geçersiz.' });
    }
    const accepted = {};
    const seen = new Set();
    stockSnapshot(room, now);
    const hasNet = validHaulNet(points, position)
        && Math.hypot(position[0] - player.boat.position[0], position[1] - player.boat.position[1]) <= 500;
    for (const claim of hasNet ? claims : []) {
        if (!Array.isArray(claim)) continue;
        const [id, amount] = claim;
        if (!Number.isInteger(id) || id < 0 || id >= shoals.length || seen.has(id)
            || !Number.isSafeInteger(amount) || amount <= 0) continue;
        seen.add(id);
        const [species] = shoals[id];
        const stock = room.stocks[id];
        const landed = Math.min(amount, stock.amount, enclosedFish(id, points));
        if (!landed) continue;
        stock.amount -= landed;
        room.stockRevision++;
        if (!stock.amount) stock.restockAt = now + 90_000;
        accepted[species] = (accepted[species] ?? 0) + landed;
    }
    player.lastCatch = { sequence, accepted, ...stockSnapshot(room, now) };
    return reply(response, 200, player.lastCatch);
}

const server = createServer(async (request, response) => {
    const path = (request.url || '').split('?')[0];
    if (request.method === 'GET' && assets.has(path)) {
        const [file, type] = assets.get(path);
        response.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-cache' });
        response.end(readFileSync(join(__dirname, file)));
        return;
    }
    if (request.method !== 'POST' || !['/api/room', '/api/sync', '/api/catch', '/api/leave'].includes(path)) {
        return reply(response, 404, { error: 'Sayfa bulunamadı.' });
    }
    if (request.headers['sec-fetch-site'] === 'cross-site') {
        return reply(response, 403, { error: 'İstek reddedildi.' });
    }
    let body;
    try {
        body = await readBody(request);
    } catch {
        return reply(response, 400, { error: 'İstek okunamadı.' });
    }
    const now = Date.now();
    if (path === '/api/room') {
        prune(now);
        return addPlayer(response, body, now);
    }
    const room = rooms.get(body.code);
    const player = room?.players.get(body.token);
    if (!player || now - player.seenAt > playerTimeout) {
        return reply(response, 410, { error: 'Oturum sona erdi. Odaya yeniden katıl.' });
    }
    if (path === '/api/leave') {
        room.players.delete(body.token);
        return reply(response, 200, {});
    }
    player.seenAt = room.activeAt = now;
    if (path === '/api/sync') return syncBoat(response, room, player, body, now);
    return landCatch(response, room, player, body, now);
});

setInterval(() => prune(Date.now()), 30_000).unref();
const port = Number(process.env.PORT ?? 3000);
server.listen(port, process.env.HOST ?? '0.0.0.0', () => {
    console.log('Tekne Voli http://localhost:' + server.address().port);
});
