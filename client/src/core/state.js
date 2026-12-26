// Modüllerin ortak durumu. Alanlar doğrudan bu nesneler üzerinden okunur ve yazılır;
// başka alanın kullanmadığı durum kendi modülünde kalır.

import { playerRules } from '../game/rules.js';

// Oturumun bildirdiği oyuncu ilerlemesinin gösterilen kopyası (shared/player-rules.js, initialState).
// Yakıt, yanıtlar arasında tahmin edilir; öteki alanlar yalnızca oturum yanıtıyla değişir.
export const playerState = {
    ...playerRules.initialState(Date.now()),
    controlLayout: 'left-joy' // 'left-joy' veya 'right-joy'; kayda girmez, tercihlerde tutulur
};

// Yalnızca açık oturumda geçerli durum.
export const gameState = {
    mode: 'MENU',
    phase: 'IDLE',
    preferredControlLayout: null,
    maxCatchPerHaul: 0,
    isTowing: false,
    coastGuardVisit: null,
    impactTotal: 0, // oturum boyunca çarpmalardan alınan hasar; oturuma bildirilir
    impact: null, // son çarpma, çizim için

    viewW: 0,
    viewH: 0,
    cameraFollow: true,
    sonarAngle: 0,
    lampOn: false,
    gullsNearby: 0, // martı sesi için

    schools: [],
    fishes: [],
    predators: [],
    biteEffects: [],
    floatingTexts: [],

    autopilotTarget: null,
    voyageRoute: [],
    voyageSpeed: 1,
    fastVoyage: null,
    fastTravelPending: false,

    marketShopPort: null,
    lastMarketPeriod: null,
    marketAlertUntil: 0,
    marketAlertTarget: 'offers',
    morningStage: null,
    lastOrderSlot: null,
    auctions: [], // odadaki mezatlar, oturumun son bildirdiği hâliyle

    // Oturumdan gelen sürüler ve stoklar
    shoals: [],
    stocks: [],
    fishStocks: null,
    stockRevision: -1,

    // Oyunun duraklamadan geçen süresi (ms). Yunus saldırısı ve ağ toplama bu saate göre ilerler.
    playClock: 0,
    netStartedAt: null,
    rocksInNet: 0, // çevrilen halkanın içinde kalan taşlar
    jointMate: null, // ağını yanımızda başlatan oyuncu
    lastHaulSpot: null, // son başarılı avın yeri; satıştan sonra oraya dönülebilir
    haul: null, // kapanan ağ: { haul, points, closedAt }
    patrolPending: false, // Sahil Güvenlik denetimi bekleniyor
    haulPending: false // ağ kapatma ya da av onay bekliyor
};
