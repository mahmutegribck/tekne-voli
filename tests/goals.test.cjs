'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { atPort, config, placeBoat, playerRules } = require('./game-rules.cjs');

const source = readFileSync(join(__dirname, '../client/src/game/goals.js'), 'utf8').replace(/^import .*$/gm, '').replace(/^export /gm, '');
const element = { addEventListener() {} };
const { nextPurchase } = new Function('document', 'playerRules', 'ENGINE_CATALOG', 'boatModels', `${source}; return { nextPurchase };`)(
    { getElementById: () => element }, playerRules, config.engines, config.boats);

test('following the goal line, every purchase is accepted at its shown price until the fleet is complete', () => {
    const state = playerRules.initialState(0);
    placeBoat({ state }, atPort('yard'));
    let goal, steps = 0;
    while ((goal = nextPurchase(state))) {
        state.score = goal.cost;
        playerRules.runCommand(state, goal.type, goal.args, 0);
        assert.equal(state.score, 0, goal.name);
        assert.ok(++steps < 50, 'the goal must change after it is bought');
    }
    assert.equal(state.highestOwnedBoatLength, playerRules.MAX_BOAT_LENGTH);
});
