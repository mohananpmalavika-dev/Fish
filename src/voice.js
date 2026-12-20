const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const readline = require('node:readline');
const { spawn, execFileSync } = require('node:child_process');

const WORKER_SCRIPT = path.join(__dirname, '..', 'scripts', 'whisper_worker.py');
const PYTHON_BIN = process.env.PYTHON_BIN || 'python3';

let cachedLocalAvailability = null;
let workerProc = null;
let workerRl = null;
let workerQueue = Promise.resolve();
let pendingRequests = new Map();
let reqCounter = 0;

function normalizeAudioMime(mimeType) {
  const base = String(mimeType || 'audio/ogg').split(';')[0].trim().toLowerCase();
  if (['audio/ogg', 'audio/mpeg', 'audio/mp3', 'audio/wav', 'audio/webm', 'audio/mp4', 'audio/aac'].includes(base)) {
    return base === 'audio/mp3' ? 'audio/mpeg' : base;
  }
  return 'audio/ogg';
}

function mimeToExt(mimeType) {
  const clean = normalizeAudioMime(mimeType);
  if (clean === 'audio/mpeg') return '.mp3';
  if (clean === 'audio/wav') return '.wav';
  if (clean === 'audio/webm') return '.webm';
  if (clean === 'audio/mp4') return '.m4a';
  if (clean === 'audio/aac') return '.aac';
  return '.ogg';
}

function isLocalVoiceEngineAvailable() {
  if (process.env.DISABLE_LOCAL_VOICE === '1') return false;
  if (cachedLocalAvailability !== null) return cachedLocalAvailability;
  if (!fs.existsSync(WORKER_SCRIPT)) {
    cachedLocalAvailability = false;
    return false;
  }
  try {
    execFileSync(PYTHON_BIN, ['-c', 'import faster_whisper'], { stdio: 'ignore', timeout: 5000 });
    execFileSync('ffmpeg', ['-version'], { stdio: 'ignore', timeout: 5000 });
    cachedLocalAvailability = true;
  } catch {
    cachedLocalAvailability = false;
  }
  return cachedLocalAvailability;
}

function resetLocalAvailabilityCache() {
  cachedLocalAvailability = null;
}

function ensureWorker() {
  if (workerProc && !workerProc.killed) return workerProc;

  workerProc = spawn(PYTHON_BIN, [WORKER_SCRIPT], {
    stdio: ['pipe', 'pipe', 'pipe']
  });

  workerRl = readline.createInterface({ input: workerProc.stdout });
  workerRl.on('line', (line) => {
    try {
      const msg = JSON.parse(line);
      const entry = pendingRequests.get(msg.id);
      if (entry) {
        pendingRequests.delete(msg.id);
        clearTimeout(entry.timer);
        if (msg.ok) entry.resolve(msg);
        else entry.reject(new Error(msg.error || 'Local voice transcription failed'));
      }
    } catch {
      // Ignore non-JSON log lines
    }
  });

  workerProc.stderr.on('data', (chunk) => {
    const text = chunk.toString().trim();
    if (text && /error|traceback|exception/i.test(text)) {
      console.error('[VoiceWorker stderr]', text);
    }
  });

  workerProc.on('exit', (code) => {
    for (const [id, entry] of pendingRequests.entries()) {
      clearTimeout(entry.timer);
      entry.reject(new Error(`Voice worker exited (${code})`));
      pendingRequests.delete(id);
    }
    workerProc = null;
    workerRl = null;
  });

  return workerProc;
}

function runWorkerRequest(audioPath, prompt) {
  const job = () =>
    new Promise((resolve, reject) => {
      const proc = ensureWorker();
      const id = `v_${++reqCounter}`;
      const timer = setTimeout(() => {
        pendingRequests.delete(id);
        reject(new Error('Voice transcription timed out'));
      }, 45000);

      pendingRequests.set(id, { resolve, reject, timer });
      proc.stdin.write(`${JSON.stringify({ id, path: audioPath, prompt })}\n`);
    });

  // Serialize jobs through the single CTranslate2 model worker
  const next = workerQueue.then(job, job);
  workerQueue = next.catch(() => {});
  return next;
}

function parseVoiceJsonResponse(rawText) {
  const cleaned = String(rawText || '')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  try {
    const obj = JSON.parse(cleaned);
    return {
      transcript: String(obj.transcript || '').trim(),
      commandText: String(obj.command_text || obj.commandText || obj.transcript || '').trim()
    };
  } catch {
    return {
      transcript: cleaned,
      commandText: cleaned
    };
  }
}

/**
 * Normalizes spoken Malayalam / Manglish / English speech-to-text output
 * into crisp order or bot commands using 100% free local rules (no paid LLM needed).
 */
function normalizeTranscriptToCommand(transcript, fishList = []) {
  const raw = String(transcript || '').trim();
  if (!raw) return '';

  const lower = raw.toLowerCase().trim();

  // Common short confirmation / navigation commands
  if (/^(yes|yeah|yep|ok|okay|confirm|sheri|seri|athe|ശരി|അതെ|ഓക്കേ|ശരിയാണ്)\b[!.]*$/i.test(lower)) {
    return 'yes';
  }
  if (/(\bmenu\b|today'?s? fish|what fish|price list|rate card|innathe meen|മെനു|ഇന്നത്തെ മീൻ|ലിസ്റ്റ്|നിരക്ക്)/i.test(lower) && !/\d+\s*(kg|g|kilo|gram|₹|rs|rupee|രൂപ)/i.test(lower)) {
    if (!fishList.some((f) => [f.name_en, f.name_manglish, f.name_ml].some((n) => n && lower.includes(n.toLowerCase())))) {
      return 'menu';
    }
  }
  if (/^(clear|cancel order|reset cart|ക്ലിയർ|വേണ്ട)$/i.test(lower)) {
    return 'clear';
  }

  let s = raw;

  // Common Whisper phonetic variations for Kerala fish names -> canonical catalog spelling
  const phoneticFishMap = [
    [/\b(aila|ayala|iyla)\b/gi, 'ayila'],
    [/\b(matti|mati|matthi)\b/gi, 'mathi'],
    [/\b(naimeen|neimeen|naymeen|neimin|ney min)\b/gi, 'neymeen'],
    [/\b(chemeen|chemin|chemmin|semmeen)\b/gi, 'chemmeen'],
    [/\b(kari ?min|karimeen)\b/gi, 'karimeen'],
    [/\b(aavoli|avoly|aavoly)\b/gi, 'avoli'],
    [/\b(chura|chora)\b/gi, 'choora'],
    [/\b(natholi|netholy|nettholi)\b/gi, 'netholi'],
    [/\b(koonthal|kunthal)\b/gi, 'kanava']
  ];
  for (const [re, rep] of phoneticFishMap) {
    s = s.replace(re, rep);
  }

  // Spoken Malayalam & Manglish & English fractions/numbers -> numeric quantities
  const wordNumMap = [
    [/(ഒന്നരക്കിലോ|ഒന്നര\s*കിലോ|onnara\s*kilo|one and a? ?half\s*kilo|one & half\s*kg)/gi, '1.5 kg'],
    [/(രണ്ടരക്കിലോ|രണ്ടര\s*കിലോ|randara\s*kilo|two and a? ?half\s*kilo)/gi, '2.5 kg'],
    [/(ഒന്നര|onnara|one and a? ?half|one & half)/gi, '1.5'],
    [/(രണ്ടര|randara|two and a? ?half)/gi, '2.5'],
    [/(അരക്കിലോ|അര\s*കിലോ|ara\s*kilo|half\s*a?\s*kilo|half\s*kg)/gi, '0.5 kg'],
    [/(കാൽക്കിലോ|കാൽ\s*കിലോ|kaal\s*kilo|quarter\s*kilo|quarter\s*kg)/gi, '0.25 kg'],
    [/(മുക്കാൽക്കിലോ|മുക്കാൽ\s*കിലോ|mukkal\s*kilo|three quarter kilo)/gi, '0.75 kg'],
    [/\b(oru|onnu|one)\b(?=\s*(kg|kgs|kilo|kilos|gram|grams))/gi, '1'],
    [/ഒരു(?=\s*(കിലോ|ഗ്രാം))/g, '1'],
    [/\b(randu|rand|two)\b(?=\s*(kg|kgs|kilo|kilos))/gi, '2'],
    [/രണ്ട്(?=\s*കിലോ)/g, '2'],
    [/\b(moonnu|moonu|three)\b(?=\s*(kg|kgs|kilo|kilos))/gi, '3'],
    [/മൂന്ന്(?=\s*കിലോ)/g, '3'],
    [/\b(naalu|four)\b(?=\s*(kg|kgs|kilo|kilos))/gi, '4'],
    [/\b(anju|five)\b(?=\s*(kg|kgs|kilo|kilos))/gi, '5'],
    [/(അഞ്ഞൂറ്|anjooru|five hundred)\s*(g|gm|gram|grams|ഗ്രാം)?\b/gi, '500g'],
    [/(ഇരുനൂറ്റമ്പത്|irunootampathu|two hundred and fifty|two fifty)\s*(g|gm|gram|grams|ഗ്രാം)?\b/gi, '250g'],
    [/(നൂറുരൂപ|നൂറ്\s*രൂപ|nooru\s*roopa|hundred\s*rupees?)/gi, '₹100'],
    [/(ഇരുനൂറുരൂപ|ഇരുനൂറ്\s*രൂപ|irunooru\s*roopa|two hundred\s*rupees?)/gi, '₹200'],
    [/(മുന്നൂറുരൂപ|മുന്നൂറ്\s*രൂപ|munnooru\s*roopa|three hundred\s*rupees?)/gi, '₹300'],
    [/(അഞ്ഞൂറുരൂപ|അഞ്ഞൂറ്\s*രൂപ|anjooru\s*roopa|five hundred\s*rupees?)/gi, '₹500']
  ];
  for (const [re, rep] of wordNumMap) {
    s = s.replace(re, rep);
  }

  // Spoken words for units & rupees & cuts
  s = s
    .replace(/\b(kilo gram|kilograms?|kilos?)\b/gi, 'kg')
    .replace(/\b(grams?|gms?)\b/gi, 'g')
    .replace(/(രൂപയ്ക്ക്|രൂപയുടെ|രൂപ)\b/gi, '₹')
    .replace(/\b(rupees?|roopa|rs\.?)\b/gi, '₹')
    .replace(/(\d+(?:\.\d+)?)\s*₹(?=\s|$|[,.!?])/g, '₹$1')
    .replace(/\b(curry\s*cut|for curry|curry piece|കറി\s*കട്ട്)\b/gi, 'curry cut')
    .replace(/\b(fry\s*cut|for fry|fry piece|ഫ്രൈ\s*കട്ട്)\b/gi, 'fry cut')
    .replace(/\b(clean and cut|clean cheythu|cleaned)\b/gi, 'cleaned')
    .replace(/\s+/g, ' ')
    .trim();

  // Strip polite filler phrases so segments split cleanly
  s = s
    .replace(/\b(please|give me|i want|i need|send me|venam|tharu|thaa|venamayirunnu|വേണം|തരൂ|തരണം)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  return s || raw;
}

async function transcribeWithLocalWhisper(audioBuffer, mimeType, fishList) {
  const tmpFile = path.join(
    os.tmpdir(),
    `fc-voice-${Date.now()}-${Math.random().toString(36).slice(2, 8)}${mimeToExt(mimeType)}`
  );
  fs.writeFileSync(tmpFile, audioBuffer);

  try {
    const fishNames = fishList
      .filter((f) => f.is_available)
      .slice(0, 18)
      .map((f) => `${f.name_manglish || f.name_en} (${f.name_ml})`)
      .join(', ');

    const prompt = `FreshCatch Kerala Fish Stall order. Fish: ${fishNames}. Cuts: curry cut, fry cut, cleaned, whole. Weights: 1kg, 500g, 250g, rupees.`;
    const res = await runWorkerRequest(tmpFile, prompt);
    const transcript = String(res.transcript || '').trim();
    const commandText = normalizeTranscriptToCommand(transcript, fishList);
    return {
      enabled: true,
      engine: 'local-whisper',
      transcript,
      commandText
    };
  } finally {
    try {
      fs.unlinkSync(tmpFile);
    } catch {
      // ignore cleanup failure
    }
  }
}

async function transcribeWithGeminiFallback(audioBuffer, mimeType, fishList, apiKey) {
  const catalogLines = fishList
    .filter((f) => f.is_available)
    .map((f) => `#${f.code}: ${f.name_en} (${f.name_ml} / ${f.name_manglish}) — ₹${f.price_per_kg}/kg`)
    .join('\n');

  const prompt = [
    'You are listening to a customer WhatsApp voice note for a Kerala fish stall (may be in Malayalam, Manglish, or English).',
    'Available today:\n' + (catalogLines || 'Fish stock'),
    'Return ONLY valid JSON with two fields:',
    '1. "transcript": exact short transcript of what the customer said.',
    '2. "command_text": convert their intent into a clean text command:',
    '   - Weight order: "<code_or_name> <qty>kg/g <cut>" comma-separated.',
    '   - Money order: "<code_or_name> ₹<amount> <cut>".',
    '   - Menu/Confirm/Clear: "menu", "yes", or "clear".'
  ].join('\n');

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);

  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(
        apiKey
      )}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          contents: [
            {
              role: 'user',
              parts: [
                { text: prompt },
                {
                  inlineData: {
                    mimeType: normalizeAudioMime(mimeType),
                    data: audioBuffer.toString('base64')
                  }
                }
              ]
            }
          ],
          generationConfig: {
            temperature: 0.1,
            maxOutputTokens: 240,
            responseMimeType: 'application/json'
          }
        })
      }
    );
    clearTimeout(timer);

    if (!res.ok) {
      const errTxt = await res.text().catch(() => '');
      throw new Error(`Gemini audio HTTP ${res.status}: ${errTxt.slice(0, 120)}`);
    }

    const data = await res.json();
    const raw = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
    const parsed = parseVoiceJsonResponse(raw);
    return {
      enabled: true,
      engine: 'gemini-free',
      transcript: parsed.transcript,
      commandText: parsed.commandText
    };
  } catch (err) {
    clearTimeout(timer);
    throw err;
  }
}

async function transcribeAndInterpretVoice(audioBuffer, mimeType, fishList, settings = {}) {
  if (!audioBuffer || audioBuffer.length === 0) {
    return {
      enabled: isLocalVoiceEngineAvailable() || Boolean(String(settings.gemini_api_key || process.env.GEMINI_API_KEY || '').trim()),
      transcript: '',
      commandText: ''
    };
  }

  // Prefer 100% free self-hosted offline Whisper engine first (no external API or key needed)
  if (isLocalVoiceEngineAvailable()) {
    return transcribeWithLocalWhisper(audioBuffer, mimeType, fishList);
  }

  // Fallback only if user voluntarily configured a free Gemini key
  const apiKey = String(settings.gemini_api_key || process.env.GEMINI_API_KEY || '').trim();
  if (apiKey) {
    return transcribeWithGeminiFallback(audioBuffer, mimeType, fishList, apiKey);
  }

  return { enabled: false, transcript: '', commandText: '' };
}

module.exports = {
  normalizeAudioMime,
  parseVoiceJsonResponse,
  normalizeTranscriptToCommand,
  isLocalVoiceEngineAvailable,
  resetLocalAvailabilityCache,
  transcribeAndInterpretVoice
};
