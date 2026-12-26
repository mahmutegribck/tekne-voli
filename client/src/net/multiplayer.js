import { createSessionLink } from './session-link.js';

// Tek oyunculuda ve odada sunucuya bağlı oturum; ortak arayüzü session.js açıklar.
// İstekler sırayla gönderilir: sunucu teknenin yerini her zaman gittiği sırayla görür.
// Mağaza veya rehber açıkken ve arka planda tekne durur; yalnızca odada kalmaya yetecek kadar istek gönderilir.
// Sunucu 2 saniyeden uzun boşlukta balıkları duraklatır, 12 saniye ses vermeyen tekneyi odada göstermez.
const COVERED_DELAY_MS = 1500;
const HIDDEN_DELAY_MS = 8000;
// Boş kalınca uyuyan test sunucusunun açılması bir dakikayı bulabilir.
const ENTER_TIMEOUT_MS = 75_000;

export const multiplayer = (() => {
    let session = null;
    let players = new Map();
    let landedKg = 0;
    let clockOffset = 0;
    let queue = Promise.resolve();
    let syncTimer = null;
    let wakeSync = () => {};
    let getView = null;
    let wasCovered = false;
    let status = '';
    // Ağ denizdeyken ya da yunuslar saldırırken yer daha sık bildirilir.
    let isUrgent = false;
    const link = createSessionLink(send);

    function apiUrl(path) {
        return new URL('api/' + path, document.baseURI).href;
    }

    async function post(path, body, timeoutMs = 4000) {
        const startedAt = Date.now();
        const response = await fetch(apiUrl(path), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
            signal: AbortSignal.timeout(timeoutMs)
        });
        let data;
        try {
            data = await response.json();
        } catch {
            throw new Error('Oda sunucusu geçerli bir yanıt vermedi.');
        }
        if (!data || typeof data !== 'object' || Array.isArray(data)) {
            throw new Error('Oda sunucusu geçerli bir yanıt vermedi.');
        }
        if (!response.ok) {
            const error = new Error(data.error || 'Oda sunucusu yanıt vermedi.');
            error.status = response.status;
            throw error;
        }
        if (Number.isFinite(data.serverTime)) {
            clockOffset = data.serverTime - (startedAt + Date.now()) / 2;
        }
        return data;
    }

    const isCovered = () => getView !== null && getView() === null;
    // Normal hızda 0 döner.
    const idleDelay = () => document.hidden ? HIDDEN_DELAY_MS : isCovered() ? COVERED_DELAY_MS : 0;

    async function enter(options, onJoin, boat, update, view = null) {
        let joinedSession = await post('room', options, ENTER_TIMEOUT_MS);
        // Sunucu oturumu tanımıyorsa (yeniden başlamış ya da süre dolmuştur) aynı denize yeniden girilir.
        let isExpired = false;
        getView = view;
        join(joinedSession);
        syncTimer = null;
        status = 'Bağlanıyor…';
        try {
            onJoin(session, false);
            link.acknowledgeStocks(session);
        } catch (error) {
            try { leave(); } catch (_) {}
            session = null;
            players.clear();
            const failure = new Error('Oda oluşturuldu ancak oyun başlatılamadı. Sayfayı yenileyip tekrar dene.');
            failure.gameInitialization = true;
            throw failure;
        }
        wasCovered = isCovered();
        // Yanıt bekleniyorsa ya da oturum bittiyse zamanlayıcı yoktur; ikinci bir döngü başlatılmaz.
        wakeSync = () => {
            if (syncTimer === null) return;
            clearTimeout(syncTimer);
            syncTimer = setTimeout(sync, 0);
        };
        sync();

        function join(next) {
            session = next;
            queue = Promise.resolve();
            link.open(boat, update);
            players.clear();
            landedKg = 0;
        }

        async function resume() {
            const { code, token } = joinedSession;
            const next = await post('room', { ...options, create: false, code, resume: token }, ENTER_TIMEOUT_MS);
            if (session !== joinedSession) return;
            joinedSession = next;
            join(next);
            isExpired = false;
            onJoin(next, true);
            link.acknowledgeStocks(next);
        }

        async function sync() {
            if (session !== joinedSession) return;
            syncTimer = null;
            let delay = 350;
            // Teknenin durduğu yer bildirilmeden seyrek isteklere geçilmez.
            const sentIdle = idleDelay() > 0;
            try {
                if (isExpired) await resume();
                if (session !== joinedSession) return;
                const data = await link.sync();
                if (isUrgent) delay = 220;
                if (session !== joinedSession) return;
                const nextPlayers = new Map();
                for (const player of data.players) {
                    const previous = players.get(player.id);
                    const sampleTime = player.updatedAt ?? data.serverTime ?? Date.now();
                    const seconds = previous ? (sampleTime - previous.sampleTime) / 1000 : 0;
                    const dx = previous ? player.position[0] - previous.position[0] : 0;
                    const dy = previous ? player.position[1] - previous.position[1] : 0;
                    const canPredict = seconds > 0 && seconds <= 1.5 && Math.hypot(dx, dy) / seconds <= 500;
                    nextPlayers.set(player.id, {
                        ...player,
                        sampleTime,
                        vx: canPredict ? dx / seconds : seconds === 0 ? previous?.vx ?? 0 : 0,
                        vy: canPredict ? dy / seconds : seconds === 0 ? previous?.vy ?? 0 : 0,
                        x: previous?.x ?? player.position[0],
                        y: previous?.y ?? player.position[1],
                        heading: previous?.heading ?? player.angle
                    });
                }
                players = nextPlayers;
                landedKg = data.landedKg;
                status = session.solo ? 'Tek oyuncu' : data.count + ' oyuncu';
            } catch (error) {
                if (session !== joinedSession) return;
                status = 'Bağlantı bekleniyor…';
                delay = 750;
                // Oda silinmiş, dolmuş ya da oyun başka bir sekmede açılmıştır; yeniden denemek sonucu değiştirmez.
                if (isExpired && error.status >= 400 && error.status < 500) {
                    status = error.message + ' Devam etmek için çıkıp yeniden gir.';
                    return;
                }
                if (error.status === 410) {
                    isExpired = true;
                    players.clear();
                }
                if (isExpired) status = 'Yeniden bağlanılıyor…';
            }
            if (session !== joinedSession) return;
            if (sentIdle) delay = Math.max(delay, idleDelay());
            syncTimer = setTimeout(sync, delay);
        }
    }

    // makeBody istek gönderilirken çalışır; böylece teknenin en son yeri bildirilir. retry: yanıtı kaybolan istek aynı
    // içerikle yinelenir; sunucu aynı sıra numaralı işlemi ikinci kez yapmaz.
    function send(path, makeBody, { retry = false } = {}) {
        const target = session;
        const run = async () => {
            if (session !== target) throw new Error('Oturum değişti.');
            const body = { code: target.code, token: target.token, ...makeBody() };
            isUrgent = Boolean(body.deploying || body.predators?.length);
            let data;
            try {
                data = await post(path, body);
            } catch (error) {
                if (!retry || error.status || session !== target) throw error;
                data = await post(path, body);
            }
            if (session === target) {
                link.receive(data);
            }
            return data;
        };
        const result = queue.then(run);
        queue = result.catch(() => {});
        return result;
    }

    // Diğer teknelerin konumlarını sunucu yanıtları arasında yumuşatır.
    function update(dt) {
        if (isCovered() !== wasCovered) {
            wasCovered = !wasCovered;
            wakeSync();
        }
        const blend = 1 - Math.exp(-8 * dt);
        const now = Date.now() + clockOffset;
        for (const player of players.values()) {
            const age = Math.max(0, Math.min(0.65, (now - player.sampleTime) / 1000));
            player.x += (player.position[0] + player.vx * age - player.x) * blend;
            player.y += (player.position[1] + player.vy * age - player.y) * blend;
            const difference = player.angle - player.heading;
            player.heading += Math.atan2(Math.sin(difference), Math.cos(difference)) * blend;
        }
    }

    function leave() {
        if (!session) return;
        navigator.sendBeacon(apiUrl('leave'), JSON.stringify({ code: session.code, token: session.token }));
        session = null;
    }

    // Oyuncunun bütün denizlerdeki ilerlemesini siler; açık oturumu sunucu kapatır.
    async function resetProgress(playerKey) {
        await post('reset', { playerKey }, ENTER_TIMEOUT_MS);
        session = null;
    }

    // Hesap istekleri: account (giriş durumu), register, login, logout. Giriş yapılan hesabın adını, misafirde null döndürür.
    const requestAccount = async (action, fields) => (await post(action, fields, ENTER_TIMEOUT_MS)).username;

    document.addEventListener('visibilitychange', () => wakeSync());
    window.addEventListener('pagehide', event => {
        if (!event.persisted) leave();
    });

    return {
        // Sunucu yanıtları arasındaki boşluğu kapatacak gecikme.
        renderDelayMs: 650,
        ...link.actions,
        enter, update, leave, resetProgress, requestAccount,
        get status() { return status; },
        // Arkadaşların odaya katılacağı kod; tek oyunculu denize katılınamaz.
        get invitationCode() { return session && !session.solo ? session.code : null; },
        now() { return Date.now() + clockOffset; },
        get code() { return session?.code ?? null; },
        // Bu girişte tekneye alınan balık; odadaki sıralamada kullanılır.
        get landedKg() { return landedKg; },
        get players() { return players.values(); }
    };
})();
