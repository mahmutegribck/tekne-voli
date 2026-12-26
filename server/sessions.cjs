'use strict';

const { randomInt, randomUUID } = require('node:crypto');

const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const roomLimit = 250;
const activeRoomWindow = 10 * 60_000;
// Tarayıcı, uzun süre arka planda kalan sekmeyi dakikada bir çalıştırır; oyuncu bu arada odadan düşmemelidir.
const playerTimeout = 150_000;
// Tek oyunculuda başkası beklemez; arka plandaki sekme daha uzun süre açık kalır.
const soloTimeout = 10 * 60_000;
// Bu kadar gün kimsenin girmediği oda silinir.
const roomLifetimeDays = 30;
// Seyirde yalnızca konum ve yakıt değişir; her istekte veritabanına yazılmaz.
const progressSaveInterval = 3000;
const roomTouchInterval = 60 * 60_000;

const reject = (message, status) => { throw Object.assign(new Error(message), { status }); };
const nameKey = name => name.replace(/[A-ZÇĞİÖŞÜ]/g, letter => letter.toLocaleLowerCase('tr'));

// Açık odalar ve oturumlar. İlerleme bütün denizlerde ortak olduğundan her oyuncunun tek açık oturumu vardır.
// Oyun bellekte yürür; ilerleme ve ortak odaların stoku storage ile saklanır.
module.exports = function createSessions({ engine, storage, initialState }) {
    const rooms = new Map();
    const sessions = new Map(); // oyuncu kimliği -> oturum
    const turns = new Map();
    let isClosing = false;

    // Aynı oyuncunun giriş, çıkış ve sıfırlama işlemleri sırayla yürür; giriş, öncekinin kaydını eksik okumaz.
    function inTurn(playerId, task) {
        const result = (turns.get(playerId) ?? Promise.resolve()).then(task);
        const settled = result.catch(() => {}).then(() => { if (turns.get(playerId) === settled) turns.delete(playerId); });
        turns.set(playerId, settled);
        return result;
    }

    function attach(session) {
        const { room, token, player, playerId } = session;
        rooms.set(room.code, room);
        room.players.set(token, player);
        sessions.set(playerId, session);
    }
    function detach({ room, token, playerId }, isReturning = false) {
        engine.removePlayer(room, token, Date.now(), isReturning || isClosing);
        if (room.solo) rooms.delete(room.code);
        sessions.delete(playerId);
    }

    // Yazma sürerken gelen istek, o biter bitmez en son durumla bir kez daha yazar.
    function saveProgress(session) {
        session.savedAt = Date.now();
        session.changed = true;
        session.saving ??= write(session);
        return session.saving;
    }
    async function write(session) {
        try {
            while (session.changed && session.version !== null) {
                session.changed = false;
                session.version = await storage.saveProgress(session.playerId, session.player.state, session.version);
            }
        } catch (error) {
            session.changed = true;
            throw error;
        } finally {
            session.saving = null;
        }
        // Oyuncu başka bir sunucuda oyuna girmiş; buradaki oturumu eskidir.
        if (session.version === null && sessions.get(session.playerId) === session) detach(session);
    }
    const saveInBackground = session => saveProgress(session)
        .catch(error => console.error('İlerleme yazılamadı:', error.message));

    // Yalnızca inTurn içinde çağrılır. Kayıt yazılamazsa oturum açık kalır, ilerleme kaybolmaz.
    // isReturning: oyuncu aynı odaya yeniden giriyor.
    async function close(session, isReturning = false) {
        if (!session || sessions.get(session.playerId) !== session) return;
        detach(session, isReturning);
        try {
            await saveProgress(session);
        } catch (error) {
            attach(session);
            throw error;
        }
    }

    const roomState = ({ shoals, stocks, stockRevision, openLevel }) => ({
        shoals, stockRevision, openLevel, stocks: stocks.map(({ motion, ...stock }) => stock)
    });
    async function saveRoom(room) {
        if (room.saving) return;
        const { stockRevision, openLevel } = room;
        room.saving = true;
        try {
            await storage.saveRoom(room.code, roomState(room));
            Object.assign(room, { savedRevision: stockRevision, savedOpenLevel: openLevel, savedAt: Date.now() });
        } finally {
            room.saving = false;
        }
    }
    const isRoomChanged = room => room.stockRevision !== room.savedRevision || room.openLevel !== room.savedOpenLevel
        || (room.players.size > 0 && Date.now() - room.savedAt > roomTouchInterval);

    function randomCode(prefix = '') {
        return prefix + Array.from({ length: 6 - prefix.length }, () => alphabet[randomInt(alphabet.length)]).join('');
    }
    async function createSharedRoom() {
        const now = Date.now();
        const active = [...rooms.values()].filter(room => !room.solo && now - room.activeAt <= activeRoomWindow);
        if (active.length >= roomLimit) reject('Oda kapasitesi dolu.', 503);
        await storage.deleteUnusedRooms(roomLifetimeDays);
        let room;
        do room = engine.createRoom(randomCode(), now);
        while (!await storage.createRoom(room.code, roomState(room)));
        Object.assign(room, { savedRevision: room.stockRevision, savedOpenLevel: room.openLevel, savedAt: now });
        rooms.set(room.code, room);
        return room;
    }
    // Tek oyunculu denizin kodundaki 1 rakamı katılma formunda geçersizdir; bu oda saklanmaz.
    function createSoloRoom() {
        let code;
        do code = randomCode('1'); while (rooms.has(code));
        return Object.assign(engine.createRoom(code, Date.now()), { solo: true });
    }
    // Bellekte olmayan oda veritabanından açılır.
    async function openRoom(code) {
        if (!/^[A-HJ-NP-Z2-9]{6}$/.test(code)) reject('Oda bulunamadı.', 404);
        while (!rooms.has(code)) {
            const state = await storage.loadRoom(code);
            if (!state) reject('Oda bulunamadı.', 404);
            if (rooms.has(code)) break;
            rooms.set(code, Object.assign(engine.createRoom(code, Date.now()), state,
                { savedRevision: state.stockRevision, savedOpenLevel: state.openLevel, savedAt: Date.now() }));
        }
        return rooms.get(code);
    }
    function requireSeat(room, name, playerId) {
        const others = [...room.players.values()].filter(player => player.playerId !== playerId);
        if (others.some(player => nameKey(player.name) === nameKey(name))) reject('Bu tekne adı odada zaten kullanılıyor.', 409);
        if (others.length >= engine.playerLimit) reject('Oda dolu.', 409);
    }

    function requirePlayerKey({ playerKey }) {
        if (typeof playerKey !== 'string' || !/^[a-f0-9]{48}$/.test(playerKey)) reject('Oyuncu anahtarı geçersiz. Sayfayı yenile.', 400);
        return playerKey;
    }

    // Oyun sonradan başka bir sekmede açıldıysa kopan sekme onu kapatamaz; yoksa iki sekme birbirini sürekli düşürür.
    // Yanıtı kaybolan yeniden giriş aynı anahtarla yinelenebilir.
    function requireResumable(playerId, resume) {
        const open = sessions.get(playerId);
        if (!open || isExpired(open, Date.now()) || open.token === resume || open.resumedFrom === resume) return;
        reject('Oyun başka bir yerde açık.', 409);
    }

    // resume: aynı denize yeniden giren istemcinin kopan oturumunun anahtarı.
    // solo: tek oyunculu deniz, create: yeni oda, yoksa code ile var olan oda. Oyuncunun önceki oturumu kapanır.
    async function enter(body) {
        if (isClosing) reject('Sunucu yeniden başlatılıyor. Birazdan tekrar dene.', 503);
        const resume = typeof body.resume === 'string' ? body.resume : null;
        const solo = body.solo === true, create = body.create === true;
        const name = !solo && typeof body.name === 'string' ? body.name.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 20) : '';
        if (!solo && !name) reject('Tekne adını gir.', 400);
        const code = typeof body.code === 'string' ? body.code.trim().toUpperCase() : '';
        const playerKey = requirePlayerKey(body);
        // Girilemeyecek oda için açık oturum kapanmaz.
        if (!solo && !create) await openRoom(code);
        const playerId = await storage.signIn(playerKey);
        return inTurn(playerId, async () => {
            if (resume) requireResumable(playerId, resume);
            if (!solo && !create) requireSeat(await openRoom(code), name, playerId);
            const previous = sessions.get(playerId);
            await close(previous, !solo && !create && previous?.room.code === code);
            const saved = await storage.loadProgress(playerId);
            const state = saved.state ?? initialState(Date.now());
            // Hemen yazmak kaydı bu sunucuya geçirir; başka sunucuda açık kalan oturum artık yazamaz.
            const version = await storage.saveProgress(playerId, state, saved.version);
            if (version === null) reject('Kaydın başka bir yerde açılıyor. Tekrar dene.', 409);

            const room = solo ? createSoloRoom() : create ? await createSharedRoom() : await openRoom(code);
            if (!solo) requireSeat(room, name, playerId);
            const token = randomUUID(), now = Date.now();
            const player = engine.addPlayer(room, token, { id: randomUUID(), name }, now, state);
            player.playerId = playerId;
            const session = { playerId, room, token, player, version, resumedFrom: resume, saving: null };
            attach(session);
            void saveInBackground(session);
            storage.recordVisit(playerId).catch(error => console.error('Günlük giriş yazılamadı:', error.message));
            return { code: room.code, token, solo, shoals: room.shoals, ...engine.snapshot(room, player, now) };
        });
    }

    function findSession({ code, token }) {
        const player = rooms.get(code)?.players.get(token);
        const session = player && sessions.get(player.playerId);
        if (!session || isExpired(session, Date.now())) reject('Bağlantı yenileniyor. Birazdan tekrar dene.', 410);
        return session;
    }
    const isExpired = ({ room, player }, now) => now - player.seenAt > (room.solo ? soloTimeout : playerTimeout);

    function run(action, body) {
        const session = findSession(body), now = Date.now();
        const data = engine.runAction(session.room, session.player, action, body, now);
        if (action !== 'sync' || now - session.savedAt >= progressSaveInterval) void saveInBackground(session);
        saveAuctionParties(session.room);
        return data;
    }

    // Mezat, isteği göndermeyen oyuncuların da parasını ve balığını değiştirir.
    function saveAuctionParties(room) {
        for (const player of room.players.values()) {
            if (!player.unsaved) continue;
            player.unsaved = false;
            const session = sessions.get(player.playerId);
            if (session) void saveInBackground(session);
        }
    }

    async function leave(body) {
        const session = findSession(body);
        await inTurn(session.playerId, () => close(session));
        return {};
    }

    async function reset(body) {
        const playerId = await storage.signIn(requirePlayerKey(body));
        await inTurn(playerId, async () => {
            await close(sessions.get(playerId));
            await storage.deleteProgress(playerId);
        });
        return {};
    }

    // Süresi dolan oturumları kapatır, değişen odaları yazar, boş odaları bellekten çıkarır.
    async function maintain() {
        const now = Date.now(), tasks = [];
        for (const session of sessions.values()) {
            if (isExpired(session, now)) tasks.push(inTurn(session.playerId, () => isExpired(session, Date.now()) && close(session)));
        }
        for (const room of rooms.values()) {
            if (room.solo) continue;
            tasks.push((async () => {
                if (isRoomChanged(room)) await saveRoom(room);
                if (!room.players.size && !isRoomChanged(room) && !room.saving) rooms.delete(room.code);
            })());
        }
        for (const { reason } of await Promise.allSettled(tasks)) if (reason) console.error('Kayıt yazılamadı:', reason.message);
    }

    async function closeAll() {
        isClosing = true;
        const results = await Promise.allSettled([...sessions.values()].map(session => inTurn(session.playerId, () => close(session))));
        for (const { reason } of results) if (reason) console.error('İlerleme yazılamadı:', reason.message);
        await maintain();
    }

    return { enter, run, leave, reset, maintain, closeAll };
};
