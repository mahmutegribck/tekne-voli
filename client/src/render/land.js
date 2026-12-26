// Karadaki yollar, tarlalar, ağaçlar, evler ve deniz fenerleri ile gece ışıkları.
// Her çeşit bir kez küçük bir görsele çizilir; karede yalnızca görünenler bu görsellerden basılır.
import { camera } from '../core/entities.js';
import { vectorLandEntries, vectorLandPath } from '../game/coastline.js';
import { LAND } from '../game/land.js';
import { ctx } from '../ui/dom.js';
import { addShadow, daylight, warmSurface } from './daylight.js';

const TAU = Math.PI * 2;
const CELL = 2000;
// Nesnenin merkezi görünümden en çok bu kadar taşar.
const MARGIN = 260;
const TREE_SIZE = 290;
const HOUSE_SIZE = 150;
const LIGHTHOUSE_SIZE = 260;
const BEAM_RANGE = 1900;
const BEAM_TURN_SECONDS = 9;
// Bu yakınlığın altında evler ve lambalar tek tek seçilmez; yalnızca köyün ışığı görünür.
const DETAIL_ZOOM = 0.11;

function randomFrom(seed) {
    let state = seed >>> 0;
    return () => {
        state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
        return state / 4294967296;
    };
}

// Merkezi (0, 0) olan, kenarı units birimlik kare görsel.
function createSprite(units, pixels, paintSprite) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = pixels;
    const paint = canvas.getContext('2d');
    paint.scale(pixels / units, pixels / units);
    paint.translate(units / 2, units / 2);
    paintSprite(paint);
    return { canvas, units, pixels };
}

// Bütün görseller tek tuvalde yan yana durur; ekran kartı ağaç, ev ve tarlaları görsel değiştirmeden art arda basar.
// shrink: uzak görünüm için küçültme oranı. places görselin tuvaldeki [x, kenar] yeridir.
const ATLAS_GAP = 2;
function createAtlas(sprites, shrink) {
    const places = new Map();
    let width = 0;
    for (const sprite of sprites) {
        const size = Math.round(sprite.pixels / shrink);
        places.set(sprite, [width, size]);
        width += size + ATLAS_GAP;
    }
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = Math.max(...[...places.values()].map(([, size]) => size));
    const paint = canvas.getContext('2d');
    paint.imageSmoothingQuality = 'high';
    for (const [{ canvas: image }, [x, size]] of places) paint.drawImage(image, x, 0, size, size);
    return { canvas, places };
}

function paintCrown(paint, x, y, radius, [dark, middle, light], random) {
    const blob = (dx, dy, size, color, alpha) => {
        paint.globalAlpha = alpha;
        paint.fillStyle = color;
        paint.beginPath();
        paint.arc(x + dx * radius, y + dy * radius, size * radius, 0, TAU);
        paint.fill();
    };
    blob(0.42, 0.5, 1.02, '#0d1509', 0.34);
    for (let i = 0; i < 11; i++) {
        const angle = i / 11 * TAU + random() * 0.4;
        blob(Math.cos(angle) * 0.68, Math.sin(angle) * 0.68, 0.3 + random() * 0.14, dark, 1);
    }
    blob(0, 0, 0.8, dark, 1);
    // Işık sol üstten gelir; yapraklar o yana doğru açılır.
    for (let i = 0; i < 26; i++) {
        const angle = random() * TAU, distance = Math.sqrt(random()) * 0.72;
        const dx = Math.cos(angle) * distance, dy = Math.sin(angle) * distance, lit = -(dx + dy) * 0.6 + random() * 0.5;
        blob(dx - 0.06, dy - 0.06, 0.13 + random() * 0.14, lit > 0.28 ? light : middle, 0.75);
    }
    paint.globalAlpha = 1;
}

const PINE = ['#26361d', '#3d5327', '#5c7434'];
const OAK = ['#33441f', '#51682b', '#77893d'];
const OLIVE = ['#46523a', '#69765a', '#929c78'];
// Her ağaç kümesindeki taçların yeri ve yarıçapı; uzun gölgeler bunlardan çizilir.
const crowns = [];
const trees = Array.from({ length: 8 }, (_, variant) => createSprite(TREE_SIZE, 320, paint => {
    const random = randomFrom(911 + variant * 57);
    const count = variant < 5 ? 6 + variant : variant - 4;
    const placed = [];
    for (let attempt = 0; attempt < 200 && placed.length < count; attempt++) {
        const angle = random() * TAU, distance = Math.sqrt(random()) * (count > 3 ? 96 : 55);
        const radius = 17 + random() * 14, x = Math.cos(angle) * distance, y = Math.sin(angle) * distance;
        if (placed.every(tree => Math.hypot(tree[0] - x, tree[1] - y) > (tree[2] + radius) * 0.78)) placed.push([x, y, radius]);
    }
    crowns[variant] = placed;
    for (const [x, y, radius] of placed.sort((a, b) => a[1] - b[1])) {
        const palette = variant >= 5 ? (random() < 0.6 ? OLIVE : OAK) : random() < 0.6 ? PINE : OAK;
        paintCrown(paint, x, y, radius, palette, random);
    }
}));

// 0 cami; ötekiler kiremit çatılı evler.
const ROOFS = [null, ['#a4512f', '#c0683d', '#7f3d25'], ['#b0623a', '#cb7d4c', '#8a4a2c'], ['#94492f', '#ad5b3a', '#713522'], ['#9b8a72', '#b7a68b', '#756853']];
const houses = ROOFS.map((roof, variant) => createSprite(HOUSE_SIZE, 192, paint => {
    if (!roof) {
        paint.fillStyle = '#c9bfa8';
        paint.fillRect(-58, -48, 116, 96);
        paint.fillStyle = '#ddd5c2';
        paint.fillRect(-53, -43, 106, 86);
        for (const [x, y, radius] of [[-38, -30, 11], [38, -30, 11], [-38, 30, 11], [38, 30, 11], [0, 0, 34]]) {
            const dome = paint.createRadialGradient(x - radius * 0.35, y - radius * 0.4, 1, x, y, radius);
            dome.addColorStop(0, '#dfe8e8');
            dome.addColorStop(0.6, '#93a7aa');
            dome.addColorStop(1, '#5d7276');
            paint.fillStyle = dome;
            paint.beginPath();
            paint.arc(x, y, radius, 0, TAU);
            paint.fill();
        }
        paint.fillStyle = '#f3ecdb';
        paint.beginPath();
        paint.arc(62, 40, 8, 0, TAU);
        paint.fill();
        paint.fillStyle = '#5d7276';
        paint.beginPath();
        paint.arc(62, 40, 4, 0, TAU);
        paint.fill();
        return;
    }
    const halfWidth = 27 + variant * 3, halfDepth = 21 + variant % 3 * 3, ridge = halfWidth - halfDepth * 0.8;
    const face = (color, points) => {
        paint.fillStyle = color;
        paint.beginPath();
        for (const [x, y] of points) paint.lineTo(x, y);
        paint.fill();
    };
    paint.fillStyle = '#e8dcc4';
    paint.fillRect(-halfWidth - 2, -halfDepth - 2, halfWidth * 2 + 4, halfDepth * 2 + 4);
    face(roof[1], [[-halfWidth, -halfDepth], [halfWidth, -halfDepth], [ridge, 0], [-ridge, 0]]);
    face(roof[2], [[-halfWidth, halfDepth], [halfWidth, halfDepth], [ridge, 0], [-ridge, 0]]);
    for (const side of [-1, 1]) face(roof[0], [[side * halfWidth, -halfDepth], [side * halfWidth, halfDepth], [side * ridge, 0]]);
    paint.strokeStyle = 'rgba(60, 26, 14, .28)';
    paint.lineWidth = 1;
    paint.beginPath();
    for (let y = -halfDepth + 4; y < halfDepth; y += 4.5) {
        const reach = halfWidth - (halfDepth - Math.abs(y)) * 0.8;
        paint.moveTo(-reach, y);
        paint.lineTo(reach, y);
    }
    paint.stroke();
    paint.fillStyle = '#6d5647';
    paint.fillRect(ridge - 12, -10, 7, 7);
}));

const CROPS = [['#c9a951', '#b08f3d'], ['#6f8a3a', '#55722d'], ['#8f6a45', '#775436'], ['#93a04c', '#7a6a3f']];
const fieldImages = CROPS.map(([base, row], variant) => createSprite(256, 256, paint => {
    const random = randomFrom(301 + variant * 41);
    paint.fillStyle = base;
    paint.fillRect(-128, -128, 256, 256);
    paint.strokeStyle = row;
    for (let y = -124; y < 128; y += 9) {
        paint.globalAlpha = 0.6 + random() * 0.4;
        paint.lineWidth = 3 + random() * 1.5;
        paint.beginPath();
        paint.moveTo(-128, y);
        paint.lineTo(128, y);
        paint.stroke();
    }
    for (let i = 0; i < 26; i++) {
        paint.globalAlpha = 0.07;
        paint.fillStyle = i % 2 ? '#2c2412' : '#fff3c4';
        paint.beginPath();
        paint.arc(random() * 256 - 128, random() * 256 - 128, 14 + random() * 34, 0, TAU);
        paint.fill();
    }
    paint.globalAlpha = 0.5;
    paint.strokeStyle = '#4c4a26';
    paint.lineWidth = 6;
    paint.strokeRect(-126, -126, 252, 252);
}));

// Yüksek kule kuş bakışında biraz yandan görünür; gölgesini drawLand çizer.
const lighthouse = createSprite(LIGHTHOUSE_SIZE, 512, paint => {
    const circle = (x, y, radius, color) => {
        paint.fillStyle = color;
        paint.beginPath();
        paint.arc(x, y, radius, 0, TAU);
        paint.fill();
    };
    circle(0, 22, 50, '#8d8471');
    circle(-2, 19, 46, '#bdb298');
    paint.fillStyle = '#e8dcc4';
    paint.fillRect(-84, 6, 48, 38);
    paint.fillStyle = '#a4512f';
    paint.fillRect(-81, 9, 42, 16);
    paint.fillStyle = '#7f3d25';
    paint.fillRect(-81, 25, 42, 16);
    // Kule: aşağıdan yukarı daralan kırmızı beyaz kuşaklar.
    for (let i = 0; i <= 30; i++) {
        const t = i / 30, radius = 30 - 11 * t;
        const shade = paint.createLinearGradient(-radius, 0, radius, 0);
        const red = Math.floor(t * 5) % 2 === 1;
        shade.addColorStop(0, red ? '#d8503f' : '#fffdf5');
        shade.addColorStop(1, red ? '#8d2a22' : '#b9b5a8');
        circle(0, 20 - 62 * t, radius, shade);
    }
    circle(0, -42, 23, '#2c3a41');
    circle(0, -44, 19, '#46575f');
    circle(0, -47, 13, '#ffe9a6');
    circle(0, -50, 9, '#a33328');
});
const LANTERN_Y = -47;
const sprites = [...trees, ...houses, ...fieldImages, lighthouse];
const nearAtlas = createAtlas(sprites, 1), farAtlas = createAtlas(sprites, 6);
// Ekranda bundan küçük kalan ağaç kümeleri küçük atlastan basılır.
const FAR_ATLAS_SCALE = 0.22;

// Atlasın karlı eşi: kar ışık alan yüzeylere tutunur, gölgeler koyu kalır. İlk karda bir kez üretilir.
const snowyAtlases = new Map();
function snowyAtlas(source) {
    if (snowyAtlases.has(source)) return snowyAtlases.get(source);
    const canvas = document.createElement('canvas');
    canvas.width = source.width;
    canvas.height = source.height;
    const paint = canvas.getContext('2d', { willReadFrequently: true });
    paint.drawImage(source, 0, 0);
    const image = paint.getImageData(0, 0, canvas.width, canvas.height), { data } = image;
    for (let p = 0; p < data.length; p += 4) {
        if (!data[p + 3]) continue;
        const light = (data[p] + data[p + 1] + data[p + 2]) / 3;
        const snow = Math.max(0, Math.min(0.82, (light - 40) / 75));
        data[p] += (236 - data[p]) * snow;
        data[p + 1] += (243 - data[p + 1]) * snow;
        data[p + 2] += (250 - data[p + 2]) * snow;
    }
    paint.putImageData(image, 0, 0);
    snowyAtlases.set(source, canvas);
    return canvas;
}

// Parçayı içine alan kareler: yalnızca görünen kareler taranır.
function createGrid(items) {
    const cells = new Map();
    for (const item of items) {
        const key = Math.floor(item[1] / CELL) * 1000 + Math.floor(item[0] / CELL);
        if (!cells.has(key)) cells.set(key, []);
        cells.get(key).push(item);
    }
    return ([left, top, right, bottom], visit) => {
        for (let row = Math.floor((top - MARGIN) / CELL); row <= Math.floor((bottom + MARGIN) / CELL); row++) {
            for (let column = Math.floor((left - MARGIN) / CELL); column <= Math.floor((right + MARGIN) / CELL); column++) {
                for (const item of cells.get(row * 1000 + column) ?? []) {
                    if (item[0] > left - MARGIN && item[0] < right + MARGIN && item[1] > top - MARGIN && item[1] < bottom + MARGIN) visit(item);
                }
            }
        }
    };
}
const eachTree = createGrid(LAND.trees);
const eachField = createGrid(LAND.fields);
const eachHouse = createGrid([...LAND.towns.flatMap(town => town.houses), ...LAND.farms]);
const eachLamp = createGrid(LAND.towns.flatMap(({ lamps }) => lamps));

function tracePolyline(points) {
    const path = new Path2D();
    path.moveTo(...points[0]);
    for (let i = 1; i < points.length - 1; i++) {
        path.quadraticCurveTo(...points[i], (points[i][0] + points[i + 1][0]) / 2, (points[i][1] + points[i + 1][1]) / 2);
    }
    path.lineTo(...points.at(-1));
    return path;
}
// kind: 0 ana yol, 1 fener patikası, 2 köy sokağı.
const roads = [...LAND.roads, ...LAND.towns.flatMap(({ streets }) => streets.map(points => [2, ...points]))].map(([kind, ...points]) => {
    const xs = points.map(([x]) => x), ys = points.map(([, y]) => y);
    return { kind, path: tracePolyline(points), box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] };
});
const ROAD_WIDTHS = [36, 20, 26];

function drawRoads(target, [left, top, right, bottom]) {
    const visible = roads.filter(({ box: [x1, y1, x2, y2] }) => x2 > left - 40 && x1 < right + 40 && y2 > top - 40 && y1 < bottom + 40);
    const px = 1 / camera.zoom;
    target.lineCap = target.lineJoin = 'round';
    // Önce bütün kenarlar, sonra bütün yüzeyler: kavşaklarda çizgi kalmaz.
    for (const layer of [0, 1]) {
        for (const { kind, path } of visible) {
            const width = Math.max(ROAD_WIDTHS[kind], (kind === 0 ? 2.2 : 1.3) * px);
            target.strokeStyle = layer ? (kind === 1 ? '#c9ad7d' : '#cfc3a6') : 'rgba(70, 54, 34, .55)';
            target.lineWidth = layer ? width : width * 1.35;
            target.stroke(path);
        }
    }
}

// Ağaç görsellerinde öğlen gölgesi vardır; güneş alçalınca uzayan kısım ayrı görsellerden basılır.
// Görseller gölge belirgin değiştikçe yeniden çizilir.
const TREE_SHADOW_SIZE = 480;
const TREE_SHADOW_CELL = 192;
const treeShadows = document.createElement('canvas');
let treeShadowStep = null;
function updateTreeShadows() {
    const step = Math.round(daylight.stretch * 20);
    if (step === treeShadowStep) return;
    treeShadowStep = step;
    treeShadows.width = TREE_SHADOW_CELL * trees.length;
    treeShadows.height = TREE_SHADOW_CELL;
    const paint = treeShadows.getContext('2d');
    paint.scale(TREE_SHADOW_CELL / TREE_SHADOW_SIZE, TREE_SHADOW_CELL / TREE_SHADOW_SIZE);
    paint.strokeStyle = '#0d1509';
    paint.lineCap = 'round';
    crowns.forEach((placed, kind) => {
        for (const [x, y, radius] of placed) {
            const baseX = (kind + 0.5) * TREE_SHADOW_SIZE + x, baseY = TREE_SHADOW_SIZE / 2 + y;
            paint.lineWidth = radius * 1.8;
            paint.beginPath();
            paint.moveTo(baseX, baseY);
            paint.lineTo(baseX + daylight.x * radius * 0.9, baseY + daylight.y * radius * 0.9);
            paint.stroke();
        }
    });
}

// Verilen ölçekte kullanılacak atlastan görsel basan işlev.
function createStamp(ctx, scale, snow) {
    const { canvas, places } = scale < FAR_ATLAS_SCALE ? farAtlas : nearAtlas;
    const snowy = snow > 0 ? snowyAtlas(canvas) : null;
    const stamp = (sprite, x, y, width, height) => {
        const [offset, size] = places.get(sprite);
        ctx.drawImage(canvas, offset, 0, size, size, x, y, width, height);
        if (!snowy) return;
        const alpha = ctx.globalAlpha;
        ctx.globalAlpha = alpha * snow;
        ctx.drawImage(snowy, offset, 0, size, size, x, y, width, height);
        ctx.globalAlpha = alpha;
    };
    return stamp;
}

// Tarlalar, yollar, ağaçlar ve evler. ctx ekranın ya da uzak görünüm katmanının bağlamıdır.
function drawDecor(ctx, view, snow) {
    const base = ctx.getTransform(), scale = base.a, stamp = createStamp(ctx, scale, snow);
    // save/restore yerine dönüşüm doğrudan yazılır; yüzlerce ağaçta fark eder.
    const place = (x, y, angle = 0) => {
        const cos = Math.cos(angle) * scale, sin = Math.sin(angle) * scale;
        ctx.setTransform(cos, sin, -sin, cos, base.e + x * scale, base.f + y * scale);
    };
    ctx.save();
    ctx.globalAlpha = 0.86;
    eachField(view, ([x, y, angle, width, height, kind]) => {
        place(x, y, angle);
        stamp(fieldImages[kind], -width / 2, -height / 2, width, height);
    });
    ctx.globalAlpha = 1;
    ctx.setTransform(base);
    drawRoads(ctx, view);
    const shadows = camera.zoom >= DETAIL_ZOOM;
    if (shadows && daylight.stretch > 1.05) {
        updateTreeShadows();
        ctx.globalAlpha = 0.34 * Math.min(1, (daylight.stretch - 1) * 2);
        eachTree(view, ([x, y, kind]) => {
            ctx.drawImage(treeShadows, kind * TREE_SHADOW_CELL, 0, TREE_SHADOW_CELL, TREE_SHADOW_CELL,
                x - TREE_SHADOW_SIZE / 2, y - TREE_SHADOW_SIZE / 2, TREE_SHADOW_SIZE, TREE_SHADOW_SIZE);
        });
        ctx.globalAlpha = 1;
    }
    eachTree(view, ([x, y, kind]) => {
        stamp(trees[kind], x - TREE_SIZE / 2, y - TREE_SIZE / 2, TREE_SIZE, TREE_SIZE);
    });
    if (shadows) {
        const path = new Path2D();
        eachHouse(view, ([x, y, angle, kind]) => {
            const halfWidth = kind ? 28 + kind * 3 : 58, halfHeight = kind ? 24 : 48, reach = kind ? 14 : 20;
            const cos = Math.cos(angle), sin = Math.sin(angle);
            const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sideX, sideY]) => [
                x + cos * sideX * halfWidth - sin * sideY * halfHeight, y + sin * sideX * halfWidth + cos * sideY * halfHeight]);
            addShadow(path, corners, daylight.x * reach, daylight.y * reach);
        });
        ctx.fillStyle = 'rgba(14, 16, 10, .34)';
        ctx.fill(path);
    }
    eachHouse(view, ([x, y, angle, kind]) => {
        place(x, y, angle);
        stamp(houses[kind], -HOUSE_SIZE / 2, -HOUSE_SIZE / 2, HOUSE_SIZE, HOUSE_SIZE);
    });
    ctx.restore();
}

// Uzak görünümde ekrana binlerce ağaç girer. Hepsi ekrandan biraz geniş bir katmana bir kez çizilir; kamera
// katmanın dışına taşana, ölçek ya da kar değişene kadar her karede yalnızca katman basılır.
const LAYER_MARGIN = 0.12;
const layer = { canvas: document.createElement('canvas'), scale: 0, snow: -1, box: [0, 0, 0, 0] };
let previousScale = 0;
function drawDecorLayer(view, snow) {
    const [left, top, right, bottom] = view, scale = ctx.getTransform().a;
    const snowStep = Math.round((snow || 0) * 20) / 20, ratio = scale / layer.scale;
    // Yakınlaşma sürerken eski katman esnetilir; ölçek durunca keskin hâli çizilir.
    const zooming = scale !== previousScale && ratio > 0.8 && ratio < 1.25;
    previousScale = scale;
    const [x1, y1, x2, y2] = layer.box;
    if (left < x1 || top < y1 || right > x2 || bottom > y2 || snowStep !== layer.snow || (scale !== layer.scale && !zooming)) {
        const marginX = (right - left) * LAYER_MARGIN, marginY = (bottom - top) * LAYER_MARGIN;
        const width = Math.ceil((right - left + marginX * 2) * scale), height = Math.ceil((bottom - top + marginY * 2) * scale);
        const x = left - marginX, y = top - marginY;
        if (layer.canvas.width !== width || layer.canvas.height !== height) Object.assign(layer.canvas, { width, height });
        const paint = layer.canvas.getContext('2d');
        paint.setTransform(1, 0, 0, 1, 0, 0);
        paint.clearRect(0, 0, width, height);
        paint.setTransform(scale, 0, 0, scale, -x * scale, -y * scale);
        Object.assign(layer, { scale, snow: snowStep, box: [x, y, x + width / scale, y + height / scale] });
        drawDecor(paint, layer.box, snowStep);
    }
    const [x, y, endX, endY] = layer.box;
    ctx.drawImage(layer.canvas, x, y, endX - x, endY - y);
}

// Kum ve dalga kara sınırının dışına taşar; ısınan renk sınırda kesilmesin diye denize doğru kademeyle söner.
function warmShore([left, top, right, bottom]) {
    if (daylight.sunset <= 0.01) return;
    ctx.save();
    // Karalar tek tek çıkarılır; burunlardaki kayalar bindiği için tek yolda kesişimleri iki kez boyanırdı.
    for (const { minX, minY, maxX, maxY, outsidePath } of vectorLandEntries) {
        if (minX <= right && maxX >= left && minY <= bottom && maxY >= top) ctx.clip(outsidePath, 'evenodd');
    }
    ctx.lineJoin = 'round';
    warmSurface(ctx, () => {
        ctx.strokeStyle = ctx.fillStyle;
        ctx.globalAlpha *= 0.2;
        for (const width of [10, 22, 36, 52, 70, 90]) {
            ctx.lineWidth = width;
            ctx.stroke(vectorLandPath);
        }
    });
    ctx.restore();
}

// Dünya koordinatlarında, zemin dokularının üstüne çizilir. snow: karadaki kar örtüsü, 0 ile 1 arasında.
export function drawLand(left, top, right, bottom, snow) {
    const view = [left, top, right, bottom];
    if (camera.zoom < DETAIL_ZOOM) drawDecorLayer(view, snow);
    else drawDecor(ctx, view, snow);
    const stamp = createStamp(ctx, ctx.getTransform().a, snow);
    ctx.save();
    // Fenerler haritanın tamamına bakarken de seçilecek kadar büyük kalır.
    const size = Math.max(LIGHTHOUSE_SIZE, 26 / camera.zoom), unit = size / LIGHTHOUSE_SIZE;
    ctx.strokeStyle = 'rgba(12, 18, 14, .32)';
    ctx.lineCap = 'round';
    ctx.lineWidth = 32 * unit;
    for (const [x, y] of LAND.lighthouses) {
        if (x < left - size || x > right + size || y < top - size || y > bottom + size) continue;
        ctx.beginPath();
        ctx.moveTo(x + 10 * unit, y + 30 * unit);
        ctx.lineTo(x + (10 + daylight.x * 90) * unit, y + (30 + daylight.y * 90) * unit);
        ctx.stroke();
        stamp(lighthouse, x - size / 2, y - size / 2, size, size);
    }
    ctx.restore();
    warmSurface(ctx, () => ctx.fill(vectorLandPath));
    if (camera.zoom >= DETAIL_ZOOM) warmShore(view);
}

function createGlow(color, stops) {
    return createSprite(2, 128, paint => {
        const gradient = paint.createRadialGradient(0, 0, 0, 0, 0, 1);
        for (const [offset, alpha] of stops) gradient.addColorStop(offset, `rgba(${color}, ${alpha})`);
        paint.fillStyle = gradient;
        paint.fillRect(-1, -1, 2, 2);
    }).canvas;
}
// Yol boyunca sönen dar bir huzme; sağa bakar.
function createBeam(color, alpha) {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 128;
    const paint = canvas.getContext('2d');
    const gradient = paint.createRadialGradient(0, 64, 0, 0, 64, 512);
    gradient.addColorStop(0, `rgba(${color}, ${alpha})`);
    gradient.addColorStop(0.5, `rgba(${color}, ${alpha * 0.55})`);
    gradient.addColorStop(1, `rgba(${color}, 0)`);
    paint.fillStyle = gradient;
    for (let layer = 1; layer <= 8; layer++) {
        const half = 60 * layer / 8;
        paint.beginPath();
        paint.moveTo(0, 62);
        paint.lineTo(512, 64 - half);
        paint.lineTo(512, 64 + half);
        paint.lineTo(0, 66);
        paint.fill();
    }
    return canvas;
}
const SOFT = [[0, 1], [0.35, 0.55], [0.7, 0.16], [1, 0]];
const glows = {
    mask: createGlow('0, 0, 0', SOFT), glow: createGlow('255, 190, 104', SOFT), white: createGlow('255, 240, 200', SOFT)
};
const beams = { mask: createBeam('0, 0, 0', 0.13), glow: createBeam('255, 238, 188', 0.055) };

// layer: 'mask' karanlığı açar, 'glow' rengi ekler. Işığın gücünü çağıran belirler; night 0-1.
export function drawLandLights(target, layer, left, top, right, bottom, time, night) {
    const view = [left, top, right, bottom], masked = layer === 'mask', detailed = camera.zoom >= DETAIL_ZOOM;
    const spot = (image, x, y, radius, alpha) => {
        target.globalAlpha = alpha * night;
        target.drawImage(image, x - radius, y - radius, radius * 2, radius * 2);
    };
    target.save();
    for (const { light: [x, y, radius] } of LAND.towns) {
        if (x + radius < left || x - radius > right || y + radius < top || y - radius > bottom) continue;
        spot(glows[layer], x, y, radius, masked ? 0.62 : 0.2);
    }
    if (detailed) {
        // Her evde ışık yanmaz.
        eachHouse(view, ([x, y, , kind]) => {
            if ((x + y) % 4) spot(glows[layer], x, y, kind ? 62 : 120, masked ? 0.6 : 0.34);
        });
        eachLamp(view, ([x, y, angle], index = x + y) => {
            spot(glows[layer], x, y, 85, masked ? 0.6 : 0.42);
            if (masked) return;
            // Lambanın suda titreyen izi; angle kıyı boyuncadır, iz denize uzanır.
            const flicker = 0.75 + 0.25 * Math.sin(time * 2.3 + index);
            const seaX = Math.sin(angle), seaY = -Math.cos(angle), towards = Math.atan2(-seaY, -seaX);
            target.save();
            target.translate(x - seaX * 300, y - seaY * 300);
            target.rotate(towards);
            target.globalAlpha = 0.3 * flicker * night;
            target.drawImage(glows.glow, -210, -13, 420, 26);
            target.restore();
        });
    }
    const minimum = 7 / camera.zoom;
    for (const [index, [x, baseY]] of LAND.lighthouses.entries()) {
        const y = baseY + LANTERN_Y;
        if (x + BEAM_RANGE < left || x - BEAM_RANGE > right || y + BEAM_RANGE < top || y - BEAM_RANGE > bottom) continue;
        spot(masked ? glows.mask : glows.white, x, y, Math.max(150, minimum), masked ? 0.8 : 0.6);
        target.globalAlpha = night;
        target.save();
        target.translate(x, y);
        target.rotate(time / BEAM_TURN_SECONDS * TAU + index * 1.7);
        for (let side = 0; side < 2; side++) {
            target.drawImage(beams[layer], 0, -BEAM_RANGE / 8, BEAM_RANGE, BEAM_RANGE / 4);
            target.rotate(Math.PI);
        }
        target.restore();
    }
    target.restore();
}
