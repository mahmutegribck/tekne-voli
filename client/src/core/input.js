import { joystick } from './entities.js';
import { ensureAudio } from './sound.js';
import { gameState, playerState } from './state.js';
import { cutNet, triggerAction } from '../game/fishing.js';
import { soundHorn } from '../game/horn.js';
import { toggleLamp } from '../game/lamp.js';
import { LAYOUT_PREFERENCE, readPreference, writePreference } from '../storage.js';
import { actionBtn, captainDialog, cutNetBtn, fishGuideModal, personalHarbor, reserveDialog, settingsDialog, shopModal } from '../ui/dom.js';

const joystickZone = document.getElementById('joystickZone');
const joystickKnob = document.getElementById('joystickKnob');
const actionGroup = document.getElementById('actionGroup');
const layoutLeftJoyBtn = document.getElementById('layoutLeftJoyBtn');
const layoutRightJoyBtn = document.getElementById('layoutRightJoyBtn');
const savedLayout = readPreference(LAYOUT_PREFERENCE);
if (savedLayout === 'left-joy' || savedLayout === 'right-joy') gameState.preferredControlLayout = savedLayout;
export function applyControlLayout(layout) {
    playerState.controlLayout = layout === 'right-joy' ? 'right-joy' : 'left-joy';
    layoutLeftJoyBtn.setAttribute('aria-pressed', String(playerState.controlLayout === 'left-joy'));
    layoutRightJoyBtn.setAttribute('aria-pressed', String(playerState.controlLayout === 'right-joy'));
    if (playerState.controlLayout === 'left-joy') {
        joystickZone.classList.remove('right-5');
        joystickZone.classList.add('left-5');
        actionGroup.classList.remove('left-5', 'items-start');
        actionGroup.classList.add('right-5', 'items-end');

    } else {
        joystickZone.classList.remove('left-5');
        joystickZone.classList.add('right-5');
        actionGroup.classList.remove('right-5', 'items-end');
        actionGroup.classList.add('left-5', 'items-start');

    }
}

function chooseControlLayout(layout) {
    gameState.preferredControlLayout = layout;
    resetJoystick();
    applyControlLayout(layout);
    writePreference(LAYOUT_PREFERENCE, layout);
}
layoutLeftJoyBtn.addEventListener('click', () => chooseControlLayout('left-joy'));
layoutRightJoyBtn.addEventListener('click', () => chooseControlLayout('right-joy'));
applyControlLayout(gameState.preferredControlLayout);
const directionKeys = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'];
const heldDirectionKeys = new Set();

function handleJoystickStart(clientX, clientY, id) {
    if (gameState.isTowing) return;
    joystick.active = true;
    joystick.touchId = id;
    updateJoystickMove(clientX, clientY);
}

function updateJoystickMove(clientX, clientY) {
    const rect = joystickZone.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    setJoystickOffset(clientX - cx, clientY - cy);
}

function setJoystickOffset(dx, dy) {
    const compactControls = window.matchMedia('(max-width: 639px), (max-height: 500px)').matches;
    const maxDist = compactControls ? Math.min(joystick.maxDist, (joystickZone.clientWidth - joystickKnob.offsetWidth) / 2) : joystick.maxDist;
    const dist = Math.hypot(dx, dy);
    if (dist > maxDist) {
        dx = (dx / dist) * maxDist;
        dy = (dy / dist) * maxDist;
    }
    joystick.dx = dx / maxDist;
    joystick.dy = dy / maxDist;
    joystickKnob.style.transform = `translate(${dx}px, ${dy}px)`;
}

function updateKeyboardJoystick() {
    if (joystick.touchId !== null) return;
    const dx = Number(heldDirectionKeys.has('ArrowRight')) - Number(heldDirectionKeys.has('ArrowLeft'));
    const dy = Number(heldDirectionKeys.has('ArrowDown')) - Number(heldDirectionKeys.has('ArrowUp'));
    joystick.active = heldDirectionKeys.size > 0;
    setJoystickOffset(dx * joystick.maxDist, dy * joystick.maxDist);
}

function releasePointerJoystick() {
    joystick.touchId = null;
    updateKeyboardJoystick();
}

export function resetJoystick() {
    heldDirectionKeys.clear();
    releasePointerJoystick();
}

export function canUseGameplayControls() {
    return gameState.mode === 'PLAYING' && !gameState.isTowing && !gameState.patrolPending && !personalHarbor.open && !settingsDialog.open && !captainDialog.open && !reserveDialog.open
        && shopModal.classList.contains('hidden') && fishGuideModal.classList.contains('hidden');
}

joystickZone.addEventListener('touchstart', (e) => {
    e.preventDefault();
    ensureAudio();
    const t = e.changedTouches[0];
    handleJoystickStart(t.clientX, t.clientY, t.identifier);
}, { passive: false });

window.addEventListener('touchmove', (e) => {
    if (!joystick.active || joystick.touchId === null) return;
    for (const t of e.changedTouches) {
        if (t.identifier === joystick.touchId) {
            updateJoystickMove(t.clientX, t.clientY);
            break;
        }
    }
}, { passive: true });

function onTouchRelease(e) {
    if (!joystick.active || joystick.touchId === null) return;
    for (const t of e.changedTouches) {
        if (t.identifier === joystick.touchId) {
            releasePointerJoystick();
            break;
        }
    }
}
window.addEventListener('touchend', onTouchRelease);
// Sistem hareketi ya da bildirim dokunuşu keserse touchend gelmez.
window.addEventListener('touchcancel', onTouchRelease);

joystickZone.addEventListener('mousedown', (e) => {
    e.preventDefault();
    ensureAudio();
    handleJoystickStart(e.clientX, e.clientY, 'mouse');
});
window.addEventListener('mousemove', (e) => {
    if (joystick.active && joystick.touchId === 'mouse') updateJoystickMove(e.clientX, e.clientY);
});
window.addEventListener('mouseup', () => {
    if (joystick.touchId === 'mouse') releasePointerJoystick();
});

function onActionTrigger(e) {
    if (e) e.preventDefault();
    ensureAudio();
    if (!canUseGameplayControls()) return;
    triggerAction();
}
actionBtn.addEventListener('touchstart', onActionTrigger, { passive: false });
actionBtn.addEventListener('click', (e) => {
    onActionTrigger(e);
});

// Tarayıcı, joystick basılıyken ikinci parmak için click üretmez; düğmeyi dokunuşta kendimiz tetikleriz.
function onSecondFingerPress(event) {
    if (joystick.touchId === null) return;
    const button = event.target.closest('button');
    if (!button || button === actionBtn) return;
    event.preventDefault();
    button.click();
}
actionGroup.addEventListener('touchstart', onSecondFingerPress, { passive: false });
document.getElementById('zoomControls').addEventListener('touchstart', onSecondFingerPress, { passive: false });

cutNetBtn.addEventListener('click', () => {
    if (canUseGameplayControls()) cutNet();
});

window.addEventListener('keydown', (event) => {
    if (event.defaultPrevented || !canUseGameplayControls() || event.ctrlKey || event.altKey || event.metaKey) return;
    if (event.target.isContentEditable || event.target.closest?.('input, textarea, select, button, a, [role="button"]')) return;
    if (event.code === 'KeyF') {
        if (!event.repeat) toggleLamp();
        return;
    }
    if (event.code === 'KeyH') {
        if (!event.repeat) soundHorn();
        return;
    }
    const isAction = event.code === 'Space';
    if (!isAction && !directionKeys.includes(event.code)) return;
    event.preventDefault();
    if (event.repeat) return;
    if (isAction) {
        onActionTrigger();
    } else {
        ensureAudio();
        heldDirectionKeys.add(event.code);
        updateKeyboardJoystick();
    }
});
window.addEventListener('keyup', (event) => {
    if (heldDirectionKeys.delete(event.code)) updateKeyboardJoystick();
});
window.addEventListener('blur', resetJoystick);
