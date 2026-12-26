'use strict';

const { createServer } = require('node:http');
const { readFileSync, readdirSync } = require('node:fs');
const { extname, join, relative, sep } = require('node:path');
const shoals = require('../shared/room-shoals.json');
const shoalSpots = require('../shared/shoal-spots.json');
const areas = require('../shared/fishing-reserves.json');
const rocks = require('../shared/rocks.json').flatMap(group => group.rocks);
const shoreLights = require('../shared/land.json').towns.map(({ light }) => light);
const fishingService = require('../shared/fishing-service.js');
const roomRules = require('../shared/room-rules.js');
const reefRules = require('../shared/reefs.js');
const fishSchoolSizes = require('../shared/fish-school-sizes.js');
const createReserveRules = require('../shared/reserves.js');
const createCaptainRules = require('../shared/captain-rules.js');
const createPlayerRules = require('../shared/player-rules.js');
const createDolphinRules = require('../shared/dolphin-rules.js');
const createAuctionRules = require('../shared/auction-rules.js');
const createRoomEngine = require('../shared/room-engine.js');
const gameConfig = require('../shared/game-config.json');
const { loadDepthGrid } = require('./depth-grid.cjs');
const openDatabase = require('./database.cjs');
const createAccounts = require('./accounts.cjs');
const createSessions = require('./sessions.cjs');
const createStorage = require('./storage.cjs');

const reserveRules = createReserveRules({ reefRules, areas });
const playerRules = createPlayerRules({ config: gameConfig, roomRules, captainRules: createCaptainRules({ config: gameConfig }) });
const engine = createRoomEngine({
    roomRules, reefRules, reserveRules, playerRules, dolphinRules: createDolphinRules({ config: gameConfig, roomRules }),
    auctionRules: createAuctionRules({ playerRules }), depthAt: loadDepthGrid(), fishingService, fishSchoolSizes, shoals, shoalSpots, rocks, shoreLights
});

const clientRoot = join(__dirname, '../client');
const sharedRoot = join(__dirname, '../shared');
// Yeni oyuncunun parası; pahalı içerikleri denemek için yerelde artırılır.
const startingBalance = Number(process.env.STARTING_BALANCE) || gameConfig.startingBalance;
const maintenanceInterval = 10_000;
const accountActions = ['account', 'register', 'login', 'logout'];
const contentTypes = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.webmanifest': 'application/manifest+json; charset=utf-8',
    '.webp': 'image/webp',
    '.woff2': 'font/woff2'
};
const assets = new Map();

// Türü tanımlı olmayan dosyalar sunulmaz.
function addAsset(url, file) {
    const type = contentTypes[extname(file)];
    if (type) assets.set(url, [file, type]);
}

// Dosyalar açılışta taranır; istek yolu hiçbir zaman dosya yoluna çevrilmez.
addAsset('/', join(clientRoot, 'index.html'));
addAsset('/index.html', join(clientRoot, 'index.html'));
addAsset('/game.webmanifest', join(clientRoot, 'game.webmanifest'));
for (const folder of ['src', 'styles', 'assets']) {
    for (const entry of readdirSync(join(clientRoot, folder), { recursive: true, withFileTypes: true })) {
        if (!entry.isFile()) continue;
        const file = join(entry.parentPath, entry.name);
        addAsset('/' + relative(clientRoot, file).split(sep).join('/'), file);
    }
}
// Ortak betikler kök adresten, JSON verileri /shared altından sunulur.
for (const name of readdirSync(sharedRoot)) {
    addAsset((name.endsWith('.js') ? '/' : '/shared/') + name, join(sharedRoot, name));
}

function reply(response, status, data) {
    response.writeHead(status, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff'
    });
    response.end(JSON.stringify(data));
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

// Render, isteği kendi vekil sunucusundan iletir; gerçek adres ve HTTPS bilgisi başlıklardadır. Parola şifresiz
// bağlantıdan yalnızca aynı bilgisayarda kabul edilir.
function clientOf({ headers, socket }) {
    const direct = socket.remoteAddress ?? '';
    const forwarded = process.env.RENDER ? headers['x-forwarded-for']?.split(',')[0].trim() : null;
    return {
        address: forwarded || direct,
        secure: process.env.RENDER ? headers['x-forwarded-proto'] === 'https' : ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(direct)
    };
}

async function handle(request, response) {
    let url;
    try {
        url = new URL(request.url || '/', 'http://localhost');
    } catch {
        return reply(response, 400, { error: 'İstek adresi geçersiz.' });
    }
    const path = url.pathname;
    if (request.method === 'GET' && assets.has(path)) {
        const [file, type] = assets.get(path);
        response.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-cache' });
        response.end(readFileSync(file));
        return;
    }
    // Render sunucunun açıldığını buradan anlar. Boştaki veritabanı uyanmasın diye sorgu çalıştırılmaz.
    if (request.method === 'GET' && path === '/health') {
        await ready;
        return reply(response, 200, {});
    }
    const action = path.startsWith('/api/') ? path.slice('/api/'.length) : '';
    if (request.method !== 'POST' || !(engine.actions.has(action) || accountActions.includes(action) || ['room', 'leave', 'reset'].includes(action))) {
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
    let sessions, accounts;
    try {
        ({ sessions, accounts } = await ready);
    } catch {
        return reply(response, 503, { error: 'Oyun sunucusu kullanılamıyor.' });
    }
    try {
        const data = action === 'room' ? await sessions.enter(body)
            : action === 'leave' ? await sessions.leave(body)
                : action === 'reset' ? await sessions.reset(body)
                    : accountActions.includes(action) ? await accounts.run(action, body, clientOf(request))
                        : sessions.run(action, body);
        return reply(response, 200, data);
    } catch (error) {
        if (!error.status) throw error;
        return reply(response, error.status, { error: error.message });
    }
}

// Beklenmeyen hata yalnızca o isteği düşürür; açık odalar bellekte durduğu için süreç kapanmamalıdır.
const server = createServer((request, response) => {
    handle(request, response).catch(error => {
        console.error('İstek işlenemedi:', error);
        if (response.headersSent) response.destroy();
        else reply(response, 500, { error: 'Sunucuda beklenmeyen bir hata oluştu.' });
    });
});

async function openGame() {
    const url = process.env.DATABASE_URL;
    if (!url && process.env.NODE_ENV === 'production') throw new Error('DATABASE_URL tanımlı değil.');
    const database = await openDatabase({ url, directory: process.env.DATABASE_DIR || join(__dirname, '../data/db') });
    const storage = createStorage(database);
    const sessions = createSessions({
        engine, storage, initialState: now => playerRules.initialState(now, startingBalance)
    });
    const timer = setInterval(() => void sessions.maintain(), maintenanceInterval);

    let closing = false;
    async function close() {
        if (closing) return;
        closing = true;
        clearInterval(timer);
        server.close();
        await sessions.closeAll();
        await database.close();
        process.exit(0);
    }
    for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => void close());
    return { sessions, accounts: createAccounts({ storage }) };
}

// Veritabanı port alındıktan sonra açılır; yanlışlıkla ikinci kez başlatılan sunucu yerel kayda dokunmaz.
const port = Number(process.env.PORT ?? 3000);
const ready = new Promise(resolve => { server.listen(port, process.env.HOST ?? '0.0.0.0', resolve); }).then(openGame);
ready.then(() => console.log('Tekne Voli http://localhost:' + server.address().port), error => {
    console.error('Sunucu başlatılamadı:', error);
    process.exit(1);
});
