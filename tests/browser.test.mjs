import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { listenPress } from '../server/app.mjs';
import { launchChromium, until } from './chromium.mjs';
import { inFrame, openDesk, selectRecipe, signCurrent, startRun } from './desk-driver.mjs';

async function openProof(channel, url, id) {
  const expected = new URL(url).pathname;
  await channel.go(url);
  return until(() => channel.evaluate(`(() => {
    if (location.pathname !== ${JSON.stringify(expected)}) return null;
    const ready = document.readyState === 'complete';
    const download = document.querySelector('.proof-actions a[download]');
    return ready && download
      && download.getAttribute('download') === ${JSON.stringify(`${id}.json`)}
      && document.querySelector('.proof-record') ? true : null;
  })()`), '签样页加载完成');
}

test('慢样式等待正式样式时宽窄两版都能读到标题、短导语和首段', async t => {
  const press = await listenPress();
  t.after(press.close);
  const browser = await launchChromium();
  t.after(browser.close);
  const { channel } = browser;
  t.diagnostic(browser.browser.product);

  await openDesk(channel, press.url);
  for (const paper of ['wide', 'narrow']) {
    await selectRecipe(channel, { preset: 'slowstyle', paper, intent: 'balanced', windowMs: 4000 });
    const token = await startRun(channel);
    // 正式样式到达前先取一次版面观测，确认等待期间文字可读。
    const waiting = await inFrame(channel, `(() => {
      const doc = Array.from(document.querySelectorAll('#frames iframe')).at(-1)?.contentDocument;
      if (!doc?.querySelector('#sheet')) return null;
      const win = doc.defaultView;
      const state = {};
      for (const id of ['headline', 'deck', 'lead']) {
        const element = doc.getElementById(id);
        const style = win.getComputedStyle(element);
        const box = element.getBoundingClientRect();
        state[id] = style.visibility === 'visible' && style.display !== 'none'
          && Number(style.opacity) !== 0 && box.height > 0;
      }
      return { styleReady: doc.documentElement.dataset.styleReady === 'yes', state };
    })()`, `读取 ${paper} 读稿区`);
    if (!waiting.styleReady) {
      assert.deepEqual(waiting.state, { headline: true, deck: true, lead: true },
        `正式样式等待期间 ${paper} 三处文字都应可读`);
    }
    await until(() => channel.evaluate(`(() => {
      const frame = Array.from(document.querySelectorAll('#frames iframe')).at(-1);
      return frame?.dataset.token === ${JSON.stringify(token)}
        && frame.contentDocument?.documentElement.dataset.styleReady === 'yes';
    })()`), `正式样式到达 · ${paper}`);
    await channel.evaluate("document.querySelector('[data-view=layout]').click()");
    const rows = await until(() => channel.evaluate(`(() => {
      const table = document.querySelector('#evidence table[aria-label="预览版面记录"]');
      if (!table) return null;
      const rows = [...table.querySelectorAll('tbody tr')].map(row => [...row.children].map(cell => cell.textContent.trim()));
      return rows.length && rows.some(row => row[2] === '已用') && rows.some(row => row[2] === '等待') ? rows : null;
    })()`), `版面记录 · ${paper}`);
    const waitingRows = rows.filter(row => row[2] === '等待');
    const settledRows = rows.filter(row => row[2] === '已用');
    assert.ok(waitingRows.length > 0, `${paper} 应有正式样式到达前的版面观测：${JSON.stringify(rows)}`);
    assert.ok(settledRows.length > 0, `${paper} 应有正式样式到达后的版面观测：${JSON.stringify(rows)}`);
    // 列：观测、纸幅、正式样式、标题、短导语、首段、…
    for (const row of [...waitingRows, ...settledRows]) {
      assert.deepEqual(row.slice(3, 6), ['在首屏', '在首屏', '在首屏'],
        `${paper} 三处文字应在首屏可读：${JSON.stringify(row)}`);
    }
  }
});

async function signAndOpen(channel, press, hold) {
  await startRun(channel);
  await delay(hold);
  const prior = new Set(await channel.evaluate(
    "[...document.querySelectorAll('#archive .record-link')].map(link => link.getAttribute('href'))"
  ));
  await until(() => channel.evaluate("!document.querySelector('#sign').disabled"), '出现可签样状态');
  await channel.click('#sign');
  const proofPath = await until(() => channel.evaluate(`(() => {
    const prior = new Set(${JSON.stringify([...prior])});
    const fresh = [...document.querySelectorAll('#archive .record-link')]
      .map(link => link.getAttribute('href')).find(href => href && !prior.has(href));
    return document.querySelector('#sign-note').textContent.startsWith('已存签') && fresh ? fresh : null;
  })()`), '出现本轮签样链接');
  const id = proofPath.split('/').at(-1);
  await openProof(channel, press.url + proofPath, id);
  return { id, proofPath };
}

test('打印校样按本轮纸幅完整印出三处文字并附版面记录', async t => {
  const press = await listenPress();
  t.after(press.close);
  const browser = await launchChromium();
  t.after(browser.close);
  const { channel } = browser;
  t.diagnostic(browser.browser.product);

  const printed = [];
  for (const [paper, hold] of [['wide', 300], ['narrow', 2000]]) {
    await openDesk(channel, press.url);
    await selectRecipe(channel, { preset: 'slowstyle', paper, intent: 'balanced', windowMs: 3000 });
    const { id, proofPath } = await signAndOpen(channel, press, hold);
    await channel.call('Emulation.setEmulatedMedia', { media: 'print' });
    const state = await channel.evaluate(`(() => {
      const read = selector => {
        const element = document.querySelector(selector);
        const style = getComputedStyle(element);
        const box = element.getBoundingClientRect();
        return { text: element.textContent.trim(), display: style.display, visibility: style.visibility, width: box.width };
      };
      const sheet = document.querySelector('.proof-sheet');
      const table = document.querySelector('.proof-record .record-table');
      return {
        paper: sheet.dataset.paper,
        sheetWidth: sheet.getBoundingClientRect().width,
        headline: read('.proof-sheet h1'),
        deck: read('.proof-deck'),
        lead: read('.proof-lead'),
        record: [...table.querySelectorAll('tbody tr')].map(row => [...row.children].map(cell => cell.textContent.trim())),
        styleNote: document.querySelector('.record-note').textContent
      };
    })()`);
    await channel.call('Emulation.setEmulatedMedia', { media: '' });
    printed.push({ paper, state, proofPath, id });
  }

  for (const { paper, state } of printed) {
    const width = paper === 'narrow' ? 390 : 980;
    assert.equal(state.paper, paper);
    assert.ok(state.sheetWidth <= width + 1, `${paper} 校样不超过本轮纸幅：${state.sheetWidth}`);
    for (const key of ['headline', 'deck', 'lead']) {
      assert.equal(state[key].display, 'block', `${paper} ${key} 应在打印页上排入`);
      assert.equal(state[key].visibility, 'visible', `${paper} ${key} 应可印出`);
      assert.ok(state[key].text.length > 0, `${paper} ${key} 应有文字`);
      assert.ok(state[key].width <= width, `${paper} ${key} 不超出纸幅`);
    }
    assert.equal(state.record.length, 3);
    assert.deepEqual(state.record.map(row => row[0]), ['标题', '短导语', '首段']);
  }
  // 宽版在样式到达前收样，样式到达后一栏应标待核；窄版样式到达后收样，前后都应可读。
  assert.ok(printed[0].state.record.every(row => row[1] === '可读' && row[2] === '待核'),
    printed[0].state.record);
  assert.match(printed[0].state.styleNote, /尚未到达|待核/);
  assert.ok(printed[1].state.record.every(row => row[1] === '可读' && row[2] === '可读'),
    printed[1].state.record);
});

test('Chromium 实际排版、资源竞争、签样与复跑入口', async t => {
  const press = await listenPress();
  t.after(press.close);
  const browser = await launchChromium();
  t.after(browser.close);
  const { channel } = browser;
  t.diagnostic(browser.browser.product);

  await openDesk(channel, press.url);
  const token = await startRun(channel);
  const hero = await inFrame(channel, "doc.querySelector('#cover-art').naturalWidth", '真实图稿到达');
  assert.equal(hero, 960);
  const resource = await inFrame(channel, `(() => {
    const roles = ['hero', 'draft', 'style'];
    const rows = win.performance.getEntriesByType('resource')
      .filter(row => roles.some(role => new URL(row.name).pathname.endsWith('/' + role)));
    if (!roles.every(role => rows.some(row => new URL(row.name).pathname.endsWith('/' + role)))) return null;
    return rows.map(row => ({ name: row.name, end: row.responseEnd, transfer: row.transferSize, protocol: row.nextHopProtocol }));
  })()`, '三项浏览器资源记录');
  for (const role of ['hero', 'draft', 'style']) {
    const row = resource.find(item => new URL(item.name).pathname.endsWith('/' + role));
    assert.ok(row.transfer > 0 && row.end > 0, role);
    assert.equal(row.protocol, 'http/1.1');
  }
  assert.ok(resource.every(row => new URL(row.name).pathname.includes(token)));
  const proofPath = await signCurrent(channel);
  const id = proofPath.split('/').at(-1);
  await openProof(channel, press.url + proofPath, id);
  const read = await channel.evaluate("document.querySelector('.proof-sheet h1')?.textContent");
  assert.match(read, /河岸/);
  const replay = await channel.evaluate("document.querySelector('#replay-link').href");
  await openDesk(channel, replay);
  assert.ok(await startRun(channel));
});
