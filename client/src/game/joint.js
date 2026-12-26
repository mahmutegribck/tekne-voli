// Ortak ağ: odada iki oyuncu ağlarını yan yana başlatıp uçlarını birleştirir. Halkayı ve paylaşımı sunucu hesaplar
// (shared/room-engine.js, captureNet); burada yalnızca ortak bulunur.
import { boat, net } from '../core/entities.js';
import { gameState } from '../core/state.js';
import { playerRules } from './rules.js';
import { session } from '../net/session.js';

const RULES = playerRules.config.jointHaul;
// Ortağın yeri sunucudan biraz geç gelir; istemci bu yüzden daha yakın olmayı bekler.
const CLOSE_REACH = 115;

const deployingPeers = () => [...session.players].filter(player => player.deploying && player.net.length);

// Ağı bu oyuncununkinin yanında başlayan tekne; henüz birleşmemiş olabilir.
export function jointCandidate() {
    if (gameState.phase !== 'DEPLOYING' || !net.points.length) return null;
    const { x, y } = net.points[0];
    return deployingPeers().find(({ net: [start], position }) =>
        Math.hypot(start[0] - x, start[1] - y) <= RULES.reach
        || (net.currentLength >= RULES.minLength && Math.hypot(position[0] - x, position[1] - y) <= RULES.reach)) ?? null;
}

// Uçları birleşen ortak; ağ hemen kapanabilir.
export function jointPartner() {
    if (net.currentLength < RULES.minLength) return null;
    const own = net.points.map(({ x, y }) => [x, y]);
    return deployingPeers().find(player =>
        fishingService.joinNets(own, [boat.x, boat.y], player.net, player.position, { ...RULES, reach: CLOSE_REACH })) ?? null;
}
