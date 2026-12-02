// First run and one-time notices (public/js/onboarding.js): which "What's new" notes are shown
// after an update, and which one-time tip fits the screen.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compareVersions, whatsNewVersion, nextTip, tipFlag, TIPS } from '../public/js/onboarding.js';
import { CATALOGS, LANGUAGES } from '../public/js/i18n.js';
import { isValid, resolve, resetAll } from '../public/js/settings.js';

test('versions are compared part by part, not as text', () => {
  assert.equal(compareVersions('1.9.0', '1.10.0'), -1);
  assert.equal(compareVersions('1.14.0', '1.13.1'), 1);
  assert.equal(compareVersions('1.14.0', '1.14.0'), 0);
  assert.equal(compareVersions('', '0.0.1'), -1, 'nothing seen is 0.0.0');
});

test('"What\'s new": the newest notes after the version seen, never ahead of the one running', () => {
  const notes = ['1.14.0', '1.15.0'];
  assert.equal(whatsNewVersion('1.13.1', '1.14.0', notes), '1.14.0', 'an update with notes');
  assert.equal(whatsNewVersion('', '1.14.0', notes), '1.14.0', 'an install from before 1.14 (nothing written down)');
  assert.equal(whatsNewVersion('1.14.0', '1.14.0', notes), null, 'already seen');
  assert.equal(whatsNewVersion('1.14.0', '1.14.1', notes), null, 'a small fix without notes says nothing');
  assert.equal(whatsNewVersion('1.13.1', '1.15.2', notes), '1.15.0', 'skipping versions shows the newest notes');
  assert.equal(whatsNewVersion('1.13.1', '1.13.5', notes), null, 'notes of a version not installed yet are not shown');
  assert.equal(whatsNewVersion('1.16.0', '1.15.0', notes), null, 'going back to an older version shows nothing');
});

test('every version with notes has them in both languages, as a list of sentences', () => {
  const versions = LANGUAGES.map(l => Object.keys(CATALOGS[l].news.notes).sort());
  assert.deepEqual(versions[0], versions[1]);
  for (const v of versions[0]) {
    assert.match(v, /^\d+\.\d+\.\d+$/);
    for (const l of LANGUAGES) {
      const list = CATALOGS[l].news.notes[v];
      assert.ok(Array.isArray(list) && list.length && list.every(s => typeof s === 'string' && s.trim()), `${l} ${v}`);
    }
  }
});

test('tips: one at a time, in order, only when useful, and never again once seen', () => {
  const none = {};
  assert.equal(nextTip(none, { moves: 0, chart: false }), null, 'an empty board needs no tip');
  assert.equal(nextTip(none, { moves: 1, chart: false }), null);
  assert.equal(nextTip(none, { moves: 12, chart: true }), 'wheel', 'the wheel first');
  assert.equal(nextTip({ tipWheelSeen: true }, { moves: 12, chart: true }), 'chart');
  assert.equal(nextTip({ tipWheelSeen: true }, { moves: 12, chart: false }), 'draw', 'the chart tip waits for a chart');
  assert.equal(nextTip({ tipWheelSeen: true, tipChartSeen: true, tipDrawSeen: true }, { moves: 12, chart: true }), null);
  for (const tip of TIPS) assert.equal(tipFlag(tip.id), tip.flag);
});

test('the notices are remembered in settings.json and survive "Reset all"', () => {
  assert.ok(isValid('seenVersion', '1.14.0'));
  assert.ok(!isValid('seenVersion', 'v1.14') && !isValid('seenVersion', 14) && !isValid('seenVersion', null));
  for (const tip of TIPS) assert.equal(resolve({})[tip.flag], false);
  const stored = { language: 'en', theme: 'light', seenVersion: '1.14.0', tipWheelSeen: true };
  assert.deepEqual(resetAll(stored), { language: 'en', seenVersion: '1.14.0', tipWheelSeen: true });
});
