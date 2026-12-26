// Menünün arkasındaki deniz: sunucunun motorunu tarayıcıda, tek tekneyle çalıştırır. Hiçbir şey kaydedilmez.
import shoals from '../../../shared/room-shoals.json' with { type: 'json' };
import rockGroups from '../../../shared/rocks.json' with { type: 'json' };
import shoalSpots from '../../../shared/shoal-spots.json' with { type: 'json' };
import { SHORE_LIGHTS } from '../game/land.js';
import { dolphinRules } from '../game/predator-rules.js';
import { reserveRules } from '../game/reserves.js';
import { auctionRules, playerRules } from '../game/rules.js';
import { createSessionLink } from './session-link.js';

const STEP_MS = 50;
const CODE_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

let depthAt = null;
const engine = createRoomEngine({
    roomRules, reefRules, reserveRules, playerRules, dolphinRules, auctionRules, fishingService, fishSchoolSizes,
    depthAt: (x, y) => depthAt(x, y), shoals, shoalSpots, rocks: rockGroups.flatMap(group => group.rocks),
    shoreLights: SHORE_LIGHTS
});

// Oda kodu avcı gruplarını belirler; her oyunda farklı olsun diye rastgele seçilir.
const randomCode = () => Array.from({ length: 6 }, () => CODE_LETTERS[Math.floor(Math.random() * CODE_LETTERS.length)]).join('');

export const localSession = (() => {
    let room = null;
    let player = null;
    let steppedAt = 0;

    // Oyun, motorun değiştirmeyi sürdürdüğü durumu değil, sunucu yanıtındaki gibi bir kopyasını alır.
    const detachPlayer = data => ({ ...data, player: structuredClone(data.player) });

    const link = createSessionLink(async (action, makeBody) => {
        const now = Date.now();
        if (action === 'sync') steppedAt = now;
        return link.receive(detachPlayer(engine.runAction(room, player, action, makeBody(), now)));
    });

    return {
        // Balıklar iki motor adımı geriden, aradaki konumlar yumuşatılarak çizilir.
        renderDelayMs: STEP_MS * 2,
        players: [],
        status: '',
        invitationCode: null,
        landedKg: 0,
        get code() { return room.code; },
        now: () => Date.now(),

        // depthAt: haritanın derinliği, state: verilmezse yeni oyuncu.
        async enter(options, onJoin, getBoat, applyUpdate) {
            const now = Date.now();
            ({ depthAt } = options);
            link.open(getBoat, applyUpdate);
            room = engine.createRoom(randomCode(), now);
            player = engine.addPlayer(room, 'local', { id: 'local', name: '' }, now, options.state);
            const joined = detachPlayer({ shoals: structuredClone(room.shoals), ...engine.snapshot(room, player, now) });
            onJoin(joined);
            link.acknowledgeStocks(joined);
            await link.sync();
        },

        update() {
            const now = Date.now();
            if (now - steppedAt >= STEP_MS || now < steppedAt) void link.sync();
        },

        ...link.actions,
        leave() {}
    };
})();
