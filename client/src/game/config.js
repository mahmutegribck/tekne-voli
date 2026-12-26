import { playerState } from '../core/state.js';
import { playerRules } from './rules.js';
import { HARBOR_ANGLE, HARBOR_PIER_HALF_WIDTH, HARBOR_PIER_X, HARBOR_PORT } from './world.js';

// Fiyat, sınır ve seviye değerleri sunucuyla ortak shared/game-config.json içindedir; burada görünümleri eklenir.
const { config } = playerRules;
export const MORNING_MARKET = config.morningMarket;
export const ICE_PRICE = config.ice.price;
export const ICE_DELIVERY_FEE = config.ice.deliveryFee;
export const RESCUE_FUEL_LITERS = config.rescue.fuel;
// Yakalanan toplamların kayıttaki adları.
export const SPECIES_TOTALS = Object.fromEntries(Object.entries(config.species).map(([key, { total }]) => [key, total]));
export const START_BOAT_POS = {
    x: HARBOR_PORT.x,
    y: HARBOR_PORT.y,
    angle: HARBOR_ANGLE - Math.PI / 2
};

export const isLocalGame = location.protocol === 'file:' || ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
export const STARTING_BALANCE = config.startingBalance;
export const NET_TYPES = {
    sardalya: { name: 'Sardalya Ağı', color: '#e2e8f0', ...config.nets.sardalya },
    palamut: { name: 'Sade Palamut Ağı', color: '#7dd3fc', ...config.nets.palamut },
    lufer: { name: 'Sade Lüfer Ağı', color: '#fde047', ...config.nets.lufer },
    fanyali: { name: 'Fanyalı Ağ', color: '#fda4af', ...config.nets.fanyali },
    sikma: { name: 'Sıkma Ağı', color: '#c4b5fd', ...config.nets.sikma }
};
export const KULAC_PER_BOY = config.kulacPerBoy;
export const MAX_NET_GAP_KULAC = fishingService.maxGapKulac;
// Aynı kulaç uzunluğu haritada daha geniş yer kaplar; halka alanı yaklaşık iki katına çıkar.
export const PIXELS_PER_KULAC = fishingService.pixelsPerKulac;
export const NET_QUALITY_BONUS = config.netQualityBonus;
export const NET_UPGRADE_LABELS = { boy: 'Uzunluk', depth: 'Derinlik', quality: 'Kalite' };
// Açık denizin dibi 30 kulaç, kuzeydeki çukur 45 kulaçtır. Sürüler çukurda doğmaz.
export const OPEN_SEA_DEPTH = 30;
export const MAX_SEA_DEPTH = 45;

export const STARTER_BOAT_MAX_SPEED = config.starterBoatSpeed;
const ENGINE_BRANDS = { fiat: 'Fiat', sole: 'Solé Diesel', yanmar: 'Yanmar', perkins: 'Perkins', 'volvo-penta': 'Volvo Penta', cummins: 'Cummins' };
export const ENGINE_CATALOG = config.engines.map(engine => ({ ...engine, brand: ENGINE_BRANDS[engine.id] }));
export const ENGINE_BOAT_CLASSES = config.engineClasses;

export const boatModels = {
    8:  { name: 'Kıyı Sandalı', trait: 'Dengeli', summary: 'Açık ahşap güverte, kıyıda kolay kullanım.', turn: 1, ...config.boats[8] },
    9:  { name: 'Voli Teknesi', trait: 'Çevik', summary: 'Alçak kabin, seri dönüş ve kıçta ağ çalışma alanı.', turn: 1.12, ...config.boats[9] },
    10: { name: 'Kamaralı Balıkçı', trait: 'Ekonomik', summary: 'Kapalı kamara. Aynı makineyle %14 daha az mazot yakar.', turn: 0.97, ...config.boats[10] },
    11: { name: 'Vinçli Balıkçı', trait: 'Yükçü', summary: 'Sarı hidrolik vinç ve boyuna göre geniş ambar.', turn: 0.88, ...config.boats[11] },
    12: { name: 'Ağ Makara Teknesi', trait: 'Ağ ustası', summary: 'Çift ağ makarası; en derin ağları taşıyan ilk tekne.', turn: 0.95, ...config.boats[12] },
    13: { name: 'Gırgır', trait: 'Yükçü', summary: 'Büyük ağ donanımı ve geniş ambar, ağır dönüş.', turn: 0.84, ...config.boats[13] },
    14: { name: 'Balıkçı Katamaranı', trait: 'Çevik', summary: 'Çift gövde: hızlı ve sınıfının en kıvrak teknesi.', turn: 1.2, ...config.boats[14] },
    15: { name: 'Canlı Yem Teknesi', trait: 'Ekonomik', summary: 'Canlı yem tankları. Aynı makineyle %18 daha az mazot yakar.', turn: 1.04, ...config.boats[15] },
    16: { name: 'Kıç Trol Teknesi', trait: 'Yükçü', summary: 'Kıçta A biçimli vinç, büyük ambar ve ağır gövde.', turn: 0.8, ...config.boats[16] },
    17: { name: 'Paraketa Teknesi', trait: 'Hızlı', summary: 'Uzun, ince gövde. Filonun en hızlı teknesi.', turn: 0.98, ...config.boats[17] },
    18: { name: 'Soğutmalı Balık Gemisi', trait: 'Yükçü', summary: 'Geniş ambar kapakları ve filodaki en büyük ambar.', turn: 0.77, ...config.boats[18] }
};
// Görünüşü değiştirir, oyun değerlerini etkilemez.
export const BOAT_PAINTS = {
    kirmizi: { name: 'Kırmızı', color: '#b8352f' },
    turuncu: { name: 'Turuncu', color: '#d9702a' },
    sari: { name: 'Sarı', color: '#dcb238' },
    yesil: { name: 'Yeşil', color: '#2f8055' },
    turkuaz: { name: 'Turkuaz', color: '#2b9ea6' },
    mavi: { name: 'Mavi', color: '#2f62ad' },
    mor: { name: 'Mor', color: '#7650a8' },
    siyah: { name: 'Siyah', color: '#30363d' }
};
export const BOAT_PAINT_PRICE = config.paintPrice, BOAT_NAME_PRICE = config.namePrice;
export const { MAX_BOAT_LENGTH } = playerRules;

export function ownsBoat(length) {
    return length >= 8 && length <= playerState.highestOwnedBoatLength;
}

export const BOAT_HULL_LENGTH = { 8: 24, 9: 28, 10: 33, 11: 39, 12: 46, 13: 50, 14: 54, 15: 58, 16: 62, 17: 66, 18: 70 };
export const BOAT_HULL_HALF_WIDTH = { 8: 9, 9: 10, 10: 11.5, 11: 13, 12: 15, 13: 17, 14: 22, 15: 19, 16: 20, 17: 20, 18: 22 };
export const LOCAL_BOAT_SCALE = 1.65;
export const ROOM_BOAT_SCALE = 1.45;
export const harborBerths = Array.from({ length: MAX_BOAT_LENGTH - 7 }, (_, index) => {
    const length = 8 + index;
    const side = index % 2 === 0 ? 1 : -1;
    const pierX = -side * HARBOR_PIER_X;
    const berthY = 180 + Math.floor(index / 2) * 100;
    const hull = BOAT_HULL_LENGTH[length] * LOCAL_BOAT_SCALE;
    const beam = BOAT_HULL_HALF_WIDTH[length] * LOCAL_BOAT_SCALE;
    const bowX = pierX + side * (HARBOR_PIER_HALF_WIDTH + 20);
    const boatX = bowX + side * hull;
    return { length, side, berthY, hull, beam, bowX, boatX,
        cleatX: pierX + side * (HARBOR_PIER_HALF_WIDTH - 3),
        bounds: [boatX - hull, berthY - beam, 2 * hull, 2 * beam] };
});

export const getNetLengthKulac = key => playerRules.netLengthKulac(playerState, key);

export const SPECIES_CONFIG = {
    palamut: {
        name: 'Palamut', unit: 'çift',
        ...config.species.palamut,
        scale: 1.35,
        bodyColor: '#c6d9e2',
        finColor: '#456b83',
        sonarColor: '#83b9d3'
    },
    lufer: {
        name: 'Lüfer', unit: 'tane',
        ...config.species.lufer,
        scale: 1.55,
        bodyColor: '#d6e2d7',
        finColor: '#60877a',
        sonarColor: '#89c6a5'
    },
    torik: {
        name: 'Torik', unit: 'çift',
        ...config.species.torik,
        scale: 2.35,
        bodyColor: '#afc5d4',
        finColor: '#304c6b',
        sonarColor: '#708fbd'
    },
    sardalya: {
        name: 'Sardalya', unit: 'kasa', ...config.species.sardalya, scale: 0.85,
        bodyColor: '#e2e4d3', finColor: '#a9ae92', sonarColor: '#d4d7a3'
    },
    hamsi: {
        name: 'Hamsi', unit: 'kasa', ...config.species.hamsi, scale: 0.65,
        bodyColor: '#cbd9dc', finColor: '#879da6', sonarColor: '#b1c9d2'
    }
};
