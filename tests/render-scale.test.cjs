'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

const source = readFileSync(join(__dirname, '../client/src/core/render-scale.js'), 'utf8').replace(/^export /gm, '');
const createRenderScale = new Function(`${source}; return createRenderScale;`)();
const TARGET = 1000 / 60;

// Kare süresini ölçeğe göre veren sahte cihaz; ölçek değişimlerini döndürür.
function run(scale, seconds, frameMs, device = 3, target = TARGET, clock = { ts: 0 }) {
    const changes = [];
    const end = clock.ts + seconds * 1000;
    while (clock.ts < end) {
        clock.ts += frameMs(scale.get(device));
        if (scale.measure(clock.ts, target, device)) changes.push(scale.get(device));
    }
    return changes;
}

test('scene scale stays within 1.25x-2x and never exceeds the display', () => {
    const slow = createRenderScale();
    assert.deepEqual(run(slow, 30, () => 40), [1.75, 1.5, 1.25]);
    const fast = createRenderScale();
    assert.deepEqual(run(fast, 30, () => TARGET), []);
    assert.equal(fast.get(3), 2);
    const desktop = createRenderScale();
    assert.deepEqual(run(desktop, 30, () => 40, 1), []);
    assert.equal(desktop.get(1), 1);
});

test('scene scale recovers after a temporary slowdown', () => {
    const scale = createRenderScale(), clock = { ts: 0 };
    run(scale, 10, () => 40, 3, TARGET, clock);
    assert.equal(scale.get(3), 1.25);
    run(scale, 60, () => TARGET, 3, TARGET, clock);
    assert.equal(scale.get(3), 2);
});

test('failed raises are retried less and less often', () => {
    const changes = run(createRenderScale(), 600, scale => scale > 1.5 ? 33 : TARGET);
    assert.ok(changes.length < 16, `${changes.length} changes`);
    assert.equal(changes.at(-1), 1.5);
});

test('battery saver pace and pauses do not count as slowness', () => {
    assert.deepEqual(run(createRenderScale(), 30, () => 1000 / 30, 3, 1000 / 30), []);
    let frame = 0;
    assert.deepEqual(run(createRenderScale(), 60, () => ++frame % 20 ? TARGET : 5000), []);
});
