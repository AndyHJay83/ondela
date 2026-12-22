/* A small message line between pages. Add ?k=name to both addresses to use a separate line. */
const Link = (() => {
  const k = (new URLSearchParams(location.search).get('k') || 'main').replace(/[^a-z0-9]/gi, '').slice(0, 24).toLowerCase();
  const base = 'https://ntfy.sh/h100-q7x2mf94-' + k, opened = Math.floor(Date.now() / 1000);
  const send = (m, tries = 4) => fetch(base, { method: 'POST', body: JSON.stringify(m), keepalive: true })
    .then(r => { if (!r.ok) throw 0; }).catch(() => { if (tries > 1) setTimeout(() => send(m, tries - 1), 1500); });
  function listen(fn) {
    let es, last = opened; const seen = new Set();
    const open = () => {
      es?.close(); es = new EventSource(`${base}/sse?since=${last}`);
      es.onmessage = e => { try { const d = JSON.parse(e.data); if (d.event !== 'message' || seen.has(d.id)) return; seen.add(d.id); last = d.time; fn(JSON.parse(d.message)); } catch (x) {} };
      es.onerror = () => { if (es.readyState === 2) setTimeout(open, 2000); };
    };
    open(); document.addEventListener('visibilitychange', () => { if (!document.hidden) open(); });
  }
  return { send, listen };
})();
