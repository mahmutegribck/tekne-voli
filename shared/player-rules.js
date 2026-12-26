'use strict';

// Oyuncunun parası, yakıtı, ambarı, donanımı, siparişleri ve av defteri. Oyunda sunucu,
// menünün arkasında tarayıcı çalıştırır; istemci sunucuya sonuç değil komut gönderir.
// Sabitler shared/game-config.json içindedir. captainRules: seviye, günlük görevler ve ikram (captain-rules.js).
function createPlayerRules({ config, roomRules, captainRules }) {
    const { species: SPECIES, nets: NETS, boats: BOATS, engines: ENGINES, parts: PARTS, tank: TANK, ports: PORTS } = config;
    const SPECIES_KEYS = Object.keys(SPECIES);
    const NET_KEYS = Object.keys(NETS);
    const MAX_BOAT_LENGTH = Math.max(...Object.keys(BOATS).map(Number));
    const MARKETS = PORTS.filter(port => port.type === 'market');
    const ORDER_PORTS = PORTS.filter(port => port.type !== 'harbor').map(port => port.key);
    const HOUR_MS = 60 * 60_000;

    function reject(message, status = 409) {
        throw Object.assign(new Error(message), { status });
    }

    // Takvim ve hava

    const PERIOD_MS = 5 * 60_000;
    const MONTH_MS = 10 * 60_000;
    const WEATHER_FADE_MS = 15_000;
    const MARKET_SWINGS = [-6, -3, 6, 3];

    // seasons ve seasonWinds aynı dizilişte tablolardır: mevsim, sonra hava dilimi.
    function seasonEntry(table, now) {
        const month = Math.floor(now / MONTH_MS) % 12;
        const choices = table[Math.floor((month + 1) % 12 / 3)];
        return choices[Math.floor(now / PERIOD_MS) % choices.length];
    }
    const weatherName = now => seasonEntry(config.seasons, now);
    const weatherAt = now => config.weather[weatherName(now)];
    // 0 ile 1 arasında: sis ve fırtına dilimin başında ve sonunda yükselip diner.
    function weatherStrength(name, now) {
        if (weatherName(now) !== name) return 0;
        const passed = now % PERIOD_MS;
        return Math.min(1, passed / WEATHER_FADE_MS, (PERIOD_MS - passed) / WEATHER_FADE_MS);
    }
    // Esen rüzgâr. angle: estiği yön (radyan, 0 doğu, saat yönünde artar); force: bofor; drift: boştaki tekneyi sürükleme
    // hızı, birim/saniye. Yön dilim boyunca değişmez; sürükleme dilimin başında yükselir, sonunda diner.
    function windAt(now) {
        const { name, from, degrees } = config.winds[seasonEntry(config.seasonWinds, now)];
        const { windForce, windDrift = 0 } = weatherAt(now);
        return { name, from, angle: degrees * Math.PI / 180, force: windForce, drift: windDrift * weatherStrength(weatherName(now), now) };
    }
    // Ay sekiz günde bir döner: 0 yeni ay, 4 dolunay. Evre öğlen değişir, böylece gece boyunca aynı kalır.
    const MOON_PHASES = 8, NEW_MOON = 0;
    const moonPhase = now => Math.floor(now / roomRules.dayDurationMs + 0.5) % MOON_PHASES;
    const moonBrightness = phase => (1 - Math.cos(phase / MOON_PHASES * Math.PI * 2)) / 2;
    const CLOUDY_WEATHERS = ['Yağmurlu', 'Karlı', 'Sisli', 'Fırtınalı'];
    const isCloudy = now => CLOUDY_WEATHERS.includes(weatherName(now));
    // 0 açık, 1 kapalı gök. Hava değişirken bulut yumuşakça girer ve çıkar.
    function cloudCover(now) {
        const nearest = Math.round(now / PERIOD_MS) * PERIOD_MS;
        const mix = Math.max(0, Math.min(1, 0.5 + (now - nearest) / WEATHER_FADE_MS));
        return isCloudy(nearest - 1) * (1 - mix) + isCloudy(nearest) * mix;
    }
    // Denize ulaşan ay ışığı: 0 zifiri, 1 açık havada dolunay.
    const moonLight = now => moonBrightness(moonPhase(now)) * (1 - 0.8 * cloudCover(now));
    function isMorningMarket(now) {
        const hour = roomRules.gameHour(now);
        return hour >= config.morningMarket.start && hour < config.morningMarket.end;
    }

    // Göç: türün bu ay akın ettiği bölge {key, name, x, y}; akın yoksa null.
    function migrationArea(species, now) {
        const { areas, months } = config.migration, key = months[Math.floor(now / MONTH_MS) % 12][species];
        return key ? { key, ...areas[key] } : null;
    }

    // Av defteri ve başarımlar

    const COUNTERS = ['hauls', 'nightHauls', 'darkHauls', 'activeHauls', 'fogHauls', 'stormHauls',
        'biggestLoad', 'orders', 'missedOrders', 'morningSales', 'rescues', 'jointHauls', 'newMoonHauls', 'moonlitHauls'];
    const emptyLogbook = () => ({ ...Object.fromEntries(COUNTERS.map(key => [key, 0])), best: {}, achievements: [] });

    // value: defterden, yakalanan tür sayısından ve kaptanın durumundan ilerleme; goal'a ulaşınca reward ödenir.
    const ACHIEVEMENTS = [
        { id: 'ilkav', icon: '🎣', name: 'Vira bismillah', text: 'İlk avını tekneye al', goal: 1, reward: 1_000, value: book => book.hauls },
        { id: 'gece', icon: '🌙', name: 'Gece kuşu', text: 'Gece avlan', goal: 1, reward: 2_000, value: book => book.nightHauls },
        { id: 'sessiz', icon: '🤫', name: 'Sessiz avcı', text: 'Feneri hiç yakmadan 5 gece avı yap', goal: 5, reward: 10_000, value: book => book.darkHauls },
        { id: 'zifiri', icon: '🌑', name: 'Zifiri av', text: 'Yeni ay gecesinde feneri hiç yakmadan avlan', goal: 1, reward: 8_000, value: book => book.newMoonHauls },
        { id: 'mehtap', icon: '🌕', name: 'Mehtap', text: 'Açık havada dolunay altında avlan', goal: 1, reward: 8_000, value: book => book.moonlitHauls },
        { id: 'saat', icon: '⏰', name: 'Doğru saat', text: 'Hareketli saatindeki türden 5 av yap', goal: 5, reward: 8_000, value: book => book.activeHauls },
        { id: 'turler', icon: '📖', name: 'Koleksiyoncu', text: 'Beş türün hepsini yakala', goal: 5, reward: 20_000, value: (book, species) => species },
        { id: 'sis', icon: '🌫️', name: 'Sis düdüğü', text: 'Siste avlan', goal: 1, reward: 5_000, value: book => book.fogHauls },
        { id: 'firtina', icon: '⛈️', name: 'Fırtına kaptanı', text: 'Fırtınada avlan', goal: 1, reward: 8_000, value: book => book.stormHauls },
        { id: 'buyukav', icon: '🐟', name: 'Bereketli ağ', text: 'Tek avda 800 kg balık topla', goal: 800, reward: 10_000, value: book => book.biggestLoad },
        { id: 'devav', icon: '🐋', name: 'Dolu ambar', text: 'Tek avda 3.000 kg balık topla', goal: 3_000, reward: 40_000, value: book => book.biggestLoad },
        { id: 'siparis', icon: '📦', name: 'Sözünün eri', text: 'İlk liman siparişini teslim et', goal: 1, reward: 3_000, value: book => book.orders },
        { id: 'siparis10', icon: '🏅', name: 'Limanların gözdesi', text: '10 liman siparişi teslim et', goal: 10, reward: 40_000, value: book => book.orders },
        { id: 'hal', icon: '🌅', name: 'Erkenci', text: 'Sabah halinde satış yap', goal: 1, reward: 3_000, value: book => book.morningSales },
        { id: 'imdat', icon: '🆘', name: 'Deniz nöbetçisi', text: 'Fırtınada bir tekneyi limana çek', goal: 1, reward: 8_000, value: book => book.rescues },
        { id: 'ortak', icon: '🤝', name: 'Omuz omuza', text: 'Odada bir arkadaşınla ortak ağ çevir', goal: 1, reward: 5_000, value: book => book.jointHauls },
        { id: 'usta', icon: '⚓', name: 'Reis', text: '100 av yap', goal: 100, reward: 50_000, value: book => book.hauls },
        { id: 'iri', icon: '🏆', name: 'Kupa balığı', text: 'Ödüllük bir iri balık yakala', goal: 1, reward: 5_000, value: (book, species, captain) => captain.trophies },
        { id: 'iri10', icon: '👑', name: 'İri balık avcısı', text: '10 ödüllük iri balık yakala', goal: 10, reward: 50_000, value: (book, species, captain) => captain.trophies },
        { id: 'gorev', icon: '📋', name: 'Gününü bilen', text: 'Bir günün üç görevini de bitir', goal: 1, reward: 5_000, value: (book, species, captain) => captain.fullDays },
        { id: 'gorev30', icon: '🗓️', name: 'Düzenli kaptan', text: '30 günlük görev bitir', goal: 30, reward: 60_000, value: (book, species, captain) => captain.tasksDone },
        { id: 'gece25', icon: '🦉', name: 'Gecenin sahibi', text: '25 gece avı yap', goal: 25, reward: 30_000, value: book => book.nightHauls },
        { id: 'hal20', icon: '🐓', name: 'Halin müdavimi', text: 'Sabah halinde 20 satış yap', goal: 20, reward: 40_000, value: book => book.morningSales },
        { id: 'imdat5', icon: '🛟', name: 'Denizlerin meleği', text: '5 tekneyi limana çek', goal: 5, reward: 50_000, value: book => book.rescues },
        { id: 'ortak10', icon: '⛵', name: 'Can yoldaşı', text: '10 ortak ağ çevir', goal: 10, reward: 40_000, value: book => book.jointHauls },
        { id: 'siparis50', icon: '🚢', name: 'Limanların direği', text: '50 liman siparişi teslim et', goal: 50, reward: 150_000, value: book => book.orders },
        { id: 'usta500', icon: '🔱', name: 'Marmara efsanesi', text: '500 av yap', goal: 500, reward: 250_000, value: book => book.hauls }
    ];

    const caughtSpecies = state => SPECIES_KEYS.filter(key => state[SPECIES[key].total] > 0).length;

    const achievementProgress = (state, { value }) => value(state.logbook, caughtSpecies(state), state.captain);

    // Yeni kazanılan başarımların ödülünü ve deneyim puanını ekler, kimliklerini döndürür.
    function claimAchievements(state) {
        const book = state.logbook;
        const earned = ACHIEVEMENTS.filter(entry => !book.achievements.includes(entry.id) && achievementProgress(state, entry) >= entry.goal);
        for (const { id, reward } of earned) {
            book.achievements.push(id);
            state.score += reward;
            captainRules.addXp(state, captainRules.achievementXp(reward));
        }
        return earned.map(({ id }) => id);
    }

    // haul: tür -> miktar. Koşullar ağın suya atıldığı ana (startedAt) göredir; bulunan koşullar döndürülür.
    function recordHaul(state, haul, startedAt, lampUsed) {
        const book = state.logbook;
        const night = roomRules.nightLevel(startedAt) > 0.5;
        const caught = Object.entries(haul).filter(([, amount]) => amount > 0);
        const fog = weatherStrength('Sisli', startedAt) > 0.5, storm = weatherStrength('Fırtınalı', startedAt) > 0.5;
        const active = caught.some(([key]) => roomRules.speciesActivity(key, startedAt) > 0);
        const load = caught.reduce((sum, [key, amount]) => sum + amount * SPECIES[key].load, 0);
        book.hauls++;
        if (night) book.nightHauls++;
        if (night && !lampUsed) book.darkHauls++;
        if (night && !lampUsed && moonPhase(startedAt) === NEW_MOON) book.newMoonHauls++;
        if (night && moonLight(startedAt) > 0.9) book.moonlitHauls++;
        if (fog) book.fogHauls++;
        if (storm) book.stormHauls++;
        if (active) book.activeHauls++;
        book.biggestLoad = Math.max(book.biggestLoad, load);
        for (const [key, amount] of caught) book.best[key] = Math.max(book.best[key] ?? 0, amount);
        return { load, night, dark: night && !lampUsed, active, rough: fog || storm };
    }

    // Tekne, makine ve ağ

    // Seviye başına aynı oranda artan fiyat.
    function upgradeCost(base, growth, levels) {
        let price = base;
        for (let i = 0; i < levels; i++) price = Math.round(price * growth);
        return price;
    }
    const engineClass = length => config.engineClasses.find(group => length <= group.maxLength);
    const installedEngine = (state, length = state.boatLengthMeters) =>
        ENGINES[Math.min(state.highestEngineTier, engineClass(length).maxTier)];
    const topSpeedKnots = (engine, length) =>
        (8.5 * Math.cbrt(engine.hp / ENGINES[0].hp) + (Math.min(length, 12) - 8) * 0.35) * BOATS[length].speed;
    // Gövdenin yıpranması tekneye özeldir: 0 sağlam, 100 en kötü. safe değerine kadar hızı etkilemez.
    const wearOf = (state, length = state.boatLengthMeters) => state.boatWear[length] ?? 0;
    const wearSpeed = wear => 1 - config.wear.slowdown * Math.max(0, wear - config.wear.safe) / (100 - config.wear.safe);
    // Gövde kaplaması çarpma ve fırtına hasarını azaltır.
    const hullProtection = (level) => level * config.wear.platingProtection;
    const maxSpeed = (state, engine = installedEngine(state), propellerLevel = state.propellerLevel) =>
        topSpeedKnots(engine, state.boatLengthMeters) * config.starterBoatSpeed / 8.5 * (1 + propellerLevel * 0.025) * wearSpeed(wearOf(state))
        * (state.tow ? config.distress.towSpeed : 1) * loadSpeed(state);

    // Teknenin ağırlığı. Hız hedefe üstel yaklaşır; bu yüzden sonuç kare hızına bağlı değildir ve motoru kesilen tekne
    // hızı × glideSeconds kadar yol alıp durur.
    const STOP_SPEED = 2;
    const loadInertia = state => 1 + config.handling.loadInertia * loadRatio(state);
    const inertia = state => (1 + config.handling.hullInertia * (state.boatLengthMeters - 8)) * loadInertia(state);
    const glideSeconds = state => config.handling.coastSeconds * inertia(state);
    function nextSpeed(state, speed, target, dt) {
        const seconds = target > speed ? config.handling.accelSeconds * inertia(state) : glideSeconds(state);
        const next = target + (speed - target) * Math.exp(-dt / seconds);
        return target === 0 && next < STOP_SPEED ? 0 : next;
    }
    // Marmara ölçeğinde başlangıç motoru tam gazda saniyede 0,22 L yakar.
    const fuelPerSecond = (state, throttle, fuelRate, engine = installedEngine(state)) => engine.hp / ENGINES[0].hp * 0.22
        * BOATS[state.boatLengthMeters].fuel * Math.max(0, throttle) ** 1.35 * fuelRate;

    const cargoCapacity = (state, length = state.boatLengthMeters, level = state.cargoUpgradeLevel) =>
        Math.round(BOATS[length].cargo * (1 + level * config.cargoStepRatio));
    // Mezattaki balık satılana kadar, önde olunan mezadın balığı da kazanılırsa sığsın diye yer tutar.
    const auctionLoad = ({ auctionLot, auctionBids }) => (auctionLot ? [auctionLot, ...auctionBids] : auctionBids)
        .reduce((sum, { species, quantity }) => sum + quantity * SPECIES[species].load, 0);
    const cargoLoad = state => SPECIES_KEYS.reduce((sum, key) => sum + state.fishCargo[key] * SPECIES[key].load, auctionLoad(state));
    // Teknedeki balığın ambara oranı, 0-1. Mezattaki balık satılana kadar teknededir; teklif için ayrılan yer ağırlık yapmaz.
    function loadRatio(state) {
        let load = state.auctionLot ? state.auctionLot.quantity * SPECIES[state.auctionLot.species].load : 0;
        for (const key of SPECIES_KEYS) load += state.fishCargo[key] * SPECIES[key].load;
        return Math.min(1, load / cargoCapacity(state));
    }
    // Yükün azami hızdan bıraktığı pay.
    const loadSpeed = state => 1 - config.handling.loadSlowdown * loadRatio(state);
    const crewProtection = level => level * 10 / 100;
    // Ağdan kaçan balığı yalnızca personel azaltır.
    const effectiveGap = (state, gap) => (gap + (100 - gap) * 0.12) * (1 - crewProtection(state.crewLevel));

    const netUpgrade = (key, stat) => key === 'lufer' && stat === 'depth' ? config.luferDepth : config.netUpgrades[stat];
    const starterNet = () => Object.fromEntries(Object.entries(config.netUpgrades).map(([stat, { min }]) => [stat, min]));
    const netDepthLimit = (key, length) => key === 'lufer' && length >= 12 ? config.luferDepth.max : BOATS[length].maxDepth;
    function netFits(state, key, length = state.boatLengthMeters) {
        if (!key) return true;
        const { boy, depth } = state.netUpgrades[key] ?? starterNet();
        return boy <= BOATS[length].maxBoy && depth <= netDepthLimit(key, length);
    }
    const netLengthKulac = (state, key = state.activeNet) => key ? state.netUpgrades[key].boy * config.kulacPerBoy : 0;
    function catchLimit(state) {
        if (!state.activeNet) return 0;
        const { boy, depth, quality } = state.netUpgrades[state.activeNet];
        const { netUpgrades } = config;
        const steps = boy - netUpgrades.boy.min + depth - netUpgrades.depth.min + BOATS[state.boatLengthMeters].catchTier;
        return Math.round(1000 * Math.pow(1.1, steps) * (1 + (quality - netUpgrades.quality.min) * config.netQualityBonus / 100));
    }
    // Ağın bir özelliğinin sıradaki seviyesi: değer, fiyat ve engel.
    function netUpgradeOffer(state, key, stat) {
        const { min, max, step, price } = netUpgrade(key, stat);
        const value = state.netUpgrades[key][stat];
        const level = Math.floor((value - min) / step) + 1;
        const next = min + level * step;
        const boat = BOATS[state.boatLengthMeters];
        const limit = stat === 'boy' ? boat.maxBoy : stat === 'depth' ? netDepthLimit(key, state.boatLengthMeters) : Infinity;
        return {
            value, level, next, levels: (max - min) / step + 1, price: upgradeCost(price, config.netUpgradeGrowth, level - 1),
            atMax: value >= max, atBoatLimit: next > limit
        };
    }

    // Donanımın seviyesi ve sıradaki fiyatı. Azami seviyede cost null olur.
    function partOffer(state, kind) {
        if (kind === 'engine') {
            const level = state.highestEngineTier, next = ENGINES[level + 1];
            return { level, cost: next?.price ?? null, blocked: Boolean(next) && level + 1 > engineClass(state.boatLengthMeters).maxTier };
        }
        if (kind === 'tank') {
            const level = Math.round((state.fuelCapacity - TANK.capacity) / TANK.step);
            return { level, cost: level < TANK.max ? upgradeCost(TANK.base, TANK.growth, level) : null, blocked: false };
        }
        if (kind === 'sonar') {
            const level = state.sonarLevel;
            return { level, cost: level < config.sonar.max ? config.sonar.base * level : null, blocked: false };
        }
        const { field, max, base, growth } = PARTS[kind];
        const level = state[field];
        return { level, cost: level < max ? upgradeCost(base, growth, level) : null, blocked: false };
    }
    const partKinds = ['engine', 'tank', 'sonar', ...Object.keys(PARTS)];

    // Emoji ve denetim karakterleri kayda girmez; oda veritabanı dört baytlık karakter saklayamaz.
    function cleanBoatName(value) {
        if (typeof value !== 'string') return '';
        return value.replace(/[^\p{L}\p{N} .'&-]|[\u{10000}-\u{10FFFF}]/gu, '').replace(/ +/g, ' ').trim().slice(0, 20).trim();
    }

    // Ambar ve pazar

    function advanceCargo(state, now) {
        const elapsed = Math.max(0, now - state.cargoUpdatedAt);
        state.cargoUpdatedAt = Math.max(now, state.cargoUpdatedAt);
        const unchilled = Math.max(0, elapsed - state.iceRemainingMs);
        state.iceRemainingMs = Math.max(0, state.iceRemainingMs - elapsed);
        if (!unchilled) return;
        const decay = 0.5 ** (unchilled / 120_000);
        for (const key of SPECIES_KEYS) {
            if (state.fishCargo[key]) state.cargoFreshness[key] = 0.4 + (state.cargoFreshness[key] - 0.4) * decay;
        }
    }

    // Oyuncu oyunda değilken geçen süre balığı bozmaz, buzu eritmez.
    const pauseCargo = (state, now) => { state.cargoUpdatedAt = Math.max(now, state.cargoUpdatedAt); };

    // Balığı ambara koyar; aynı türün tazeliği miktarla ağırlıklı ortalanır.
    function loadCargo(state, key, amount, freshness) {
        const before = state.fishCargo[key];
        state.fishCargo[key] += amount;
        state.cargoFreshness[key] = (before * state.cargoFreshness[key] + amount * freshness) / state.fishCargo[key];
    }

    function marketPrices(portKey, now) {
        const period = Math.floor(now / PERIOD_MS);
        const portIndex = MARKETS.findIndex(port => port.key === portKey), port = MARKETS[portIndex];
        const promotion = period % MARKETS.length === portIndex;
        const rate = weatherAt(now).priceRate, morningRate = isMorningMarket(now) ? config.morningMarket.rate : 1;
        const prices = SPECIES_KEYS.map((key, index) => {
            const specialty = key === port.specialty;
            const percent = port.basePercent + MARKET_SWINGS[(period + index + portIndex) % MARKET_SWINGS.length]
                + (specialty ? 12 : 0) + (promotion ? (specialty ? 12 : 8) : 0);
            return Math.round(SPECIES[key].price * percent / 100 * rate * morningRate);
        });
        return { prices, promotionEnd: promotion ? (period + 1) * PERIOD_MS : 0 };
    }
    // Kapalı bölgedeki limana gidilemez; siparişi, fiyatı ve yardımı da hesaba katılmaz.
    const { maxLevel } = config.captain;
    const openPorts = (ports, openLevel) => ports.filter(({ x, y }) => captainRules.isOpenAt(openLevel, x, y));
    const bestPrice = (key, now, openLevel = maxLevel) => {
        const index = SPECIES_KEYS.indexOf(key);
        return Math.max(...openPorts(MARKETS, openLevel).map(port => marketPrices(port.key, now).prices[index]));
    };
    const freshPrice = (state, key, price) => state.fishCargo[key] ? Math.round(price * state.cargoFreshness[key]) : price;
    const saleTotal = (state, portKey, now) => marketPrices(portKey, now).prices
        .reduce((sum, price, index) => sum + state.fishCargo[SPECIES_KEYS[index]] * freshPrice(state, SPECIES_KEYS[index], price), 0);

    // Kooperatifin günü bütün oyuncularda Türkiye saatine göre döner.
    function coopOrders(state, now) {
        const day = Math.floor((now + 3 * HOUR_MS) / (24 * HOUR_MS));
        return Object.entries(config.coopAmounts).map(([key, minimum], index) => {
            const quantity = minimum * (1 + (day + index) % 3);
            return {
                species: key, quantity, day, available: state.fishCargo[key], delivered: state.coopDeliveredDays[key] === day,
                payout: Math.ceil(quantity * freshPrice(state, key, bestPrice(key, now, state.openLevel)) * 1.25)
            };
        });
    }

    // Liman siparişleri. Teklifler zaman diliminden üretildiği için odadaki herkes aynı limanları ve süreleri
    // görür; limanlar oyuncunun kendi seviyesine, tür ve miktar ağına ve ambarına göre seçilir. Dilimler 08.00 ve 20.00'de başlar.

    const ORDER_SLOT_MS = 5 * 60_000, ORDER_SLOT_OFFSET_MS = 200_000;
    const MAX_ACTIVE_ORDERS = 2;
    // Süresi bundan az kalan teklif kabul edilemez.
    const ORDER_MIN_LEFT_MS = 75_000;
    // load: tek av sınırına göre istenen pay; slots: teslim süresinin kaç dilim sonra bittiği.
    const OFFER_KINDS = [{ load: 0.35, bonus: 0.45, slots: 1 }, { load: 0.6, bonus: 0.3, slots: 2 }, { load: 1, bonus: 0.35, slots: 2 }];
    // Birkaç sürüden çıkabilecek en büyük miktarlar.
    const MAX_UNITS = { palamut: 600, lufer: 250, torik: 60, sardalya: 90, hamsi: 90 };
    const orderSlot = now => Math.floor((now - ORDER_SLOT_OFFSET_MS) / ORDER_SLOT_MS);
    const orderSlotEnd = slot => (slot + 1) * ORDER_SLOT_MS + ORDER_SLOT_OFFSET_MS;

    function roundUnits(units) {
        if (units >= 100) return Math.round(units / 10) * 10;
        return units >= 20 ? Math.round(units / 5) * 5 : Math.max(1, Math.round(units));
    }

    function orderOffers(state, now) {
        const species = SPECIES_KEYS.filter(key => Object.keys(state.netUpgrades).some(net => NETS[net].species.includes(key)));
        const limit = catchLimit(state) || 1000, capacity = cargoCapacity(state);
        const slot = orderSlot(now);
        let seed = (slot % 2147483647 * 7919 + 17) % 2147483647;
        const next = range => {
            seed = (seed * 48271 + 1) % 2147483647;
            return Math.floor(seed / 2147483647 * range);
        };
        for (let i = 0; i < 3; i++) next(1);
        const ownLevel = captainRules.levelOf(state.captain.xp);
        const freePorts = openPorts(PORTS, ownLevel).map(({ key }) => key).filter(key => ORDER_PORTS.includes(key)), speciesStart = next(1000);
        return OFFER_KINDS.map(({ load, bonus, slots }, index) => {
            const [port] = freePorts.splice(next(freePorts.length), 1);
            const key = species[(speciesStart + index) % species.length];
            const size = Math.min(limit * load * (0.85 + next(31) / 100), capacity * 0.8);
            const quantity = Math.min(MAX_UNITS[key], roundUnits(size / SPECIES[key].load));
            return { id: `${slot}-${index}`, port, species: key, quantity, bonus, deadline: orderSlotEnd(slot + slots - 1) };
        }).filter(({ id }) => !state.takenOrders.includes(id));
    }
    const canAcceptOrder = (state, offer, now) => state.orders.length < MAX_ACTIVE_ORDERS && offer.deadline - now >= ORDER_MIN_LEFT_MS;
    // Ödeme, o anki en iyi balık fiyatının üzerine siparişin primi eklenerek hesaplanır.
    const orderPayout = ({ species: key, quantity, bonus }, now, freshness = 1, openLevel = maxLevel) =>
        Math.ceil(quantity * bestPrice(key, now, openLevel) * freshness * (1 + bonus));

    // Limanlar ve yol

    const portReach = port => port.radius ?? config.portRadius;
    const portAt = (x, y) => PORTS.find(port => Math.hypot(x - port.x, y - port.y) <= portReach(port)) ?? null;
    // Liman çevresi dalgadan korunur: tekne burada sürüklenmez ve yıpranmaz.
    const isSheltered = (x, y) => PORTS.some(port => Math.hypot(x - port.x, y - port.y) < (port.shelter ?? config.portShelter));
    const isFuelDock = (x, y) => PORTS.some(port => port.fuel && Math.hypot(x - port.x, y - port.y) <= portReach(port));
    function rescueQuote(x, y, openLevel = maxLevel) {
        const distance = port => Math.hypot(port.x - x, port.y - y);
        const port = openPorts(PORTS, openLevel).filter(entry => entry.fuel).reduce((best, entry) => distance(entry) < distance(best) ? entry : best);
        const { maxFee, maxDistance } = config.rescue;
        return { port, fee: Math.min(maxFee, Math.round(maxFee * distance(port) / maxDistance)) };
    }
    function fastTravelQuote(x, y, port) {
        const distance = Math.hypot(x - port.x, y - port.y);
        const miles = Math.ceil(distance / config.fastTravel.unitsPerMile * 10) / 10;
        return { distance, miles, fee: Math.round(miles * config.fastTravel.pricePerMile), arrivalRadius: portReach(port) };
    }

    // Taşa takılan ağ
    const snagDamage = (rocks, quality) => Math.min(config.netRocks.maxDamage,
        rocks * config.netRocks.damage / (1 + (quality - 1) * config.netRocks.qualityProtection));

    // İmdat çağrısı: her fırtınanın başında bir tekne yardım ister. Yeri saatten ve açık bölgelerden bulunur, odadaki herkes aynı tekneyi görür; görev
    // siparişler gibi oyuncuya özeldir. Ödeme limana uzaklıkla ve oyuncunun ambarıyla artar.
    function distressCall(state, now) {
        const { startMs, spots, basePay, payPerMile } = config.distress;
        const id = Math.floor(now / PERIOD_MS), start = id * PERIOD_MS;
        if (weatherName(now) !== 'Fırtınalı' || now < start + startMs || state.tow || state.lastDistress === id) return null;
        // Çağrı sürerken bölge açılırsa tekne yer değiştirmez (room-engine.js, updateAccess).
        const level = state.accessBefore?.period === id ? state.accessBefore.level : state.openLevel;
        const open = spots.filter(([x, y]) => captainRules.isOpenAt(level, x, y));
        const [x, y] = open[(id * 7919 + 17) % open.length];
        const miles = Math.min(...PORTS.map(port => Math.hypot(port.x - x, port.y - y))) / config.fastTravel.unitsPerMile;
        const pay = Math.round((basePay + payPerMile * miles) * Math.max(1, cargoCapacity(state) / BOATS[8].cargo) / 100) * 100;
        return { id, x, y, length: 8 + id % 5, pay, deadline: start + PERIOD_MS };
    }

    // Oyuncu durumu

    function initialState(now, balance = config.startingBalance) {
        const start = PORTS.find(port => port.type === 'harbor');
        return {
            score: balance,
            ...Object.fromEntries(SPECIES_KEYS.map(key => [SPECIES[key].total, 0])),
            fishCargo: Object.fromEntries(SPECIES_KEYS.map(key => [key, 0])),
            cargoFreshness: Object.fromEntries(SPECIES_KEYS.map(key => [key, 1])),
            cargoUpdatedAt: now, iceRemainingMs: 0, coopDeliveredDays: {},
            tow: null, lastDistress: 0,
            // Satışa çıkan balık ve önde olunan mezatların ayrılan parası; bkz. shared/auction-rules.js.
            auctionLot: null, auctionBids: [],
            orders: [], takenOrders: [], logbook: emptyLogbook(), captain: captainRules.emptyCaptain(), openLevel: 1, accessBefore: null,
            netUpgrades: { [config.starterNet]: starterNet() }, activeNet: config.starterNet,
            sonarLevel: 1, boatLengthMeters: 8, highestOwnedBoatLength: 8, highestEngineTier: 0,
            ...Object.fromEntries(Object.values(PARTS).map(({ field }) => [field, 0])),
            boatPaints: {}, boatNames: {}, boatWear: {}, fuelCapacity: TANK.capacity, fuel: TANK.capacity,
            boatX: start.x, boatY: start.y, boatAngle: -130 * Math.PI / 180
        };
    }

    // Zamanla değişenler: tazelik, buz, süresi geçen siparişler ve günün görevleri.
    function advance(state, now) {
        advanceCargo(state, now);
        captainRules.rollDay(state, now, catchLimit(state));
        const open = state.orders.filter(order => order.deadline > now);
        state.logbook.missedOrders += state.orders.length - open.length;
        state.orders = open;
        // Süresinde limana varmayan tekneyi Kıyı Emniyeti devralır.
        if (state.tow && state.tow.deadline <= now) state.tow = null;
    }

    // Boğaz akıntısının (x, y) noktasındaki hızı, birim/saniye. Akıntı config.current.path boyunca akar; ortasında
    // en güçlüdür, width kadar uzakta biter. Liman çevresine girmez.
    function currentAt(x, y) {
        const { path } = config.current;
        let ratio = 1, flow = null;
        for (let i = 0; i + 1 < path.length; i++) {
            const a = path[i], b = path[i + 1], dx = b.x - a.x, dy = b.y - a.y;
            const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / (dx * dx + dy * dy)));
            const away = Math.hypot(x - a.x - dx * t, y - a.y - dy * t) / (a.width + (b.width - a.width) * t);
            if (away < ratio) { ratio = away; flow = { i, t }; }
        }
        if (!flow || isSheltered(x, y)) return { x: 0, y: 0 };
        // Yön dirseklerde sıçramasın diye komşu parçaların yönleri arasında yumuşakça döner.
        const { i, t } = flow, a = path[i], b = path[i + 1];
        const tangent = index => {
            const from = path[Math.max(0, index - 1)], to = path[Math.min(path.length - 1, index + 1)];
            const length = Math.hypot(to.x - from.x, to.y - from.y);
            return [(to.x - from.x) / length, (to.y - from.y) / length];
        };
        const [ax, ay] = tangent(i), [bx, by] = tangent(i + 1);
        const dx = ax + (bx - ax) * t, dy = ay + (by - ay) * t;
        const speed = (a.speed + (b.speed - a.speed) * t) * (1 - ratio * ratio) / Math.hypot(dx, dy);
        return { x: dx * speed, y: dy * speed };
    }

    // Tekne hareketi. Ücretsiz seyir en çok freeSpeed katıdır; speed katına yalnızca ücreti ödenmiş rota boyunca
    // (track.paidDistance) çıkılır. Pay, isteklerin ağdaki düzensiz gecikmesi içindir. Kullanılmayan sürenin en çok
    // MOVE_SAVED_MS kadarı birikir; bu, istemcinin 4 saniye bekleyip yinelediği isteği karşılar.
    const FREE_SPEED_MARGIN = 1.25, MOVE_START_MS = 1000, MOVE_SAVED_MS = 5000, MOVE_LIMIT_MS = 20_000;
    // Boş depoyla girilen oturumun ilk isteğinde geçen süre bilinmez; o ana kadarki sürüklenme bu payla hoş görülür (birim).
    const START_COAST = 80;

    // Yeni konumu kabul eder ve yakıtı gidilen yoldan düşer. track: oturuma ait hareket durumu.
    // Kabul edilmezse false döner, tekne eski yerinde kalır. depthAt karada 0 verir. autopilot: rüzgârı dengeleyen otomatik seyir.
    function moveBoat(state, track, [x, y], angle, now, depthAt, autopilot = false) {
        const elapsed = Math.max(0, Math.min(MOVE_LIMIT_MS, now - (track.movedAt ?? now)));
        track.movedAt = Math.max(now, track.movedAt ?? now);
        track.budgetMs = Math.min(MOVE_SAVED_MS, track.budgetMs ?? MOVE_START_MS) + elapsed;
        const distance = Math.hypot(x - state.boatX, y - state.boatY), speed = maxSpeed(state);
        if (distance > 0) {
            const paid = (track.paidDistance ?? 0) > 0;
            // Akıntının gidiş yönündeki payı; ücretli hızlı gidişi etkilemez.
            const flow = paid ? { x: 0, y: 0 } : currentAt(x, y);
            const along = (flow.x * (x - state.boatX) + flow.y * (y - state.boatY)) / distance;
            const { speed: paidSpeed, freeSpeed } = config.fastTravel;
            const topSpeed = paid ? speed * paidSpeed : (speed * FREE_SPEED_MARGIN + Math.max(0, along)) * freeSpeed;
            const spentMs = distance / topSpeed * 1000;
            if (spentMs > track.budgetMs || isDeepInland(x, y, depthAt)
                || !captainRules.canSail(state.openLevel, state.boatX, state.boatY, x, y)) return false;
            // Rüzgârın ve akıntının sürüklediği yol yakıt harcamaz, onlara karşı gitmek fazladan harcar.
            // Otomatik seyir rüzgârı dengeler, tekne sürüklenmez.
            // Hızlandırılmış seyirde akıntı da aynı oranda uzun sürmüş sayılır.
            const wind = windAt(now), heading = Math.atan2(y - state.boatY, x - state.boatX);
            // Liman çevresinde rüzgâr sürüklemez; sınırı geçen tekne yolun bir bölümünde sürüklenmiş olabilir.
            const windless = autopilot || isSheltered(state.boatX, state.boatY) && isSheltered(x, y);
            const drift = windless ? 0 : wind.drift * Math.cos(wind.angle - heading) * elapsed / 1000;
            const carried = along * Math.max(elapsed / 1000, distance / Math.max(speed + along, speed * 0.2));
            const ownWay = distance - drift - carried, sailed = Math.max(0, ownWay);
            // Yakıt bittiğini istemci bir istek geç öğrenir; bu arada gidilen yol hoş görülür.
            if (state.fuel <= 0 && sailed > (track.coast ?? START_COAST)) return false;
            // Sürüklenen teknede ağ gecikmesinin artıları ve eksileri birbirini götürür.
            if (state.fuel <= 0) track.coast = Math.min(topSpeed, (track.coast ?? START_COAST) - ownWay);
            track.budgetMs -= spentMs;
            if (paid) track.paidDistance -= distance;
            const seconds = elapsed / 1000, throttle = seconds > 0 ? sailed / (speed * seconds) : Infinity;
            const { fuelRate } = weatherAt(now);
            const liters = throttle >= 1 ? fuelPerSecond(state, 1, fuelRate) * sailed / speed
                : fuelPerSecond(state, throttle, fuelRate) * seconds;
            if (state.fuel > 0 && liters >= state.fuel) track.coast = topSpeed;
            state.fuel = Math.max(0, state.fuel - liters);
        }
        state.boatX = x;
        state.boatY = y;
        state.boatAngle = angle;
        return true;
    }

    // Fırtına ve çarpmalar tekneyi yıpratır. clock: duraklamayan oyun saati; advanceClock'tan önce çağrılır, böylece oyun
    // dururken fırtına işlemez. impact: istemcinin oturum boyunca topladığı çarpma hasarı; yanıtı kaybolan istek onu yitirmez
    // ya da iki kez saymaz. Taşların yerini yalnızca istemci bilir.
    function wearBoat(state, track, { clock, impact }, now) {
        const { stormPerMinute, maxHit } = config.wear;
        let added = 0;
        if (Number.isFinite(impact)) {
            const seen = track.impact ?? 0;
            added += Math.max(0, Math.min(maxHit, impact - seen));
            track.impact = Math.max(seen, impact);
        }
        if (Number.isFinite(clock) && track.clock !== undefined && !isSheltered(state.boatX, state.boatY)) {
            const played = Math.max(0, Math.min(MOVE_LIMIT_MS, clock - track.clock, now - track.clockAt));
            added += stormPerMinute * weatherStrength('Fırtınalı', now) * played / 60_000;
        }
        added *= 1 - hullProtection(state.platingLevel);
        if (added > 0) state.boatWear[state.boatLengthMeters] = Math.min(100, wearOf(state) + added);
    }

    // Yarım puandan az yıpranma onarılmaz. Para yetmezse yettiği kadarı onarılır.
    const MIN_REPAIR = 0.5;
    function repairQuote(state, length) {
        const { repairBase, repairRate } = config.wear;
        const wear = wearOf(state, length), rate = repairBase + BOATS[length].price * repairRate;
        const cost = Math.ceil(wear * rate), full = state.score >= cost;
        const repaired = full ? wear : state.score / rate;
        return { wear, needed: wear >= MIN_REPAIR, affordable: repaired >= MIN_REPAIR, full, repaired, cost: full ? cost : state.score };
    }

    // Derinlik tablosu kıyıda bir hücre yanılabilir; yalnızca çevresi de kara olan nokta reddedilir.
    function isDeepInland(x, y, depthAt) {
        for (const [dx, dy] of [[0, 0], [150, 0], [-150, 0], [0, 150], [0, -150]]) if (depthAt(x + dx, y + dy) > 0) return false;
        return true;
    }

    // İstemcinin önerdiği hızlı gidiş rotası: [x, y] noktaları. Teknenin kayıtlı yerinden başlar, limanda biter ve
    // denizden geçer; gereken mazot depoda olmalıdır. Rotanın uzunluğunu döndürür.
    const ROUTE_POINTS = 200, ROUTE_STEP = 100;
    function requireRoute(state, route, port, now, depthAt) {
        const invalid = () => reject('Rota doğrulanamadı.', 400);
        if (!Array.isArray(route) || !route.length || route.length > ROUTE_POINTS
            || !route.every(point => Array.isArray(point) && point.length === 2 && point.every(Number.isFinite))) invalid();
        const [endX, endY] = route.at(-1);
        if (Math.hypot(endX - port.x, endY - port.y) > portReach(port)) invalid();
        const legs = route.map((point, i) => [i ? route[i - 1] : [state.boatX, state.boatY], point]);
        const lengthOf = ([[ax, ay], [bx, by]]) => Math.hypot(bx - ax, by - ay);
        const length = legs.reduce((sum, leg) => sum + lengthOf(leg), 0);
        const liters = fuelPerSecond(state, 1, weatherAt(now).fuelRate) * length / maxSpeed(state);
        if (liters > state.fuel) reject(`Mazot yetmez: rota ${Math.ceil(liters)} L ister, depoda ${Math.floor(state.fuel)} L var.`);
        for (const leg of legs) {
            const [[ax, ay], [bx, by]] = leg, steps = Math.max(1, Math.ceil(lengthOf(leg) / ROUTE_STEP));
            for (let i = 1; i <= steps; i++) {
                const x = ax + (bx - ax) * i / steps, y = ay + (by - ay) * i / steps;
                if (isDeepInland(x, y, depthAt)) invalid();
                if (!captainRules.canSail(state.openLevel, state.boatX, state.boatY, x, y)) reject('Rota kapalı bir bölgeden geçiyor.');
            }
        }
        return length;
    }

    // Komutlar

    function pay(state, cost) {
        if (state.score < cost) reject('Bakiye yetersiz.');
        state.score -= cost;
    }
    function requirePort(state, ...types) {
        const port = portAt(state.boatX, state.boatY);
        if (!port || !types.includes(port.type)) reject('Bu işlem için iskeleye yanaşman gerekiyor.');
        return port;
    }
    // İstemcinin gösterdiği tutar bu arada düşmüşse işlem yapılmaz; tazelik kaybı için küçük bir pay bırakılır.
    function requireTotal(total, expected) {
        if (!Number.isFinite(expected) || total < expected * 0.97) reject('Tutar güncellendi. Yeni tutarı kontrol edip tekrar onayla.');
    }
    function ownedBoat(state, length) {
        if (!Number.isInteger(length) || length < 8 || length > state.highestOwnedBoatLength) reject('Bu tekne filonda yok.');
        return length;
    }
    function useBoat(state, length) {
        state.boatLengthMeters = length;
        if (!netFits(state, state.activeNet)) state.activeNet = null;
    }
    const ownsNet = (state, key) => typeof key === 'string' && Object.hasOwn(state.netUpgrades, key);

    // Her komut koşulları denetler, durumu değiştirir ve istemcinin göstereceği sonucu döndürür.
    const COMMANDS = {
        sell(state, { expected }, now) {
            const port = requirePort(state, 'market');
            const total = saleTotal(state, port.key, now);
            if (total === 0) reject('Teknede satılacak balık yok.');
            requireTotal(total, expected);
            state.score += total;
            for (const key of SPECIES_KEYS) state.fishCargo[key] = 0;
            const isMorning = isMorningMarket(now);
            if (isMorning) state.logbook.morningSales++;
            captainRules.onSale(state, isMorning, now, catchLimit(state));
            return { total };
        },
        buyIce(state) {
            const { price, deliveryFee, packMs } = config.ice;
            const cost = price + (portAt(state.boatX, state.boatY)?.type === 'ice' ? 0 : deliveryFee);
            pay(state, cost);
            state.iceRemainingMs += packMs;
            return { cost };
        },
        coop(state, { species, expected }, now) {
            requirePort(state, 'coop');
            const order = coopOrders(state, now).find(entry => entry.species === species);
            if (!order || order.delivered || order.available < order.quantity) reject('Sipariş teslim edilemedi.');
            requireTotal(order.payout, expected);
            state.fishCargo[species] -= order.quantity;
            state.coopDeliveredDays[species] = order.day;
            state.score += order.payout;
            captainRules.onCoop(state, order);
            return { quantity: order.quantity, payout: order.payout };
        },
        acceptOrder(state, { id }, now) {
            const offer = orderOffers(state, now).find(entry => entry.id === id);
            if (!offer || !canAcceptOrder(state, offer, now)) reject('Bu teklif artık geçerli değil.');
            state.orders.push(offer);
            state.takenOrders = [...state.takenOrders, id].slice(-3);
            return {};
        },
        deliverOrder(state, { id }, now) {
            const order = state.orders.find(entry => entry.id === id);
            if (!order || portAt(state.boatX, state.boatY)?.key !== order.port || state.fishCargo[order.species] < order.quantity) {
                reject('Sipariş teslim edilemedi.');
            }
            const payout = orderPayout(order, now, state.cargoFreshness[order.species], state.openLevel);
            state.fishCargo[order.species] -= order.quantity;
            state.score += payout;
            state.orders = state.orders.filter(entry => entry !== order);
            state.logbook.orders++;
            captainRules.onOrder(state, order, now, catchLimit(state));
            return { payout };
        },
        refuel(state) {
            if (!isFuelDock(state.boatX, state.boatY)) reject('Mazot için iskeleye yanaşman gerekiyor.');
            const needed = Math.max(0, state.fuelCapacity - state.fuel);
            if (needed < 0.1) reject('Depo zaten dolu!');
            const liters = Math.min(needed, state.score / config.fuelPrice);
            if (liters <= 0.1) reject('Mazot için yeterli paran yok!');
            const full = liters === needed;
            const cost = Math.min(state.score, full ? Math.ceil(needed * config.fuelPrice) : Math.floor(liters * config.fuelPrice));
            state.score -= cost;
            state.fuel = full ? state.fuelCapacity : state.fuel + liters;
            return { liters, cost, full };
        },
        rescue(state) {
            if (state.fuel > 0) reject('Mazotun bitmeden yardımcı çağrılamaz.');
            const { port, fee } = rescueQuote(state.boatX, state.boatY, state.openLevel);
            const paid = Math.min(state.score, fee);
            state.score -= paid;
            state.boatX = port.x;
            state.boatY = port.y;
            state.tow = null;
            // Mazot alacak parası kalmayana acil mazot verilir.
            const emergency = state.score < config.rescue.fuel * config.fuelPrice;
            if (emergency) state.fuel = config.rescue.fuel;
            return { port: port.key, paid, emergency, relocated: true };
        },
        fastTravel(state, { port: key, route }, now, depthAt) {
            const port = PORTS.find(entry => entry.key === key) ?? reject('Liman bulunamadı.', 400);
            const { distance, fee, arrivalRadius } = fastTravelQuote(state.boatX, state.boatY, port);
            if (state.tow) reject('Yedekte tekne varken hızlı gidiş yapılamaz.');
            const region = captainRules.regionAt(port.x, port.y);
            if (region.level > state.openLevel) reject(`${region.name} ${region.level}. seviyede açılır.`);
            if (distance <= arrivalRadius || state.fuel <= 0) reject('Hızlı gidiş başlatılamadı');
            // Ücret geri verilmez; rota ve mazot ödemeden önce denetlenir.
            const length = requireRoute(state, route, port, now, depthAt);
            pay(state, fee);
            // Oturum bunu track.paidDistance alanına yazar; küçük fazlalık, ücretli yol varıştan önce bitmesin diyedir.
            return { fee, paidDistance: length * 1.05 + 500 };
        },
        claimGift(state, args, now) {
            return captainRules.claimGift(state, now) ?? reject('Bugünün ikramını aldın. Yenisi yarın hazır.');
        },
        takeTow(state, { id }, now) {
            const call = distressCall(state, now);
            if (!call || call.id !== id) reject('Bu imdat çağrısı artık geçerli değil.');
            if (Math.hypot(call.x - state.boatX, call.y - state.boatY) > config.distress.range) reject('Yedeğe almak için tekneye yaklaş.');
            state.tow = { id, length: call.length, pay: call.pay, deadline: now + config.distress.towMs };
            state.lastDistress = id;
            return {};
        },
        deliverTow(state) {
            const { tow } = state;
            if (!tow || !portAt(state.boatX, state.boatY)) reject('Tekneyi teslim etmek için bir iskeleye yanaş.');
            state.score += tow.pay;
            state.tow = null;
            state.logbook.rescues++;
            return { payout: tow.pay };
        },
        buyBoat(state, { length }) {
            requirePort(state, 'yard');
            if (!Number.isInteger(length) || !Object.hasOwn(BOATS, length) || length !== state.highestOwnedBoatLength + 1) reject('Sıradaki tekne bu değil.');
            if (engineClass(length).minTier > state.highestEngineTier) reject('Bu tekne için önce makineyi yükselt.');
            pay(state, BOATS[length].price);
            state.highestOwnedBoatLength = length;
            // Yeni teknenin ambarı eldeki yükü taşımıyorsa tekne filoda bekler; büyük teknenin ambarı daha küçük olabilir.
            if (cargoLoad(state) <= cargoCapacity(state, length)) useBoat(state, length);
            return {};
        },
        switchBoat(state, { length }) {
            requirePort(state, 'harbor', 'yard');
            ownedBoat(state, length);
            if (cargoLoad(state) > cargoCapacity(state, length)) reject('Mevcut yük bu teknenin ambarına sığmaz.');
            useBoat(state, length);
            return {};
        },
        paintBoat(state, { length, paint }) {
            requirePort(state, 'yard');
            ownedBoat(state, length);
            if (paint !== null && !config.paints.includes(paint)) reject('Boya bulunamadı.', 400);
            if (paint === (state.boatPaints[length] ?? null)) reject('Tekne zaten bu renkte.');
            if (paint === null) delete state.boatPaints[length];
            else {
                pay(state, config.paintPrice);
                state.boatPaints[length] = paint;
            }
            return {};
        },
        // Boş ad, teknenin model adına ücretsiz döner.
        renameBoat(state, { length, name }) {
            requirePort(state, 'yard');
            ownedBoat(state, length);
            const cleaned = cleanBoatName(name);
            if (cleaned === (state.boatNames[length] ?? '')) reject('Teknenin adı zaten bu.');
            if (!cleaned) delete state.boatNames[length];
            else {
                pay(state, config.namePrice);
                state.boatNames[length] = cleaned;
            }
            return {};
        },
        repairBoat(state, { length }) {
            requirePort(state, 'yard');
            const { wear, needed, affordable, full, repaired, cost } = repairQuote(state, ownedBoat(state, length));
            if (!needed) reject('Teknenin gövdesi zaten sağlam.');
            if (!affordable) reject('Onarım için yeterli paran yok!');
            state.score -= cost;
            if (full) delete state.boatWear[length];
            else state.boatWear[length] = wear - repaired;
            return { repaired, cost, full };
        },
        upgradePart(state, { kind }) {
            requirePort(state, 'yard');
            if (!partKinds.includes(kind)) reject('Donanım bulunamadı.', 400);
            const { cost, blocked } = partOffer(state, kind);
            if (cost === null) reject('Donanım azami seviyede.');
            if (blocked) reject('Bu makine tekneye sığmaz.');
            pay(state, cost);
            if (kind === 'engine') state.highestEngineTier++;
            else if (kind === 'sonar') state.sonarLevel++;
            else if (kind === 'tank') {
                state.fuelCapacity += TANK.step;
                state.fuel += TANK.step;
            } else state[PARTS[kind].field]++;
            return {};
        },
        buyNet(state, { key }) {
            requirePort(state, 'nets');
            if (!NET_KEYS.includes(key) || ownsNet(state, key)) reject('Bu ağ satın alınamaz.');
            // Odadaki en yüksek seviyeye değil, oyuncunun kendi seviyesine bakılır.
            const { level } = NETS[key];
            if (captainRules.levelOf(state.captain.xp) < level) reject(`Bu ağ ${level}. seviyede açılır.`);
            if (!netFits(state, key)) reject('Ağ bu tekneye sığmaz.');
            pay(state, NETS[key].price);
            state.netUpgrades[key] = starterNet();
            state.activeNet = key;
            return {};
        },
        equipNet(state, { key }) {
            requirePort(state, 'nets', 'harbor', 'yard');
            if (!ownsNet(state, key) || !netFits(state, key)) reject('Bu ağ tekneye takılamaz.');
            state.activeNet = key;
            return {};
        },
        // value: istemcinin gördüğü değer; aynı yükseltme iki kez alınmasın diye karşılaştırılır.
        upgradeNet(state, { key, stat, value }) {
            requirePort(state, 'nets');
            if (!ownsNet(state, key) || typeof stat !== 'string' || !Object.hasOwn(config.netUpgrades, stat)) reject('Ağ yükseltilemedi.', 400);
            const offer = netUpgradeOffer(state, key, stat);
            if (offer.value !== value || offer.atMax || offer.atBoatLimit) reject('Ağ yükseltilemedi.');
            pay(state, offer.price);
            state.netUpgrades[key][stat] = offer.next;
            return { level: offer.level + 1 };
        }
    };

    // depthAt: hızlı gidiş rotasının denizden geçtiğini denetler; karada 0 verir.
    function runCommand(state, type, args, now, depthAt) {
        if (typeof type !== 'string' || !Object.hasOwn(COMMANDS, type)) reject('Komut bulunamadı.', 400);
        const result = COMMANDS[type](state, args && typeof args === 'object' ? args : {}, now, depthAt);
        return { ...result, achievements: claimAchievements(state) };
    }

    // Ağ atmanın koşulları; sağlanmıyorsa nedenini döndürür.
    function castProblem(state, x = state.boatX, y = state.boatY) {
        if (!captainRules.isOpenAt(state.openLevel, x, y)) return 'Bu bölge artık kapalı. Açık denize dön.';
        if (state.tow) return 'Önce yedekteki tekneyi limana bırak.';
        if (!state.activeNet) return 'Önce bir ağ takman gerekiyor.';
        if (cargoCapacity(state) - cargoLoad(state) < Math.min(...NETS[state.activeNet].species.map(key => SPECIES[key].load))) {
            return 'Ambar dolu! Balık sat veya ambarı büyüt.';
        }
        return state.fuel > 0 ? null : 'Mazot bitti! Yardımcı çağır';
    }

    // Avı ambara ve deftere işler, kazanılan başarımları döndürür.
    function storeHaul(state, haul, now, startedAt, lampUsed, joint = false) {
        const caught = Object.entries(haul).filter(([, amount]) => amount > 0);
        if (!caught.length) return [];
        advanceCargo(state, now);
        const known = caughtSpecies(state);
        for (const [key, amount] of caught) {
            loadCargo(state, key, amount, 1);
            state[SPECIES[key].total] += amount;
        }
        const conditions = recordHaul(state, haul, startedAt, lampUsed);
        if (joint) state.logbook.jointHauls++;
        captainRules.onHaul(state, Object.fromEntries(caught), conditions, caughtSpecies(state) - known, now, catchLimit(state));
        return claimAchievements(state);
    }

    return {
        config, captain: captainRules, SPECIES_KEYS, MAX_BOAT_LENGTH, MARKETS, ORDER_PORTS, PERIOD_MS, ACHIEVEMENTS, OFFER_KINDS, MAX_UNITS, MAX_ACTIVE_ORDERS,
        weatherName, weatherAt, weatherStrength, windAt, isCloudy, cloudCover, moonPhase, moonBrightness, moonLight, migrationArea, currentAt, isMorningMarket, emptyLogbook, caughtSpecies, achievementProgress, claimAchievements,
        upgradeCost, engineClass, installedEngine, topSpeedKnots, maxSpeed, loadRatio, loadSpeed, loadInertia, glideSeconds, nextSpeed, fuelPerSecond, cargoCapacity, cargoLoad, crewProtection,
        effectiveGap, netUpgrade, netDepthLimit, netFits, netLengthKulac, catchLimit, netUpgradeOffer, partOffer, cleanBoatName,
        advanceCargo, pauseCargo, loadCargo, marketPrices, coopOrders, orderSlot, orderSlotEnd, orderOffers, canAcceptOrder, orderPayout,
        wearOf, wearSpeed, hullProtection, snagDamage, distressCall, portAt, isSheltered, repairQuote,
        rescueQuote, fastTravelQuote, initialState, advance, moveBoat, wearBoat, runCommand, castProblem, storeHaul
    };
}

if (typeof module === 'object') module.exports = createPlayerRules;
