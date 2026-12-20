/* =========================================================
   Vercel Serverless Function: POST /api/ocr-math
   Mengubah potongan gambar rumus/lambang matematika menjadi
   teks simbol Unicode rapi menggunakan Gemini Vision API.

   Wajib atur Environment Variable di Vercel:
   GEMINI_API_KEY = <API key dari Google AI Studio>
   Opsional:
   GEMINI_MODEL   = gemini-2.5-flash (default)
   ========================================================= */

const MAX_BASE64_LENGTH = 2_500_000;
const ALLOWED_MIME_RE = /^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=\s]+)$/i;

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

  const apiKey = process.env.GEMINI_API_KEY;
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

    const model = (process.env.GEMINI_MODEL || 'gemini-2.5-flash').trim();
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;

    const geminiRes = await fetch(endpoint, {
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
        generationConfig: {
          temperature: 0,
          maxOutputTokens: 160
        }
      })
    });

    if (!geminiRes.ok) {
      const errText = await geminiRes.text();
      console.error('Gemini API error:', geminiRes.status, errText);
      return res.status(502).json({
        error: `Gagal memanggil layanan AI Vision (status ${geminiRes.status}).`
      });
    }

    const data = await geminiRes.json();
    const candidateText = data?.candidates?.[0]?.content?.parts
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
    return res.status(500).json({ error: 'Terjadi kesalahan saat memindai gambar rumus.' });
  }
};
