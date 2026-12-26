import { resetJoystick } from '../core/input.js';
import { gameNow, migrationRoute } from '../game/calendar.js';
import { SPECIES_CONFIG } from '../game/config.js';
import { PREDATORS } from '../game/predator-rules.js';
import { drawFish } from '../render/fish.js';
import { drawPredator } from '../render/predators.js';
import { fishGuideModal } from './dom.js';
import { renderLogbook } from './logbook.js';
import { renderMoonCalendar } from './moon-calendar.js';

const fishGuideBtn = document.getElementById('fishGuideBtn');
const closeFishGuideBtn = document.getElementById('closeFishGuideBtn');
const fishGuideDescriptions = {
    palamut: 'Çizgili sırt, ince gövde',
    lufer: 'Mavi-yeşil sırt, gümüş yanlar',
    torik: 'İri gövde, koyu çizgili sırt',
    sardalya: 'Gümüş gövde, küçük benekler',
    hamsi: 'Uzun ve ince gövde'
};
const fishGuideList = document.getElementById('fishGuideList');
function addGuideRow(title, description, drawPreview) {
    const row = document.createElement('div');
    row.className = 'flex items-center gap-3 rounded-xl bg-slate-800 p-2';
    const preview = document.createElement('canvas');
    preview.width = 120;
    preview.height = 52;
    preview.className = 'h-12 w-28 shrink-0 rounded-lg bg-sky-950';
    preview.setAttribute('aria-hidden', 'true');
    const previewCtx = preview.getContext('2d');
    previewCtx.translate(60, 26);
    drawPreview(previewCtx);
    const text = document.createElement('div');
    const name = document.createElement('div');
    name.className = 'text-sm font-bold text-slate-100';
    name.textContent = title;
    const detail = document.createElement('div');
    detail.className = 'text-xs text-slate-400';
    detail.textContent = description;
    text.append(name, detail);
    row.append(preview, text);
    fishGuideList.append(row);
    return text;
}
const speciesHourLabels = new Map();
const speciesRouteLabels = new Map();
for (const [species, description] of Object.entries(fishGuideDescriptions)) {
    const text = addGuideRow(SPECIES_CONFIG[species].name, description, previewCtx => {
        previewCtx.scale(3.2, 3.2);
        drawFish(previewCtx, species);
    });
    const hours = document.createElement('div');
    hours.className = 'text-xs font-semibold';
    const route = document.createElement('div');
    route.className = 'text-xs text-slate-300';
    text.append(hours, route);
    speciesHourLabels.set(species, hours);
    speciesRouteLabels.set(species, route);
}
const dangerTitle = document.createElement('p');
dangerTitle.className = 'text-xs text-amber-200';
dangerTitle.textContent = 'Tehlikeli tür · Yakınında ağ çevirme, sonarda üçgenle görünür';
fishGuideList.append(dangerTitle);
for (const { name, description } of Object.values(PREDATORS)) {
    addGuideRow(name, description, previewCtx => {
        previewCtx.scale(1.35, 1.35);
        drawPredator(previewCtx);
    });
}
function renderSpeciesHours() {
    const clock = hour => `${String(hour).padStart(2, '0')}.00`;
    for (const [species, label] of speciesHourLabels) {
        const [start, end] = roomRules.speciesHours[species];
        const active = roomRules.speciesActivity(species, gameNow()) > 0;
        label.textContent = `En iyi saat ${clock(start)}–${clock(end)}${active ? ' · şimdi hareketli' : ''}`;
        label.style.color = active ? '#fde68a' : '#bae6fd';
    }
}
function renderMigrationRoutes() {
    for (const [species, label] of speciesRouteLabels) {
        label.replaceChildren('Göç: ', ...migrationRoute(species).flatMap(({ month, area, now }, index) => {
            const stop = document.createElement(now ? 'b' : 'span');
            stop.textContent = `${month} ${area.name}${now ? ' (şimdi)' : ''}`;
            if (now) stop.style.color = '#fde68a';
            return index ? [' · ', stop] : [stop];
        }));
    }
}
const guideTabs = document.getElementById('guideTabs');
function selectGuideTab(tab) {
    for (const button of guideTabs.children) button.setAttribute('aria-pressed', String(button.dataset.guideTab === tab));
    for (const panel of fishGuideModal.querySelectorAll('[data-guide-panel]')) panel.hidden = panel.dataset.guidePanel !== tab;
    renderSpeciesHours();
    renderMigrationRoutes();
    renderLogbook();
    renderMoonCalendar();
}
guideTabs.addEventListener('click', event => {
    const tab = event.target.closest('[data-guide-tab]')?.dataset.guideTab;
    if (tab) selectGuideTab(tab);
});
function closeFishGuide() {
    fishGuideModal.classList.add('hidden');
    document.getElementById('hudMenuToggle').focus();
}
fishGuideBtn.addEventListener('click', () => {
    resetJoystick();
    selectGuideTab('guide');
    fishGuideModal.classList.remove('hidden');
    closeFishGuideBtn.focus();
});
closeFishGuideBtn.addEventListener('click', closeFishGuide);
fishGuideModal.addEventListener('click', event => {
    if (event.target === fishGuideModal) closeFishGuide();
});
document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !fishGuideModal.classList.contains('hidden')) closeFishGuide();
});
