import { boat, camera, rescueBoat } from '../core/entities.js';
import { gameState, playerState } from '../core/state.js';
import {
    cloudCover, fogLevel, gameNow, isCloudy, lastLightning, moonLight, nightLevel, rainLevel, seaWind, snowCover, snowLevel, stormLevel, windAngle
} from '../game/calendar.js';
import {
    beachPaths, headlandRockPath, inlandRockPaths, limestoneBand, meadowPaths, submergedRockPath, vectorLabels,
    vectorLandPath, woodlandPaths
} from '../game/coastline.js';
import { BOAT_HULL_LENGTH, LOCAL_BOAT_SCALE, ROOM_BOAT_SCALE } from '../game/config.js';
import { playerRules } from '../game/rules.js';
import { smooth01 } from '../game/geo.js';
import { currentNotice } from '../game/notices.js';
import { FISHING_RESERVES, reserveRules } from '../game/reserves.js';
import { HARBOR_PORT, SERVICE_PORTS, worldHeight, worldWidth } from '../game/world.js';
import { drawBowSpray, drawFloatingBoat, forgetBoatMotions, updateBoatMotion } from './boat-motion.js';
import { drawBoatSmoke, drawBoatWakes } from './boats.js';
import { drawDistress, drawDistressSignal } from './distress.js';
import { drawFishSchools } from './fish-schools.js';
import { drawNetThrows, drawNets } from './net.js';
import { drawCurrent } from './current.js';
import { daylight, updateDaylight } from './daylight.js';
import { drawMigrationRuns } from './migration.js';
import { drawLand } from './land.js';
import { drawNight } from './night.js';
import { drawCloudShadows, drawShootingStar } from './night-sky.js';
import { drawPredators } from './predators.js';
import { drawPersonalHarbor, drawPortMarker, drawServicePort } from './ports.js';
import { drawClosedRegions, drawRegionLabels } from './regions.js';
import { drawReefLabels, drawReefs } from './reefs.js';
import { drawRockBases, drawRockMarks, drawRockTops } from './rocks.js';
import { drawFog, drawSeaSurface, drawWeatherEffects } from './sea.js';
import { drawShore, prepareShore } from './shore.js';
import { drawSnowCover } from './snow.js';
import { drawSonar } from './sonar.js';
import { advanceSurf, drawSurf } from './surf.js';
import { drawFishRipples, drawGulls } from './surface-signs.js';
import { drawRainRings, drawWhitecaps } from './whitecaps.js';
import {
    bathymetryCanvas, fillTerrainPatches, terrainTexture, terrainTones
} from './terrain.js';
import { ctx } from '../ui/dom.js';
import { session } from '../net/session.js';

const reservePaths = FISHING_RESERVES.map(({ bounds, center, rows }) => {
    const path = new Path2D();
    for (const [y, left, right] of rows) path.rect(left, y, right - left, reserveRules.CELL);
    return { bounds, center, path };
});

function drawCoastGuard(time) {
    if (!gameState.coastGuardVisit) return;
    const elapsed = (time * 1000 - gameState.coastGuardVisit.startedAt) / 1000;
    if (elapsed >= 7) {
        gameState.coastGuardVisit = null;
        return;
    }
    const approach = smooth01(elapsed / 2);
    const departure = smooth01((elapsed - 4.5) / 2.5);
    const x = gameState.coastGuardVisit.x - 440 + approach * 325 - departure * 325;
    const y = gameState.coastGuardVisit.y - 58;
    ctx.save();
    ctx.translate(x, y);
    if (elapsed > 4.5) ctx.rotate(Math.PI);
    ctx.fillStyle = '#f8fafc';
    ctx.beginPath();
    ctx.moveTo(38, 0);
    ctx.quadraticCurveTo(21, 13, -28, 12);
    ctx.lineTo(-33, -12);
    ctx.quadraticCurveTo(21, -13, 38, 0);
    ctx.fill();
    ctx.fillStyle = '#0c4a6e';
    ctx.fillRect(-20, -8, 29, 16);
    ctx.fillStyle = Math.floor(elapsed * 7) % 2 ? '#38bdf8' : '#f87171';
    ctx.fillRect(-12, -4, 10, 8);
    ctx.restore();
}

// Rüzgârla hızlanan hareketlerin saati. Rüzgâr zamanla çarpılsaydı, değiştiği anda bütün dalgalar sıçrardı.
let lastDrawTime = 0, gust = 0, waveTime = 0;
function advanceWaves(time, wind) {
    const dt = Math.min(0.1, time - lastDrawTime);
    lastDrawTime = time;
    gust += dt * wind;
    waveTime += dt * (0.35 + 1.45 * smooth01((wind - 0.45) / 0.55));
    advanceSurf(dt, wind);
}

export function draw() {
    const now = gameNow();
    const storm = stormLevel(now), rain = rainLevel(now);
    const { level: wind, foam, directions, angle: windDirection } = seaWind(now);
    updateDaylight(now);
    const time = performance.now() / 1000;
    advanceWaves(time, wind);
    ctx.fillStyle = '#3f8db8';
    ctx.fillRect(0, 0, gameState.viewW, gameState.viewH);

    const sceneScale = ctx.getTransform().a;
    ctx.save();
    ctx.scale(camera.zoom, camera.zoom);
    ctx.translate(-camera.x, -camera.y);

    // Gerçekçi batimetri renk katmanı (derinlik değerleriyle birebir senkronize) + keskin vektör kıyılar
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(bathymetryCanvas, 0, 0, worldWidth, worldHeight);
    ctx.restore();

    const left = Math.max(0, camera.x - 40);
    const top = Math.max(0, camera.y - 40);
    const right = Math.min(worldWidth, camera.x + gameState.viewW / camera.zoom + 40);
    const bottom = Math.min(worldHeight, camera.y + gameState.viewH / camera.zoom + 40);

    const ground = name => terrainTexture(name, sceneScale * camera.zoom);
    const limestoneTexture = ground('limestone');
    // Sığ su ve dip dokusu dalgaların, teknenin ve iskelenin altında kalır.
    ctx.save();
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    prepareShore();
    drawShore('bed');
    ctx.strokeStyle = 'rgba(75, 173, 152, .11)';
    for (const width of [90, 56, 26]) {
        ctx.lineWidth = width;
        ctx.stroke(submergedRockPath);
    }
    ctx.fillStyle = 'rgba(36, 96, 84, .52)';
    ctx.fill(submergedRockPath);
    if (limestoneTexture) {
        ctx.fillStyle = limestoneTexture;
        ctx.globalAlpha = 0.26;
        ctx.fill(submergedRockPath);
        ctx.globalAlpha = 1;
    }
    drawReefs(left, top, right, bottom);
    drawRockBases(left, top, right, bottom);
    const night = nightLevel(now), moon = moonLight(now);
    drawSeaSurface(left, top, right, bottom, { time, gust, wind, foam, directions }, daylight.sunset, night * moon);
    for (const { angle, weight } of directions) drawWhitecaps(left, top, right, bottom, time, foam, angle, weight);
    drawRainRings(left, top, right, bottom, time, Math.max(storm, rain * 0.85));
    drawCurrent(left, top, right, bottom, time);
    drawBoatWakes(left, top, right, bottom);

    // Su altındaki kayaların üstünde kabaran köpük
    if (camera.zoom > 0.12) {
        ctx.strokeStyle = 'rgba(195, 255, 237, .18)';
        ctx.lineWidth = 12 + (0.5 + 0.5 * Math.sin(time * 1.2 + gust)) * (9 + wind * 12);
        ctx.setLineDash([36, 23, 6, 13, 82, 49, 14, 9]);
        ctx.lineDashOffset = -waveTime * 4;
        ctx.stroke(submergedRockPath);
        ctx.setLineDash([]);
        ctx.lineDashOffset = 0;
    }
    ctx.clip(vectorLandPath);
    ctx.fillStyle = ground('dry') ?? '#ad8c56';
    ctx.fillRect(left, top, right - left, bottom - top);
    const view = [left, top, right, bottom];
    fillTerrainPatches(meadowPaths, ground('meadow') ?? '#788b40', view);
    fillTerrainPatches(woodlandPaths, ground('woodland') ?? '#526235', view);
    fillTerrainPatches(inlandRockPaths, ground('outcrop') ?? '#aa9e82', view);
    if (terrainTones) {
        ctx.globalAlpha = camera.zoom < 0.14 ? 0.72 : 0.50;
        ctx.globalCompositeOperation = 'soft-light';
        ctx.drawImage(terrainTones, 0, 0, worldWidth, worldHeight);
        ctx.globalCompositeOperation = 'source-over';
        ctx.globalAlpha = 1;
    }
    ctx.fillStyle = limestoneTexture ?? '#c4b591';
    ctx.fill(limestoneBand, 'evenodd');
    ctx.fill(headlandRockPath);
    fillTerrainPatches(beachPaths, ground('sand') ?? '#dcc18b', view);
    ctx.restore();
    // Kum, karanın keskin sınırını örter; dalga kumun üstüne çıkıp çekilir.
    drawShore('edge');
    const snowOnLand = snowCover(now);
    drawSnowCover(left, top, right, bottom, snowOnLand);
    drawSurf(left, top, right, bottom, wind, directions);
    drawLand(left, top, right, bottom, snowOnLand);

    for (const { bounds: [x1, y1, x2, y2], path } of reservePaths) {
        if (x2 < left || x1 > right || y2 < top || y1 > bottom) continue;
        ctx.fillStyle = 'rgba(239, 68, 68, 0.26)';
        ctx.fill(path);
    }
    drawClosedRegions(left, top, right, bottom, time);

    drawFishSchools(time);
    drawFishRipples(time);
    drawRockTops(left, top, right, bottom, time, wind, gust);

    for (const port of SERVICE_PORTS) {
        if (port !== HARBOR_PORT) drawServicePort(port, left, top, right, bottom);
    }
    drawPersonalHarbor(left, top, right, bottom, waveTime);
    // Bulut denizi, karayı ve iskeleleri birlikte gölgeler.
    drawCloudShadows(left, top, right, bottom, time, { level: wind, directions }, (1 - night) * (1 - cloudCover(now)), night * moon);

    // Yazılar, işaretler ve rota bulut gölgesinin üstünde kalır; hep okunur.
    ctx.save();
    if (camera.zoom >= 0.15) for (const { bounds: [x1, y1, x2, y2], center: [centerX, centerY] } of reservePaths) {
        if (x2 < left || x1 > right || y2 < top || y1 > bottom) continue;
        ctx.font = `bold ${12 / camera.zoom}px Inter, sans-serif`;
        ctx.textAlign = 'center';
        ctx.strokeStyle = '#451a1a';
        ctx.lineWidth = 3 / camera.zoom;
        ctx.strokeText('AV YASAĞI · 10 KULAÇ VE DAHA SIĞ', centerX, centerY);
        ctx.fillStyle = '#fee2e2';
        ctx.fillText('AV YASAĞI · 10 KULAÇ VE DAHA SIĞ', centerX, centerY);
    }
    ctx.restore();
    drawRockMarks(left, top, right, bottom);
    drawReefLabels(left, top, right, bottom);
    drawMigrationRuns(left, top, right, bottom);

    // Yakınlaşma seviyesine göre keskin vektör yer isimleri
    if (vectorLabels.length > 0) {
        ctx.save();
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        for (const lbl of vectorLabels) {
            if (lbl.x < left - 300 || lbl.x > right + 300 || lbl.y < top - 150 || lbl.y > bottom + 150) continue;
            const isIsland = lbl.kind === 'island';
            if (!isIsland && camera.zoom < 0.14) continue;
            const screenPx = isIsland ? 15 : 12;
            const fontSize = screenPx / Math.max(0.01, camera.zoom);
            ctx.font = `${isIsland ? 'italic 700' : '600'} ${fontSize}px Inter, sans-serif`;
            ctx.lineWidth = Math.max(2, fontSize * 0.24);
            ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
            ctx.strokeText(lbl.text, lbl.x, lbl.y);
            ctx.fillStyle = isIsland ? '#1e293b' : '#334155';
            ctx.fillText(lbl.text, lbl.x, lbl.y);
        }
        ctx.restore();
    }

    if (gameState.autopilotTarget && gameState.voyageRoute.length) {
        ctx.save(); ctx.strokeStyle = '#38bdf8'; ctx.lineWidth = 3 / camera.zoom;
        ctx.setLineDash([10 / camera.zoom, 7 / camera.zoom]); ctx.beginPath(); ctx.moveTo(boat.x, boat.y);
        for (const point of gameState.voyageRoute) ctx.lineTo(point.x, point.y);
        ctx.stroke(); ctx.setLineDash([]);
        if (gameState.fastVoyage) {
            ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(boat.x, boat.y, 5 / camera.zoom, 0, Math.PI * 2); ctx.fill();
        }
        const destination = gameState.voyageRoute[gameState.voyageRoute.length - 1];
        ctx.fillStyle = '#fbbf24'; ctx.beginPath(); ctx.arc(destination.x, destination.y, 6 / camera.zoom, 0, Math.PI * 2); ctx.fill(); ctx.restore();
    }
    for (const port of SERVICE_PORTS) drawPortMarker(port, left, top, right, bottom);

    drawCoastGuard(time);
    drawNets([left, top, right, bottom], time, wind, gust, windDirection);
    drawPredators(left, top, right, bottom);

    // Yardımcı Tekne ve Çekme Halatı
    if (gameState.isTowing && rescueBoat.active) {
        ctx.save();
        ctx.strokeStyle = '#fde047';
        ctx.lineWidth = 2.5;
        ctx.setLineDash([6, 4]);
        ctx.beginPath();
        ctx.moveTo(boat.x, boat.y);
        ctx.lineTo(rescueBoat.x, rescueBoat.y);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.translate(rescueBoat.x, rescueBoat.y);
        ctx.rotate(rescueBoat.angle);
        ctx.fillStyle = '#f97316';
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(22, 0);
        ctx.lineTo(-18, 10);
        ctx.lineTo(-18, -10);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();
    }

    drawDistress(time, windDirection);
    for (const player of session.players) drawRoomBoat(player, time, wind, windDirection);
    const ownLength = playerState.boatLengthMeters;
    const ownMotion = updateBoatMotion(boat, boat.x, boat.y, boat.angle, ownLength, LOCAL_BOAT_SCALE, time, wind, windDirection);
    forgetBoatMotions(time);
    ctx.save();
    ctx.translate(boat.x, boat.y);
    ctx.rotate(boat.angle);
    ctx.scale(LOCAL_BOAT_SCALE, LOCAL_BOAT_SCALE);
    const ownWear = playerState.boatWear[ownLength] ?? 0;
    ownMotion.load = playerRules.loadRatio(playerState);
    drawFloatingBoat(ctx, ownLength, playerState.boatPaints[ownLength], ownWear, ownMotion);
    ctx.restore();
    drawBowSpray(ownMotion);
    drawBoatSmoke(boat.x, boat.y, ownLength, LOCAL_BOAT_SCALE, ownWear, time, windDirection);
    drawNetThrows(time);
    if (playerState.boatNames[ownLength]) {
        drawBoatLabel(playerState.boatNames[ownLength], boat.x, boat.y - BOAT_HULL_LENGTH[ownLength] * LOCAL_BOAT_SCALE, '#fde68a');
    }

    drawGulls(time);
    drawNight(time);
    drawRegionLabels(left, top, right, bottom);
    drawDistressSignal(time);
    if (!isCloudy(now)) drawShootingStar(time, night, moon);
    // Sis, uçan yazıların altında kalır.
    ctx.save();
    ctx.setTransform(new DOMMatrix().scale(sceneScale));
    drawFog(fogLevel(now), night, time);
    ctx.restore();

    for (const ft of gameState.floatingTexts) {
        const alpha = Math.max(0, ft.life / ft.maxLife);
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.font = 'bold 14px Inter, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillStyle = '#0f172a';
        ctx.fillText(ft.text, ft.x + 1, ft.y + 1);
        ctx.fillStyle = ft.color;
        ctx.fillText(ft.text, ft.x, ft.y);
        ctx.restore();
    }
    drawNotice();

    ctx.restore();
    drawWeatherEffects({ rain, snow: snowLevel(now), storm }, time, windAngle(now), lastLightning(now));
    drawSonar();
}

// Duyuru teknenin altında durur; yukarı uçan yazılarla ve tekne adıyla çakışmaz.
function drawNotice() {
    const notice = currentNotice();
    if (!notice) return;
    const px = 1 / camera.zoom, hull = BOAT_HULL_LENGTH[playerState.boatLengthMeters] * LOCAL_BOAT_SCALE;
    const top = boat.y + Math.min(hull + 26 * px, gameState.viewH * 0.3 * px);
    ctx.save();
    ctx.globalAlpha = Math.min(1, notice.left / 0.5);
    ctx.font = `bold ${14 * px}px Inter, sans-serif`;
    ctx.textAlign = 'center';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 3 * px;
    ctx.strokeStyle = '#0f172a';
    ctx.fillStyle = notice.color;
    for (const [index, line] of notice.lines.entries()) {
        const y = top + index * 18 * px, maxWidth = (gameState.viewW - 24) * px;
        ctx.strokeText(line, boat.x, y, maxWidth);
        ctx.fillText(line, boat.x, y, maxWidth);
    }
    ctx.restore();
}

function drawRoomBoat(player, time, wind, windDirection) {
    const motion = updateBoatMotion(player.id, player.x, player.y, player.heading, player.length, ROOM_BOAT_SCALE, time, wind, windDirection);
    ctx.save();
    ctx.translate(player.x, player.y);
    ctx.rotate(player.heading);
    ctx.scale(ROOM_BOAT_SCALE, ROOM_BOAT_SCALE);
    drawFloatingBoat(ctx, player.length, player.paint, player.wear, motion);
    ctx.restore();
    drawBowSpray(motion);
    drawBoatSmoke(player.x, player.y, player.length, ROOM_BOAT_SCALE, player.wear, time, windDirection);
    drawBoatLabel(`${player.name} · Sv. ${player.level}`, player.x, player.y, '#a5f3fc');
}

function drawBoatLabel(text, x, y, color) {
    ctx.save();
    ctx.font = `bold ${12 / camera.zoom}px Inter, sans-serif`;
    ctx.textAlign = 'center';
    ctx.lineWidth = 3 / camera.zoom;
    ctx.strokeStyle = '#082332';
    ctx.fillStyle = color;
    ctx.strokeText(text, x, y - 22 / camera.zoom);
    ctx.fillText(text, x, y - 22 / camera.zoom);
    ctx.restore();
}
