'use strict';

// Kaptanın seviyesi, günlük görevleri, liman ikramı ve iri balık rekorları. Durum state.captain içindedir;
// player-rules.js avı, satışı ve siparişi buraya bildirir. Sabitler shared/game-config.json, captain alanındadır.
function createCaptainRules({ config }) {
    const { species: SPECIES, captain: CAPTAIN } = config;
    const { maxLevel, xpBase, xpPower, levelReward, titles, gifts: GIFTS, taskPay, taskXpShare, trophy: TROPHY } = CAPTAIN;
    const DAY_MS = 24 * 60 * 60_000, TURKEY_OFFSET_MS = 3 * 60 * 60_000;

    const emptyCaptain = () => ({
        xp: 0, day: null, tasks: [], tasksDone: 0, fullDays: 0, giftDay: null, gifts: 0, records: {}, trophies: 0
    });

    // Gün bütün oyuncularda Türkiye saatine göre döner.
    const dayIndex = now => Math.floor((now + TURKEY_OFFSET_MS) / DAY_MS);
    const dayEnd = now => (dayIndex(now) + 1) * DAY_MS - TURKEY_OFFSET_MS;

    // Seviye

    // Seviyeye ulaşmak için gereken toplam deneyim puanı (DP).
    const xpFor = level => Math.round(xpBase * (level - 1) ** xpPower);
    function levelOf(xp) {
        let level = 1;
        while (level < maxLevel && xp >= xpFor(level + 1)) level++;
        return level;
    }
    const titleOf = level => titles.findLast(([from]) => level >= from)[1];
    // progress: sıradaki seviyeye 0-1 arası ilerleme; son seviyede next null olur.
    function levelInfo({ xp }) {
        const level = levelOf(xp), from = xpFor(level);
        if (level === maxLevel) return { level, title: titleOf(level), next: null, progress: 1 };
        const next = xpFor(level + 1);
        return { level, title: titleOf(level), next, progress: (xp - from) / (next - from) };
    }

    // Geçilen her seviyenin ödülünü öder.
    function addXp(state, amount) {
        const before = levelOf(state.captain.xp);
        state.captain.xp += Math.max(0, Math.round(amount));
        for (let level = before + 1; level <= levelOf(state.captain.xp); level++) state.score += level * levelReward;
    }

    // Deniz bölgeleri

    // Her bölge bir seviyede açılır. openLevel: deniz boşalana kadar girmiş en yüksek seviye (room-engine.js, updateAccess).
    // Dikdörtgenlerin dışında kalan her yer ilk bölgedir.
    const { regions } = config;
    const regionAt = (x, y) => regions.find(({ rects }) => rects?.some(([x1, y1, x2, y2]) => x >= x1 && x < x2 && y >= y1 && y < y2)) ?? regions[0];
    const isOpenAt = (openLevel, x, y) => regionAt(x, y).level <= openLevel;
    // Kapalı bölgeye girilemez. Bölge, içindeyken kapanan tekne orada ilerleyip çıkabilir.
    function canSail(openLevel, fromX, fromY, x, y) {
        const region = regionAt(x, y);
        return region.level <= openLevel || region === regionAt(fromX, fromY);
    }

    // Günlük görevler

    // Her günün üç görevi birer gruptan gelir: av, denizcilik, ticaret. Görevler gün numarasından seçildiği için herkese
    // aynıdır; kiloyla ölçülenlerin hedefi oyuncunun ağına ve o güne kadarki en büyük avına göre belirlenir.
    const TASKS = {
        hauls: { icon: '🎣', text: goal => `${goal} av yap`, goal: () => 4 },
        load: { icon: '⚖️', text: goal => `Toplam ${goal.toLocaleString('tr-TR')} kg balık topla`, goal: size => size * 2.5 },
        big: { icon: '🐟', text: goal => `Tek avda ${goal.toLocaleString('tr-TR')} kg balık topla`, goal: size => size * 0.7, best: true },
        active: { icon: '⏰', text: goal => `Hareketli saatindeki türden ${goal} av yap`, goal: () => 2 },
        night: { icon: '🌙', text: goal => `Gece ${goal} av yap`, goal: () => 2 },
        dark: { icon: '🤫', text: () => 'Gece feneri hiç yakmadan avlan', goal: () => 1 },
        sale: { icon: '💰', text: goal => `Limanda ${goal} kez balık sat`, goal: () => 3 },
        order: { icon: '📦', text: () => 'Bir liman siparişi teslim et', goal: () => 1 },
        morning: { icon: '🌅', text: () => 'Sabah halinde balık sat (05.00-08.00)', goal: () => 1 }
    };
    const TASK_GROUPS = [['hauls', 'load', 'big'], ['active', 'night', 'dark'], ['sale', 'order', 'morning']];

    const isDone = task => task.progress >= task.goal;
    const taskText = ({ id, goal }) => TASKS[id].text(goal);
    const taskIcon = ({ id }) => TASKS[id].icon;

    // Yeni günde görevleri yeniler. catchLimit: takılı ağın tek av sınırı.
    function rollDay(state, now, catchLimit) {
        const { captain } = state, day = dayIndex(now);
        if (captain.day === day) return;
        // Balığı az türlerde tek av sınırına ulaşılamaz; ölçü, yapılmış en büyük avı aşmaz.
        const size = Math.min(catchLimit || 1000, Math.max(500, state.logbook.biggestLoad));
        captain.day = day;
        captain.tasks = TASK_GROUPS.map((group, index) => {
            const id = group[Math.floor(day / group.length ** index) % group.length], { goal } = TASKS[id];
            const value = goal(size);
            return { id, goal: value > 50 ? Math.round(value / 50) * 50 : value, progress: 0 };
        });
    }

    const taskReward = state => {
        const level = levelOf(state.captain.xp), from = Math.min(level, maxLevel - 1);
        return { money: taskPay.base + taskPay.perLevel * level, xp: Math.max(10, Math.round((xpFor(from + 1) - xpFor(from)) * taskXpShare)) };
    };
    function payTask(state) {
        const { money, xp } = taskReward(state);
        state.score += money;
        addXp(state, xp);
    }

    // done: görev kimliği -> bu olayın katkısı. Biten görev hemen ödenir; üçü de bitince bir ödül daha verilir.
    function advanceTasks(state, done, now, catchLimit) {
        rollDay(state, now, catchLimit);
        const { captain } = state;
        for (const task of captain.tasks) {
            const amount = done[task.id] ?? 0;
            if (!amount || isDone(task)) continue;
            task.progress = Math.min(task.goal, TASKS[task.id].best ? Math.max(task.progress, amount) : task.progress + amount);
            if (!isDone(task)) continue;
            captain.tasksDone++;
            payTask(state);
            if (!captain.tasks.every(isDone)) continue;
            captain.fullDays++;
            payTask(state);
        }
    }

    // Liman ikramı: girilen her gün bir ikram. Atlanan gün sırayı bozmaz; yedinci ikramdan sonra baştan başlar.

    const giftReady = ({ captain }, now) => captain.giftDay === null || captain.giftDay < dayIndex(now);
    // Sıradaki ya da bugün alınan ikramın sırası; amount seviyeyle artan para, ice buz paketi.
    function giftAt(state, index) {
        const { money = 0, ice = 0 } = GIFTS[index % GIFTS.length];
        return { money: Math.round(money * (1 + levelOf(state.captain.xp) / 10) / 100) * 100, ice };
    }
    // Sırası gelmeyen ikramda null döndürür.
    function claimGift(state, now) {
        if (!giftReady(state, now)) return null;
        const { captain } = state, gift = giftAt(state, captain.gifts);
        captain.gifts++;
        captain.giftDay = dayIndex(now);
        state.score += gift.money;
        state.iceRemainingMs += gift.ice * config.ice.packMs;
        return gift;
    }

    // Avdaki en iri balık

    // haul: tür -> miktar. Her türün en iri balığını tartar, rekoru yazar. Büyük avda iri balık daha olasıdır; gücü
    // TROPHY.quality'yi aşan balık ödül kazandırır.
    function weighFish(state, haul, random) {
        const { captain } = state;
        return Object.entries(haul).filter(([, amount]) => amount > 0).map(([species, amount]) => {
            const [min, max] = TROPHY.grams[species];
            const share = Math.min(1, amount * SPECIES[species].load / TROPHY.fullLoad);
            const quality = random() ** (4 / (1 + share));
            const grams = Math.round(min + (max - min) * quality);
            const previous = captain.records[species] ?? 0, trophy = quality >= TROPHY.quality;
            if (grams > previous) captain.records[species] = grams;
            if (trophy) {
                captain.trophies++;
                state.score += TROPHY.money;
                addXp(state, TROPHY.xp);
            }
            // İlk av rekor sayılmaz; kutlanacak bir önceki değer yoktur.
            return { species, grams, trophy, record: previous > 0 && grams > previous };
        });
    }

    // Olaylar

    // conditions: recordHaul'un bulduğu koşullar. isNew: ilk kez yakalanan tür sayısı.
    function onHaul(state, haul, { load, night, dark, active, rough }, isNew, now, catchLimit) {
        const value = Object.entries(haul).reduce((sum, [key, amount]) => sum + amount * SPECIES[key].price, 0);
        const { xpPerMoney, activeBonus, roughBonus, newSpeciesXp } = CAPTAIN;
        const bonus = 1 + (active ? activeBonus : 0) + (night || rough ? roughBonus : 0);
        addXp(state, Math.max(1, value * xpPerMoney * bonus) + isNew * newSpeciesXp);
        advanceTasks(state, { hauls: 1, load, big: load, active: Number(active), night: Number(night), dark: Number(dark) }, now, catchLimit);
    }
    const onSale = (state, isMorning, now, catchLimit) => advanceTasks(state, { sale: 1, morning: Number(isMorning) }, now, catchLimit);
    // Siparişin ve kooperatifin puanı balığın taban değerindendir; avdan gelen puana eklenir.
    const deliveryXp = (species, quantity) => quantity * SPECIES[species].price * CAPTAIN.xpPerMoney / 2;
    function onOrder(state, { species, quantity }, now, catchLimit) {
        addXp(state, deliveryXp(species, quantity));
        advanceTasks(state, { order: 1 }, now, catchLimit);
    }
    const onCoop = (state, { species, quantity }) => addXp(state, deliveryXp(species, quantity));
    const achievementXp = reward => Math.max(20, Math.min(300, Math.round(reward / 400)));

    return {
        GIFTS, TROPHY, LEVEL_REWARD: levelReward, regions, regionAt, isOpenAt, canSail, emptyCaptain, dayIndex, dayEnd, xpFor, levelOf, levelInfo, titleOf, addXp, rollDay, isDone, taskText, taskIcon, taskReward,
        giftReady, giftAt, claimGift, weighFish, onHaul, onSale, onOrder, onCoop, achievementXp
    };
}

if (typeof module === 'object') module.exports = createCaptainRules;
