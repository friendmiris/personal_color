// Vercel serverless function — AI personal color refinement (Gemini).
// Env: GEMINI_API_KEY (required), GEMINI_MODEL (optional, default gemini-2.5-flash)
// If the key is missing or anything fails, the client silently falls back to on-device analysis.
module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'method' });
  const key = process.env.GEMINI_API_KEY;
  if (!key) return res.status(200).json({ ok: false, configured: false });
  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body || {};
    const { image, hints, keys } = body;
    if (!image || typeof image !== 'string' || image.length > 1_500_000 || !Array.isArray(keys)) {
      return res.status(400).json({ ok: false, error: 'bad request' });
    }
    const model = process.env.GEMINI_MODEL || 'gemini-2.5-flash';
    const prompt =
`You are a professional Korean personal-color analyst. Look at the face photo and classify the person into exactly one of these 12 types:
${keys.join(', ')}

Judge skin undertone (warm/cool), skin lightness, chroma (clear vs muted) and contrast between skin, hair and eyes. Ignore makeup and background colors, and compensate for warm/cool lighting.
On-device measurements (each -1..1: warmth, lightness, chroma, contrast): ${JSON.stringify(hints?.f || [])}. On-device top guesses: ${JSON.stringify(hints?.local || [])}. Treat these only as hints.
Reply with JSON only: {"key": "<one of the 12 keys>", "reason": "<2 short Korean sentences explaining why, no medical claims>"}`;
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 12000);
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }, { inline_data: { mime_type: 'image/jpeg', data: image } }] }],
        generationConfig: { temperature: 0.2, responseMimeType: 'application/json' }
      }),
      signal: ctl.signal
    });
    clearTimeout(timer);
    if (!r.ok) return res.status(200).json({ ok: false, error: 'upstream ' + r.status });
    const j = await r.json();
    const txt = j?.candidates?.[0]?.content?.parts?.[0]?.text || '';
    const out = JSON.parse(txt.replace(/^```json|```$/g, '').trim());
    if (!keys.includes(out.key)) return res.status(200).json({ ok: false, error: 'invalid key' });
    return res.status(200).json({ ok: true, key: out.key, reason: String(out.reason || '').slice(0, 240) });
  } catch (e) {
    return res.status(200).json({ ok: false, error: 'failed' });
  }
};
