/* A small live line between pages, over several public message services at once in case one is down or blocked.
   The number in the address, or ?k=number, picks the line. */
const Link = (() => {
  const k = (new URLSearchParams(location.search).get('k') || location.pathname.match(/\/(\d{4})\/?(?:index\.html)?$/)?.[1] || '1234').replace(/[^a-z0-9]/gi, '').slice(0, 24).toLowerCase();
  const topic = 'h100/q7x2mf94tz/' + k, opened = Date.now(), seen = new Set(), enc = new TextEncoder(), dec = new TextDecoder();
  let hear = null, last = null;
  const text = s => { const b = enc.encode(s); return [b.length >> 8, b.length & 255, ...b]; };
  const pack = (type, body) => { const n = []; let l = body.length; do { let d = l % 128; l = l >> 7; n.push(l ? d | 128 : d); } while (l); return new Uint8Array([type, ...n, ...body]); };
  const take = raw => {
    try {
      const m = JSON.parse(raw); if (!hear || seen.has(m.id) || m.at < opened - 15000 || Date.now() - m.at > 600000) return;
      seen.add(m.id); hear(m);
    } catch (e) {}
  };
  const lines = ['wss://mqtt.eclipseprojects.io:443/mqtt', 'wss://broker.emqx.io:8084/mqtt', 'wss://broker.hivemq.com:8884/mqtt'].map(url => {
    const line = { ok: false, sent: null }; let ws, buf = [], ping, wait = 1000;
    line.push = () => {
      if (!last || !line.ok || line.sent === last.id) return;
      ws.send(pack(0x31, [...text(topic), ...enc.encode(JSON.stringify(last))])); line.sent = last.id;
    };
    line.open = () => {
      if (ws && ws.readyState < 2) return;
      try { ws = new WebSocket(url, 'mqtt'); } catch (e) { return; }
      const me = ws; me.binaryType = 'arraybuffer'; buf = [];
      me.onopen = () => me.send(pack(0x10, [...text('MQTT'), 4, 2, 0, 40, ...text('h' + Math.random().toString(36).slice(2, 14))]));
      me.onmessage = e => {
        buf.push(...new Uint8Array(e.data));
        while (buf.length > 1) {
          let len = 0, mul = 1, i = 1, b; do { if (i >= buf.length) return; b = buf[i++]; len += (b & 127) * mul; mul *= 128; } while (b & 128);
          if (buf.length < i + len) return;
          const type = buf[0] >> 4, body = buf.slice(i, i + len); buf = buf.slice(i + len);
          if (type === 2 && body[1] === 0) {
            line.ok = true; wait = 1000; if (hear) me.send(pack(0x82, [0, 1, ...text(topic), 0])); line.push();
            clearInterval(ping); ping = setInterval(() => me.readyState === 1 && me.send(new Uint8Array([0xC0, 0])), 25000);
          }
          if (type === 3) take(dec.decode(new Uint8Array(body.slice(2 + (body[0] << 8 | body[1])))));
        }
      };
      me.onclose = () => { if (me !== ws) return; line.ok = false; clearInterval(ping); setTimeout(line.open, wait); wait = Math.min(wait * 2, 15000); };
    };
    return line;
  });
  const web = { ok: false, es: null, url: 'https://ntfy.sh/' + topic.replace(/\//g, '-') };      // plain web route
  web.open = () => {
    if (!hear || web.es?.readyState < 2) return;
    web.es = new EventSource(web.url + '/sse?since=' + Math.floor(opened / 1000));
    web.es.onopen = () => web.ok = true; web.es.onerror = () => { web.ok = false; if (web.es.readyState === 2) setTimeout(web.open, 3000); };
    web.es.onmessage = e => { try { take(JSON.parse(e.data).message); } catch (x) {} };
  };
  web.push = () => fetch(web.url, { method: 'POST', mode: 'no-cors', keepalive: true, body: JSON.stringify(last) }).catch(() => {});
  const start = () => { lines.forEach(l => l.open()); web.open(); };
  document.addEventListener('visibilitychange', () => { if (!document.hidden) start(); });
  addEventListener('online', start);
  setTimeout(start, 0);
  return {
    send(m) { last = { ...m, id: Math.random().toString(36).slice(2, 10), at: Date.now() }; lines.forEach(l => l.push()); web.push(); start(); },
    listen(fn) { hear = fn; },
    up: () => lines.filter(l => l.ok).length + (web.ok ? 1 : 0)
  };
})();
