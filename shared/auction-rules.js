'use strict';

// Balık mezadı: iskeledeki oyuncu ambarındaki bir türü satışa çıkarır, odadaki oyuncular ve hal tüccarları fiyatı artırır.
// Açık mezatlar odaya aittir ve yalnızca bellekte durur. Satıştaki balık (auctionLot) ve önde olan tekliflerin parası
// (auctionBids) oyuncunun kaydındadır; oturum nasıl kapanırsa kapansın release ikisini de geri verir.
// Ayarlar shared/game-config.json içindeki auction alanındadır.
// players: odadaki oyuncular, { id, name, state } nesneleri. Başkasının isteğiyle durumu değişen oyuncu unsaved ile işaretlenir.
function createAuctionRules({ playerRules }) {
    const { config } = playerRules, settings = config.auction;

    function reject(message, status = 409) {
        throw Object.assign(new Error(message), { status });
    }

    const roundUp = value => Math.ceil(value / 10) * 10;
    const loadOf = ({ species, quantity }) => quantity * config.species[species].load;

    // Balığın o iskeledeki o anki değeri.
    const lotValue = (state, portKey, species, quantity, now) =>
        quantity * Math.round(playerRules.marketPrices(portKey, now).prices[playerRules.SPECIES_KEYS.indexOf(species)] * state.cargoFreshness[species]);

    // Tüccarların vereceği en yüksek fiyat, balığın değerine oranla. Piyasa dönemi boyunca aynı kalır; satılmayan balığı
    // yeniden çıkarmak daha iyi alıcı getirmez.
    function merchantRates(portKey, species, now) {
        const period = Math.floor(now / playerRules.PERIOD_MS);
        const port = playerRules.MARKETS.findIndex(({ key }) => key === portKey), index = playerRules.SPECIES_KEYS.indexOf(species);
        const { merchants, minRate, maxRate } = settings;
        let seed = (period % 1_000_000 * 1009 + port * 131 + index * 17 + 7) % 2147483647;
        const next = () => { seed = (seed * 48271 + 1) % 2147483647; };
        for (let i = 0; i < 3; i++) next();
        return merchants.map(() => {
            next();
            return minRate + seed % 101 / 100 * (maxRate - minRate);
        });
    }

    const leaderOf = auction => auction.bids.at(-1) ?? null;
    const isOpen = (auction, now) => !auction.result && now < auction.endsAt;
    // Sıradaki en düşük teklif; tavana ulaşılmışsa null.
    function nextBid({ bids, opening, cap }) {
        if (!bids.length) return opening;
        const { amount } = bids.at(-1);
        return amount >= cap ? null : Math.min(cap, roundUp(amount * (1 + settings.step)));
    }

    // Kayıttaki balık ve para

    function returnLot(state) {
        const lot = state.auctionLot;
        if (!lot) return;
        state.auctionLot = null;
        playerRules.loadCargo(state, lot.species, lot.quantity, lot.freshness);
    }
    // Teklifin ayırdığı parayı ve ambar yerini açar; refund false ise para satıcıya geçmiştir.
    function releaseBid(state, id, refund = true) {
        const held = state.auctionBids.find(bid => bid.id === id);
        if (!held) return;
        state.auctionBids = state.auctionBids.filter(bid => bid !== held);
        if (refund) state.score += held.amount;
    }
    function holdBid(state, { id, species, quantity }, amount) {
        state.score -= amount;
        state.auctionBids.push({ id, species, quantity, amount });
    }
    // Açık mezadı kalmayan oyuncunun balığını ve parasını geri verir.
    function release(state) {
        returnLot(state);
        for (const { id } of [...state.auctionBids]) releaseBid(state, id);
    }
    // Teklif için ne eksik; yoksa null.
    function bidProblem(state, auction, amount) {
        if (state.score < amount) return 'Bakiye yetersiz.';
        return playerRules.cargoCapacity(state) - playerRules.cargoLoad(state) < loadOf(auction) ? 'Ambarda bu balığa yer yok.' : null;
    }

    // Mezat

    const playerOf = (players, id) => players.find(player => player.id === id);
    function touch(player) {
        player.unsaved = true;
        return player.state;
    }
    function dropLeader(auction, players) {
        const leader = leaderOf(auction);
        if (leader?.player) releaseBid(touch(playerOf(players, leader.player)), auction.id);
    }
    function extend(auction, at) {
        auction.endsAt = Math.max(auction.endsAt, at + settings.extendMs);
    }
    function placeBid(auction, players, bid, at) {
        dropLeader(auction, players);
        auction.bids.push(bid);
        if (bid.player) holdBid(touch(playerOf(players, bid.player)), auction, bid.amount);
        extend(auction, at);
    }

    function random(auction) {
        auction.seed = auction.seed * 48271 % 2147483647;
        return auction.seed;
    }
    const merchantDelay = auction => settings.bidMinMs + random(auction) % (settings.bidMaxMs - settings.bidMinMs + 1);

    function open(auctions, player, { species, quantity, opening }, now) {
        const { state } = player, port = playerRules.portAt(state.boatX, state.boatY);
        if (port?.type !== 'market') reject('Mezat için bir balık alıcısının iskelesine yanaş.');
        if (!playerRules.SPECIES_KEYS.includes(species) || !Number.isInteger(quantity) || quantity < 1 || !settings.openings.includes(opening)) {
            reject('Mezat isteği geçersiz.', 400);
        }
        if (state.auctionLot) reject('Aynı anda yalnızca bir mezat açabilirsin.');
        if (state.fishCargo[species] < quantity) reject('Teknede bu kadar balık yok.');
        const value = lotValue(state, port.key, species, quantity, now), freshness = state.cargoFreshness[species];
        const auction = {
            id: `${now}-${player.id}`, seller: player.id, sellerName: player.name, port: port.key, species, quantity, freshness,
            opening: roundUp(value * opening), cap: roundUp(value * settings.capRate),
            limits: merchantRates(port.key, species, now).map(rate => Math.floor(value * rate)),
            bids: [], endsAt: now + settings.durationMs, seed: now % 2147483646 + 1, result: null
        };
        auction.merchantAt = now + merchantDelay(auction);
        state.fishCargo[species] -= quantity;
        state.auctionLot = { species, quantity, freshness };
        auctions.push(auction);
        return { id: auction.id };
    }

    function bid(auctions, players, player, { id, amount }, now) {
        const auction = auctions.find(entry => entry.id === id);
        if (!auction || !isOpen(auction, now)) reject('Bu mezat kapandı.');
        if (auction.seller === player.id) reject('Kendi balığına teklif veremezsin.');
        if (leaderOf(auction)?.player === player.id) reject('En yüksek teklif zaten senin.');
        const minimum = nextBid(auction);
        if (minimum === null) reject('Bu mezatta en yüksek fiyata ulaşıldı.');
        if (!Number.isSafeInteger(amount) || amount > auction.cap) reject('Teklif geçersiz.', 400);
        if (amount < minimum) reject('Fiyat yükseldi. Yeni tutarı kontrol edip tekrar teklif ver.');
        const problem = bidProblem(player.state, auction, amount);
        if (problem) reject(problem);
        placeBid(auction, players, { player: player.id, name: player.name, amount }, now);
        return { amount };
    }

    function merchantBid(auction, players, at) {
        const amount = nextBid(auction), leader = leaderOf(auction);
        if (amount === null) return;
        const willing = settings.merchants.filter((name, index) => auction.limits[index] >= amount && (leader?.player || leader?.name !== name));
        if (willing.length) placeBid(auction, players, { player: null, name: willing[random(auction) % willing.length], amount }, at);
    }

    function settle(auction, players) {
        const seller = touch(playerOf(players, auction.seller)), leader = leaderOf(auction);
        if (!leader) {
            returnLot(seller);
            auction.result = { sold: false, payout: 0 };
            return;
        }
        const payout = leader.amount - Math.floor(leader.amount * settings.commission);
        seller.auctionLot = null;
        seller.score += payout;
        if (leader.player) {
            const buyer = touch(playerOf(players, leader.player));
            releaseBid(buyer, auction.id, false);
            playerRules.loadCargo(buyer, auction.species, auction.quantity, auction.freshness);
        }
        auction.result = { sold: true, payout };
    }

    // Tüccarların tekliflerini zamanı geldikçe işler, süresi dolan mezadı sonuçlandırır ve eskileri listeden siler.
    function advance(auctions, players, now) {
        for (const auction of auctions) {
            if (auction.result) continue;
            while (auction.merchantAt <= now && auction.merchantAt < auction.endsAt) {
                merchantBid(auction, players, auction.merchantAt);
                auction.merchantAt += merchantDelay(auction);
            }
            if (now < auction.endsAt) continue;
            settle(auction, players);
            auction.closedAt = now;
        }
        const kept = auctions.filter(auction => !auction.result || now - auction.closedAt < settings.keepMs);
        if (kept.length < auctions.length) auctions.splice(0, auctions.length, ...kept);
    }

    // Odadan çıkan oyuncunun mezadı iptal olur, teklifleri geri çekilir. Öndeyse sıra, parası ve yeri hâlâ yeten önceki
    // teklife geçer. players çıkan oyuncuyu da içerir.
    function leave(auctions, players, player, now) {
        for (const auction of auctions) {
            if (auction.result) continue;
            if (auction.seller === player.id) {
                dropLeader(auction, players);
                auction.result = { sold: false, payout: 0, cancelled: true };
                auction.closedAt = now;
                continue;
            }
            const led = leaderOf(auction)?.player === player.id;
            auction.bids = auction.bids.filter(entry => entry.player !== player.id);
            if (!led) continue;
            let leader = leaderOf(auction);
            while (leader?.player && bidProblem(playerOf(players, leader.player).state, auction, leader.amount)) {
                auction.bids.pop();
                leader = leaderOf(auction);
            }
            if (leader?.player) holdBid(touch(playerOf(players, leader.player)), auction, leader.amount);
            extend(auction, now);
        }
        release(player.state);
    }

    // Oyuncuya gösterilen mezatlar; tüccarların sınırı bildirilmez.
    function view(auctions, player) {
        return auctions.map(auction => {
            const { id, seller, sellerName, port, species, quantity, freshness, endsAt, cap, result } = auction, leader = leaderOf(auction);
            return {
                id, sellerName, port, species, quantity, freshness, endsAt, cap, result, mine: seller === player.id,
                price: leader?.amount ?? null, leader: leader?.name ?? null, leading: leader?.player === player.id,
                nextBid: nextBid(auction)
            };
        });
    }

    return { lotValue, merchantRates, roundUp, bidProblem, release, open, bid, advance, leave, view };
}

if (typeof module === 'object') module.exports = createAuctionRules;
