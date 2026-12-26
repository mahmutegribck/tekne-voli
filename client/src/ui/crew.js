// Oda paneli: davet bağlantısı, hazır işaretler ve bu girişte en çok balık alanların sıralaması.
import { canUseGameplayControls } from '../core/input.js';
import { playerState } from '../core/state.js';
import { captainRules } from '../game/captain.js';
import { sendSignal, SIGNAL_TEXTS } from '../game/signals.js';
import { formatKg } from '../game/units.js';
import { session } from '../net/session.js';

const crewToggle = document.getElementById('crewToggle');
const crewPanel = document.getElementById('crewPanel');
const crewList = document.getElementById('crewList');
const inviteBtn = document.getElementById('inviteBtn');

function setOpen(open) {
    crewPanel.classList.toggle('hidden', !open);
    crewToggle.setAttribute('aria-expanded', String(open));
    crewToggle.textContent = `Ekip ${open ? '▴' : '▾'}`;
    if (open) renderCrew();
}

// Saniyede bir çağrılır; tek oyunculu denizde düğme görünmez.
export function renderCrew() {
    const isRoom = Boolean(session.invitationCode);
    crewToggle.classList.toggle('hidden', !isRoom);
    if (!isRoom || crewPanel.classList.contains('hidden')) return;
    const crew = [{ name: 'Sen', level: captainRules.levelOf(playerState.captain.xp), landedKg: session.landedKg, own: true }, ...session.players]
        .sort((a, b) => b.landedKg - a.landedKg);
    crewList.replaceChildren(...crew.map(({ name, level, landedKg, own }) => {
        const row = document.createElement('li');
        row.dataset.own = String(Boolean(own));
        row.innerHTML = '<span></span><b></b>';
        row.firstChild.textContent = `${name} · Sv. ${level}`;
        row.lastChild.textContent = formatKg(landedKg);
        return row;
    }));
}

async function shareInvitation() {
    const url = new URL('?oda=' + session.invitationCode, document.baseURI).href;
    try {
        if (navigator.share) return await navigator.share({ title: 'Marmara Voli Avı', text: 'Odama katıl, birlikte avlanalım!', url });
        await navigator.clipboard.writeText(url);
        inviteBtn.textContent = '✓ Bağlantı kopyalandı';
        setTimeout(() => { inviteBtn.textContent = '🔗 Davet et'; }, 2500);
    } catch (error) {
        // Paylaşımdan vazgeçmek hata değildir. Pano yalnızca HTTPS'te ve aynı bilgisayarda çalışır.
        if (error.name !== 'AbortError') window.prompt('Bağlantıyı kopyala:', url);
    }
}

document.getElementById('crewSignals').append(...SIGNAL_TEXTS.map((text, id) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = text;
    button.addEventListener('click', () => {
        if (!canUseGameplayControls()) return;
        setOpen(false);
        void sendSignal(id);
    });
    return button;
}));
crewToggle.addEventListener('click', () => setOpen(crewPanel.classList.contains('hidden')));
inviteBtn.addEventListener('click', shareInvitation);
