'use strict';

// Bir denizin kuralları: sürü stokları, balık hareketi, tekneler, komutlar, ağ ve av. Oyunda sunucu,
// menünün arkasında tarayıcı aynı motoru çalıştırır.
// Kurallara uymayan istekler `status` alanı taşıyan bir hatayla reddedilir.
// rocks: ağın takıldığı taşlar, [x, y, yarıçap] satırları.
// shoreLights: gece balığı açığa kaçıran sahil ışıkları, [x, y, yarıçap] satırları.
// depthAt(x, y): kulaç cinsinden derinlik, karada 0.
function createRoomEngine({
    roomRules, reefRules, fishingService, fishSchoolSizes, reserveRules, playerRules, dolphinRules, auctionRules, depthAt, shoals, shoalSpots, rocks,
    shoreLights = [],
    random = Math.random
}) {
    const playerLimit = 8;
    const presenceWindow = 12_000;
    // En uzun sonar menzilini (yaklaşık 4060) kapsar; sürünün dolaşma alanı buna eklenir.
    const activeDistance = 4300;
    const { signals, horn, minOpenShoals } = playerRules.config;
    const { captain } = playerRules;
    const isOpenIn = room => (x, y) => captain.isOpenAt(room.openLevel, x, y);
    // Açık bölgelerdeki sürü noktaları, seviyeye göre.
    const openSpots = new Map();
    function openSpotsOf(room) {
        if (!openSpots.has(room.openLevel)) {
            const isOpen = isOpenIn(room);
            openSpots.set(room.openLevel, Object.fromEntries(Object.entries(shoalSpots).map(([key, spots]) => [key, spots.filter(([x, y]) => isOpen(x, y))])));
        }
        return openSpots.get(room.openLevel);
    }

    // Bölgeleri denizdeki en yüksek seviye açar; böylece arkadaşlar aynı yerde avlanır. Boş odada son seviye kalır.
    // accessBefore: hava diliminin başındaki seviye; süren imdat çağrısının yeri buna göre kalır.
    function updateAccess(room, now) {
        const players = [...room.players.values()];
        if (!players.length) return;
        const level = Math.max(room.openLevel, ...players.map(({ state }) => captain.levelOf(state.captain.xp)));
        const period = Math.floor(now / playerRules.PERIOD_MS);
        if (level > room.openLevel && room.accessBefore?.period !== period) room.accessBefore = { period, level: room.openLevel };
        room.openLevel = level;
        for (const { state } of players) Object.assign(state, { openLevel: level, accessBefore: room.accessBefore ?? null });
    }

    function reject(message, status = 400) {
        throw Object.assign(new Error(message), { status });
    }

    function validPoint(point) {
        return Array.isArray(point) && point.length === 2
            && Number.isFinite(point[0]) && point[0] >= 0 && point[0] <= 60_000
            && Number.isFinite(point[1]) && point[1] >= 0 && point[1] <= 61_815;
    }

    const migrationAreas = now => species => playerRules.migrationArea(species, now);

    function createRoom(code, now) {
        const roomShoals = shoals.map(row => {
            const result = [...row];
            if (row[6] !== true) result[3] = reefRules.drawSize(row[7], row[0], fishSchoolSizes.draw);
            return result;
        });
        for (const shoal of roomShoals) {
            if (roomRules.isMovableShoal(shoal)) roomRules.moveShoal(shoal, roomShoals, shoalSpots);
        }
        const stocks = roomShoals.map(row => ({ amount: row[3], fish: roomRules.distributeStock(row[3]) }));
        roomRules.migrateShoals(roomShoals, stocks, shoalSpots, migrationAreas(now));
        // İlk bölgenin sürüleri oda ilk kez kaydedilmeden yerleşir.
        const start = { openLevel: 1 };
        roomRules.fillOpenSea(roomShoals, stocks, openSpotsOf(start), isOpenIn(start), minOpenShoals);
        return {
            code,
            players: new Map(),
            activeAt: now,
            stockRevision: 0,
            shoals: roomShoals,
            stocks,
            ...start,
            auctions: []
        };
    }

    // state: oyuncunun kaydı; verilmezse yeni oyuncu.
    function addPlayer(room, token, { id, name }, now, state = null) {
        const player = {
            id, name, seenAt: now, state: state ?? playerRules.initialState(now),
            track: {}, lastCatch: null, lastCommand: null,
            attack: null, fedPacks: {},
            // landedKg: bu girişte tekneye alınan balık, odadaki sıralama için. signal: son işaret { id, at }.
            // hornAt: düdüğün son çalındığı an.
            landedKg: 0, signal: null, hornAt: 0
        };
        playerRules.pauseCargo(player.state, now);
        // Önceki oturum düzgün kapanmadıysa mezattaki balık ve para kayıtta kalmıştır.
        auctionRules.release(player.state);
        playerRules.advance(player.state, now);
        playerRules.claimAchievements(player.state);
        const first = !room.players.size;
        room.players.set(token, player);
        updateAccess(room, now);
        // Boş denize ilk giren için bölge yeni açılmış sayılmaz.
        if (first) room.accessBefore = player.state.accessBefore = null;
        // Kaydı kapalı bir bölgede kalan tekne Limanım'dan başlar.
        if (!captain.isOpenAt(room.openLevel, player.state.boatX, player.state.boatY)) {
            const { x, y } = playerRules.config.ports.find(port => port.type === 'harbor');
            Object.assign(player.state, { boatX: x, boatY: y });
        }
        room.activeAt = now;
        return player;
    }

    // Son oyuncu çıkınca bölgeler kapanır. keepRegions: oyuncu odaya geri dönecek (yeniden bağlanma, sunucunun kapanması).
    function removePlayer(room, token, now, keepRegions = false) {
        const player = room.players.get(token);
        if (!player) return;
        const players = [...room.players.values()];
        // Süresi dolmuş mezat iptal edilmez, sonuçlanır.
        auctionRules.advance(room.auctions, players, now);
        auctionRules.leave(room.auctions, players, player, now);
        room.players.delete(token);
        if (!room.players.size && !keepRegions) room.openLevel = 1;
    }

    // Oyuncunun gördüğü mezatlar; önce süresi gelen teklifler ve satışlar işlenir.
    function auctionSnapshot(room, player, now) {
        auctionRules.advance(room.auctions, [...room.players.values()], now);
        return auctionRules.view(room.auctions, player);
    }

    function presentPlayers(room, now) {
        return [...room.players.values()].filter(player => now - player.seenAt < presenceWindow);
    }

    function stockSnapshot(room, now) {
        for (const [id, stock] of room.stocks.entries()) {
            if (stock.amount > 0 && !fishSchoolSizes.isVisible(room.shoals[id][0], stock.amount)) {
                stock.amount = 0;
                stock.fish.fill(0);
                room.stockRevision++;
            }
        }
        room.stockRevision += roomRules.recoverReefShoals(room.shoals, room.stocks, reefRules.monthIndex(now), reefRules);
        const areaOf = migrationAreas(now), present = presentPlayers(room, now);
        const hasBoatNearby = shoal => present.some(({ boat }) => boat && isNearby(boat.position, shoal));
        room.stockRevision += roomRules.migrateShoals(room.shoals, room.stocks, shoalSpots, areaOf, activeShoals(present));
        room.stockRevision += roomRules.restockShoals(room.shoals, room.stocks, openSpotsOf(room), undefined, areaOf, isOpenIn(room));
        room.stockRevision += roomRules.fillOpenSea(room.shoals, room.stocks, openSpotsOf(room), isOpenIn(room), minOpenShoals, hasBoatNearby);
        return {
            stocks: room.stocks.map(stock => stock.amount),
            schoolSizes: room.shoals.map(shoal => shoal[3]),
            shoalPositions: room.shoals.map(([, x, y, , , roam]) => [x, y, roam]),
            fishStocks: room.stocks.map(stock => stock.fish.slice()),
            stockRevision: room.stockRevision
        };
    }

    const isNearby = ([x, y], [, shoalX, shoalY, , spread, roam]) =>
        Math.hypot(x - shoalX, y - shoalY) <= activeDistance + spread + (roam ?? 100);

    // Yalnızca bir teknenin yakınındaki sürüler hesaplanır. Teknesi henüz bilinmeyen oyuncu
    // varken hepsi hesaplanır.
    function activeShoals(present) {
        if (present.some(player => !player.boat)) return () => true;
        return shoal => present.some(({ boat }) => isNearby(boat.position, shoal));
    }

    function advanceRoom(room, now) {
        const present = presentPlayers(room, now);
        const isActive = activeShoals(present);
        const boats = present.filter(player => player.boat).map(({ boat }) => {
            if (!boat.deploying || boat.net.length < 2) return boat;
            const xs = boat.net.map(point => point[0]);
            const ys = boat.net.map(point => point[1]);
            return { ...boat, netBounds: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] };
        });
        // Saldırıdaki avcılar rotasında değildir; balıklar yalnızca gezinenlerden kaçar.
        const attacking = new Set(boats.flatMap(boat => boat.predators.map(([id]) => id)));
        const packs = roomRules.roomPacks(room.code, room.shoals, reefRules.monthIndex(now)).filter((_, id) => !attacking.has(id));
        const moon = playerRules.moonLight(now);
        for (const [id, stock] of room.stocks.entries()) {
            // Duran sürü yeniden etkinleşince o anki yerinde baştan dizilir.
            if (!isActive(room.shoals[id])) {
                stock.motion = null;
                continue;
            }
            roomRules.advanceMotion(room.shoals[id], id, stock, now, boats, room.shoals, packs, moon, shoreLights);
        }
    }

    // Oyuncuya yalnızca teknesinin yakınındaki sürüler gönderilir.
    // Motor balık satırlarını yerinde değiştirdiğinden dışarıya kopyası verilir.
    function motionSnapshot(room, position) {
        return room.stocks.map(({ motion }, id) => {
            if (!motion) return null;
            const near = !position || isNearby(position, room.shoals[id]);
            return near ? { time: motion.time, fish: motion.fish.slice() } : null;
        });
    }

    function snapshot(room, player, now, { knownRevision = null } = {}) {
        const stock = stockSnapshot(room, now);
        if (knownRevision === stock.stockRevision) {
            delete stock.fishStocks;
            delete stock.shoalPositions;
        }
        advanceRoom(room, now);
        const present = presentPlayers(room, now), auctions = auctionSnapshot(room, player, now);
        return {
            auctions,
            motion: motionSnapshot(room, player.boat?.position),
            players: present.filter(other => other !== player && other.boat)
                .map(other => ({
                    id: other.id, name: other.name, ...other.boat, landedKg: other.landedKg,
                    level: playerRules.captain.levelOf(other.state.captain.xp),
                    signal: other.signal && now - other.signal.at < signals.showMs ? other.signal : null,
                    horn: now - other.hornAt < horn.hearMs ? other.hornAt : null
                })),
            count: present.length, landedKg: player.landedKg,
            serverTime: now,
            player: player.state,
            attack: attackView(player),
            joint: player.netCapture?.partner ? heldNet(player) : null,
            ...stock
        };
    }

    // Her istek teknenin yerini de taşır. Kabul edilmeyen harekette tekne eski yerinde kalır ve istemci
    // corrected alanıyla oraya döndürülür.
    function moveBoat(player, { position, angle, clock, impact, autopilot }, now) {
        if (!validPoint(position) || !Number.isFinite(angle)) reject('Tekne durumu geçersiz.');
        const accepted = playerRules.moveBoat(player.state, player.track, position, angle, now, depthAt, autopilot === true);
        playerRules.advance(player.state, now);
        playerRules.wearBoat(player.state, player.track, { clock, impact }, now);
        advanceClock(player, clock, now);
        if (player.boat) Object.assign(player.boat, { position: boatPosition(player), angle: player.state.boatAngle });
        return accepted ? {} : { corrected: true };
    }
    const boatPosition = ({ state }) => [state.boatX, state.boatY];

    function syncBoat(room, player, body, now) {
        const { net } = body;
        advanceRoom(room, now);
        if (!Array.isArray(net) || net.length > 100 || !net.every(validPoint)) reject('Tekne durumu geçersiz.');
        const moved = moveBoat(player, body, now);
        // Ağı denizde olmayan oyuncu avı bırakmıştır.
        if (!net.length) endHaul(room, player, now);
        const { state } = player;
        const lamp = typeof body.lamp === 'boolean' ? body.lamp : null;
        if (lamp && player.cast) player.cast.lampUsed = true;
        player.boat = {
            position: boatPosition(player), angle: state.boatAngle, length: state.boatLengthMeters, net,
            deploying: body.deploying === true,
            netSpecies: state.activeNet ? playerRules.config.nets[state.activeNet].species : [],
            predators: [],
            ...roomRules.netDamage(body.tears, body.bites, net.length),
            paint: state.boatPaints[state.boatLengthMeters] ?? null,
            lamp, lampLevel: state.lampLevel,
            wear: Math.round(playerRules.wearOf(state)), tow: state.tow?.length ?? null,
            updatedAt: now
        };
        updateAttack(room, player, now);
        player.boat.predators = attackingPacks(room, player, body.predators, now);
        return { ...moved, ...snapshot(room, player, now, { knownRevision: body.stockRevision }) };
    }

    // İstemcinin istediği işlem. Yanıtı kaybolup yinelenen istek aynı sonucu alır, işlem ikinci kez yapılmaz.
    function runCommand(room, player, body, now) {
        const { sequence, type, args } = body;
        const last = player.lastCommand;
        const reply = () => ({ ...player.lastCommand, auctions: auctionSnapshot(room, player, now), serverTime: now, player: player.state });
        if (last && sequence === last.sequence) return reply();
        if (!Number.isSafeInteger(sequence) || sequence <= (last?.sequence ?? 0)) reject('Komut geçersiz.');
        const moved = moveBoat(player, body, now);
        auctionRules.advance(room.auctions, [...room.players.values()], now);
        const result = type === 'cast' ? castNet(room, player, args, body.lamp === true, now)
            : type === 'openAuction' ? auctionRules.open(room.auctions, player, args ?? {}, now)
            : type === 'bid' ? auctionRules.bid(room.auctions, [...room.players.values()], player, args ?? {}, now)
            : type === 'signal' ? sendSignal(player, args, now)
            : type === 'horn' ? soundHorn(player, now)
            : type === 'endFastTravel' ? endFastTravel(player) : playerRules.runCommand(player.state, type, args, now, depthAt);
        if (result.paidDistance) player.track.paidDistance = result.paidDistance;
        if (result.relocated && player.boat) player.boat.position = boatPosition(player);
        player.lastCommand = { ...moved, ...result, sequence };
        return reply();
    }

    // Hızlı gidiş vardı ya da iptal edildi: ödenen yolun kalanı kullanılamaz. İsteğin taşıdığı son konum bundan önce işlenir.
    function endFastTravel(player) {
        player.track.paidDistance = 0;
        return {};
    }

    // Odadakilere hazır bir ileti gösterir; serbest metin gönderilemez.
    function sendSignal(player, args, now) {
        const id = args?.id;
        if (!Number.isInteger(id) || id < 0 || id >= signals.texts.length) reject('İşaret bulunamadı.');
        if (player.signal && now - player.signal.at < signals.gapMs) reject('Yeni işaret için biraz bekle.', 429);
        player.signal = { id, at: now };
        return {};
    }

    // Düdüğü odadakiler de duyar. Çok sık çalınan düdük hata sayılmaz, yalnızca iletilmez.
    // Aralığı tarayıcı da uygular; yol gecikmesindeki oynama yüzünden burada yarısı aranır.
    function soundHorn(player, now) {
        if (now - player.hornAt >= horn.gapMs / 2) player.hornAt = now;
        return {};
    }

    // haul: avın kimliği olan başlangıç zamanı. Yolda geçen süre için en çok 5 saniye geriye alınır.
    function castNet(room, player, args, lampUsed, now) {
        const haul = args?.haul;
        if (!Number.isFinite(haul)) reject('Ağ durumu doğrulanamadı.');
        const problem = playerRules.castProblem(player.state);
        if (problem) reject(problem, 409);
        endHaul(room, player, now);
        const { clock = 0 } = player.track, startedAt = Number.isFinite(args.clock) ? args.clock : clock;
        player.cast = { haul, at: Math.min(now, Math.max(haul, now - 5000)), clock: Math.min(clock, Math.max(startedAt, clock - 5000)), lampUsed };
        return {};
    }

    function pathLength(points) {
        let length = 0;
        for (let i = 1; i < points.length; i++) length += Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
        return length;
    }

    // Ağ, teknenin geçen sürede çizebileceği ve boyunun yettiği bir yol olmalı, teknede bitmelidir.
    function validHaulNet(player, points, now) {
        if (!Array.isArray(points) || points.length < 3 || points.length > 200 || !points.every(validPoint)) return false;
        const { state, cast } = player, drawnMs = Math.min(now - cast.at, player.track.clock - cast.clock);
        const length = pathLength(points), [endX, endY] = points.at(-1);
        return length <= playerRules.netLengthKulac(state) * fishingService.pixelsPerKulac + 60
            && length <= playerRules.maxSpeed(state) * 1.3 * drawnMs / 1000 + 150
            && Math.hypot(endX - state.boatX, endY - state.boatY) <= 100;
    }

    // Ağın iki ucu arasındaki açıklık (kulaç). Tekne başlangıca dönünce ağ kendiliğinden kapanır.
    function netGap(points, [boatX, boatY]) {
        const [startX, startY] = points[0], [endX, endY] = points.at(-1);
        const closed = pathLength(points) > 140 && Math.hypot(boatX - startX, boatY - startY) <= 46;
        return fishingService.gap({ x: startX, y: startY }, { x: endX, y: endY }, closed);
    }

    // Yasak alandaki Sahil Güvenlik denetimi: her avda her alan için bir kez zar atılır ve ceza o anda kesilir.
    // Yinelenen istek aynı sonucu alır. fines: alan kimliği -> ceza; yakalanmadıysa null.
    function inspectHaul(room, player, body, now) {
        const { reserve, haul } = body;
        if (!reserveRules.has(reserve) || !Number.isFinite(haul)) reject('Denetim isteği geçersiz.');
        const moved = moveBoat(player, body, now);
        if (player.inspection?.haul !== haul) player.inspection = { haul, fines: {} };
        const { fines } = player.inspection;
        if (!Object.hasOwn(fines, reserve)) {
            fines[reserve] = random() < reserveRules.chance ? reserveRules.fine(player.state.score) : null;
            player.state.score -= fines[reserve] ?? 0;
        }
        return { ...moved, serverTime: now, caught: fines[reserve] !== null, fine: fines[reserve] ?? 0, player: player.state };
    }

    // Denetim yalnızca aynı av için geçerlidir; başka kimlikle yeniden zar atılamaz.
    const inspectionOf = (player, haul) => player.inspection?.haul === haul ? player.inspection : null;

    // Ağın değdiği her yasak alan denetlenmiş ve hiçbirinde yakalanılmamış olmalıdır.
    function passedInspection(points, now, inspection, cleared = []) {
        const fines = inspection?.fines ?? {};
        return Object.values(fines).every(fine => fine === null)
            && reserveRules.required(points, now).every(id => cleared.includes(id) || Object.hasOwn(fines, id));
    }

    // body.partner: ağını uç uca getiren oyuncunun kimliği. O zaman iki ağ tek halka sayılır, balık paylaşılır ve ortağın
    // ağı da burada kapanır; ortak bunu sonraki yanıtındaki joint alanından öğrenir.
    function captureNet(room, player, body, now) {
        const { points, closedAt, haul } = body;
        const moved = moveBoat(player, body, now);
        const { state, cast, netCapture: closed } = player;
        // Yanıtı kaybolup yinelenen istek aynı sonucu alır; ağ ikinci kez kapanmaz. Ortağın az önce kapattığı ağ da böyledir.
        if (closed && closed.cast.haul === haul && (closed.closedAt === closedAt || closed.partner)) return captureView(room, player, moved, now);
        if (!player.boat || !cast || cast.haul !== haul || !state.activeNet || moved.corrected || !validHaulNet(player, points, now)
            || !Number.isFinite(closedAt) || closedAt > now + 5000 || closedAt < now - 10000) {
            reject('Ağ durumu doğrulanamadı.');
        }
        const joint = body.partner === undefined ? null : joinPartner(room, player, points, body.partner, now);
        const gap = joint ? 0 : netGap(points, boatPosition(player));
        if (gap > fishingService.maxGapKulac) reject('Ağ çok açık kaldı.');
        if (!passedInspection(points, now, inspectionOf(player, haul))) reject('Yasak alandaki av denetlenmedi.', 403);
        stockSnapshot(room, now);
        advanceRoom(room, now);
        const ring = joint?.ring ?? points;
        const enclosed = room.stocks.map(stock => stock.motion?.fish.flatMap((fish, index) =>
            stock.fish[index] > 0 && fishingService.contains(fish[0], fish[1], ring) ? [index] : []) ?? []);
        if (!joint) holdNet(room, player, { points, ring, enclosed, closedAt, gap }, now);
        else {
            const { partner } = joint, speciesOf = net => playerRules.config.nets[net.state.activeNet].species;
            const [own, theirs] = fishingService.shareFish(enclosed, id => room.shoals[id][0], speciesOf(player), speciesOf(partner));
            holdNet(room, player, { points, ring, enclosed: own, closedAt, gap, partner: partner.name }, now);
            holdNet(room, partner, { points: joint.points, ring, enclosed: theirs, closedAt, gap, partner: player.name }, now);
        }
        return captureView(room, player, moved, now);
    }

    function joinPartner(room, player, points, id, now) {
        const partner = presentPlayers(room, now).find(other => other !== player && other.id === id);
        if (!partner?.boat?.deploying || !partner.cast || !partner.state.activeNet) reject('Ortağının ağı suda değil.', 409);
        const theirs = [...partner.boat.net, boatPosition(partner)];
        const ring = fishingService.joinNets(points, boatPosition(player), partner.boat.net, boatPosition(partner), playerRules.config.jointHaul);
        if (!ring || !validHaulNet(partner, theirs, now)) reject('Ağların uçları birleşmedi.', 409);
        if (!passedInspection(theirs, now, inspectionOf(partner, partner.cast.haul))) reject('Ortağının ağı yasak alanda.', 403);
        return { partner, ring, points: theirs };
    }

    // Kapanan ağı oyuncuya yazar. points: kendi ağı, ring: kapanan halka (ortak avda iki ağ birden).
    function holdNet(room, player, { points, ring, enclosed, closedAt, gap, partner = null }, now) {
        const { state, cast } = player, net = state.activeNet, { quality, depth } = state.netUpgrades[net];
        const snags = fishingService.rockSnags(ring, rocks, points);
        player.netCapture = {
            closedAt, at: now, clock: player.track.clock, points, enclosed, cast, net, partner,
            // Denetim yalnızca bu av için geçerlidir; ağ toplanırken başlayan yasak yeniden denetlenir.
            cleared: Object.keys(inspectionOf(player, cast.haul)?.fines ?? {}),
            gap: playerRules.effectiveGap(state, gap),
            netDepth: depth,
            catchLimit: Math.round(playerRules.catchLimit(state) * (partner === null ? 1 : 1 + playerRules.config.jointHaul.limitBonus)),
            depths: fishDepths(room, enclosed, playerRules.config.nets[net].species, closedAt),
            snag: { damage: playerRules.snagDamage(snags.length, quality), points: snags }
        };
        engageWhileDrawing(room, player, now);
        player.inspection = player.cast = null;
        updateAttack(room, player, now);
    }

    const heldNet = ({ netCapture: { cast, closedAt, enclosed, snag, partner } }) => ({ haul: cast.haul, closedAt, enclosed, snag, partner });

    function captureView(room, player, moved, now) {
        return {
            ...moved, serverTime: now, player: player.state, attack: attackView(player), ...heldNet(player),
            ...stockSnapshot(room, now), motion: motionSnapshot(room, boatPosition(player))
        };
    }

    // Ağdaki uygun balıkların derinliği: [sürü, balık, derinlik]. Hareketli saatindeki balık yüzeye yakın yüzer.
    function fishDepths(room, enclosed, species, closedAt) {
        return enclosed.flatMap((indices, id) => {
            const key = room.shoals[id][0];
            if (!species.includes(key)) return [];
            const rise = 1 - 0.4 * roomRules.speciesActivity(key, closedAt);
            return indices.map(index => {
                const [x, y] = room.stocks[id].motion.fish[index];
                return [id, index, Math.max(1, depthAt(x, y)) * rise];
            });
        });
    }

    // Ağı toplar. İstemci yalnızca portion bildirir: ağ kesildiyse o ana kadar toplanan pay.
    // torn: ağ saldırıda parçalandı, av kaybedildi.
    function landCatch(room, player, body, now) {
        const { sequence, closedAt, portion } = body;
        if (player.lastCatch && sequence === player.lastCatch.sequence) return { ...player.lastCatch, player: player.state };
        if (!Number.isSafeInteger(sequence) || sequence <= (player.lastCatch?.sequence ?? 0) || !player.boat
            || !Number.isFinite(portion) || portion <= 0 || portion > 1) {
            reject('Av isteği geçersiz.');
        }
        const moved = moveBoat(player, body, now);
        stockSnapshot(room, now);
        const capture = player.netCapture;
        const { state } = player;
        if (capture) updateAttack(room, player, now);
        const { attack } = player;
        const valid = capture && capture.closedAt === closedAt;
        const torn = Boolean(valid && attack && dolphinRules.isTorn(attack));
        const landed = valid && !torn && hasPulled(room, player, portion, now)
            && passedInspection(capture.points, now, inspectionOf(player, capture.cast.haul), capture.cleared);
        const accepted = {};
        let report = null, achievements = [];
        if (landed) {
            const damage = Math.min(100, (attack?.damage ?? 0) + capture.snag.damage), eaten = eatenBySpecies(room, attack);
            endHaul(room, player, now);
            const plan = fishingService.planHaul({
                fish: capture.depths.map(([id, index, trappedDepth]) => ({
                    typeKey: room.shoals[id][0], pairs: room.stocks[id].fish[index], trappedDepth, school: { id }, schoolIndex: index
                })).filter(fish => fish.pairs > 0),
                targets: playerRules.config.nets[capture.net].species,
                gap: fishingService.gapAfterCut(fishingService.gapWithDamage(capture.gap, damage), portion),
                depth: capture.netDepth, netType: capture.net,
                catchLimit: Math.floor(capture.catchLimit * fishingService.holdingRatio(damage) * portion),
                freeCargo: Math.max(0, playerRules.cargoCapacity(state) - playerRules.cargoLoad(state)),
                capacityCost: key => playerRules.config.species[key].load
            });
            for (const [id, taken] of takeClaims(room, capture, fishingService.claimsBySchool(fishingService.landedShares(plan)))) {
                const key = room.shoals[id][0];
                accepted[key] = (accepted[key] ?? 0) + taken;
            }
            report = { raw: plan.raw, gapLost: plan.gapLost, depthLost: plan.depthLost, capacityInfo: plan.capacityInfo, damage, eaten, snag: capture.snag.damage };
            report.fish = playerRules.captain.weighFish(state, accepted, random);
            for (const [key, amount] of Object.entries(accepted)) player.landedKg += amount * playerRules.config.species[key].load;
            achievements = playerRules.storeHaul(state, accepted, now, capture.cast.at, capture.cast.lampUsed, capture.partner !== null);
        }
        if (valid) endHaul(room, player, now);
        player.lastCatch = { ...moved, sequence, accepted, report, torn, attack: null, achievements, serverTime: now, ...stockSnapshot(room, now) };
        return { ...player.lastCatch, player: state };
    }

    // Yunuslar

    // Oyun saati yalnızca oyun duraklamadan ilerler. Gerçekte geçenden fazla ilerleyen saat kabul edilmez:
    // fazlası kadar bütün başlangıçlar kaydırılır.
    function advanceClock(player, clock, now) {
        const { track } = player;
        if (!Number.isFinite(clock) || clock < 0) return;
        const allowed = Math.min(60_000, now - (track.clockAt ?? now) + 2000);
        const excess = Math.max(0, clock - (track.clock ?? clock) - allowed);
        track.clockAt = now;
        track.clock = Math.max(clock, track.clock ?? clock);
        if (!excess) return;
        for (const start of [player.cast, player.netCapture]) if (start) start.clock += excess;
        for (const { members } of player.attack?.packs ?? []) for (const member of members) member.at += excess;
    }

    // Başka ağa saldıran ya da yeni doymuş gruplar.
    function busyPacks(room, player, now) {
        const fed = Object.keys(player.fedPacks).filter(id => player.fedPacks[id] > now).map(Number);
        return presentPlayers(room, now).filter(other => other !== player && other.boat)
            .flatMap(other => [...other.boat.predators.map(([id]) => id), ...(other.attack?.packs ?? []).map(({ id }) => id)]).concat(fed);
    }

    const roomPacks = (room, now) => roomRules.roomPacks(room.code, room.shoals, reefRules.monthIndex(now));
    // Ağdaki hedef balıklar: [sürü, balık].
    const preyOf = capture => capture ? capture.depths.map(([id, index]) => [id, index]) : [];

    function updateAttack(room, player, now) {
        const { cast, netCapture: capture, state, track: { clock = 0 } } = player;
        const points = capture?.points ?? player.boat?.net ?? [];
        if (!(cast || capture) || !points.length) return;
        const attack = player.attack ?? dolphinRules.newAttack((capture?.cast ?? cast).haul), prey = preyOf(capture);
        // Toplanan ağ tekneye doğru küçülür.
        const pulled = capture ? Math.min(1, (clock - capture.clock) / 1000 * pullSpeed(room, player)) : 0;
        const [boatX, boatY] = boatPosition(player);
        const inWater = points.map(([x, y]) => [x + (boatX - x) * pulled, y + (boatY - y) * pulled]);
        dolphinRules.engage(attack, {
            packs: roomPacks(room, now), shoals: room.shoals, points, inWater, prey, now, clock, random,
            busy: busyPacks(room, player, now), range: dolphinRules.attackRange(state.pingerLevel)
        });
        dolphinRules.bite(attack, {
            points, prey, clock, random, quality: state.netUpgrades[capture?.net ?? state.activeNet]?.quality ?? 1,
            available: (id, index) => room.stocks[id].fish[index], speciesOf: id => room.shoals[id][0],
            loadOf: key => playerRules.config.species[key].load
        });
        if (attack.packs.length) player.attack = attack;
    }

    // Ağ çevrilirken yunuslardan geçtiği hâlde bildirilmeyen saldırılar kapanan ağın yolundan bulunur.
    // Noktaların zamanı yaklaşık bilindiği için menzil biraz dar tutulur.
    function engageWhileDrawing(room, player, now) {
        const { cast, netCapture: { points }, state, track: { clock } } = player;
        const attack = player.attack ?? dolphinRules.newAttack(cast.haul), busy = busyPacks(room, player, now);
        const packs = roomPacks(room, now), range = dolphinRules.attackRange(state.pingerLevel) * 0.9;
        for (let step = 1; step <= 24; step++) {
            const part = step / 24;
            dolphinRules.engage(attack, {
                packs, shoals: room.shoals, points: points.slice(0, Math.ceil(part * (points.length - 1)) + 1), prey: [], busy, range, random,
                now: cast.at + (now - cast.at) * part, clock: cast.clock + (clock - cast.clock) * part
            });
        }
        if (attack.packs.length) player.attack = attack;
    }

    // Saniyede toplanan pay; yenen balık ağı hafifletir.
    function pullSpeed(room, { netCapture: { depths, points }, attack, state }) {
        const load = depths.reduce((sum, [id, index]) => sum + playerRules.config.species[room.shoals[id][0]].load
            * Math.max(0, room.stocks[id].fish[index] - (attack ? dolphinRules.eatenUnits(attack, id, index) : 0)), 0);
        return fishingService.pullSpeed(load, pathLength(points), playerRules.netLengthKulac(state) * fishingService.pixelsPerKulac);
    }
    // Bildirilen pay, hem oyunun hem gerçek saatin yettiği kadar olmalıdır.
    function hasPulled(room, player, portion, now) {
        const { netCapture: capture, track } = player;
        return Math.min(now - capture.at, track.clock - capture.clock) / 1000 >= portion / pullSpeed(room, player) * 0.9;
    }

    function eatenBySpecies(room, attack) {
        const result = {};
        for (const [id, , units] of attack?.eaten ?? []) result[room.shoals[id][0]] = (result[room.shoals[id][0]] ?? 0) + units;
        return result;
    }

    // Av biter ya da bırakılır: yenen balık ortak stoktan düşer, yunuslar bir süre doyar.
    function endHaul(room, player, now) {
        const { attack } = player;
        for (const [id, index, units] of attack?.eaten ?? []) {
            if (roomRules.takeShares(room.stocks[id], [index], units)) room.stockRevision++;
        }
        for (const { id } of attack?.packs ?? []) player.fedPacks[id] = now + playerRules.config.dolphins.restMs;
        player.attack = player.cast = player.netCapture = null;
    }

    // Saldıran grupların konumu yalnızca öteki oyunculara gösterilir; hangi grubun saldırdığını sunucu belirler.
    function attackingPacks(room, player, sent, now) {
        const rows = new Map(roomRules.claimPredators(sent, [])), packs = roomPacks(room, now);
        return (player.attack?.packs ?? []).map(({ id }) => {
            const { type, shoalId } = packs[id];
            const { x, y, angle } = roomRules.roomPackPosition(room.shoals[shoalId], shoalId, now / 1000, roomRules.predatorPacks[type].roamSpeed);
            return [id, rows.get(id) ?? [[x, y, angle]]];
        });
    }

    // Oyuncuya kendi ağındaki saldırı: her yunusun sıradaki ısırığının saati ve hedefi, hasar, yenenler ve yırtıklar.
    function attackView({ attack }) {
        if (!attack) return null;
        const { haul, packs, damage, eaten, tears } = attack;
        return structuredClone({ haul, packs, damage, eaten, tears });
    }

    // Yalnızca ağ kapanırken belirlenen balıklar alınabilir. Alınanları [sürü, miktar] olarak döndürür.
    function takeClaims(room, capture, claims) {
        const seen = new Set(), result = [];
        for (const claim of claims) {
            if (!Array.isArray(claim)) continue;
            const [id, amount, shares] = claim;
            if (!Number.isInteger(id) || id < 0 || id >= shoals.length || seen.has(id)
                || !Number.isSafeInteger(amount) || amount <= 0) continue;
            seen.add(id);
            const taken = roomRules.takeShares(room.stocks[id], capture.enclosed[id], amount, shares);
            if (!taken) continue;
            room.stockRevision++;
            result.push([id, taken]);
        }
        return result;
    }

    // Oyuncunun bütün istekleri: sunucu ve menünün arkasındaki deniz aynı işlemleri buradan çalıştırır.
    const actions = new Map([
        ['sync', syncBoat], ['command', runCommand], ['patrol', inspectHaul], ['capture', captureNet], ['catch', landCatch]
    ]);
    function runAction(room, player, action, body, now) {
        // away: oyun arka planda. Telefon sayfayı dondurursa istek de gelmez; ikisinde de ambar bekler.
        if (body.away === true || now - player.seenAt > presenceWindow) playerRules.pauseCargo(player.state, now);
        player.seenAt = room.activeAt = now;
        updateAccess(room, now);
        const data = actions.get(action)(room, player, body, now);
        // Bu işlemde atlanan seviye bölgeyi hemen açar.
        updateAccess(room, now);
        return data;
    }

    return { playerLimit, createRoom, addPlayer, removePlayer, snapshot, actions, runAction, syncBoat, runCommand, inspectHaul, captureNet, landCatch };
}

if (typeof module === 'object') module.exports = createRoomEngine;
