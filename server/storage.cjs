'use strict';

const { createHash } = require('node:crypto');

// Oyuncu ilerlemesinin ve odaların veritabanındaki kaydı.
module.exports = function createStorage(database) {
    const query = async (sql, values) => (await database.query(sql, values)).rows;
    const guestId = playerKey => 'guest:' + createHash('sha256').update(playerKey).digest('hex');

    // Tarayıcıdaki anahtarın oyuncusu: giriş yapılmışsa hesap, yoksa misafir. Misafir ilk girişte oluşturulur.
    async function signIn(playerKey) {
        const authId = guestId(playerKey);
        const [account] = await query(`UPDATE players SET last_seen_at = now()
            WHERE id = (SELECT player_id FROM player_logins WHERE auth_id = $1) RETURNING id`, [authId]);
        if (account) return account.id;
        const [{ id }] = await query(`INSERT INTO players (auth_id) VALUES ($1)
            ON CONFLICT (auth_id) DO UPDATE SET last_seen_at = now() RETURNING id`, [authId]);
        return id;
    }

    return {
        signIn,
        // Tarayıcının giriş yaptığı hesabın kullanıcı adı; misafirde null.
        async accountOf(playerKey) {
            const [row] = await query(`SELECT substr(players.auth_id, length('account:') + 1) AS username FROM player_logins
                JOIN players ON players.id = player_id WHERE player_logins.auth_id = $1`, [guestId(playerKey)]);
            return row?.username ?? null;
        },
        // Misafir oyuncuyu ilerlemesiyle birlikte hesaba çevirir. Ad alınmışsa 'taken', zaten giriş yapılmışsa 'signedIn' döndürür.
        async createAccount(playerKey, username, passwordHash) {
            const playerId = await signIn(playerKey);
            try {
                const rows = await query(`WITH player AS (UPDATE players SET auth_id = 'account:' || $3 WHERE id = $1 AND auth_id = $2 RETURNING id),
                        account AS (INSERT INTO player_accounts (player_id, password_hash) SELECT id, $4 FROM player)
                    INSERT INTO player_logins (auth_id, player_id) SELECT $2, id FROM player RETURNING player_id`,
                [playerId, guestId(playerKey), username, passwordHash]);
                return rows.length ? 'created' : 'signedIn';
            } catch (error) {
                if (error.code === '23505') return 'taken';
                throw error;
            }
        },
        async findAccount(username) {
            const [row] = await query(`SELECT player_id, password_hash FROM player_accounts
                JOIN players ON players.id = player_id WHERE auth_id = 'account:' || $1`, [username]);
            return row ?? null;
        },
        linkKey: (playerKey, playerId) => query(`INSERT INTO player_logins (auth_id, player_id) VALUES ($1, $2)
            ON CONFLICT (auth_id) DO UPDATE SET player_id = excluded.player_id`, [guestId(playerKey), playerId]),
        unlinkKey: playerKey => query('DELETE FROM player_logins WHERE auth_id = $1', [guestId(playerKey)]),
        // Türkiye saatiyle o günün ilk girişini yazar; aynı gündeki sonraki girişler bir şey değiştirmez.
        recordVisit: playerId => query(`INSERT INTO player_visits (player_id, day)
            VALUES ($1, (now() AT TIME ZONE 'Europe/Istanbul')::date) ON CONFLICT DO NOTHING`, [playerId]),
        // Kayıt yoksa sürüm 0'dır.
        async loadProgress(playerId) {
            const [row] = await query('SELECT state, version::int AS version FROM player_progress WHERE player_id = $1', [playerId]);
            return row ?? { state: null, version: 0 };
        },
        // Yeni sürümü döndürür. Kaydı başka bir sunucu değiştirdiyse yazmaz ve null döndürür.
        async saveProgress(playerId, state, version) {
            const [row] = version
                ? await query(`UPDATE player_progress SET state = $2::jsonb, version = version + 1, updated_at = now()
                    WHERE player_id = $1 AND version = $3 RETURNING version::int AS version`, [playerId, JSON.stringify(state), version])
                : await query(`INSERT INTO player_progress (player_id, state, version) VALUES ($1, $2::jsonb, 1)
                    ON CONFLICT (player_id) DO NOTHING RETURNING version::int AS version`, [playerId, JSON.stringify(state)]);
            return row?.version ?? null;
        },
        deleteProgress: playerId => query('DELETE FROM player_progress WHERE player_id = $1', [playerId]),

        // Kod kullanılıyorsa false döndürür.
        async createRoom(code, state) {
            const rows = await query('INSERT INTO rooms (code, state) VALUES ($1, $2::jsonb) ON CONFLICT (code) DO NOTHING RETURNING code', [code, JSON.stringify(state)]);
            return rows.length > 0;
        },
        async loadRoom(code) {
            const [row] = await query('SELECT state FROM rooms WHERE code = $1', [code]);
            return row?.state ?? null;
        },
        saveRoom: (code, state) => query('UPDATE rooms SET state = $2::jsonb, active_at = now() WHERE code = $1', [code, JSON.stringify(state)]),
        deleteUnusedRooms: days => query('DELETE FROM rooms WHERE active_at < now() - make_interval(days => $1)', [days])
    };
};
