'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

const source = readFileSync(join(__dirname, '../client/src/game/notices.js'), 'utf8')
    .replace(/^import .*$/gm, '').replace(/^export /gm, '');
const load = (store = {}) => new Function('LESSONS_PREFERENCE', 'readPreference', 'writePreference',
    `${source}; return { announce, updateNotices, currentNotice, resetNotices };`)(
    'lessons', key => store[key] ?? null, (key, value) => { store[key] = value; });
const shown = notices => notices.currentNotice()?.lines.join('|') ?? null;

test('notices show one at a time, urgent first, and skip what is no longer true', () => {
    const notices = load();
    let stormy = true;
    notices.announce('info', () => 'bilgi', {});
    notices.announce('stale', () => null, { urgent: true });
    notices.announce('storm', () => 'eski', { urgent: true });
    notices.announce('storm', () => stormy ? 'fırtına' : null, { urgent: true });
    notices.announce('sos', () => 'imdat', { urgent: true });
    const order = [];
    for (let i = 0; i < 4; i++) {
        notices.updateNotices(i ? 4 : 0);
        order.push(shown(notices));
    }
    assert.deepEqual(order, ['fırtına', 'imdat', 'bilgi', null]);
});

test('lessons count only when shown and stop for good after three times', () => {
    const store = {};
    let notices = load(store), times = 0;
    const teach = () => {
        notices.announce('night', () => 'gece', { lesson: true });
        notices.updateNotices(0);
        if (shown(notices)) times++;
        notices.updateNotices(4);
    };
    notices.announce('night', () => null, { lesson: true });
    notices.updateNotices(0);
    teach();
    teach(); // hemen ardından yinelenmez
    assert.equal(times, 1);
    for (let i = 0; i < 5; i++) {
        notices = load(store); // sayfa yenilense de sayı sürer
        teach();
    }
    assert.equal(times, 3);
});
