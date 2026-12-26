// Yunusların görünümü. Saldıran grupları, ısırıkları ve zararı oturum belirler; burada yalnızca canlandırılır.
import { boat, net } from '../core/entities.js';
import { sfx } from '../core/sound.js';
import { gameState, playerState } from '../core/state.js';
import { gameNow, MONTH_DURATION_MS } from './calendar.js';
import { NET_TYPES } from './config.js';
import { addFloatingText, failNet } from './fishing.js';
import { isInsideLand } from './geo.js';
import { dolphinRules, PREDATORS } from './predator-rules.js';
import { session } from '../net/session.js';

const RETURN_SECONDS = 25;
const RELOCATE_DISTANCE = 2500;
const DIVE_SECONDS = 4;

export const TORN_MESSAGE = 'Ağ parçalandı, balıklar kaçtı!';

let biteSequence = 0;
let packMonth = null;
const peerBites = new Map();

function addGroup(id, { type, shoalId, count }) {
    const info = PREDATORS[type];
    const { x, y, angle } = routePosition(type, shoalId);
    const group = { id, type, shoalId, x, y, angle, state: 'roam', returnTime: 0, surfaced: DIVE_SECONDS, members: [] };
    for (let index = 0; index < count; index++) {
        const { x: offsetX, y: offsetY } = roomRules.packOffset(type, index);
        group.members.push({
            offsetX, offsetY, x: x + offsetX, y: y + offsetY,
            vx: Math.cos(angle) * info.roamSpeed, vy: Math.sin(angle) * info.roamSpeed,
            heading: angle, swim: Math.random() * 6, breath: Math.random() * 9,
            bite: null, retreat: null
        });
    }
    gameState.predators.push(group);
}

const routePosition = (type, shoalId) =>
    roomRules.roomPackPosition(gameState.shoals[shoalId], shoalId, gameNow() / 1000, PREDATORS[type].roamSpeed);

const monthPacks = () => roomRules.roomPacks(session.code, gameState.shoals, packMonth);

export function spawnPredators() {
    gameState.predators = [];
    gameState.biteEffects = [];
    peerBites.clear();
    packMonth = reefRules.monthIndex(gameNow());
    for (const [id, pack] of monthPacks().entries()) addGroup(id, pack);
}

// Avcılar her oyun ayında dalıp başka bir sürünün çevresinde yüzeye çıkar.
function relocatePredators() {
    const month = reefRules.monthIndex(gameNow());
    if (month === packMonth) return;
    packMonth = month;
    const packs = monthPacks();
    for (const group of gameState.predators) {
        group.shoalId = packs[group.id].shoalId;
        group.returnTime = 0;
    }
}

function surfaceAtRoute(group) {
    for (const member of group.members) {
        member.x = group.x + member.offsetX;
        member.y = group.y + member.offsetY;
        member.heading = group.angle;
    }
    group.returnTime = 0;
    group.surfaced = 0;
}

// 0 derinde, 1 yüzeyde.
export function packVisibility(group) {
    let seconds = group.surfaced;
    if (group.state === 'roam') {
        seconds = Math.min(seconds, (MONTH_DURATION_MS - gameNow() % MONTH_DURATION_MS) / 1000);
    }
    return Math.max(0, Math.min(1, seconds / DIVE_SECONDS));
}

function moveMember(member, desiredX, desiredY, response, dt) {
    const blend = Math.min(1, dt * response);
    member.vx += (desiredX - member.vx) * blend;
    member.vy += (desiredY - member.vy) * blend;
    const x = member.x + member.vx * dt, y = member.y + member.vy * dt;
    if (isInsideLand(x, y)) {
        member.vx *= -0.5;
        member.vy *= -0.5;
        member.retreat = null;
    } else {
        member.x = x;
        member.y = y;
    }
    const speed = Math.hypot(member.vx, member.vy);
    if (speed > 4) {
        const difference = Math.atan2(member.vy, member.vx) - member.heading;
        member.heading += Math.atan2(Math.sin(difference), Math.cos(difference)) * Math.min(1, dt * 9);
    }
    member.swim += dt * (3 + speed / 28);
    member.breath += dt;
}

function roam(group, info, dt) {
    Object.assign(group, routePosition(group.type, group.shoalId));
    // Saldırıdan dönerken karaya takılan grup rotasına geri konur.
    const distance = Math.max(...group.members.map(member => Math.hypot(group.x + member.offsetX - member.x, group.y + member.offsetY - member.y)));
    group.returnTime = distance > 300 ? group.returnTime + dt : 0;
    if (group.returnTime > RETURN_SECONDS || distance > RELOCATE_DISTANCE) surfaceAtRoute(group);
    for (const member of group.members) {
        const vx = Math.cos(group.angle) * info.roamSpeed + (group.x + member.offsetX - member.x) * 0.5;
        const vy = Math.sin(group.angle) * info.roamSpeed + (group.y + member.offsetY - member.y) * 0.5;
        const limit = Math.min(1, info.roamSpeed * 1.8 / Math.max(1, Math.hypot(vx, vy)));
        moveMember(member, vx * limit, vy * limit, 1.6, dt);
    }
}

// Başka oyuncunun ağına saldıran grup, o oyuncunun gönderdiği konumlarda gösterilir.
function followPeer(group, rows, dt) {
    const blend = 1 - Math.exp(-5 * dt);
    for (const [index, member] of group.members.entries()) {
        const [x, y, heading] = rows[index] ?? rows[0];
        member.x += (x - member.x) * blend;
        member.y += (y - member.y) * blend;
        member.vx = member.vy = 0;
        const difference = heading - member.heading;
        member.heading += Math.atan2(Math.sin(difference), Math.cos(difference)) * blend;
        member.swim += dt * 9;
        member.breath += dt;
    }
    group.x = group.members[0].x;
    group.y = group.members[0].y;
}

// Bu oyuncunun ağına saldıran grupların oturuma gönderilen konumları.
export function attackingPredators() {
    const round = value => Math.round(value * 100) / 100;
    return gameState.predators.filter(group => group.state === 'attack').slice(0, 8)
        .map(group => [group.id, group.members.map(({ x, y, heading }) => [round(x), round(y), round(heading)])]);
}

function peerAttacks() {
    const attacks = new Map();
    for (const player of session.players) {
        for (const [id, rows] of player.predators ?? []) attacks.set(id, rows);
    }
    return attacks;
}

function addBiteEffect(x, y, eaten) {
    gameState.biteEffects.push({ x, y, eaten, life: 0.9, maxLife: 0.9 });
}

// Odadaki diğer oyuncuların ağında olan ısırıkları gösterir.
function showPeerBites() {
    for (const player of session.players) {
        const bites = player.bites ?? [];
        const last = peerBites.get(player.id);
        for (const [sequence, x, y, eaten] of bites) {
            if (last !== undefined && sequence > last) addBiteEffect(x, y, eaten === 1);
        }
        peerBites.set(player.id, bites.reduce((latest, [sequence]) => Math.max(latest, sequence), last ?? 0));
    }
}

// Ağın oturuma gönderilen hasarı. Uzun ağın noktaları seyreltildiğinden yırtık sıraları da ona göre küçülür.
export function sharedNetDamage(step) {
    return { tears: [...new Set([...net.tears].filter(index => index > 0).map(index => Math.ceil(index / step)))], bites: net.bites };
}

// Oturumun bildirdiği saldırı; bitmiş ya da başka bir ava ait olan yok sayılır.
export function applyAttack(attack) {
    const current = attack && gameState.phase !== 'IDLE' && attack.haul === gameState.netStartedAt ? attack : null;
    const packs = new Map(current?.packs.map(({ id, members }) => [id, members]));
    for (const group of gameState.predators) {
        const bites = packs.get(group.id);
        if (!bites) {
            if (group.state === 'attack') group.state = 'roam';
            continue;
        }
        if (group.state !== 'attack') startAttack(group);
        for (const [index, member] of group.members.entries()) {
            if (member.bite?.at !== bites[index].at) member.bite = { ...bites[index], done: false };
        }
    }
    if (!current) return;
    net.damage = current.damage;
    net.eaten = {};
    for (const [id, index, units] of current.eaten) {
        const { species } = gameState.schools[id];
        net.eaten[species] = (net.eaten[species] ?? 0) + units;
        const fish = net.trappedFish.find(entry => entry.school.id === id && entry.schoolIndex === index);
        if (!fish) continue;
        fish.pairs = Math.max(0, fish.trappedPairs - units);
        fish.caught = fish.pairs === 0;
    }
    for (const point of current.tears) net.tears.add(netPointIndex(point));
}

const pointKey = (x, y) => `${x} ${y}`;

// Atılmakta olan ağın bildirilen noktalarını saklar. Ortak ağda oturum teknenin yerini de son nokta sayar.
export function rememberSentNet(step) {
    if (gameState.phase !== 'DEPLOYING' || !net.points.length) return;
    net.sentPoints.set(pointKey(boat.x, boat.y), net.points.length - 1);
    for (let i = 0; i < net.points.length; i += step) net.sentPoints.set(pointKey(net.points[i].x, net.points[i].y), i);
}

// Oturumun bildirdiği noktanın ağdaki sırası. Akıntı ve toplama noktaların yerini sonradan değiştirir; bu yüzden
// bildirildikleri ya da ağın kapandığı andaki yerlerine bakılır.
function netPointIndex([x, y]) {
    const sent = net.sentPoints.get(pointKey(x, y));
    if (sent !== undefined) return sent;
    return Math.max(0, gameState.haul?.points.findIndex(point => point[0] === x && point[1] === y) ?? 0);
}

function biteTarget({ fish, point }) {
    if (!fish) return net.points[netPointIndex(point)] ?? net.points[0];
    return net.trappedFish.find(entry => entry.school.id === fish[0] && entry.schoolIndex === fish[1]) ?? net.points[0];
}

// Yunus, sıradaki ısırığının saatinde hedefine varacak biçimde yüzer; ısırınca yeni hedef gelene kadar uzaklaşır.
function attack(group, info, dt) {
    for (const member of group.members) {
        const { bite, retreat } = member;
        const target = biteTarget(bite);
        const left = Math.max(0, bite.at - gameState.playClock) / 1000;
        const dx = target.x - member.x, dy = target.y - member.y, distance = Math.hypot(dx, dy);
        if (retreat && (bite.done || left > distance / info.attackSpeed + 0.35)) {
            const rx = retreat.x - member.x, ry = retreat.y - member.y, away = Math.max(1, Math.hypot(rx, ry));
            const speed = Math.min(info.attackSpeed * 0.55, away * 2);
            moveMember(member, rx / away * speed, ry / away * speed, 4, dt);
            continue;
        }
        member.retreat = null;
        if (left > 0 || bite.done) {
            const speed = Math.min(info.attackSpeed * 1.8, distance / Math.max(0.12, left));
            moveMember(member, dx / Math.max(1, distance) * speed, dy / Math.max(1, distance) * speed, 8, dt);
            continue;
        }
        bite.done = true;
        addBiteEffect(target.x, target.y, Boolean(bite.fish));
        net.bites = [...net.bites.slice(-5), [++biteSequence, Math.round(target.x), Math.round(target.y), bite.fish ? 1 : 0]];
        sfx.bite();
        const heading = member.heading + (Math.random() < 0.5 ? 1 : -1) * (1.3 + Math.random() * 1.2);
        member.retreat = { x: member.x + Math.cos(heading) * 260, y: member.y + Math.sin(heading) * 260 };
    }
    group.x = group.members.reduce((sum, member) => sum + member.x, 0) / group.members.length;
    group.y = group.members.reduce((sum, member) => sum + member.y, 0) / group.members.length;
}

function startAttack(group) {
    group.state = 'attack';
    net.attackers.add(group.type);
    for (const member of group.members) member.bite = member.retreat = null;
    sfx.escape();
    addFloatingText(boat.x, boat.y - 56, PREDATORS[group.type].attackText, '#fda4af');
}

export function updatePredators(dt) {
    for (const effect of gameState.biteEffects) effect.life -= dt;
    gameState.biteEffects = gameState.biteEffects.filter(effect => effect.life > 0);

    relocatePredators();
    showPeerBites();
    const peers = peerAttacks();
    for (const group of gameState.predators) {
        const info = PREDATORS[group.type];
        group.surfaced += dt;
        if (group.state === 'attack' && !net.points.length) group.state = 'roam';
        if (group.state !== 'attack') group.state = peers.has(group.id) ? 'peer' : 'roam';
        if (group.state === 'attack') attack(group, info, dt);
        else if (group.state === 'peer') followPeer(group, peers.get(group.id), dt);
        else roam(group, info, dt);
    }

    if (gameState.phase === 'IDLE' || gameState.haulPending) return;
    if (dolphinRules.isTorn(net)) failNet(TORN_MESSAGE);
    else if (gameState.phase === 'PULLING' && net.trappedFish.length && net.trappedFish.every(fish => fish.pairs === 0)) {
        failNet('Yunuslar ağdaki bütün balığı yedi!');
    }
}

// Av sonucunda gösterilecek saldırı özeti; saldırı olmadıysa null.
export function attackSummary() {
    if (!net.attackers.size) return null;
    return {
        names: [...net.attackers].map(type => PREDATORS[type].name).join(', '),
        damage: Math.round(net.damage),
        eaten: NET_TYPES[playerState.activeNet].species.filter(species => net.eaten[species]).map(species => [species, net.eaten[species]])
    };
}
