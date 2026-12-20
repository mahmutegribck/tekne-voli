'use strict';

// The server and the canvas use the same fish positions to evaluate the net.
const roomRules = {
    fishPerSchool: 24,
    fishOffset(schoolId, index, spreadRadius) {
        const angle = index * 2.399963 + schoolId;
        const radius = spreadRadius * Math.sqrt((index + 0.5) / roomRules.fishPerSchool);
        return { angle, x: Math.cos(angle) * radius, y: Math.sin(angle) * radius };
    }
};

if (typeof module === 'object') module.exports = roomRules;
