const URL_ = 'https://ai.enuygun.com/mcp';
let session;
async function rpc(body) {
  const r = await fetch(URL_, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', ...(session && { 'Mcp-Session-Id': session }) }, body: JSON.stringify({ jsonrpc: '2.0', ...body }) });
  session = r.headers.get('mcp-session-id') || session;
  const t = await r.text();
  if (!r.ok) throw new Error('Enuygun HTTP ' + r.status);
  if (!t) return {};
  const msgs = t.trim().startsWith('{') ? [JSON.parse(t)] : t.split('\n').filter(l => l.startsWith('data:')).map(l => JSON.parse(l.slice(5)));
  const m = msgs.find(x => x.id === body.id) || {};
  if (m.error) throw new Error(m.error.message);
  return m.result || {};
}
async function tool(name, args) {
  session = undefined;
  await rpc({ id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'bilet-avcisi', version: '1.0' } } });
  await rpc({ method: 'notifications/initialized' });
  const r = await rpc({ id: 2, method: 'tools/call', params: { name, arguments: args } });
  const text = r.content?.find(c => c.type === 'text')?.text;
  if (r.isError) throw new Error(text || 'Arama hatası');
  return r.structuredContent || JSON.parse(text);
}
const walk = (o, f) => { if (o && typeof o === 'object') { f(o); Object.values(o).forEach(v => walk(v, f)); } };
const find = (o, re) => { let out; walk(o, x => { for (const [k, v] of Object.entries(x)) if (out === undefined && re.test(k) && typeof v !== 'object') out = v; }); return out; };
module.exports = async (req, res) => {
  try {
    const { from, to, date, id } = req.query;
    if (id) {
      const d = await tool('flight_allocate', { flight_ids: [id] });
      const url = find(d, /booking_?url|deep_?link|url/i);
      if (!/^https:\/\/([\w-]+\.)*enuygun\.com\//.test(url)) throw new Error('Bilet bağlantısı alınamadı');
      return res.redirect(302, url);
    }
    if (!from || !to || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return res.status(400).json({ error: 'Eksik bilgi' });
    const d = await tool('flight_search', { origin: from, destination: to, departure_date: date.split('-').reverse().join('.'), airlines: ['TK', 'PC', 'VF', 'XQ'], limit: 20 });
    const flights = [];
    walk(d, x => { if (x.enuid) flights.push({ id: x.enuid, price: Number(x.price_breakdown?.total), airline: find(x, /airline.*name|^airline$|carrier/i) || '', time: find(x, /depart.*(time|date)/i) || '' }); });
    flights.sort((a, b) => a.price - b.price);
    res.setHeader('Cache-Control', 's-maxage=300');
    res.json({ flights });
  } catch (e) { res.status(502).json({ error: e.message }); }
};
