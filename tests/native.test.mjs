import assert from 'node:assert/strict';
import { test } from 'node:test';
import { materialFor } from '../delivery/materials.mjs';
import { profile, declaredPriority, placementPlan } from '../profiles/plans.mjs';
import { Archive } from '../press/archive.mjs';
import { buildLayoutRecord, visibilityText } from '../press/layout-record.mjs';
import { renderPrint } from '../press/print.mjs';
import { listenPress } from '../server/app.mjs';

test('刊物配方给出带边界的本机交付条件', () => {
  const narrow = profile({ preset: 'narrow', intent: 'artwork' });
  assert.equal(narrow.paper, 'narrow');
  assert.equal(narrow.heroDelay, 850);
  assert.equal(declaredPriority(narrow.intent, 'hero'), 'high');
  assert.throws(() => profile({ slots: 0 }), RangeError);
  assert.equal(placementPlan(profile({ preset: 'shared' })).length, 2);
});

test('自有图稿提供实际尺寸和指定样式类型', () => {
  const recipe = profile({ preset: 'narrow' });
  const image = materialFor(recipe, 'hero', 'hero-narrow');
  assert.equal(image.contentType, 'image/svg+xml; charset=utf-8');
  assert.match(image.parts[0].toString(), /width="360" height="480"/);
  assert.match(materialFor(recipe, 'style', '').parts[0].toString(), /--editorial-accent/);
});

test('存签归档按值持有证据并有正常查阅入口', () => {
  const archive = new Archive();
  const entry = {
    id: 'proof-native',
    token: 'native1',
    savedAt: new Date().toISOString(),
    composition: { masthead: '样刊', title: '本机签样' },
    selection: { plan: '试印', paperLabel: '宽版', mode: 'single' }
  };
  archive.save(entry);
  entry.composition.title = '另一条';
  assert.equal(archive.open('proof-native').composition.title, '本机签样');
  assert.equal(archive.list()[0].token, 'native1');
});

test('回环 HTTP 入口交付真实正文并记下服务器时序', async t => {
  const press = await listenPress();
  t.after(press.close);
  const page = await fetch(press.url);
  assert.match(await page.text(), /首屏印务室/);
  const created = await fetch(`${press.url}/api/runs`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ draftDelay: 60 })
  });
  assert.equal(created.status, 201);
  const run = await created.json();
  const received = await fetch(`${press.url}/assets/${run.token}/draft`);
  assert.match(received.headers.get('server-timing'), /wait;dur=60/);
  assert.match(await received.text(), /press:draft/);
  const ledger = await fetch(`${press.url}/api/runs/${run.token}/ledger`).then(response => response.json());
  assert.equal(ledger.records[0].role, 'draft');
  assert.ok(ledger.records[0].completed >= ledger.records[0].dispatched + 55);
});

function layoutSample(at, styleReady, overrides = {}) {
  const state = visible => ({ visible, text: '样张' });
  return {
    at,
    styleReady,
    copyReady: true,
    geometry: {
      width: 980,
      height: 640,
      paper: 'wide',
      headline: state(true),
      deck: state(true),
      lead: state(true),
      ...overrides
    }
  };
}

test('版面记录分别留出样式到达前后的读稿状态', () => {
  const beforeOnly = buildLayoutRecord({
    styleReady: false,
    readableAt: 60,
    samples: [layoutSample(60, false), layoutSample(240, false)]
  });
  assert.equal(beforeOnly.styleAt, null);
  assert.deepEqual(beforeOnly.summary.map(item => [item.label, item.before, item.after]), [
    ['标题', true, null],
    ['短导语', true, null],
    ['首段', true, null]
  ]);
  assert.equal(visibilityText(null), '待核');

  const both = buildLayoutRecord({
    styleReady: true,
    readableAt: 60,
    samples: [
      layoutSample(60, false, { deck: { visible: false, text: '样张' } }),
      layoutSample(410, false, { deck: { visible: false, text: '样张' } }),
      layoutSample(910, true, { deck: { visible: false, text: '样张' } })
    ]
  });
  assert.equal(both.styleAt, 910);
  assert.deepEqual(both.summary.map(item => [item.label, item.before, item.after]), [
    ['标题', true, true],
    ['短导语', false, false],
    ['首段', true, true]
  ]);
});

test('打印校样按本轮纸幅完整印出标题、短导语、首段并附版面记录', () => {
  const proof = {
    id: 'sheet-market-bulletin-native',
    token: 'native2',
    savedAt: new Date().toISOString(),
    edition: 'market-bulletin',
    recipe: profile({ preset: 'slowstyle', paper: 'narrow' }),
    selection: { paperLabel: '窄版', plan: '慢样式 / 市集简讯 / 窄版 / 均衡交付', mode: 'single', cutoffAt: 900 },
    composition: {
      masthead: '市集简讯',
      title: '北门日市换季布展',
      deck: '新摊位分布、排队入口与布展当日通行。',
      lead: '北门入口周日七点开放。',
      blocks: ['布展期间保留中间直行通道。']
    },
    placements: [],
    resources: { browser: [], local: [] },
    geometry: { width: 390, height: 650 },
    layout: buildLayoutRecord({
      styleReady: true,
      readableAt: 70,
      samples: [layoutSample(70, false), layoutSample(960, true)]
    })
  };
  const html = renderPrint(proof);
  assert.match(html, /<h1>北门日市换季布展<\/h1>/);
  assert.match(html, /proof-deck[^>]*>新摊位分布/);
  assert.match(html, /proof-lead[^>]*>北门入口周日七点开放/);
  assert.match(html, /本轮版面记录/);
  assert.match(html, /--proof-paper-width: 390px/);
  assert.match(html, /data-paper="narrow"/);
});

test('换纸幅或再开一轮时旧校样仍保留原来的版面记录', async t => {
  const press = await listenPress();
  t.after(press.close);
  const open = async (paper, { styleReady, at, samples }) => {
    const created = await fetch(`${press.url}/api/runs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ preset: 'slowstyle', paper })
    }).then(response => response.json());
    const trace = {
      at,
      readableAt: 60,
      styleReady,
      samples,
      document: { headline: '北门日市换季布展' },
      resourceTime: [],
      geometry: { width: paper === 'narrow' ? 390 : 980, height: 640 }
    };
    const response = await fetch(`${press.url}/api/proofs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: created.token, trace })
    });
    assert.equal(response.status, 201);
    return response.json();
  };
  const first = await open('wide', {
    styleReady: false,
    at: 740,
    samples: [layoutSample(70, false), layoutSample(740, false)]
  });
  const second = await open('narrow', {
    styleReady: true,
    at: 1200,
    samples: [layoutSample(70, false), layoutSample(1200, true)]
  });
  assert.notEqual(first.id, second.id);
  const stored = await fetch(`${press.url}/api/proofs/${first.id}`).then(response => response.json());
  assert.equal(stored.selection.paperLabel, '宽版');
  assert.equal(stored.layout.styleAt, null);
  assert.ok(stored.layout.summary.every(item => item.before === true && item.after === null));
  const later = await fetch(`${press.url}/api/proofs/${second.id}`).then(response => response.json());
  assert.equal(later.selection.paperLabel, '窄版');
  assert.equal(later.layout.styleAt, 1200);
});
