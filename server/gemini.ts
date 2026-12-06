import { GoogleGenAI, Type } from '@google/genai';

export const GEMINI_TEXT_MODEL = 'gemini-4-hydrogen';
export const GEMINI_TTS_FLAGSHIP_MODEL = 'gemini-3.8-flash-tts';
export const GEMINI_TTS_LITE_MODEL = 'gemini-3.8-flash-lite-tts';

export const GEMINI_PREBUILT_VOICES = [
  { name: 'Kore', gender: 'Female' as const, label: 'Kore — Bright Studio (Female)' },
  { name: 'Puck', gender: 'Male' as const, label: 'Puck — Energetic Creator (Male)' },
  { name: 'Zephyr', gender: 'Female' as const, label: 'Zephyr — Warm Storyteller (Female)' },
  { name: 'Fenrir', gender: 'Male' as const, label: 'Fenrir — Deep Cinematic (Male)' },
  { name: 'Charon', gender: 'Male' as const, label: 'Charon — Crisp Documentary (Male)' },
];

export const GEMINI_VOICE_STYLES = [
  'Energetic, persuasive deal showcase host with crisp pacing',
  'Warm, upbeat viral short-form video creator',
  'Deep, cinematic trailer narrator with dramatic pauses',
  'Clear, authoritative tech and product reviewer',
  'Calm, engaging documentary storyteller',
];

const USER_AGENT_HEADERS = {
  'User-Agent': 'aistudio-build',
};

let cachedTextAi: GoogleGenAI | null = null;
let cachedTextAiKey = '';
let cachedTtsAi: GoogleGenAI | null = null;
let cachedTtsAiKey = '';

export function isGeminiConfigured(): boolean {
  return Boolean((process.env.GEMINI_API_KEY || '').trim());
}

function getTextAi(): GoogleGenAI {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured on the server.');
  }
  if (!cachedTextAi || cachedTextAiKey !== apiKey) {
    cachedTextAi = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: USER_AGENT_HEADERS },
    });
    cachedTextAiKey = apiKey;
  }
  return cachedTextAi;
}

function getTtsAi(): GoogleGenAI {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured on the server.');
  }
  // speechMetadata and speechConfig require v1beta (SDK 3.0+ defaults to v1).
  if (!cachedTtsAi || cachedTtsAiKey !== apiKey) {
    cachedTtsAi = new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
      httpOptions: { headers: USER_AGENT_HEADERS },
    });
    cachedTtsAiKey = apiKey;
  }
  return cachedTtsAi;
}

export function resolveGeminiVoiceName(voiceName?: string): string {
  const valid = new Set(GEMINI_PREBUILT_VOICES.map((v) => v.name));
  if (voiceName && valid.has(voiceName)) return voiceName;
  if (voiceName && /male/i.test(voiceName) && !/female/i.test(voiceName)) {
    return 'Puck';
  }
  return 'Kore';
}

export function resolveGeminiTtsModel(ttsServer?: string): string {
  if (ttsServer === 'gemini-3.8-flash-lite-tts') {
    return GEMINI_TTS_LITE_MODEL;
  }
  return GEMINI_TTS_FLAGSHIP_MODEL;
}

export function isGeminiTtsServer(ttsServer?: string): boolean {
  return (
    ttsServer === 'gemini-3.8-flash-tts' ||
    ttsServer === 'gemini-3.8-flash-lite-tts' ||
    ttsServer === 'gemini-tts'
  );
}

/**
 * Estimates WAV audio duration from a 24kHz 16-bit mono RIFF WAV buffer,
 * falling back to byte-rate header inspection when present.
 */
export function parseWavDurationSec(wavBuffer: Buffer): number {
  if (wavBuffer.length <= 44) return 0;
  try {
    const riff = wavBuffer.toString('ascii', 0, 4);
    const wave = wavBuffer.toString('ascii', 8, 12);
    if (riff === 'RIFF' && wave === 'WAVE') {
      const byteRate = wavBuffer.readUInt32LE(28);
      if (byteRate > 0) {
        return Math.round(((wavBuffer.length - 44) / byteRate) * 100) / 100;
      }
    }
  } catch {
    // Fall back to standard Gemini 3.8 TTS 24kHz 16-bit mono PCM rate
  }
  return Math.round(((wavBuffer.length - 44) / (24000 * 2)) * 100) / 100;
}

export async function generateScriptWithGemini(
  subject: string,
  language: string,
  paragraphNumber: number,
  customRequirements: string,
  systemPrompt: string
): Promise<string> {
  const ai = getTextAi();
  const prompt = [
    `Video subject: ${subject}`,
    `Paragraph count: ${paragraphNumber}`,
    language ? `Language: ${language}` : 'Language: match the video subject language',
    customRequirements ? `Extra requirements: ${customRequirements}` : '',
    'Return only the raw narration script without markdown, headings, or speaker labels.',
  ]
    .filter(Boolean)
    .join('\n');

  const response = await ai.models.generateContent({
    model: GEMINI_TEXT_MODEL,
    contents: prompt,
    config: {
      systemInstruction: systemPrompt || undefined,
    },
  });

  const text = response.text?.trim();
  if (!text) {
    throw new Error('Gemini returned an empty narration script.');
  }
  return text;
}

export async function generateTermsWithGemini(
  subject: string,
  script: string,
  amount: number
): Promise<string[]> {
  const ai = getTextAi();
  const response = await ai.models.generateContent({
    model: GEMINI_TEXT_MODEL,
    contents: `Generate exactly ${amount} concise English stock-footage search keywords (1-3 words each) for this video.\nSubject: ${subject}\nScript: ${script}\nReturn ONLY a JSON array of strings.`,
  });

  const raw = (response.text || '')
    .trim()
    .replace(/^```json\s*/i, '')
    .replace(/```$/i, '')
    .trim();
  const parsed = JSON.parse(raw);
  if (!Array.isArray(parsed) || parsed.length === 0) {
    throw new Error('Gemini returned invalid search keyword JSON.');
  }
  return parsed
    .map((v) => String(v).trim())
    .filter(Boolean)
    .slice(0, amount);
}

export async function generateSpeechWithGemini(options: {
  text: string;
  ttsServer?: string;
  voiceName?: string;
  voiceStyle?: string;
}): Promise<{
  wavBuffer: Buffer;
  mimeType: string;
  durationSec: number;
  model: string;
  voice: string;
}> {
  const cleanText = options.text.trim();
  if (!cleanText) {
    throw new Error('Cannot synthesize empty narration text.');
  }

  const ttsAi = getTtsAi();
  const model = resolveGeminiTtsModel(options.ttsServer);
  const voice = resolveGeminiVoiceName(options.voiceName);
  const style = (options.voiceStyle || GEMINI_VOICE_STYLES[0]).trim();

  // Unary generateContent returns a complete WAV file (audio/wav, 44-byte RIFF header, 24kHz mono 16-bit).
  const response = await ttsAi.models.generateContent({
    model,
    contents: [
      {
        role: 'user',
        parts: [
          {
            text: cleanText,
            speechMetadata: {
              style,
            },
          } as Record<string, unknown>,
        ],
      },
    ],
    config: {
      responseModalities: ['AUDIO'],
      speechConfig: {
        voiceConfig: {
          prebuiltVoiceConfig: {
            voiceName: voice,
          },
        },
      },
    },
  });

  const inlineData = response.candidates?.[0]?.content?.parts?.find(
    (part) => Boolean(part.inlineData?.data)
  )?.inlineData;

  if (!inlineData?.data) {
    throw new Error(`Gemini TTS (${model}) returned no audio data.`);
  }

  const wavBuffer = Buffer.from(inlineData.data, 'base64');
  const durationSec = parseWavDurationSec(wavBuffer);

  return {
    wavBuffer,
    mimeType: inlineData.mimeType || 'audio/wav',
    durationSec,
    model,
    voice,
  };
}

export async function generateUgcScriptWithGemini(options: {
  product: string;
  audience: string;
  category: string;
  language: 'en' | 'hinglish' | 'hi';
  hookLine?: string;
}): Promise<{ script: string; hooks: string[] }> {
  const ai = getTextAi();
  const langRule =
    options.language === 'hi'
      ? 'Write naturally in spoken Hindi (Devanagari script) as a young Indian woman talking to her friend.'
      : options.language === 'hinglish'
        ? 'Write naturally in spoken Indian Hinglish (conversational Hindi+English in Latin script) as a young Indian woman chatting with her friend.'
        : 'Write naturally in casual Indian English with contractions, zero ad-speak, as a young Indian woman telling a friend about a product she actually tried.';

  const prompt = [
    `Write a 20-second UGC video script for "${options.product}" (category: ${options.category}) aimed at ${options.audience || 'Indian shoppers'}.`,
    'Structure: hook in the first 2 seconds, the real problem, what I tried, the honest result, and a soft call to action mentioning bharatbazaro.com.',
    'STRICT RULE: Maximum 55 words total. No hashtags, no stage directions, no markdown, no speaker labels.',
    options.hookLine ? `Use this opening hook or closely match its punch: "${options.hookLine}"` : '',
    'Also provide 3 distinct, scroll-stopping 2-second opening hooks to choose from.',
    langRule,
  ]
    .filter(Boolean)
    .join('\n');

  const response = await ai.models.generateContent({
    model: GEMINI_TEXT_MODEL,
    contents: prompt,
    config: {
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          script: {
            type: Type.STRING,
            description: 'The complete spoken UGC narration script (max 55 words).',
          },
          hooks: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: 'Exactly 3 short 2-second opening hooks.',
          },
        },
        required: ['script', 'hooks'],
      },
    },
  });

  const parsed = JSON.parse((response.text || '{}').trim()) as {
    script?: string;
    hooks?: string[];
  };
  const script = String(parsed.script || '').trim();
  const hooks = Array.isArray(parsed.hooks)
    ? parsed.hooks.map((h) => String(h).trim()).filter(Boolean).slice(0, 3)
    : [];

  if (!script || hooks.length === 0) {
    throw new Error('Gemini returned an incomplete UGC script payload.');
  }

  return { script, hooks };
}
