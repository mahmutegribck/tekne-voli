'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { addPlayer, atPort, auctionRules, config, createEngine, placeBoat, playerRules } = require('./game-rules.cjs');
const createSessions = require('../server/sessions.cjs');

const START = 1_800_000_000_000, SPECIES = Object.keys(config.species);
const { commission, durationMs, extendMs } = config.auction;

function setup(names) {
    const engine = createEngine(), room = engine.createRoom('ABC234', START), clock = { now: START };
    const crew = names.map(name => {
        const player = addPlayer(engine, room, name, START);
        let sequence = 0;
        placeBoat(player, atPort('hall'));
        Object.assign(player.state, { score: 1_000_000, boatLengthMeters: 18, highestOwnedBoatLength: 18 });
        const body = fields => ({ position: [player.state.boatX, player.state.boatY], angle: 0, ...fields });
        const command = (type, args) => engine.runCommand(room, player, body({ sequence: ++sequence, type, args }), clock.now);
        const sync = () => engine.syncBoat(room, player, body({ net: [] }), clock.now);
        return { player, state: player.state, command, sync, leave: () => engine.removePlayer(room, name, clock.now) };
    });
    return { engine, room, clock, crew };
}
// Tüccarları susturur; yalnızca oyuncular teklif verir.
const mute = room => { for (const auction of room.auctions) auction.limits.fill(0); };
const conflict = { status: 409 };

test('the highest bidder pays the seller, takes the fish and outbid players get their money back', () => {
    const { room, clock, crew: [seller, first, second] } = setup(['a', 'b', 'c']);
    seller.state.fishCargo.palamut = 300;
    const { id } = seller.command('openAuction', { species: 'palamut', quantity: 200, opening: 1 });
    mute(room);
    assert.equal(seller.state.fishCargo.palamut, 100);
    assert.equal(playerRules.cargoLoad(seller.state), 300, 'satılmayan balığın dönecek yeri olmalı');
    assert.throws(() => seller.command('bid', { id, amount: 1e5 }), conflict);
    const { nextBid } = first.sync().auctions[0];
    assert.throws(() => first.command('bid', { id, amount: nextBid - 1 }), conflict);
    first.command('bid', { id, amount: nextBid });
    assert.deepEqual([first.state.score, playerRules.cargoLoad(first.state)], [1_000_000 - nextBid, 200]);
    assert.throws(() => first.command('bid', { id, amount: nextBid * 1.5 }), conflict);
    // Son saniyede gelen teklif süreyi uzatır.
    clock.now = START + durationMs - 1000;
    const raised = second.sync().auctions[0].nextBid;
    const { auctions: [view] } = second.command('bid', { id, amount: raised });
    assert.deepEqual([view.leading, view.price, view.endsAt], [true, raised, clock.now + extendMs]);
    assert.deepEqual([first.state.score, playerRules.cargoLoad(first.state)], [1_000_000, 0]);
    clock.now = view.endsAt;
    assert.throws(() => first.command('bid', { id, amount: raised * 1.1 }), conflict);
    const payout = raised - Math.floor(raised * commission);
    assert.deepEqual(seller.sync().auctions[0].result, { sold: true, payout });
    assert.deepEqual([seller.state.score, seller.state.fishCargo.palamut, seller.state.auctionLot], [1_000_000 + payout, 100, null]);
    assert.deepEqual([second.state.score, second.state.fishCargo.palamut, second.state.auctionBids], [1_000_000 - raised, 200, []]);
});

test('merchants buy what players leave, and fish without a buyer returns to the hold', () => {
    const { room, clock, crew: [seller] } = setup(['a']);
    seller.state.fishCargo.lufer = 50;
    seller.command('openAuction', { species: 'lufer', quantity: 50, opening: 0.8 });
    assert.throws(() => seller.command('openAuction', { species: 'lufer', quantity: 1, opening: 1 }), conflict);
    const [{ limits }] = room.auctions;
    clock.now += durationMs * 3;
    const [{ price, result }] = seller.sync().auctions;
    assert.equal(result.sold, true);
    assert.ok(price <= Math.max(...limits));
    assert.equal(seller.state.score, 1_000_000 + result.payout);
    seller.state.fishCargo.lufer = 50;
    seller.command('openAuction', { species: 'lufer', quantity: 50, opening: 1.2 });
    mute(room);
    clock.now += durationMs;
    assert.equal(seller.sync().auctions.at(-1).result.sold, false);
    assert.equal(seller.state.fishCargo.lufer, 50);
});

test('nobody loses fish or money when a party leaves or the server stops', () => {
    const { engine, room, crew: [seller, first, second] } = setup(['a', 'b', 'c']);
    seller.state.fishCargo.palamut = 100;
    const { id } = seller.command('openAuction', { species: 'palamut', quantity: 100, opening: 1 });
    mute(room);
    const bid = ({ command, sync }) => { const amount = sync().auctions[0].nextBid; command('bid', { id, amount }); return amount; };
    const lower = bid(first);
    bid(second);
    // Sunucu bu anda dursa kayıttaki durumlardan herkes malını geri alırdı.
    const crashed = structuredClone([seller.state, second.state]);
    const fresh = engine.createRoom('ABC235', START);
    for (const [i, state] of crashed.entries()) engine.addPlayer(fresh, String(i), { id: String(i), name: '' }, START, state);
    assert.deepEqual([crashed[0].fishCargo.palamut, crashed[0].auctionLot, crashed[1].score], [100, null, 1_000_000]);
    second.leave();
    assert.deepEqual([second.state.score, first.state.score], [1_000_000, 1_000_000 - lower], 'sıra önceki teklife geçer');
    seller.leave();
    assert.deepEqual([seller.state.fishCargo.palamut, first.state.score, first.state.auctionBids], [100, 1_000_000, []]);
    assert.equal(first.sync().auctions[0].result.cancelled, true);
});

test('a sale is saved for the players who did not send the request', async () => {
    const engine = createEngine(), saved = new Map();
    const storage = {
        signIn: async key => key, recordVisit: async () => {}, loadProgress: async () => ({ state: null, version: 0 }),
        saveProgress: async (id, state, version) => { saved.set(id, structuredClone(state)); return version + 1; },
        createRoom: async () => true, saveRoom: async () => {}, deleteUnusedRooms: async () => {}
    };
    const [x, y] = atPort('hall');
    const sessions = createSessions({ engine, storage, initialState: now => ({ ...playerRules.initialState(now), boatX: x, boatY: y, fishCargo: { palamut: 60, lufer: 0, torik: 0, sardalya: 0, hamsi: 0 } }) });
    const [sellerKey, buyerKey] = ['a', 'b'].map(letter => letter.repeat(48)), realNow = Date.now;
    let now = START;
    Date.now = () => now;
    try {
        const seller = await sessions.enter({ create: true, name: 'A', playerKey: sellerKey });
        const buyer = await sessions.enter({ code: seller.code, name: 'B', playerKey: buyerKey });
        const run = (action, { code, token }, fields) => sessions.run(action, { code, token, position: [x, y], angle: 0, net: [], ...fields });
        const { id, auctions: [{ cap }] } = run('command', seller, { sequence: 1, type: 'openAuction', args: { species: 'palamut', quantity: 20, opening: 1 } });
        run('command', buyer, { sequence: 1, type: 'bid', args: { id, amount: cap } });
        now += durationMs;
        run('sync', buyer);
        await new Promise(setImmediate);
        assert.deepEqual([saved.get(sellerKey).fishCargo.palamut, saved.get(buyerKey).fishCargo.palamut], [40, 80]);
        assert.ok(saved.get(sellerKey).score > config.startingBalance);
        assert.equal(saved.get(buyerKey).score, config.startingBalance - cap);
    } finally {
        Date.now = realNow;
    }
});

test('random auctions neither create nor lose fish or money', () => {
    for (let index = 0; index < 80; index++) {
        let seed = index + 1, now = START + index * 9_999_991;
        const random = () => (seed = seed * 48271 % 2147483647) / 2147483647, pick = list => list[Math.floor(random() * list.length)];
        const players = ['a', 'b', 'c'].map(id => {
            const state = playerRules.initialState(now), port = pick(playerRules.MARKETS);
            Object.assign(state, { score: pick([20_000, 400_000]), boatX: port.x, boatY: port.y });
            for (const key of SPECIES) state.fishCargo[key] = Math.floor(random() * 25);
            return { id, name: id, state };
        });
        const sum = list => list.reduce((total, value) => total + value, 0);
        const fishOf = ({ state }) => sum(Object.values(state.fishCargo)) + (state.auctionLot?.quantity ?? 0);
        const moneyOf = ({ state }) => state.score + sum(state.auctionBids.map(({ amount }) => amount));
        let fish = sum(players.map(fishOf)), money = sum(players.map(moneyOf));
        const auctions = [], settled = new Set();
        for (let i = 0; i < 50; i++) {
            now += Math.floor(random() * 9000);
            const player = pick(players), auction = pick(auctions.filter(({ result }) => !result));
            const minimum = auction && auctionRules.view([auction], player)[0].nextBid, chance = random();
            try {
                if (chance < 0.04) auctionRules.leave(auctions, players, player, now);
                else if (chance < 0.3) auctionRules.open(auctions, player, { species: pick(SPECIES), quantity: Math.floor(random() * 20), opening: pick([0.8, 1, 1.2, 3]) }, now);
                else if (chance < 0.7) auctionRules.bid(auctions, players, player, { id: auction?.id, amount: Math.round((minimum ?? 10) * pick([1, 1, 1.1, 0.9])) }, now);
                else auctionRules.advance(auctions, players, now);
            } catch (error) {
                if (!error.status) throw error;
            }
            // Balık yalnızca tüccara satılınca denizden çıkar; para yalnızca tüccardan gelir, komisyonla gider.
            for (const { id, result, bids, quantity } of auctions) {
                if (!result?.sold || settled.has(id)) continue;
                settled.add(id);
                const { player: buyer, amount } = bids.at(-1);
                money += result.payout - (buyer ? amount : 0);
                if (!buyer) fish -= quantity;
            }
            assert.deepEqual([sum(players.map(fishOf)), sum(players.map(moneyOf))], [fish, money], `${index}/${i}`);
            for (const { state } of players) assert.ok(state.score >= 0 && playerRules.cargoLoad(state) <= playerRules.cargoCapacity(state), `${index}/${i}`);
        }
    }
});
