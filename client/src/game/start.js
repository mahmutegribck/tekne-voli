// Bütün oyun modlarının ortak başlangıcı.
import { centerOnBoat, INITIAL_BOAT_ZOOM, setZoom } from '../core/camera.js';
import { boat, camera, net } from '../core/entities.js';
import { gameState, playerState } from '../core/state.js';
import { resetDistress } from './distress.js';
import { acceptJoint, addFloatingText, resetNet } from './fishing.js';
import { getDepthAtY, getServicePort } from './geo.js';
import { resetHull } from './hull.js';
import { resetNotices } from './notices.js';
import { applyAttack, attackingPredators, rememberSentNet, sharedNetDamage, spawnPredators } from './predators.js';
import { applyPlayer, placeBoat } from './save.js';
import { applyMotion, applyStocks, initShoals } from './shoals.js';
import { cancelVoyage } from './voyage.js';
import { NET_PORT } from './world.js';
import { localSession } from '../net/local-session.js';
import { multiplayer } from '../net/multiplayer.js';
import { openSession } from '../net/session.js';
import { getPlayerKey } from '../storage.js';
import { applyAuctions } from '../ui/auction.js';
import { greetCaptain, updateCaptainHud } from '../ui/captain.js';
import { gameView, isSceneCovered, marketAlert, overlayModal, personalHarbor, shopModal } from '../ui/dom.js';
import { updateHud, updateUIState } from '../ui/hud.js';
import { updateRotateDialog } from '../ui/orientation.js';
import { openPortShop } from '../ui/ports.js';

// Oturuma en çok 100 ağ noktası gönderilir.
const netStep = () => Math.max(1, Math.ceil(net.points.length / 100));

// Yanıttaki mazot istek anına aittir; o andan sonra harcanan pay bununla bulunur.
let sentFuel = 0;

function boatState() {
    sentFuel = playerState.fuel;
    const step = netStep();
    rememberSentNet(step);
    return {
        position: [boat.x, boat.y],
        angle: boat.angle,
        autopilot: Boolean(gameState.autopilotTarget),
        clock: Math.round(gameState.playClock),
        impact: gameState.impactTotal,
        lamp: gameState.lampOn,
        away: document.hidden,
        deploying: gameState.phase === 'DEPLOYING',
        predators: attackingPredators(),
        ...sharedNetDamage(step),
        net: net.points.filter((_, index) => index % step === 0).map(point => [point.x, point.y])
    };
}

const visibleArea = () => isSceneCovered() ? null
    : [camera.x, camera.y, camera.x + gameState.viewW / camera.zoom, camera.y + gameState.viewH / camera.zoom];

// Oturumun her yanıtı buradan geçer; yalnızca taşıdığı alanlar uygulanır.
function applyUpdate(data) {
    if (data.player) {
        applyPlayer(data.player, sentFuel - playerState.fuel);
        if (data.corrected || data.relocated) {
            cancelVoyage();
            placeBoat(data.player);
        }
    }
    applyStocks(data);
    applyMotion(data.motion);
    if (data.auctions) applyAuctions(data.auctions);
    if (data.joint) acceptJoint(data.joint);
    if (data.attack !== undefined) applyAttack(data.attack);
}

function openWorld(session, room) {
    openSession(session);
    resetNet();
    gameState.shoals = room.shoals;
    gameState.stocks = room.stocks;
    gameState.fishStocks = room.fishStocks ?? null;
    gameState.stockRevision = room.stockRevision;
    gameState.floatingTexts = [];
    resetNotices();
    gameState.lastMarketPeriod = null;
    gameState.marketAlertUntil = 0;
    gameState.morningStage = null;
    gameState.lastOrderSlot = null;
    gameState.lastHaulSpot = null;
    marketAlert.classList.add('hidden');
    cancelVoyage();
    applyPlayer(room.player);
    applyAuctions(room.auctions, false);
    placeBoat(room.player);
    resetHull();
    resetDistress();
    initShoals();
    spawnPredators();
    applyMotion(room.motion, true);
}

function showGame() {
    gameState.mode = 'PLAYING';
    gameState.phase = 'IDLE';
    setZoom(INITIAL_BOAT_ZOOM);
    centerOnBoat();
    gameView.inert = false;
    overlayModal.hidden = true;
    shopModal.classList.add('hidden');
    personalHarbor.close();
    updateHud();
    updateUIState();
    if (!playerState.activeNet && getServicePort() === NET_PORT) openPortShop(NET_PORT);
    updateCaptainHud();
    greetCaptain();
    updateRotateDialog();
}

// Kopan oturum yenilenince açık pencereler ve yakınlık olduğu gibi kalır; denizdeki ağ kaybolur.
function resumeGame() {
    const hadNet = gameState.phase !== 'IDLE';
    gameState.phase = 'IDLE';
    updateHud();
    updateUIState();
    addFloatingText(boat.x, boat.y - 40, hadNet ? 'Yeniden bağlanıldı, denizdeki ağ kayboldu' : 'Yeniden bağlanıldı', '#fcd34d', 4);
}

// Başlatılamazsa menünün dünyası geri gelir.
async function startGame(session, options) {
    let opened = false;
    try {
        await session.enter(options, (room, resumed) => {
            opened = true;
            openWorld(session, room);
            if (resumed) resumeGame();
            else showGame();
        }, boatState, applyUpdate, visibleArea);
    } catch (error) {
        if (opened) {
            overlayModal.hidden = false;
            gameView.inert = true;
            updateRotateDialog();
            await showMenuWorld();
        }
        throw error;
    }
}

const depthAt = (x, y) => getDepthAtY(y, x);

// solo: tek oyunculu deniz; odada create, code ve name. Oyunu ve kaydı sunucu yürütür.
export const startOnlineGame = options => startGame(multiplayer, { ...options, playerKey: getPlayerKey() });

// Menünün arkasında tarayıcıda çalışan yeni bir deniz görünür.
export function showMenuWorld() {
    gameState.mode = 'MENU';
    gameState.phase = 'IDLE';
    return localSession.enter({ depthAt }, room => openWorld(localSession, room), boatState, applyUpdate, visibleArea);
}
