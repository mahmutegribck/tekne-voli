import { playerState } from '../core/state.js';
import { SPECIES_CONFIG, SPECIES_TOTALS } from '../game/config.js';
import { ACHIEVEMENTS } from '../game/logbook.js';
import { playerRules } from '../game/rules.js';
import { formatKg } from '../game/units.js';
import { formatFishAmount } from '../game/upgrades.js';

const logStats = document.getElementById('logStats');
const logSpecies = document.getElementById('logSpecies');
const logAchievements = document.getElementById('logAchievements');
const logAchievementCount = document.getElementById('logAchievementCount');
const formatNumber = value => value.toLocaleString('tr-TR');

export function renderLogbook() {
    const book = playerState.logbook;
    logStats.replaceChildren(...[
        ['Toplam av', book.hauls], ['Gece avı', book.nightHauls], ['En büyük av', formatKg(book.biggestLoad)],
        ['Teslim edilen sipariş', book.orders], ['Kaçan sipariş', book.missedOrders], ['Sabah hali satışı', book.morningSales],
        ['Kurtarılan tekne', book.rescues], ['Ortak av', book.jointHauls]
    ].map(([label, value]) => {
        const row = document.createElement('div');
        row.innerHTML = '<dt></dt><dd></dd>';
        row.firstChild.textContent = label;
        row.lastChild.textContent = typeof value === 'number' ? formatNumber(value) : value;
        return row;
    }));
    logSpecies.replaceChildren(...Object.entries(SPECIES_CONFIG).map(([species, { name }]) => {
        const total = Math.round(playerState[SPECIES_TOTALS[species]]);
        const row = document.createElement('tr');
        const heading = document.createElement('th');
        heading.scope = 'row';
        heading.textContent = total ? name : `${name} · henüz yok`;
        const cells = [book.best[species], total].map(amount => {
            const cell = document.createElement('td');
            cell.textContent = amount ? formatFishAmount(species, amount) : '—';
            return cell;
        });
        row.dataset.caught = String(total > 0);
        row.append(heading, ...cells);
        return row;
    }));
    logAchievementCount.textContent = `${book.achievements.length} / ${ACHIEVEMENTS.length}`;
    logAchievements.replaceChildren(...ACHIEVEMENTS.map(entry => {
        const { id, icon, name, text, goal, reward } = entry;
        const earned = book.achievements.includes(id);
        const current = Math.min(goal, playerRules.achievementProgress(playerState, entry));
        const row = document.createElement('li');
        row.dataset.earned = String(earned);
        row.innerHTML = '<span aria-hidden="true"></span><div><b></b><small></small></div><em></em>';
        row.querySelector('span').textContent = icon;
        row.querySelector('b').textContent = name;
        row.querySelector('small').textContent = `${text} · ${formatNumber(reward)} TL`;
        row.querySelector('em').textContent = earned ? '✓ Kazanıldı' : goal > 1 ? `${formatNumber(current)} / ${formatNumber(goal)}` : 'Bekliyor';
        return row;
    }));
}
