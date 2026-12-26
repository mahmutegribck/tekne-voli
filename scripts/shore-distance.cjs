'use strict';

// Oyunun haritasını Node'da yükler; sürü üretme betikleri ve testleri kullanır.
// Kara, oyunun çarpışma çokgenlerinden okunur; böylece açıktaki kayalıklar da hesaba katılır.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function segmentDistance(x, y, a, b) {
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const length = dx * dx + dy * dy;
    const t = length ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / length)) : 0;
    return Math.hypot(x - a[0] - t * dx, y - a[1] - t * dy);
}

async function loadGameMap() {
    // Harita tarayıcı modüllerindedir; yüklenmeleri için boş bir sayfa yeter.
    const element = new Proxy(function () {}, {
        get: (_, key) => key === Symbol.toPrimitive ? () => 0 : key === Symbol.iterator ? [][Symbol.iterator] : element,
        apply: () => element, construct: () => element, set: () => true
    });
    const context = { MARMARA_VECTOR_DATA: null };
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../shared/marmara_vector_data.js'), 'utf8'), { window: context });
    Object.assign(globalThis, {
        window: { ...context, innerWidth: 1, innerHeight: 1, addEventListener() {}, matchMedia: () => element },
        document: element, localStorage: element, Path2D: element, Image: element, matchMedia: () => element,
        location: { hostname: '' }, requestAnimationFrame() {}, setInterval: () => 0,
        roomRules: require('../shared/room-rules.js'), reefRules: require('../shared/reefs.js'),
        fishingService: require('../shared/fishing-service.js'), fishSchoolSizes: require('../shared/fish-school-sizes.js'),
        createReserveRules: require('../shared/reserves.js'),
        createDolphinRules: require('../shared/dolphin-rules.js'),
        createAuctionRules: require('../shared/auction-rules.js'),
        createCaptainRules: require('../shared/captain-rules.js'),
        createPlayerRules: require('../shared/player-rules.js'),
        createRoomEngine: require('../shared/room-engine.js')
    });
    const { getDepthAtY, isInsideLand } = await import('../client/src/game/geo.js');
    const { vectorLandEntries } = await import('../client/src/game/coastline.js');
    const { worldWidth: width, worldHeight: height } = await import('../client/src/game/world.js');
    const { FISHING_RESERVES: reserves } = await import('../client/src/game/reserves.js');

    // Kıyıya, açıktaki kayalıklara ve harita kenarına uzaklık; karada sıfırdır.
    function shoreDistance(x, y) {
        if (isInsideLand(x, y)) return 0;
        let nearest = Math.min(x, y, width - x, height - y);
        for (const { pts } of vectorLandEntries) {
            for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
                nearest = Math.min(nearest, segmentDistance(x, y, pts[j], pts[i]));
            }
        }
        return nearest;
    }

    // Balığın yayılımı ve tekneden uzaklaşması için kıyıya pay bırakan dolaşma yarıçapı.
    const roamRadius = (x, y, spread) => Math.floor(shoreDistance(x, y) - spread - 165);

    return { width, height, shoreDistance, roamRadius, getDepthAtY, reserves };
}

module.exports = { loadGameMap };
