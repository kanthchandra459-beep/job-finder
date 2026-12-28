// h('div.class', {attrs}, ...children). Text is always added as text, never as HTML.
export function h(sel, props = {}, ...kids) {
  if (props instanceof Node || typeof props !== 'object' || Array.isArray(props) || props === null) { kids.unshift(props); props = {}; }
  const [tag, ...cls] = sel.split('.'); const el = document.createElement(tag); if (cls.length) el.className = cls.join(' ');
  for (const [k, v] of Object.entries(props)) {
    if (v === false || v == null) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'value' || k === 'checked') el[k] = v;
    else if (k === 'style') el.style.cssText = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat(9).filter((x) => x !== null && x !== undefined && x !== false).map((x) => (x instanceof Node ? x : String(x))));
  return el;
}
export async function api(path, { method = 'GET', body, raw } = {}) {
  let r;
  try { r = await fetch(`/api${path}`, { method, headers: { 'x-job-finder': '1', ...(raw ? { 'content-type': 'application/octet-stream' } : body ? { 'content-type': 'application/json' } : {}) }, body: raw || (body && JSON.stringify(body)) }); }
  catch { throw new Error('Job Finder is not answering. Check that it is still running.'); }
  const data = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error(data.error || 'Something went wrong.'); e.status = r.status; throw e; }
  return data;
}
let timer;
export function toast(msg) { const t = document.getElementById('toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(timer); timer = setTimeout(() => t.classList.remove('on'), 5000); }
// Runs work from a button: disabled while it runs, and errors are shown.
export const act = (fn, busy) => async (e) => {
  e.preventDefault?.(); const b = e.submitter || e.currentTarget; const old = [...b.childNodes]; const isBtn = b.tagName === 'BUTTON';
  if (isBtn) { b.disabled = true; if (busy) b.textContent = busy; }
  try { await fn(e); } catch (err) { toast(err.message); } finally { if (isBtn && b.isConnected) { b.disabled = false; b.replaceChildren(...old); } }
};
export const link = (url, ...kids) => (/^https:\/\//.test(url || '') ? h('a', { href: url, target: '_blank', rel: 'noopener noreferrer' }, ...kids) : h('span', ...kids));
export const field = (label, input, hint) => h('label.f', label, hint && h('span.hint', hint), input);
export function dialog(...kids) { const d = h('dialog', ...kids); document.body.append(d); d.addEventListener('close', () => d.remove()); d.showModal(); return d; }
