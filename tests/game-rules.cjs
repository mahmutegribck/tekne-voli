'use strict';
// Testlerin ortak kurulumu: sunucudakiyle aynı kurallar ve oda motoru.
const roomRules = require('../shared/room-rules.js');
const reefRules = require('../shared/reefs.js');
const config = require('../shared/game-config.json');
const captainRules = require('../shared/captain-rules.js')({ config });
const playerRules = require('../shared/player-rules.js')({ config, roomRules, captainRules });
const reserveRules = require('../shared/reserves.js')({ reefRules, areas: require('../shared/fishing-reserves.json') });
const dolphinRules = require('../shared/dolphin-rules.js')({ config, roomRules });
const auctionRules = require('../shared/auction-rules.js')({ playerRules });
const createRoomEngine = require('../shared/room-engine.js');
const { loadDepthGrid } = require('../server/depth-grid.cjs');

const createEngine = (options = {}) => createRoomEngine({
    roomRules, reefRules, reserveRules, playerRules, dolphinRules, auctionRules, depthAt: loadDepthGrid(),
    fishingService: require('../shared/fishing-service.js'), fishSchoolSizes: require('../shared/fish-school-sizes.js'),
    shoals: require('../shared/room-shoals.json'), shoalSpots: require('../shared/shoal-spots.json'),
    rocks: require('../shared/rocks.json').flatMap(group => group.rocks), ...options
});
// Bölge kilitlerini sınamayan testlerde bütün deniz açıktır; level verilirse oyuncu o seviyeden başlar.
function addPlayer(engine, room, id, now, level = config.captain.maxLevel) {
    const state = playerRules.initialState(now);
    state.captain.xp = captainRules.xpFor(level);
    return engine.addPlayer(room, id, { id, name: id }, now, state);
}
// Tekne sunucuda ışınlanamaz; testler yerini doğrudan durumda değiştirir.
function placeBoat(player, [x, y]) {
    Object.assign(player.state, { boatX: x, boatY: y });
    return { position: [x, y], angle: 0 };
}
// Motorun, teknesi verilen yerde olan oyuncu için hesapladığı sürüler.
const isNearby = ([x, y], [, shoalX, shoalY, , spread, roam]) => Math.hypot(x - shoalX, y - shoalY) <= 4300 + spread + (roam ?? 100);
const square = (x, y, h = 150) => [[x - h, y - h], [x + h, y - h], [x + h, y + h], [x - h, y + h], [x - h, y - h]];
const port = key => config.ports.find(entry => entry.key === key);
const atPort = key => [port(key).x, port(key).y];

module.exports = { auctionRules, config, dolphinRules, playerRules, reserveRules, createEngine, addPlayer, placeBoat, isNearby, square, atPort };
