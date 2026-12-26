'use strict';

// Yunusların ağa saldırısı: hangi grubun ne zaman geldiği, ısırıklar, ağın hasarı ve yenen balık.
// Oda motoru çalıştırır, istemci yalnızca canlandırır.
// Ayarlar shared/game-config.json içindeki dolphins alanındadır.
//
// Isırıklar oyun saatine (clock) bağlıdır: oyunun duraklamadan geçen süresi, milisaniye.
// attack: { haul, packs: [{ id, members: [{ at, fish, point }] }], damage, hunger, eaten: [[sürü, balık, miktar]], tears: [[x, y]] }
// member: sıradaki ısırığın saati ve hedefi; fish [sürü, balık] ya da point [x, y], öteki null.
function createDolphinRules({ config, roomRules }) {
    const rules = config.dolphins;

    // Yunus kovucu her seviyede daha uzakta tutar, son seviyede ağa hiç yaklaştırmaz.
    const attackRange = pingerLevel => rules.range * (1 - pingerLevel / config.parts.pinger.max);
    // Kalabalıkta yunuslar birbirinin yolunu keser: toplam zarar sürüyle birlikte ama daha yavaş artar.
    const crowdFactor = attackers => attackers > 1 ? attackers ** -rules.crowding : 1;
    // Her ağ kalitesi seviyesi yırtılmayı azaltır.
    const biteDamage = (attackers, quality) => rules.tear * crowdFactor(attackers) / (1 + (quality - 1) * rules.qualityProtection);
    const biteAppetite = attackers => rules.appetite * crowdFactor(attackers);

    const newAttack = haul => ({ haul, packs: [], damage: 0, hunger: {}, eaten: [], tears: [] });
    const attackerCount = attack => attack.packs.reduce((sum, { members }) => sum + members.length, 0);
    const isTorn = attack => attack.damage >= rules.maxDamage;
    function eatenUnits(attack, id, index) {
        return attack.eaten.find(row => row[0] === id && row[1] === index)?.[2] ?? 0;
    }

    function pathLength(points) {
        let length = 0;
        for (let i = 1; i < points.length; i++) length += Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
        return length;
    }

    // Ağa yaklaşan grupları saldırıya katar. points: ağın noktaları, inWater: toplanırken küçülmüş hâlleri. busy: başka ağa saldıran ya da yeni doymuş grupların kimlikleri.
    // prey: ağda yenebilecek balıklar, [sürü, balık] satırları; ağ kapanmadıysa boş.
    function engage(attack, { packs, shoals, points, inWater = points, prey, now, clock, busy, range, random }) {
        if (range <= 0 || pathLength(points) < rules.minNetLength) return;
        for (const [id, { type, shoalId, count }] of packs.entries()) {
            if (attack.packs.length >= rules.maxPacks) return;
            if (busy.includes(id) || attack.packs.some(pack => pack.id === id)) continue;
            const { x, y } = roomRules.roomPackPosition(shoals[shoalId], shoalId, now / 1000, roomRules.predatorPacks[type].roamSpeed);
            if (Math.hypot(x - inWater[0][0], y - inWater[0][1]) > range + rules.maxNetReach) continue;
            const distance = Math.min(...inWater.map(point => Math.hypot(point[0] - x, point[1] - y)));
            if (distance >= range) continue;
            const members = Array.from({ length: count }, () => {
                const at = clock + distance / rules.speed * 1000 + rules.arrivalMs * (0.5 + random());
                return { at, ...chooseTarget(points, prey, random) };
            });
            attack.packs.push({ id, members });
        }
    }

    const pick = (list, random) => list[Math.floor(random() * list.length)];
    function chooseTarget(points, prey, random) {
        if (prey.length && random() < rules.eatChance) return { fish: pick(prey, random), point: null };
        return { fish: null, point: pick(points, random) };
    }

    // Saati gelen ısırıkları sırayla uygular. available(sürü, balık): o balık grubundaki miktar; loadOf(sürü): birim yükü.
    function bite(attack, { points, prey, clock, quality, available, speciesOf, loadOf, random }) {
        const left = ([id, index]) => available(id, index) - eatenUnits(attack, id, index);
        const attackers = attackerCount(attack);
        const members = attack.packs.flatMap(pack => pack.members);
        while (members.length && !isTorn(attack)) {
            const member = members.reduce((first, other) => other.at < first.at ? other : first);
            if (member.at > clock) return;
            const remaining = prey.filter(fish => left(fish) > 0);
            if (prey.length && !remaining.length) return;
            if (member.fish && !remaining.some(([id, index]) => id === member.fish[0] && index === member.fish[1])) {
                Object.assign(member, chooseTarget(points, remaining, random));
            }
            if (member.fish) eat(attack, member.fish, left(member.fish), attackers, speciesOf, loadOf);
            else {
                attack.damage = Math.min(rules.maxDamage, attack.damage + biteDamage(attackers, quality));
                if (!attack.tears.some(([x, y]) => x === member.point[0] && y === member.point[1])) attack.tears.push(member.point);
            }
            member.at += rules.biteMinMs + (rules.biteMaxMs - rules.biteMinMs) * random();
            Object.assign(member, chooseTarget(points, prey.filter(fish => left(fish) > 0), random));
        }
    }

    // Kasayla sayılan türlerde bir ısırık tam birim etmez; kalan, saldırı boyunca birikir.
    function eat(attack, [id, index], left, attackers, speciesOf, loadOf) {
        const key = speciesOf(id);
        const hunger = (attack.hunger[key] ?? 0) + biteAppetite(attackers) / loadOf(key);
        const units = Math.min(Math.floor(hunger), left);
        attack.hunger[key] = hunger - units;
        if (!units) return;
        const row = attack.eaten.find(entry => entry[0] === id && entry[1] === index);
        if (row) row[2] += units;
        else attack.eaten.push([id, index, units]);
    }

    return { attackRange, biteDamage, biteAppetite, newAttack, isTorn, eatenUnits, engage, bite };
}

if (typeof module === 'object') module.exports = createDolphinRules;
