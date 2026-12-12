import { documentShell, escapeHtml, jsonData } from '../layout/markup.mjs';
import { papers, roleLabel } from '../profiles/catalog.mjs';
import { textItems, visibilityText } from './layout-record.mjs';

function renderAssets(proof) {
  return proof.placements.map(placement => {
    const src = `/paper-material/${proof.edition}/${placement.source}`;
    return `
  <figure class="proof-art" data-placement="${escapeHtml(placement.id)}" data-crop="${escapeHtml(placement.crop)}">
    <img src="${escapeHtml(src)}" alt="${escapeHtml(placement.label)}">
    <figcaption>${escapeHtml(placement.label)}</figcaption>
  </figure>`;
  }).join('');
}

function renderLine(line) {
  return `
    <li>
      <span>${escapeHtml(roleLabel(line.role))}</span>
      <span>${escapeHtml(line.initiator)}</span>
      <span>${escapeHtml(line.completion)} ms</span>
      <span>${escapeHtml(line.transfer)} B</span>
    </li>`;
}

function renderSummary(proof) {
  const rows = proof.resources.browser.map(renderLine).join('');
  const local = proof.resources.local.map(record => `
    <li>
      <span>${escapeHtml(roleLabel(record.role))} · 第 ${escapeHtml(record.requestId)} 次入线</span>
      <span>${escapeHtml(record.status)} · 线路 ${escapeHtml(record.lane)}</span>
      <span>${escapeHtml(record.completed ?? record.cancelled ?? '未结束')} ms</span>
    </li>`
  ).join('');
  return `
  <section class="evidence-summary" aria-label="签样证据">
    <h2>签样证据</h2>
    <dl class="proof-meta">
      <div><dt>轮次</dt><dd>${escapeHtml(proof.token)}</dd></div>
      <div><dt>存签</dt><dd><time datetime="${escapeHtml(proof.savedAt)}">${escapeHtml(proof.savedAt)}</time></dd></div>
      <div><dt>配方</dt><dd>${escapeHtml(proof.selection.plan)}</dd></div>
      <div><dt>采样截止</dt><dd>${escapeHtml(proof.selection.cutoffAt)} ms</dd></div>
      <div><dt>实际纸幅</dt><dd>${escapeHtml(proof.geometry.width)} × ${escapeHtml(proof.geometry.height)}</dd></div>
    </dl>
    <details>
      <summary>浏览器已收到的素材</summary>
      <ul class="proof-materials">${rows || '<li>本窗无已完成记录</li>'}</ul>
    </details>
    <details>
      <summary>配套印务交付记录</summary>
      <ul class="proof-materials">${local || '<li>本窗无交付记录</li>'}</ul>
    </details>
  </section>`;
}

function renderLayoutRecord(proof) {
  const record = proof.layout;
  if (!record || !record.summary) {
    return `
  <section class="proof-record" aria-label="本轮版面记录">
    <h2>本轮版面记录</h2>
    <p class="record-note">这份旧校样没有随附版面观测，首屏文字状态待核。</p>
  </section>`;
  }
  const rows = textItems.map(item => {
    const entry = record.summary.find(candidate => candidate.key === item.key) ?? {};
    return `
      <tr>
        <th scope="row">${escapeHtml(item.label)}</th>
        <td>${escapeHtml(visibilityText(entry.before))}</td>
        <td>${escapeHtml(visibilityText(entry.after))}</td>
      </tr>`;
  }).join('');
  const observations = record.observations.length
    ? record.observations.map(row => `
      <tr>
        <td>${escapeHtml(row.at)} ms</td>
        <td>${escapeHtml(row.paper ? `${row.paper} · ${row.width} × ${row.height}` : `${row.width} × ${row.height}`)}</td>
        <td>${row.styleReady ? '已用' : '等待'}</td>
        <td>${escapeHtml(visibilityText(row.headline))}</td>
        <td>${escapeHtml(visibilityText(row.deck))}</td>
        <td>${escapeHtml(visibilityText(row.lead))}</td>
      </tr>`).join('')
    : '<tr><td colspan="6">本轮没有可用的版面观测</td></tr>';
  const styleTime = Number.isFinite(record.styleAt) ? `${record.styleAt} ms` : '待核';
  const readTime = Number.isFinite(record.readableAt) ? `${record.readableAt} ms` : '待核';
  let styleNote;
  if (!record.measured) {
    styleNote = '本轮没有版面观测，三处文字在首屏是否可读待核。';
  } else if (Number.isFinite(record.styleAt)) {
    styleNote = '正式样式已在本轮收样前到达，前后两个阶段均有观测。';
  } else if (record.styleReadyAtCutoff) {
    styleNote = '正式样式在收样时已经生效，但逐次观测未覆盖到生效后的版面，样式到达后的文字状态待核。';
  } else {
    styleNote = '本轮收样时正式样式尚未到达，样式到达后的文字状态待核。';
  }
  return `
  <section class="proof-record" aria-label="本轮版面记录">
    <h2>本轮版面记录</h2>
    <dl class="record-meta">
      <div><dt>实测纸幅</dt><dd>${escapeHtml(proof.selection.paperLabel)} · ${escapeHtml(proof.geometry.width)} × ${escapeHtml(proof.geometry.height)}</dd></div>
      <div><dt>首读</dt><dd>${escapeHtml(readTime)}</dd></div>
      <div><dt>正式样式到达</dt><dd>${escapeHtml(styleTime)}</dd></div>
      <div><dt>正文排入</dt><dd>${escapeHtml(proof.layout.copyAt !== null && proof.layout.copyAt !== undefined ? `${proof.layout.copyAt} ms` : '待核')}</dd></div>
    </dl>
    <p class="record-note">${escapeHtml(styleNote)}</p>
    <table class="record-table">
      <caption>正式样式到达前后，三处文字是否在首屏可读</caption>
      <thead>
        <tr><th scope="col">文字</th><th scope="col">样式到达前</th><th scope="col">样式到达后</th></tr>
      </thead>
      <tbody>${rows}</tbody>
    </table>
    <div class="record-observations">
      <h3>逐次版面观测</h3>
      <table class="record-table">
        <thead>
          <tr><th scope="col">观测</th><th scope="col">纸幅</th><th scope="col">正式样式</th><th scope="col">标题</th><th scope="col">短导语</th><th scope="col">首段</th></tr>
        </thead>
        <tbody>${observations}</tbody>
      </table>
    </div>
  </section>`;
}

export function renderPrint(proof) {
  const { composition, edition, recipe } = proof;
  const body = composition.blocks.map(line => `<p>${escapeHtml(line)}</p>`).join('');
  const replay = new URLSearchParams({ replay: proof.id });
  const paper = papers[recipe.paper];
  const paperWidth = paper ? paper.width : proof.geometry.width;
  return documentShell({
    title: `${composition.masthead} — 签样交付页`,
    styles: ['/app/press/print.css'],
    bodyClass: 'proof',
    module: '/app/press/print-page.mjs',
    body: `
<nav class="proof-actions" aria-label="签样操作">
  <a href="/">返回印务室</a>
  <a id="replay-link" href="/?${escapeHtml(replay.toString())}">按配方试跑</a>
  <a href="/api/proofs/${escapeHtml(proof.id)}" download="${escapeHtml(proof.id)}.json">保存签样凭据</a>
  <button type="button" id="print">打印校样</button>
</nav>
<main class="proof-sheet" data-edition="${escapeHtml(edition)}" data-preset="${escapeHtml(recipe.preset)}"
  data-paper="${escapeHtml(recipe.paper)}" style="--proof-paper-width: ${escapeHtml(paperWidth)}px">
  <header>
    <p class="proof-masthead">${escapeHtml(composition.masthead)}</p>
    <h1>${escapeHtml(composition.title)}</h1>
    <p class="proof-deck">${escapeHtml(composition.deck)}</p>
    <p id="signed-lead" class="proof-lead">${escapeHtml(composition.lead)}</p>
  </header>
  ${renderAssets(proof)}
  <section class="proof-body" aria-label="正文">${body}</section>
  ${renderLayoutRecord(proof)}
  ${renderSummary(proof)}
</main>
${jsonData('proof-reference', { id: proof.id, edition: proof.edition })}
`
  });
}
