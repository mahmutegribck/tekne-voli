import { resetJoystick } from '../core/input.js';
import { reserveRules } from '../game/reserves.js';
import { reserveDialog } from './dom.js';

const reserveTitle = document.getElementById('reserveTitle');
const reserveText = document.getElementById('reserveText');
const reserveCancelBtn = document.getElementById('reserveCancelBtn');
const reserveConfirmBtn = document.getElementById('reserveConfirmBtn');
let choices = null;

export function openReserveWarning({ reserve, fine, netInWater = false, onConfirm, onCancel }) {
    if (reserveDialog.open) return;
    resetJoystick();
    choices = { onConfirm, onCancel };
    reserveTitle.textContent = netInWater ? 'Ağın yasak alanda' : 'Burada av yasak';
    reserveText.textContent = `${reserve.name} ava kapalı. ${netInWater ? 'Ağla devam edersen' : 'Ağ atarsan'} %${Math.round(reserveRules.chance * 100)} ihtimalle Sahil Güvenlik'e yakalanırsın. Ceza bakiyenin %${Math.round(reserveRules.fineRate * 100)}'i: ${fine.toLocaleString('tr-TR')} TL.${netInWater ? ' Ağı toplarsan bu av boşa gider, ceza kesilmez.' : ''}`;
    reserveCancelBtn.textContent = netInWater ? 'Ağı topla' : 'Vazgeç';
    reserveConfirmBtn.textContent = netInWater ? 'Yine de devam et' : 'Yine de ağ at';
    reserveDialog.showModal();
}

function choose(name) {
    const action = choices?.[name];
    choices = null;
    reserveDialog.close();
    action?.();
}

reserveCancelBtn.addEventListener('click', () => choose('onCancel'));
reserveConfirmBtn.addEventListener('click', () => choose('onConfirm'));
// Esc ile kapatmak vazgeçmek sayılır.
reserveDialog.addEventListener('close', () => { if (!reserveDialog.open) choose('onCancel'); });
