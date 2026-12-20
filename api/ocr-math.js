/* =========================================================
   Vercel Serverless Function: POST /api/ocr-math
   Mengubah potongan gambar rumus/lambang matematika menjadi
   teks simbol Unicode rapi menggunakan Gemini Vision API.

   Wajib atur Environment Variable di Vercel:
   GEMINI_API_KEY = <API key dari Google AI Studio>
   Opsional:
   GEMINI_MODEL   = gemini-2.5-flash (default dengan fallback)
   ========================================================= */

const MAX_BASE64_LENGTH = 2_500_000;
const ALLOWED_MIME_RE = /^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=\s]+)$/i;
const GEMINI_TIMEOUT_MS = 25_000;
let cachedWorkingModel = '';
let cachedAvailableModels = [];

const OCR_PROMPT = [
  'Kamu adalah OCR rumus dan lambang matematika yang sangat teliti.',
  'Tugasmu:',
  '1. Jika gambar berupa DIAGRAM, SEGITIGA, GRAFIK, PETA, FOTO, atau ilustrasi bukan sekadar teks/rumus matematika: balas PERSIS dengan satu kata: DIAGRAM',
  '2. Jika gambar berisi rumus, pecahan, akar, pangkat, simbol Yunani, atau angka/satuan matematika: salin HANYA hasilnya sebagai teks simbol Unicode yang bersih dan mudah dibaca.',
  '   Contoh format yang diinginkan:',
  '   - pecahan 1/6 pi -> 1/6 π',
  '   - pecahan 4pi/3 radian -> 4π/3 radian',
  '   - pecahan 17/13 -> 17/13',
  '   - akar 3 -> √3',
  '   - p kuadrat -> p²',
  '   - 10(akar 3 + 1) -> 10(√3 + 1)',
  '   - sin theta + cos phi -> sin θ + cos φ',
  '   - 15 derajat -> 15°',
  '3. JANGAN tambahkan tanda kutip, backtick, markdown, penjelasan, atau label huruf opsi (A/B/C/D/E) yang terpotong di tepi.'
].join('\n');

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Metode tidak diizinkan. Gunakan POST.' });
  }

  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) {
    return res.status(503).json({
      error: 'GEMINI_API_KEY belum diatur di Environment Variables Vercel.'
    });
  }

  try {
    let body = req.body;
    if (typeof body === 'string') {
      try {
        body = JSON.parse(body);
      } catch {
        return res.status(400).json({ error: 'Body JSON tidak valid.' });
      }
    }

    const imageDataUrl = body && typeof body.imageDataUrl === 'string' ? body.imageDataUrl.trim() : '';
    const match = imageDataUrl.match(ALLOWED_MIME_RE);
    if (!match) {
      return res.status(400).json({ error: 'Format gambar tidak valid (harus data URL PNG/JPEG/WEBP).' });
    }

    const mimeType = match[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : match[1].toLowerCase();
    const base64Data = match[2].replace(/\s+/g, '');
    if (!base64Data || base64Data.length > MAX_BASE64_LENGTH) {
      return res.status(413).json({ error: 'Ukuran gambar terlalu besar untuk dipindai.' });
    }

    const customModel = (process.env.GEMINI_MODEL || '').trim();
    const defaultList = ['gemini-2.5-flash-lite', 'gemini-2.5-flash', 'gemini-2.0-flash', 'gemini-flash-latest'];

    const triedModels = new Set();
    let lastStatus = 502;
    let lastDetail = 'Tidak ada model yang merespons.';
    let geminiData = null;

    async function fetchWithTimeout(url, options, timeoutMs = GEMINI_TIMEOUT_MS) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        return await fetch(url, { ...options, signal: controller.signal });
      } finally {
        clearTimeout(timer);
      }
    }

    async function tryModel(model) {
      if (!model || triedModels.has(model)) return false;
      triedModels.add(model);
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
      const generationConfig = {
        temperature: 0,
        maxOutputTokens: 160
      };
      // Matikan thinking untuk gemini-2.5 agar OCR rumus jauh lebih cepat
      if (/^gemini-2\.5-/i.test(model)) {
        generationConfig.thinkingConfig = { thinkingBudget: 0 };
      }

      let geminiRes;
      try {
        geminiRes = await fetchWithTimeout(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [
              {
                role: 'user',
                parts: [
                  { text: OCR_PROMPT },
                  {
                    inlineData: {
                      mimeType,
                      data: base64Data
                    }
                  }
                ]
              }
            ],
            generationConfig
          })
        });
      } catch (fetchErr) {
        lastStatus = 504;
        lastDetail = fetchErr && fetchErr.name === 'AbortError'
          ? `Timeout memanggil model ${model} (${GEMINI_TIMEOUT_MS / 1000}s).`
          : (fetchErr && fetchErr.message) || 'Koneksi ke Gemini gagal.';
        return false;
      }

      if (geminiRes.ok) {
        cachedWorkingModel = model;
        geminiData = await geminiRes.json();
        return true;
      }

      lastStatus = geminiRes.status;
      try {
        const errJson = await geminiRes.json();
        lastDetail = errJson?.error?.message || `HTTP ${geminiRes.status}`;
      } catch {
        const errText = await geminiRes.text().catch(() => '');
        lastDetail = errText.slice(0, 180) || `HTTP ${geminiRes.status}`;
      }
      console.error(`Gemini model ${model} error:`, geminiRes.status, lastDetail);
      return false;
    }

    async function discoverModels() {
      const listRes = await fetchWithTimeout(
        `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(apiKey)}`,
        {},
        8000
      );
      if (!listRes.ok) {
        lastStatus = listRes.status;
        lastDetail = `ListModels gagal (HTTP ${listRes.status}).`;
        return [];
      }
      const listJson = await listRes.json();
      const available = (listJson.models || [])
        .filter((m) => Array.isArray(m.supportedGenerationMethods) && m.supportedGenerationMethods.includes('generateContent'))
        .map((m) => String(m.name || '').replace(/^models\//, ''))
        .filter((name) => /^gemini-/i.test(name) && !/(?:embedding|imagen|veo|tts|audio|live|aqa|robotics|computer-use)/i.test(name));
      // Prioritaskan model flash & flash-lite
      available.sort((a, b) => {
        const score = (n) => (n.includes('flash') ? 0 : 1) + (n.includes('lite') ? -0.25 : 0);
        return score(a) - score(b);
      });
      return available;
    }

    const candidates = customModel
      ? [customModel]
      : (cachedWorkingModel
          ? [cachedWorkingModel, ...cachedAvailableModels.filter((m) => m !== cachedWorkingModel)]
          : (cachedAvailableModels.length > 0 ? cachedAvailableModels : defaultList));

    for (const model of candidates.slice(0, 5)) {
      const ok = await tryModel(model);
      if (ok) break;
      if (lastStatus !== 404 && lastStatus !== 503 && lastStatus !== 504) {
        break;
      }
    }

    // Jika belum berhasil dan bukan error auth/quota, segarkan daftar model langsung dari ListModels
    if (!geminiData && (lastStatus === 404 || lastStatus === 503 || lastStatus === 504) && !customModel) {
      try {
        const discovered = await discoverModels();
        if (discovered.length > 0) {
          cachedAvailableModels = discovered;
          for (const model of discovered.slice(0, 6)) {
            const ok = await tryModel(model);
            if (ok) break;
            if (lastStatus !== 404 && lastStatus !== 503 && lastStatus !== 504) break;
          }
        }
      } catch (listErr) {
        console.error('ListModels fallback error:', listErr);
        if (triedModels.size === 0) {
          lastDetail = (listErr && listErr.message) || 'Gagal memuat daftar model Gemini.';
        }
      }
    }

    if (!geminiData) {
      const clientStatus = lastStatus === 429 ? 429 : (lastStatus === 503 || lastStatus === 504 ? lastStatus : (lastStatus === 401 || lastStatus === 403 ? 403 : 502));
      return res.status(clientStatus).json({
        error: `Gemini API gagal (${lastStatus}): ${lastDetail}`
      });
    }

    const candidateText = geminiData?.candidates?.[0]?.content?.parts
      ?.map((p) => (typeof p.text === 'string' ? p.text : ''))
      .join('')
      .trim() || '';

    if (!candidateText) {
      return res.status(200).json({ isDiagram: true, text: '' });
    }

    const cleaned = candidateText.replace(/^```[\s\S]*?\n|```$/g, '').trim();
    if (/^DIAGRAM$/i.test(cleaned)) {
      return res.status(200).json({ isDiagram: true, text: '' });
    }

    return res.status(200).json({ isDiagram: false, text: cleaned });
  } catch (err) {
    console.error('OCR Math handler error:', err);
    return res.status(500).json({
      error: `Terjadi kesalahan saat memindai gambar rumus: ${err && err.message ? err.message : 'unknown'}`
    });
  }
};
