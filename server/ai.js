// AI provider layer for Storm. Free options, picked in this order:
//   1. Google Gemini   GEMINI_API_KEY   free key at https://aistudio.google.com/apikey (reads reference images)
//   2. Groq            GROQ_API_KEY     free key at https://console.groq.com/keys
//   3. Any OpenAI-compatible API (OpenRouter, Together, a local Ollama…)
//                      STORM_API_BASE + STORM_API_KEY + STORM_MODEL
//   4. Pollinations    no key needed (rate limited, best effort)
// If every provider fails, Storm falls back to a built-in outline so the feature
// still works offline. Keys stay on the server and are never sent to the browser.

const TIMEOUT_MS = Number(process.env.STORM_TIMEOUT_MS || 90000);

function providers() {
  const list = [];
  if (process.env.GEMINI_API_KEY)
    list.push({
      id: 'gemini',
      label: 'Google Gemini',
      vision: true,
      base: process.env.GEMINI_BASE_URL || 'https://generativelanguage.googleapis.com/v1beta',
      key: process.env.GEMINI_API_KEY,
      models: (process.env.GEMINI_MODEL || 'gemini-3.6-flash,gemini-2.5-flash').split(',').map((s) => s.trim()).filter(Boolean),
    });
  if (process.env.GROQ_API_KEY)
    list.push({
      id: 'groq',
      label: 'Groq',
      kind: 'openai',
      vision: false,
      base: process.env.GROQ_BASE_URL || 'https://api.groq.com/openai/v1',
      key: process.env.GROQ_API_KEY,
      models: (process.env.GROQ_MODEL || 'llama-3.3-70b-versatile').split(','),
    });
  if (process.env.STORM_API_BASE)
    list.push({
      id: 'custom',
      label: process.env.STORM_API_LABEL || 'Custom AI',
      kind: 'openai',
      vision: process.env.STORM_API_VISION === '1',
      base: process.env.STORM_API_BASE.replace(/\/$/, ''),
      key: process.env.STORM_API_KEY || '',
      models: (process.env.STORM_MODEL || 'gpt-4o-mini').split(','),
    });
  if (process.env.STORM_DISABLE_POLLINATIONS !== '1')
    list.push({
      id: 'pollinations',
      label: 'Pollinations (free, no key)',
      kind: 'openai',
      vision: false,
      base: process.env.POLLINATIONS_API_KEY ? 'https://gen.pollinations.ai/v1' : 'https://text.pollinations.ai/openai',
      path: process.env.POLLINATIONS_API_KEY ? '/chat/completions' : '',
      key: process.env.POLLINATIONS_API_KEY || '',
      models: ['openai'],
    });
  return list;
}

function status() {
  const list = providers();
  const first = list[0];
  return {
    provider: first ? first.id : 'offline',
    label: first ? first.label : 'Offline outline',
    vision: !!(first && first.vision),
    keyed: !!(first && first.id !== 'pollinations'),
  };
}

async function postJSON(url, body, headers) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });
    const text = await res.text();
    if (!res.ok) {
      const err = new Error(`HTTP ${res.status}: ${text.slice(0, 300)}`);
      err.status = res.status;
      throw err;
    }
    return JSON.parse(text);
  } finally {
    clearTimeout(t);
  }
}

async function callGemini(p, model, { system, prompt, images }) {
  const parts = [{ text: prompt }];
  for (const img of images || []) parts.push({ inline_data: { mime_type: img.mime, data: img.data } });
  const json = await postJSON(
    `${p.base}/models/${encodeURIComponent(model)}:generateContent`,
    {
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: 'user', parts }],
      generationConfig: { temperature: 0.4, responseMimeType: 'application/json', maxOutputTokens: 16384 },
    },
    { 'x-goog-api-key': p.key }
  );
  const out = (json.candidates?.[0]?.content?.parts || []).map((x) => x.text || '').join('');
  if (!out) throw new Error('Empty response from Gemini');
  return out;
}

async function callOpenAI(p, model, { system, prompt, images }) {
  const content =
    p.vision && images && images.length
      ? [{ type: 'text', text: prompt }, ...images.map((img) => ({ type: 'image_url', image_url: { url: `data:${img.mime};base64,${img.data}` } }))]
      : prompt;
  const body = {
    model,
    temperature: 0.4,
    max_tokens: 8000,
    messages: [
      { role: 'system', content: system },
      { role: 'user', content },
    ],
  };
  if (p.id !== 'pollinations') body.response_format = { type: 'json_object' };
  else body.jsonMode = true;
  const json = await postJSON(`${p.base}${p.path ?? '/chat/completions'}`, body, p.key ? { Authorization: `Bearer ${p.key}` } : {});
  const out = json.choices?.[0]?.message?.content || '';
  if (!out) throw new Error('Empty response');
  return out;
}

// Pull the first JSON object out of a model reply (handles ```json fences and chatter).
function parseJSON(text) {
  const s = String(text || '').replace(/```(?:json)?/gi, '');
  const start = s.indexOf('{');
  const end = s.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('No JSON in reply');
  return JSON.parse(s.slice(start, end + 1));
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// Remember which model worked so follow-up calls skip ones that 404'd.
const goodModel = {};

// Ask the first working provider for JSON. Returns { data, provider } or throws.
// opts.only pins the provider (Storm's per-part calls stay on the one that planned).
async function generateJSON(req, opts = {}) {
  const errors = [];
  const list = providers().filter((p) => !opts.only || p.id === opts.only);
  for (const p of list) {
    const images = p.vision ? req.images : [];
    const models = goodModel[p.id] ? [goodModel[p.id], ...p.models.filter((m) => m !== goodModel[p.id])] : p.models;
    for (const model of models) {
      let attempt = 0;
      while (true) {
        try {
          const raw = p.id === 'gemini' ? await callGemini(p, model, { ...req, images }) : await callOpenAI(p, model, { ...req, images });
          const data = parseJSON(raw);
          goodModel[p.id] = model;
          return { data, provider: { id: p.id, label: p.label, model, vision: p.vision && images.length > 0 } };
        } catch (e) {
          // Free tiers rate-limit bursts: wait and try again a couple of times.
          const busy = e.status === 429 || e.status === 503 || e.status === 500;
          const badJson = e instanceof SyntaxError || /No JSON/.test(e.message);
          if ((busy || badJson) && attempt < 3) {
            attempt++;
            await sleep(busy ? 5000 * attempt : 300);
            continue;
          }
          errors.push(`${p.id}/${model}: ${e.message}`);
          break;
        }
      }
      // A missing model is worth retrying with the next one; anything else moves to the next provider.
      const last = errors[errors.length - 1] || '';
      if (!/HTTP 404|not found|does not exist|unsupported/i.test(last)) break;
    }
  }
  const err = new Error('No AI provider answered');
  err.details = errors;
  throw err;
}

module.exports = { generateJSON, status, providers, parseJSON };
