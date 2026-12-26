'use strict';

// The server and the canvas use the same fish positions to evaluate the net.
const roomRules = {
    fishPerSchool: 24,
    // Bir oyun günü 10 dakikadır ve oyun ayıyla birlikte gece yarısı başlar.
    dayDurationMs: 600_000,
    lampRange: 460,
    lampHalfAngle: 0.5,
    // Tersanedeki fener seviyelerinin görüş menzili. Balığı yalnızca ilk lampRange kadarı ürkütür;
    // son seviyedeki kırmızı ışık bunu da azaltır.
    lampViewRanges: [460, 560, 660, 760],
    lampRedLevel: 3,
    lampScare(level) {
        return level >= this.lampRedLevel ? 0.4 : 1;
    },
    // Türlerin hareketli saatleri [başlangıç, bitiş): yüzeye yaklaşır ve tekneyi geç fark ederler.
    speciesHours: { palamut: [5, 9], lufer: [20, 2], torik: [16, 20], sardalya: [22, 5], hamsi: [9, 15] },
    // 0 durgun, 1 en hareketli; aralığın iki ucunda bir saatte artıp azalır.
    speciesActivity(species, timeMs) {
        const hours = this.speciesHours[species];
        if (!hours) return 0;
        const length = (hours[1] - hours[0] + 24) % 24, passed = (this.gameHour(timeMs) - hours[0] + 24) % 24;
        return Math.max(0, Math.min(1, passed, length - passed));
    },
    // Oyun saati: 0 ile 24 arası.
    gameHour(timeMs) {
        return timeMs % this.dayDurationMs / this.dayDurationMs * 24;
    },
    // 0 gündüz, 1 tam gece; 05-07 ve 18-20.30 arasında yumuşak geçer.
    nightLevel(timeMs) {
        const hour = this.gameHour(timeMs);
        const t = Math.max(0, Math.min(1, hour < 12 ? (7 - hour) / 2 : (hour - 18) / 2.5));
        return t * t * (3 - 2 * t);
    },
    // Fener teknenin önünde bir koni aydınlatır.
    inLampBeam(boat, x, y) {
        const dx = x - boat.position[0], dy = y - boat.position[1];
        const distance = Math.hypot(dx, dy);
        return distance > 1 && distance < this.lampRange
            && dx * Math.cos(boat.angle) + dy * Math.sin(boat.angle) > distance * Math.cos(this.lampHalfAngle);
    },
    // Avcı gruplarının sayısı ve gezintisi; saldırı shared/dolphin-rules.js içindedir.
    predatorPacks: {
        yunus: { groups: 16, minGroup: 3, maxGroup: 7, spacing: 52, roamSpeed: 78 }
    },
    // Avcılar başlangıç limanının çevresine gelmez.
    predatorFreeZone: { x: 47485, y: 47121, radius: 4000 },
    // Resif, koruma alanı ve liman çevresi sürülerinin yeri sabittir; kalanlar shoal-spots.json noktalarına dağılır.
    isMovableShoal([, x, y, , , , fixed, reef]) {
        const zone = this.predatorFreeZone;
        return fixed !== true && !reef && Math.hypot(x - zone.x, y - zone.y) > zone.radius;
    },
    // Yer değiştiren sürülerin yaklaşık yarısı göçmendir: türünün akın bölgesine gider, akın bitince denize dağılır.
    isMigratory(shoals, id) {
        return id % 2 === 0 && this.isMovableShoal(shoals[id]);
    },
    // Sürüyü, aynı türden başka bir sürünün bulunmadığı rastgele bir noktaya taşır. area verilirse nokta oraya en
    // yakın boş noktalardan seçilir.
    moveShoal(shoal, shoals, spots, random = Math.random, area = null) {
        const taken = new Set(shoals.filter(row => row[0] === shoal[0]).map(([, x, y]) => `${x} ${y}`));
        let free = (spots[shoal[0]] ?? []).filter(([x, y]) => !taken.has(`${x} ${y}`));
        if (area) {
            const distance = ([x, y]) => Math.hypot(x - area.x, y - area.y);
            free = free.sort((a, b) => distance(a) - distance(b)).slice(0, 3);
        }
        if (!free.length) return;
        [shoal[1], shoal[2], shoal[5]] = free[Math.floor(random() * free.length)];
    },
    // Oda kodu türleri ve sayıları, oyun ayı da hangi sürünün çevresinde gezdiklerini belirler.
    roomPacks(code, shoals, month) {
        let base = 7;
        for (const letter of code) base = (base * 31 + letter.charCodeAt(0)) % 2147483647;
        const generator = seed => limit => {
            seed = (seed * 48271 + 1) % 2147483647;
            return seed % limit;
        };
        const size = generator(base), place = generator((base + month * 7919) % 2147483647);
        for (let i = 0; i < 3; i++) place(1);
        const zone = this.predatorFreeZone;
        const free = [];
        for (const [id, [, x, y]] of shoals.entries()) if (Math.hypot(x - zone.x, y - zone.y) > zone.radius) free.push(id);
        const packs = [];
        for (const [type, { groups, minGroup, maxGroup }] of Object.entries(this.predatorPacks)) {
            for (let i = 0; i < groups && free.length; i++) {
                const [shoalId] = free.splice(place(free.length), 1);
                packs.push({ type, shoalId, count: minGroup + size(maxGroup - minGroup + 1) });
            }
        }
        return packs;
    },
    // Gezinti yalnızca saate bağlıdır ve sürünün karadan uzak dolaşma alanının içinde kalır.
    roomPackPosition([, x, y, , spread, roam = 100], id, seconds, speed) {
        const radius = roam + spread + 20;
        const rate = speed / radius;
        const a = seconds * rate + id * 2.3, b = seconds * rate * 0.81 + id * 1.4;
        const c = seconds * rate * 1.9 + id * 0.6, d = seconds * rate * 1.45 + id * 1.9;
        return {
            x: x + radius * (0.55 * Math.cos(a) + 0.15 * Math.sin(c)),
            y: y + radius * (0.55 * Math.sin(b) + 0.15 * Math.cos(d)),
            angle: Math.atan2(0.55 * 0.81 * Math.cos(b) - 0.15 * 1.45 * Math.sin(d), -0.55 * Math.sin(a) + 0.15 * 1.9 * Math.cos(c))
        };
    },
    packOffset(type, index) {
        const angle = index * 2.4, distance = this.predatorPacks[type].spacing * Math.sqrt(index);
        return { x: Math.cos(angle) * distance, y: Math.sin(angle) * distance };
    },
    // Sürünün balıklarını ürkütecek kadar yakındaki avcıların konumları.
    packThreats(shoal, school, shoals, packs, timeMs) {
        const threats = [];
        for (const { type, shoalId, count } of packs) {
            const home = shoals[shoalId];
            const reach = (home[5] ?? 100) + home[4] + (shoal[5] ?? 100) + shoal[4] + 320;
            if (Math.hypot(home[1] - shoal[1], home[2] - shoal[2]) > reach) continue;
            const pack = this.roomPackPosition(home, shoalId, timeMs / 1000, this.predatorPacks[type].roamSpeed);
            if (Math.hypot(pack.x - school.x, pack.y - school.y) >= shoal[4] + 300) continue;
            for (let i = 0; i < count; i++) {
                const offset = this.packOffset(type, i);
                threats.push({ position: [pack.x + offset.x, pack.y + offset.y] });
            }
        }
        return threats;
    },
    // Both game modes use velocity, cohesion and boat avoidance rather than
    // moving a fish directly to its avoidance position.
    stepFish(fish, school, boats, deploying, dt, random = Math.random, night = 0, activity = 0, moon = 0) {
        const small = school.totalPairs * (['hamsi', 'sardalya'].includes(fish.typeKey) ? 20 : 1) <= 1000;
        const cohesion = small && deploying ? 0.14 : 0.55 + school.sizeRatio * 0.45;
        const jitter = small && deploying ? 75 : 24 * (1 - school.sizeRatio * 0.55);
        fish.vx += ((school.x + fish.offsetX - fish.x) * cohesion + (random() - 0.5) * jitter) * dt;
        fish.vy += ((school.y + fish.offsetY - fish.y) * cohesion + (random() - 0.5) * jitter) * dt;
        const baseRadius = small ? 190 : 140;
        let maxSp = fish.maxSp;
        for (const boat of boats) {
            // Gece feneri kapalı tekne ve hareketli saatindeki balık: tekne geç fark edilir. Ay ışığı tekneyi ele verir.
            // Fener bilgisi olmayan tehditler etkilenmez.
            const stealth = boat.lamp === false ? 1 - (0.55 - 0.3 * moon) * night : 1;
            const radius = typeof boat.lamp === 'boolean' ? baseRadius * Math.max(0.35, stealth * (1 - 0.3 * activity)) : baseRadius;
            const dx = fish.x - boat.position[0], dy = fish.y - boat.position[1];
            const distance = Math.hypot(dx, dy);
            if (distance > 1 && distance < radius) {
                const force = (small ? 130 : 75) * (1.5 - distance / radius) * dt;
                fish.vx += dx / distance * force;
                fish.vy += dy / distance * force;
            }
            if (boat.lamp === true && night > 0 && this.inLampBeam(boat, fish.x, fish.y)) {
                const scare = this.lampScare(boat.lampLevel ?? 0);
                const force = 260 * night * scare * (1.5 - distance / this.lampRange) * dt;
                fish.vx += dx / distance * force;
                fish.vy += dy / distance * force;
                maxSp = Math.max(maxSp, fish.maxSp * (1 + 0.9 * night * scare));
            }
        }
        const speed = Math.hypot(fish.vx, fish.vy);
        if (speed > maxSp) {
            fish.vx *= maxSp / speed;
            fish.vy *= maxSp / speed;
        }
        fish.x += fish.vx * dt;
        fish.y += fish.vy * dt;
    },
    motionParameters(species, size) {
        const sizeRatio = species === 'palamut' ? Math.log10(size) / 5
            : species === 'lufer' ? Math.min(1, Math.log10(size) / 3.4)
            : species === 'torik' ? Math.min(1, size / 200) : species === 'hamsi' ? 0.38 : 0.55;
        const speed = species === 'hamsi' ? 62 : species === 'sardalya' ? 48
            : species === 'lufer' ? 52 - sizeRatio * 18 : species === 'torik' ? 36 - sizeRatio * 14 : 48 - sizeRatio * 34;
        const maxSp = species === 'lufer' ? speed * 1.4 + 12 : species === 'torik' ? speed * 1.3 + 8
            : ['hamsi', 'sardalya'].includes(species) ? speed * 1.35 : speed * 1.35 + 10;
        return { sizeRatio, speed, maxSp };
    },
    bounceNet(fish, points) {
        for (let i = 0; i + 1 < points.length; i++) {
            const a = points[i], b = points[i + 1];
            const dx = b[0] - a[0], dy = b[1] - a[1], length = dx * dx + dy * dy;
            if (length < 1) continue;
            const t = Math.max(0, Math.min(1, ((fish.x - a[0]) * dx + (fish.y - a[1]) * dy) / length));
            const x = a[0] + t * dx, y = a[1] + t * dy;
            const distance = Math.hypot(fish.x - x, fish.y - y);
            if (distance > 0.01 && distance < 14) {
                const nx = (fish.x - x) / distance, ny = (fish.y - y) / distance;
                fish.x = x + nx * 14; fish.y = y + ny * 14;
                const dot = fish.vx * nx + fish.vy * ny;
                if (dot < 0) { fish.vx -= 2 * dot * nx; fish.vy -= 2 * dot * ny; }
            }
        }
    },
    // Gece sahil ışığının ([x, y, yarıçap]) içine düşen sürü merkezi çemberin kenarına, açığa çekilir. Sürü kendi
    // dolaşma alanından çıkmaz; alanı bütünüyle ışıkta kalan sürü en karanlık yanında bekler.
    leaveShoreLight(school, [, homeX, homeY, , , roam], lights, night) {
        let { x, y } = school;
        for (const [lightX, lightY, radius] of lights) {
            const dx = x - lightX, dy = y - lightY, distance = Math.hypot(dx, dy);
            if (distance >= radius || distance < 1) continue;
            const push = (radius - distance) * night / distance;
            x += dx * push;
            y += dy * push;
        }
        const away = Math.hypot(x - homeX, y - homeY), limit = roam ?? 100;
        if (away > limit && (x !== school.x || y !== school.y)) {
            x = homeX + (x - homeX) * limit / away;
            y = homeY + (y - homeY) * limit / away;
        }
        return { ...school, x, y };
    },
    // moon: denize ulaşan ay ışığı (playerRules.moonLight). shoreLights: köylerin denize vuran ışıkları.
    advanceMotion(shoal, id, stock, now, boats, shoals = [], packs = [], moon = 0, shoreLights = []) {
        const lights = shoreLights.filter(([x, y, radius]) => Math.hypot(x - shoal[1], y - shoal[2]) < radius + (shoal[5] ?? 100));
        const schoolAt = time => this.leaveShoreLight(this.schoolPosition(shoal, id, time), shoal, lights, this.nightLevel(time));
        let motion = stock.motion;
        if (!motion) {
            const school = schoolAt(now);
            motion = stock.motion = { time: Math.floor(now / 50) * 50, fish: Array.from({ length: this.fishPerSchool }, (_, i) => {
                const offset = this.fishOffset(id, i, shoal[4]);
                return [school.x + offset.x, school.y + offset.y, school.vx, school.vy];
            }) };
        }
        // Empty rooms pause; never replay minutes of stale boat input on rejoin.
        if (now - motion.time > 2000) motion.time = Math.floor(now / 50) * 50 - 50;
        const parameters = this.motionParameters(shoal[0], shoal[3]);
        const radius = (shoal[5] ?? 100) + shoal[4] + 150;
        const nets = boats.filter(b => b.deploying && b.netSpecies?.includes(shoal[0]) && b.net?.length > 1);
        const nearbyNets = nets.filter(({ netBounds }) => !netBounds ||
            (netBounds[0] <= shoal[1] + radius + 20 && netBounds[2] >= shoal[1] - radius - 20 &&
                netBounds[1] <= shoal[2] + radius + 20 && netBounds[3] >= shoal[2] - radius - 20));
        while (motion.time + 50 <= now) {
            motion.time += 50;
            const school = { ...schoolAt(motion.time), ...parameters, totalPairs: stock.amount };
            const night = this.nightLevel(motion.time), activity = this.speciesActivity(shoal[0], motion.time);
            const threats = [...boats, ...this.packThreats(shoal, school, shoals, packs, motion.time)];
            for (let i = 0; i < motion.fish.length; i++) {
                if (!stock.fish[i]) continue;
                const row = motion.fish[i], offset = this.fishOffset(id, i, shoal[4]);
                const fish = { x: row[0], y: row[1], vx: row[2], vy: row[3], typeKey: shoal[0], offsetX: offset.x, offsetY: offset.y, maxSp: parameters.maxSp };
                let seed = (Math.floor(motion.time / 50) % 2147483647 + id * 997 + i * 7919) % 2147483647;
                const random = () => { seed = (seed * 48271 + 1) % 2147483647; return seed / 2147483647; };
                this.stepFish(fish, school, threats, nets.length > 0, 0.05, random, night, activity, moon);
                for (const net of nearbyNets) {
                    const stopped = this.stopAtNet({ x: row[0], y: row[1] }, fish, net.net);
                    fish.x = stopped.x; fish.y = stopped.y;
                    this.bounceNet(fish, net.net);
                }
                // Generated roam circles leave room for this envelope clear of land.
                const dx = fish.x - shoal[1], dy = fish.y - shoal[2], distance = Math.hypot(dx, dy);
                if (distance > radius) {
                    const nx = dx / distance, ny = dy / distance;
                    fish.x = shoal[1] + nx * radius; fish.y = shoal[2] + ny * radius;
                    const dot = fish.vx * nx + fish.vy * ny;
                    if (dot > 0) { fish.vx -= 2 * dot * nx; fish.vy -= 2 * dot * ny; }
                }
                motion.fish[i] = [fish.x, fish.y, fish.vx, fish.vy];
            }
        }
        return motion;
    },
    distributeStock(amount, count = this.fishPerSchool) {
        const total = Math.max(0, Math.floor(amount));
        const base = Math.floor(total / count);
        const remainder = total % count;
        return Array.from({ length: count }, (_, index) => base + (index < remainder ? 1 : 0));
    },
    // Resif sürüleri her ay başında toparlanır; toparlanan sürü sayısını döndürür.
    recoverReefShoals(shoals, stocks, month, reefs) {
        let restored = 0;
        for (const [id, [, , , initial, , , , reef]] of shoals.entries()) {
            const stock = stocks[id];
            if (!reef || stock.reefMonth === month) continue;
            const known = stock.reefMonth !== undefined;
            stock.reefMonth = month;
            const recovered = known ? reefs.recoveredStock(reef, initial, stock.amount, month) : stock.amount;
            if (recovered === stock.amount) continue;
            stock.amount = recovered;
            stock.fish = this.distributeStock(recovered);
            stock.motion = null;
            restored++;
        }
        return restored;
    },
    // Göçmen sürüleri türlerinin bu ayki akın bölgesine (areaOf) taşır ve oraya tam varırlar. Akını biten sürü kalan
    // balığıyla dağılır. isBusy: teknelerin yakınındaki sürü, tekne uzaklaşana kadar bekler. Taşınan sürü sayısını döndürür.
    migrateShoals(shoals, stocks, spots, areaOf, isBusy = () => false, random = Math.random) {
        let moved = 0;
        for (const [id, shoal] of shoals.entries()) {
            const stock = stocks[id], area = areaOf(shoal[0]), run = area?.key ?? null;
            if ((stock.run ?? null) === run || !this.isMigratory(shoals, id) || isBusy(shoal)) continue;
            stock.run = run;
            this.moveShoal(shoal, shoals, spots, random, area);
            if (area && stock.amount < shoal[3]) {
                stock.amount = shoal[3];
                stock.fish = this.distributeStock(shoal[3]);
            }
            stock.motion = null;
            moved++;
        }
        return moved;
    },
    // Tükenmiş sürüler yeni bir yerde (göçmenler akın bölgesinde), azalmış olanlar bulundukları yerde yenilenir.
    // isOpen(x, y): kapalı bölgenin tutulamayan balığı toplama katılmaz; yoksa açık denizdeki balık hiç yenilenmez.
    restockShoals(shoals, stocks, spots = {}, random = Math.random, areaOf = () => null, isOpen = () => true) {
        const totals = new Map();
        for (const [id, [species, x, y, initial]] of shoals.entries()) {
            if (!isOpen(x, y)) continue;
            if (!totals.has(species)) totals.set(species, { initial: 0, remaining: 0 });
            const total = totals.get(species);
            total.initial += initial;
            total.remaining += stocks[id].amount;
        }
        let restored = 0;
        for (const [id, [species, x, y, initial]] of shoals.entries()) {
            if (!isOpen(x, y)) continue;
            const stock = stocks[id];
            const total = totals.get(species);
            if (total.remaining * 2 >= total.initial || stock.amount >= initial) continue;
            if (stock.amount === 0 && this.isMovableShoal(shoals[id])) {
                this.moveShoal(shoals[id], shoals, spots, random, this.isMigratory(shoals, id) ? areaOf(species) : null);
            }
            stock.amount = initial;
            stock.fish = this.distributeStock(initial);
            stock.motion = null;
            restored++;
        }
        return restored;
    },
    // Açık denizde her türden en az minimum sürü bulunsun diye kapalı bölgedeki sürüleri açık noktalara (openSpots) taşır;
    // o kadar açık nokta yoksa olanı kadarını. Göçmenler en son taşınır. Taşınan sürü sayısını döndürür.
    fillOpenSea(shoals, stocks, openSpots, isOpen, minimum, isBusy = () => false, random = Math.random) {
        let moved = 0;
        for (const [species, spots] of Object.entries(openSpots)) {
            const own = [...shoals.keys()].filter(id => shoals[id][0] === species);
            const isInOpen = id => isOpen(shoals[id][1], shoals[id][2]);
            let missing = Math.min(minimum, spots.length) - own.filter(id => isInOpen(id) && this.isMovableShoal(shoals[id])).length;
            const waiting = own.filter(id => !isInOpen(id) && this.isMovableShoal(shoals[id]) && !isBusy(shoals[id]))
                .sort((a, b) => this.isMigratory(shoals, a) - this.isMigratory(shoals, b));
            for (const id of waiting) {
                if (missing-- <= 0) break;
                this.moveShoal(shoals[id], shoals, openSpots, random);
                stocks[id].motion = null;
                moved++;
            }
        }
        return moved;
    },
    // Odada bir avcı grubu aynı anda tek ağa saldırır; başkasının tuttuğu gruplar atlanır.
    claimPredators(value, taken) {
        const claims = [], seen = new Set(taken);
        for (const claim of Array.isArray(value) ? value.slice(0, 8) : []) {
            if (!Array.isArray(claim) || claim.length !== 2) continue;
            const [id, members] = claim;
            if (!Number.isInteger(id) || id < 0 || id > 63 || seen.has(id)
                || !Array.isArray(members) || members.length < 1 || members.length > 7
                || !members.every(row => Array.isArray(row) && row.length === 3 && row.every(Number.isFinite)
                    && row[0] >= 0 && row[0] <= 60_000 && row[1] >= 0 && row[1] <= 61_815)) continue;
            seen.add(id);
            claims.push([id, members]);
        }
        return claims;
    },
    // Diğer oyunculara gösterilecek yırtıklar (ağ parçasının sırası) ve son ısırıklar ([sıra, x, y, yendi mi]).
    netDamage(tears, bites, netLength) {
        return {
            tears: Array.isArray(tears)
                ? [...new Set(tears.slice(0, 100).filter(index => Number.isInteger(index) && index > 0 && index < netLength))] : [],
            bites: Array.isArray(bites)
                ? bites.slice(0, 6).filter(row => Array.isArray(row) && row.length === 4 && Number.isSafeInteger(row[0]) && row[0] >= 0
                    && Number.isFinite(row[1]) && row[1] >= 0 && row[1] <= 60_000
                    && Number.isFinite(row[2]) && row[2] >= 0 && row[2] <= 61_815 && (row[3] === 0 || row[3] === 1)) : []
        };
    },
    // Ağın içindeki balıklardan istenen payları stoktan düşer, alınan miktarı döndürür.
    takeShares(stock, indices, amount, shares = null) {
        const requested = Array.isArray(shares)
            ? new Map(shares.filter(share => Array.isArray(share) && Number.isSafeInteger(share[1]) && share[1] > 0))
            : null;
        let remaining = amount;
        for (const index of indices) {
            const taken = Math.min(remaining, stock.fish[index], requested ? (requested.get(index) ?? 0) : remaining);
            stock.fish[index] -= taken;
            remaining -= taken;
            if (remaining === 0) break;
        }
        stock.amount -= amount - remaining;
        return amount - remaining;
    },
    stopAtNet(start, target, points) {
        let first = 1;
        const dx = target.x - start.x, dy = target.y - start.y;
        for (let i = 0; i + 1 < points.length; i++) {
            const a = points[i], b = points[i + 1];
            const sx = b[0] - a[0], sy = b[1] - a[1];
            const cross = dx * sy - dy * sx;
            if (Math.abs(cross) < 1e-9) continue;
            const ax = a[0] - start.x, ay = a[1] - start.y;
            const t = (ax * sy - ay * sx) / cross;
            const u = (ax * dy - ay * dx) / cross;
            if (t >= 0 && t <= first && u >= 0 && u <= 1) first = t;
        }
        if (first === 1) return target;
        const distance = Math.hypot(dx, dy);
        const t = Math.max(0, first - 2 / Math.max(distance, 2));
        return { x: start.x + dx * t, y: start.y + dy * t };
    },
    fishOffset(schoolId, index, spreadRadius) {
        const angle = index * 2.399963 + schoolId;
        const radius = spreadRadius * Math.sqrt((index + 0.5) / roomRules.fishPerSchool);
        return { angle, x: Math.cos(angle) * radius, y: Math.sin(angle) * radius };
    },
    schoolPosition(shoal, schoolId, timeMs) {
        const { speed } = this.motionParameters(shoal[0], shoal[3]);
        const radius = shoal[5] ?? 100;
        const rate = speed / Math.max(radius, 40);
        const t = timeMs / 1000 * rate;
        const a = t + schoolId * 1.73;
        const b = t * 0.73 + schoolId * 1.21;
        const c = t * 2.1 + schoolId * 2.15;
        const d = t * 1.31 + schoolId * 0.87;
        return {
            x: shoal[1] + radius * (0.55 * Math.sin(a) + 0.15 * Math.sin(c)),
            y: shoal[2] + radius * (0.55 * Math.cos(b) + 0.15 * Math.sin(d)),
            vx: radius * rate * (0.55 * Math.cos(a) + 0.315 * Math.cos(c)),
            vy: radius * rate * (-0.4015 * Math.sin(b) + 0.1965 * Math.cos(d))
        };
    }
};

if (typeof module === 'object') module.exports = roomRules;
