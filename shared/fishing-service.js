'use strict';

const fishingService = {
    maxGapKulac: 70,
    pixelsPerKulac: 4 * 99 / 70,

    gap(start, end, autoClosed = false) {
        return autoClosed ? 0 : Math.hypot(end.x - start.x, end.y - start.y) / this.pixelsPerKulac;
    },

    contains(x, y, points) {
        let inside = false;
        for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
            const [xi, yi] = points[i];
            const [xj, yj] = points[j];
            if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
        }
        return inside;
    },

    pathLength(points) {
        let length = 0;
        for (let i = 1; i < points.length; i++) length += Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
        return length;
    },

    // Ağın takıldığı taşlar: halkanın (ring) içinde kalan ya da ağın üstünden geçtiği her taş için, oyuncunun kendi
    // ağında (points) o taşa en yakın noktanın sırası. rocks: [x, y, yarıçap] satırları.
    rockSnags(ring, rocks, points = ring) {
        const xs = ring.map(point => point[0]), ys = ring.map(point => point[1]);
        const left = Math.min(...xs), right = Math.max(...xs), top = Math.min(...ys), bottom = Math.max(...ys);
        const crosses = (x, y, reach) => ring.some(([bx, by], i) => {
            if (!i) return false;
            const [ax, ay] = ring[i - 1], dx = bx - ax, dy = by - ay, length = dx * dx + dy * dy;
            const t = length ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / length)) : 0;
            return Math.hypot(x - ax - t * dx, y - ay - t * dy) < reach;
        });
        const snags = [];
        for (const [x, y, radius] of rocks) {
            if (x < left - radius || x > right + radius || y < top - radius || y > bottom + radius) continue;
            if (!this.contains(x, y, ring) && !crosses(x, y, radius * 0.85)) continue;
            let nearest = 0, best = Infinity;
            for (const [i, point] of points.entries()) {
                const distance = Math.hypot(point[0] - x, point[1] - y);
                if (distance < best) [nearest, best] = [i, distance];
            }
            snags.push(nearest);
        }
        return snags;
    },

    // İki teknenin ağı uç uca gelince ortak halkayı döndürür: ağlar ya aynı yerden başlayıp teknelerde buluşur ya da her
    // tekne ötekinin başladığı yere varır. Uçlar uzaksa ya da ağlar kısaysa null.
    joinNets(first, firstBoat, second, secondBoat, { reach, minLength }) {
        const a = [...first, firstBoat], b = [...second, secondBoat];
        if (a.length < 4 || b.length < 4 || this.pathLength(a) < minLength || this.pathLength(b) < minLength) return null;
        const near = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]) <= reach;
        if (near(a[0], b[0]) && near(firstBoat, secondBoat)) return [...a, ...b.reverse()];
        return near(a[0], secondBoat) && near(firstBoat, b[0]) ? [...a, ...b] : null;
    },

    // Ortak halkadaki balığı iki ağa böler. Türü yalnızca bir ağ tutabiliyorsa balık onundur, ikisi de tutabiliyorsa
    // sırayla paylaşılır. enclosed: sürü başına balık sıraları.
    shareFish(enclosed, speciesOf, firstSpecies, secondSpecies) {
        const first = enclosed.map(() => []), second = enclosed.map(() => []);
        let turn = 0;
        for (const [id, indices] of enclosed.entries()) {
            const key = speciesOf(id), wanted = secondSpecies.includes(key), contested = firstSpecies.includes(key);
            for (const index of indices) (wanted && (!contested || turn++ % 2 === 1) ? second : first)[id].push(index);
        }
        return [first, second];
    },

    // Saniyede toplanan ağ payı. load: ağdaki balığın yükü; ağ ve av büyüdükçe toplama yavaşlar.
    pullSpeed(load, netLength, maxLength) {
        const lengthRatio = Math.max(0.2, netLength / Math.max(1, maxLength));
        const fishLoad = Math.log10(Math.max(10, load)) / 5;
        return 0.24 * Math.max(0.25, Math.min(2.2, 1.65 / (0.65 + lengthRatio * 1.15 + fishLoad * 0.9)));
    },

    // Yırtık ağın (hasar %) tutabildiği pay. Tek av sınırını da azaltır; yoksa büyük sürülerde yırtığın etkisi görünmez.
    holdingRatio(damage) {
        return 1 - Math.max(0, Math.min(100, damage)) * 0.6 / 100;
    },

    // Yırtıklardan kaçan balık, ağ açıklığından kalan balığa uygulanır.
    gapWithDamage(gap, damage) {
        return 100 - (100 - gap) * this.holdingRatio(damage);
    },

    // Ağ kesilince yalnızca o ana kadar toplanan kısım teknede kalır.
    gapAfterCut(gap, portion) {
        return 100 - (100 - gap) * Math.max(0, Math.min(1, portion));
    },

    // Balığın tutulduğu en büyük derinlik. Sıkma ağı derinliğinin yalnızca yarısına kadar tutar.
    captureDepth(netType, depth) {
        return netType === 'sikma' ? Math.ceil(depth / 2) : depth;
    },

    planHaul({ fish, targets, gap, depth, netType, catchLimit, freeCargo, capacityCost }) {
        const empty = () => Object.fromEntries(targets.map(species => [species, 0]));
        const raw = empty(), gapLost = empty(), depthLost = empty(), retained = empty();
        const retainedByFish = new Map();
        const isPurseSeine = netType === 'sikma';
        const captureDepth = this.captureDepth(netType, depth);
        for (const entry of fish) {
            const species = entry.typeKey;
            const afterGap = entry.pairs * (1 - Math.max(0, Math.min(100, gap)) / 100);
            const escapesDepth = (isPurseSeine || species === 'lufer') && entry.trappedDepth > captureDepth;
            const amount = escapesDepth ? 0 : afterGap;
            raw[species] += entry.pairs;
            gapLost[species] += entry.pairs - afterGap;
            depthLost[species] += afterGap - amount;
            retained[species] += amount;
            retainedByFish.set(entry, amount);
        }
        const allowed = Math.max(0, Math.min(catchLimit, freeCargo));
        const retainedUnits = Object.fromEntries(targets.map(species => [species, Math.round(retained[species])]));
        const load = targets.reduce((sum, species) => sum + retainedUnits[species] * capacityCost(species), 0);
        const factor = load > allowed ? allowed / load : 1;
        const haul = Object.fromEntries(targets.map(species => [species, Math.floor(retainedUnits[species] * factor)]));
        return { raw, gapLost, depthLost, retained, retainedByFish, haul,
            capacityInfo: factor < 1 ? { catchLimit, freeCargo } : null };
    },

    landedShares({ haul, retainedByFish }) {
        const shares = new Map();
        for (const [species, total] of Object.entries(haul)) {
            if (total === 0) continue;
            const eligible = [...retainedByFish]
                .filter(([fish, amount]) => fish.typeKey === species && amount > 0)
                .map(([fish]) => fish)
                .sort((a, b) => a.pairs - b.pairs);
            let remaining = total;
            // Each sprite represents a group. Empty whole groups before leaving a partial group.
            for (const fish of eligible) {
                if (remaining <= 0) break;
                const units = Math.min(remaining, fish.pairs);
                shares.set(fish, units);
                remaining -= units;
            }
        }
        return shares;
    },

    claimsBySchool(shares) {
        const bySchool = new Map();
        for (const [fish, units] of shares) {
            const id = fish.school.id;
            if (!bySchool.has(id)) bySchool.set(id, [id, 0, []]);
            const claim = bySchool.get(id);
            claim[1] += units;
            claim[2].push([fish.schoolIndex, units]);
        }
        return [...bySchool.values()];
    }
};

if (typeof module === 'object') module.exports = fishingService;
