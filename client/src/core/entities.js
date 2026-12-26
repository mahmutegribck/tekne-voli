import { gameState, playerState } from './state.js';
import {
    getNetLengthKulac, PIXELS_PER_KULAC, START_BOAT_POS, STARTER_BOAT_MAX_SPEED, STARTING_BALANCE
} from '../game/config.js';
import { HARBOR_PORT } from '../game/world.js';

export const rescueBoat = { x: HARBOR_PORT.x, y: HARBOR_PORT.y, angle: Math.PI, active: false };

gameState.viewW = window.innerWidth;
gameState.viewH = window.innerHeight;
playerState.score = STARTING_BALANCE;
export const { fishCargo, cargoFreshness } = playerState;

export const camera = { x: 0, y: 0, zoom: 1 };
export const mapPan = { active: false, pointerId: null, lastX: 0, lastY: 0 };

export const boat = {
    x: START_BOAT_POS.x,
    y: START_BOAT_POS.y,
    angle: START_BOAT_POS.angle,
    speed: 0,
    throttle: 0, // makinenin o anki gazı, 0-1; süzülürken 0
    maxSpeed: STARTER_BOAT_MAX_SPEED
};

export const net = {
    points: [],
    currentLength: 0,
    maxLength: getNetLengthKulac(playerState.activeNet) * PIXELS_PER_KULAC,
    pullProgress: 0,
    trappedFish: [],
    gapKulac: 0, // %; personel etkisi düşülmüş kaçış
    openGapKulac: 0, // kapanırken iki uç arasında kalan açıklık
    damage: 0, // %; yunusların açtığı yırtıklar, oturum bildirir
    tears: new Set(), // yırtılan parçaların nokta sıraları
    sentPoints: new Map(), // oturuma bildirilen yer -> nokta sırası; akıntı ağı kaydırdığından saldırının noktaları bununla bulunur
    eaten: {},
    snag: 0, // %; taşların açtığı yırtık, ağ kapanınca belli olur
    partner: null, // ortak avdaki öteki oyuncunun adı
    attackers: new Set(),
    bites: [] // diğer oyunculara gönderilen son ısırıklar
};

export const joystick = { active: false, touchId: null, dx: 0, dy: 0, maxDist: 62 };
