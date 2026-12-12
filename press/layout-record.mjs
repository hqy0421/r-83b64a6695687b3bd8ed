export const textItems = Object.freeze([
  { key: 'headline', label: '标题' },
  { key: 'deck', label: '短导语' },
  { key: 'lead', label: '首段' }
]);

function observedState(geometry, key) {
  const state = geometry?.[key];
  return state ? Boolean(state.visible) : null;
}

function phaseReadable(rows, key) {
  if (!rows.length) {
    return null;
  }
  const states = rows.map(row => row[key]).filter(state => state !== null);
  if (!states.length) {
    return null;
  }
  return states.some(Boolean);
}

function roundTime(value) {
  return Number.isFinite(value) ? Math.max(0, Math.round(value)) : null;
}

/**
 * Freeze the layout observations of one run into the shape printed on a proof.
 * Each text item is reported separately for the phase before the formal style
 * arrives and the phase after it arrives. A missing phase stays `null` so the
 * printed proof can say 待核 instead of inventing a result.
 */
export function buildLayoutRecord(trace) {
  const observations = (Array.isArray(trace?.samples) ? trace.samples : [])
    .filter(row => row && row.geometry)
    .map(row => ({
      at: roundTime(row.at),
      width: row.geometry.width ?? null,
      height: row.geometry.height ?? null,
      paper: row.geometry.paper ?? '',
      styleReady: Boolean(row.styleReady),
      copyReady: Boolean(row.copyReady),
      headline: observedState(row.geometry, 'headline'),
      deck: observedState(row.geometry, 'deck'),
      lead: observedState(row.geometry, 'lead')
    }));
  const before = observations.filter(row => !row.styleReady);
  const after = observations.filter(row => row.styleReady);
  const styleAt = after.length ? after[0].at : null;
  const copyRow = observations.find(row => row.copyReady);
  return {
    observations,
    measured: observations.length > 0,
    readableAt: roundTime(trace?.readableAt),
    styleReadyAtCutoff: Boolean(trace?.styleReady),
    styleAt,
    copyAt: copyRow ? copyRow.at : null,
    summary: textItems.map(item => ({
      key: item.key,
      label: item.label,
      before: phaseReadable(before, item.key),
      after: phaseReadable(after, item.key)
    }))
  };
}

export function visibilityText(value) {
  if (value === true) {
    return '可读';
  }
  if (value === false) {
    return '不可读';
  }
  return '待核';
}
