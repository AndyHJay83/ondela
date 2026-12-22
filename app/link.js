/* A small message line between pages. The number in the address, or ?k=number, picks the line. */
const Link = (() => {
  const k = (new URLSearchParams(location.search).get('k') || location.pathname.match(/\/(\d{4})\/?(?:index\.html)?$/)?.[1] || '1234').replace(/[^a-z0-9]/gi, '').slice(0, 24).toLowerCase();
  const base = 'https://ntfy.sh/h100-q7x2mf94-' + k, opened = Math.floor(Date.now() / 1000);
  const send = (m, tries = 4) => fetch(base + '/publish?message=' + encodeURIComponent(JSON.stringify(m)), { keepalive: true, cache: 'no-store' })
    .then(r => { if (!r.ok) throw 0; }).catch(() => { if (tries > 1) setTimeout(() => send(m, tries - 1), 1500); });
  let es;
  function listen(fn) {
    let last = opened; const seen = new Set();
    const open = () => {
      es?.close(); es = new EventSource(`${base}/sse?since=${last}`);
      es.onmessage = e => { try { const d = JSON.parse(e.data); if (d.event !== 'message' || seen.has(d.id)) return; seen.add(d.id); last = d.time; fn(JSON.parse(d.message)); } catch (x) {} };
      es.onerror = () => { if (es.readyState === 2) setTimeout(open, 2000); };
    };
    open(); document.addEventListener('visibilitychange', () => { if (!document.hidden) open(); });
  }
  return { send, listen, up: () => es?.readyState === 1 };
})();
