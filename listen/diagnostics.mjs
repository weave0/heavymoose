// Optional, local-only playback diagnostics. Off by default. Nothing is uploaded: the listener can
// export the buffer as a file and choose to share it. Records only facts the browser exposes.
export const DIAG_KEY = 'gfv-listening-room-diag-v1';
export const DIAG_FORMAT = 'gfv-listening-room-diagnostics';
const MAX_EVENTS = 400;
const FIELD = /^[a-zA-Z][a-zA-Z0-9]{0,23}$/;
// Strip anything that could carry a URL, path or free text beyond a short token.
function clean(value) {
  if (value === null || typeof value === 'boolean') return value;
  if (typeof value === 'number') return Number.isFinite(value) ? Math.round(value * 100) / 100 : null;
  if (typeof value === 'string') return /[:/\\?#@]/.test(value) ? '[redacted]' : value.slice(0, 64);
  return undefined;
}
export function sanitize(data) {
  const out = {};
  for (const [k, v] of Object.entries(data || {})) {
    if (!FIELD.test(k)) continue;
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      const inner = {};
      for (const [k2, v2] of Object.entries(v)) { const c = clean(v2); if (FIELD.test(k2) && c !== undefined) inner[k2] = c; }
      out[k] = inner;
    } else { const c = clean(v); if (c !== undefined) out[k] = c; }
  }
  return out;
}
export function createDiagnostics({ storage = null, now = () => Date.now(), max = MAX_EVENTS, schedule = (fn, ms) => setTimeout(fn, ms), cancel = id => clearTimeout(id), flushDelayMs = 5000 } = {}) {
  let enabled = false, events = [], timer = null, seq = 0;
  try {
    const saved = JSON.parse(storage?.getItem(DIAG_KEY) || 'null');
    if (saved && typeof saved === 'object') {
      enabled = saved.enabled === true;
      events = Array.isArray(saved.events) ? saved.events.slice(-max) : [];
      seq = events.reduce((n, e) => Math.max(n, Number(e.n) || 0), 0);
    }
  } catch { /* unreadable storage: start empty */ }
  const write = () => { timer = null; try { storage?.setItem(DIAG_KEY, JSON.stringify({ enabled, events })); } catch { /* full or blocked */ } };
  // Debounced: never a synchronous storage write per event (keeps song transitions cheap).
  const later = () => { if (storage && timer === null) timer = schedule(write, flushDelayMs); };
  const api = {
    get enabled() { return enabled; },
    get size() { return events.length; },
    record(type, data) {
      if (!enabled || typeof type !== 'string' || !FIELD.test(type.replace(/-/g, ''))) return false;
      events.push({ n: ++seq, at: new Date(now()).toISOString(), type: type.slice(0, 32), ...sanitize(data) });
      if (events.length > max) events.splice(0, events.length - max);
      later(); return true;
    },
    setEnabled(on) { enabled = !!on; if (timer !== null) { cancel(timer); timer = null; } write(); },
    clear() { events = []; if (timer !== null) { cancel(timer); timer = null; } write(); },
    flush() { if (timer !== null) { cancel(timer); timer = null; } if (storage) write(); },
    exportData(meta = {}) { return { format: DIAG_FORMAT, version: 1, exportedAt: new Date(now()).toISOString(), ...sanitize(meta), enabled, events: events.slice() }; }
  };
  return api;
}
