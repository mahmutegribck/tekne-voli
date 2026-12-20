'use strict';

const multiplayer = (() => {
    let session = null;
    let sequence = 0;
    let players = new Map();
    const hud = document.getElementById('roomHud');
    const label = document.getElementById('roomLabel');
    const status = document.getElementById('roomStatus');

    async function post(path, body) {
        const response = await fetch('/api/' + path, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
            signal: AbortSignal.timeout(4000)
        });
        const data = await response.json();
        if (!response.ok) {
            const error = new Error(data.error || 'Oda sunucusu yanıt vermedi.');
            error.status = response.status;
            throw error;
        }
        return data;
    }

    async function enter(options, onJoin, getBoat, applyStocks) {
        session = await post('room', options);
        hud.classList.remove('hidden');
        label.textContent = session.code;
        onJoin(session);
        sync();

        async function sync() {
            if (!session) return;
            try {
                const data = await post('sync', { code: session.code, token: session.token, ...getBoat() });
                const nextPlayers = new Map();
                for (const player of data.players) {
                    const previous = players.get(player.id);
                    nextPlayers.set(player.id, {
                        ...player,
                        x: previous?.x ?? player.position[0],
                        y: previous?.y ?? player.position[1],
                        heading: previous?.heading ?? player.angle
                    });
                }
                players = nextPlayers;
                status.textContent = data.count + ' oyuncu';
                applyStocks(data.stocks, data.stockRevision);
            } catch (error) {
                status.textContent = error.status === 410 ? 'Oturum sona erdi' : 'Bağlantı bekleniyor…';
                players.clear();
                if (error.status === 410) return;
            }
            setTimeout(sync, 150);
        }
    }

    async function land(claims, position, points) {
        const request = { code: session.code, token: session.token, sequence: ++sequence, claims, position, points };
        try {
            return await post('catch', request);
        } catch (error) {
            if (error.status) throw error;
            return post('catch', request);
        }
    }

    function smoothBoats(dt) {
        const blend = 1 - Math.exp(-12 * dt);
        for (const player of players.values()) {
            player.x += (player.position[0] - player.x) * blend;
            player.y += (player.position[1] - player.y) * blend;
            const difference = player.angle - player.heading;
            player.heading += Math.atan2(Math.sin(difference), Math.cos(difference)) * blend;
        }
    }

    function leave() {
        if (!session) return;
        navigator.sendBeacon('/api/leave', JSON.stringify({ code: session.code, token: session.token }));
    }

    window.addEventListener('pagehide', event => {
        if (!event.persisted) leave();
    });
    document.getElementById('leaveRoomBtn').addEventListener('click', () => {
        leave();
        session = null;
        location.reload();
    });

    return {
        enter, land, smoothBoats,
        get active() { return session !== null; },
        get players() { return players.values(); }
    };
})();
