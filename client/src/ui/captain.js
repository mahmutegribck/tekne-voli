// Kaptan ekranı: seviye, liman ikramı, günün görevleri, deniz bölgeleri ve iri balık rekorları. Üst paneldeki satır da buradan yenilenir.
import { canUseGameplayControls, resetJoystick } from '../core/input.js';
import { gameState, playerState } from '../core/state.js';
import { gameNow } from '../game/calendar.js';
import { captainRules, formatFishGrams, giftText } from '../game/captain.js';
import { sendCommand } from '../game/commands.js';
import { SPECIES_CONFIG } from '../game/config.js';
import { CAPTAIN_DAY_PREFERENCE, readPreference, writePreference } from '../storage.js';
import { captainDialog } from './dom.js';

const captainHud = document.getElementById('captainHud');
const captainHudText = document.getElementById('captainHudText');
const captainHudBar = document.getElementById('captainHudBar');
const captainTitle = document.getElementById('captainTitle');
const captainXp = document.getElementById('captainXp');
const captainXpBar = document.getElementById('captainXpBar');
const captainGifts = document.getElementById('captainGifts');
const claimGiftBtn = document.getElementById('claimGiftBtn');
const captainStatus = document.getElementById('captainStatus');
const captainTasks = document.getElementById('captainTasks');
const captainTaskInfo = document.getElementById('captainTaskInfo');
const captainRecords = document.getElementById('captainRecords');
const captainRegions = document.getElementById('captainRegions');
const captainTrophies = document.getElementById('captainTrophies');
const formatNumber = value => value.toLocaleString('tr-TR');

const doneCount = () => playerState.captain.tasks.filter(captainRules.isDone).length;
// Yeni oyuncu önce ilk avını öğrenir; kaptan satırı ondan sonra çıkar.
const isIntroduced = () => playerState.logbook.hauls > 0;

function formatDayLeft(now) {
    const minutes = Math.ceil((captainRules.dayEnd(now) - now) / 60_000);
    return minutes >= 60 ? `${Math.floor(minutes / 60)} sa ${minutes % 60} dk` : `${minutes} dk`;
}

export function updateCaptainHud(now = gameNow()) {
    const hidden = gameState.mode !== 'PLAYING' || !isIntroduced();
    captainHud.classList.toggle('hidden', hidden);
    if (!hidden) {
        const { level, progress } = captainRules.levelInfo(playerState.captain), { tasks } = playerState.captain;
        const gift = captainRules.giftReady(playerState, now) ? '🎁 ' : '';
        const text = `${gift}⚓ Sv. ${level} · Görev ${doneCount()}/${tasks.length}`;
        if (captainHudText.textContent !== text) captainHudText.textContent = text;
        captainHudBar.style.setProperty('--progress', progress);
    }
    if (captainDialog.open) renderTaskInfo(now);
}

function renderTaskInfo(now) {
    const { money, xp } = captainRules.taskReward(playerState);
    const text = `Her görev ${formatNumber(money)} TL ve ${formatNumber(xp)} DP kazandırır, üçü de bitince bir ödül daha gelir. Yeni görevlere ${formatDayLeft(now)} kaldı.`;
    if (captainTaskInfo.textContent !== text) captainTaskInfo.textContent = text;
}

function renderGifts(now) {
    const { captain } = playerState, { GIFTS } = captainRules;
    const ready = captainRules.giftReady(playerState, now);
    const taken = captain.gifts % GIFTS.length;
    // Haftanın son ikramı alındığı gün yedi kutu da dolu görünür.
    const isWeekDone = !ready && taken === 0;
    const start = captain.gifts - (isWeekDone ? GIFTS.length : taken);
    captainGifts.replaceChildren(...GIFTS.map((_, index) => {
        const box = document.createElement('li');
        const state = isWeekDone || index < taken ? 'taken' : ready && index === taken ? 'ready' : 'waiting';
        box.dataset.state = state;
        box.innerHTML = '<b></b><span></span>';
        box.firstChild.textContent = state === 'taken' ? '✓' : `${index + 1}.`;
        box.lastChild.textContent = giftText(captainRules.giftAt(playerState, start + index));
        return box;
    }));
    claimGiftBtn.disabled = !ready;
    claimGiftBtn.textContent = ready ? `🎁 İkramı al: ${giftText(captainRules.giftAt(playerState, captain.gifts))}` : 'Bugünün ikramını aldın';
}

function renderTasks() {
    captainTasks.replaceChildren(...playerState.captain.tasks.map(task => {
        const row = document.createElement('li'), done = captainRules.isDone(task);
        row.dataset.earned = String(done);
        row.innerHTML = '<span aria-hidden="true"></span><div><b></b><i class="captain-bar" aria-hidden="true"></i></div><em></em>';
        row.querySelector('span').textContent = captainRules.taskIcon(task);
        row.querySelector('b').textContent = captainRules.taskText(task);
        row.querySelector('i').style.setProperty('--progress', task.progress / task.goal);
        row.querySelector('em').textContent = done ? '✓ Tamam' : `${formatNumber(Math.floor(task.progress))} / ${formatNumber(task.goal)}`;
        return row;
    }));
}

function renderRecords() {
    const { records, trophies } = playerState.captain, { TROPHY } = captainRules;
    captainRecords.replaceChildren(...Object.entries(SPECIES_CONFIG).map(([species, { name }]) => {
        const row = document.createElement('div');
        row.innerHTML = '<dt></dt><dd></dd>';
        row.firstChild.textContent = name;
        row.lastChild.textContent = records[species] ? formatFishGrams(records[species]) : '—';
        return row;
    }));
    captainTrophies.textContent = `Her avda en iri balık tartılır; büyük avda iri balık daha sık çıkar. Kupa balığı ${formatNumber(TROPHY.money)} TL kazandırır. Şimdiye kadar: ${formatNumber(trophies)}`;
}

// Odada bölgeyi daha deneyimli bir arkadaş da açabilir.
function renderRegions() {
    captainRegions.replaceChildren(...captainRules.regions.map(({ name, level }) => {
        const row = document.createElement('li'), open = level <= playerState.openLevel;
        row.dataset.earned = String(open);
        row.innerHTML = '<span aria-hidden="true"></span><div><b></b></div><em></em>';
        row.querySelector('span').textContent = open ? '🗺️' : '🔒';
        row.querySelector('b').textContent = name;
        row.querySelector('em').textContent = open ? '✓ Açık' : `Seviye ${level}`;
        return row;
    }));
}

function renderCaptain(now = gameNow()) {
    const { captain } = playerState, { level, title, next, progress } = captainRules.levelInfo(captain);
    captainTitle.textContent = `Seviye ${level} · ${title}`;
    captainXp.textContent = next === null ? `${formatNumber(captain.xp)} DP · en yüksek seviye`
        : `${formatNumber(captain.xp)} / ${formatNumber(next)} DP · sonraki seviye ödülü ${formatNumber((level + 1) * captainRules.LEVEL_REWARD)} TL`;
    captainXpBar.style.setProperty('--progress', progress);
    renderGifts(now);
    renderTasks();
    renderTaskInfo(now);
    renderRegions();
    renderRecords();
}

export function openCaptain() {
    if (!canUseGameplayControls()) return;
    resetJoystick();
    captainStatus.textContent = '';
    renderCaptain();
    captainDialog.showModal();
    captainDialog.scrollTop = 0;
}

// İkram hazırsa ekran günde bir kez kendiliğinden açılır; kapatan oyuncuya o gün yeniden gösterilmez.
export function greetCaptain(now = gameNow()) {
    const day = String(captainRules.dayIndex(now));
    if (!isIntroduced() || !captainRules.giftReady(playerState, now) || readPreference(CAPTAIN_DAY_PREFERENCE) === day) return;
    writePreference(CAPTAIN_DAY_PREFERENCE, day);
    openCaptain();
}

claimGiftBtn.addEventListener('click', async () => {
    claimGiftBtn.disabled = true;
    const result = await sendCommand('claimGift');
    renderCaptain();
    if (result) captainStatus.textContent = result.error ?? `İkramın teknede: ${giftText(result)}${result.ice ? '. Buz hemen işlemeye başlar.' : '.'}`;
    updateCaptainHud();
});
captainHud.addEventListener('click', openCaptain);
document.getElementById('captainBtn').addEventListener('click', openCaptain);
document.getElementById('captainCloseBtn').addEventListener('click', () => captainDialog.close());
