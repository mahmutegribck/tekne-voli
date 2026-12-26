'use strict';

const { randomBytes, scrypt, timingSafeEqual } = require('node:crypto');
const { promisify } = require('node:util');

const attemptWindow = 5 * 60_000;
const attemptLimit = 20;
const derive = promisify(scrypt);
const hashOptions = { N: 32_768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };

const reject = (message, status) => { throw Object.assign(new Error(message), { status }); };

async function hashPassword(password) {
    const salt = randomBytes(16);
    return `${salt.toString('hex')}:${(await derive(password, salt, 32, hashOptions)).toString('hex')}`;
}
async function verifyPassword(password, stored) {
    const [salt, hash] = stored.split(':').map(part => Buffer.from(part, 'hex'));
    return timingSafeEqual(await derive(password, salt, hash.length, hashOptions), hash);
}

// Kullanıcı adı ve parolayla hesap: misafir kaydını hesaba bağlar, başka cihazda aynı kayıtla oynanır. Tarayıcının gizli
// anahtarı değişmez; giriş onu hesaba yönlendirir, çıkış yönlendirmeyi siler ve cihazın misafir kaydı geri gelir.
module.exports = function createAccounts({ storage }) {
    const attempts = new Map(); // adres ya da kullanıcı adı -> { startedAt, count }
    // Olmayan kullanıcıda da aynı süre harcanır; yanıt süresi adın kayıtlı olduğunu ele vermez.
    const unknownUser = hashPassword(randomBytes(16).toString('hex'));

    // Parola denemesini hem adres hem kullanıcı adı başına sınırlar.
    function countAttempt(keys, now) {
        for (const [key, { startedAt }] of attempts) if (now - startedAt >= attemptWindow) attempts.delete(key);
        for (const key of keys) {
            const entry = attempts.get(key) ?? { startedAt: now, count: 0 };
            entry.count++;
            attempts.set(key, entry);
        }
        if (keys.some(key => attempts.get(key).count > attemptLimit)) reject('Çok fazla deneme yapıldı. Birkaç dakika sonra tekrar dene.', 429);
    }

    function readCredentials(body, { address, secure }) {
        if (!secure) reject('Hesap işlemleri HTTPS gerektirir.', 403);
        const username = typeof body.username === 'string' ? body.username.trim().toLowerCase() : '', { password } = body;
        const length = typeof password === 'string' ? Buffer.byteLength(password) : 0;
        if (!/^[a-z0-9_]{3,24}$/.test(username) || length < 8 || length > 72) reject('Kullanıcı adını ve parolayı belirtilen biçimde gir.', 400);
        countAttempt([`address:${address}`, `user:${username}`], Date.now());
        return { username, password };
    }
    function requirePlayerKey({ playerKey }) {
        if (typeof playerKey !== 'string' || !/^[a-f0-9]{48}$/.test(playerKey)) reject('Oyuncu anahtarı geçersiz. Sayfayı yenile.', 400);
        return playerKey;
    }

    // client: { address, secure }, isteğin geldiği adres ve bağlantının şifreli olup olmadığı.
    const actions = {
        async account(body) {
            return { username: await storage.accountOf(requirePlayerKey(body)) };
        },
        async register(body, client) {
            const playerKey = requirePlayerKey(body), { username, password } = readCredentials(body, client);
            const result = await storage.createAccount(playerKey, username, await hashPassword(password));
            if (result === 'taken') reject('Bu kullanıcı adı kullanılıyor.', 409);
            if (result === 'signedIn') reject('Yeni hesap açmak için önce çıkış yap.', 409);
            return { username };
        },
        async login(body, client) {
            const playerKey = requirePlayerKey(body), { username, password } = readCredentials(body, client);
            const account = await storage.findAccount(username);
            const matches = await verifyPassword(password, account?.password_hash ?? await unknownUser);
            if (!account || !matches) reject('Kullanıcı adı veya parola hatalı.', 401);
            await storage.linkKey(playerKey, account.player_id);
            return { username };
        },
        async logout(body) {
            await storage.unlinkKey(requirePlayerKey(body));
            return { username: null };
        }
    };
    return { run: (action, body, client) => actions[action](body, client) };
};
