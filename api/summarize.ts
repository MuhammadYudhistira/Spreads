declare const process: { env: Record<string, string | undefined> };

interface SummarizeRequestBody {
  chapterTitle?: string;
  pageRangeLabel?: string;
  outputLanguage?: 'auto' | 'en' | 'id';
  text?: string;
  images?: Array<{ mimeType?: string; data: string }>;
}

interface CheatSheetCard {
  title: string;
  category: 'formula' | 'grammar' | 'vocab' | 'concept' | 'tip';
  bullets: string[];
}

interface ChapterCheatSheetResponse {
  subject: string;
  summary: string;
  cards: CheatSheetCard[];
  modelUsed?: string;
  usage?: {
    promptTokens: number;
    outputTokens: number;
    totalTokens: number;
  };
}

const MAX_TEXT_CHARS = 36_000;
const MAX_IMAGES = 10;
const VALID_CATEGORIES = new Set(['formula', 'grammar', 'vocab', 'concept', 'tip']);

function getHeader(
  headers: Record<string, string | string[] | undefined> | undefined,
  name: string
): string | null {
  if (!headers) return null;
  const raw = headers[name] ?? headers[name.toLowerCase()];
  if (Array.isArray(raw)) return raw[0] ?? null;
  return typeof raw === 'string' ? raw : null;
}

async function verifySupabaseUser(authHeader: string | null): Promise<{
  ok: boolean;
  email?: string;
  status?: number;
  error?: string;
}> {
  const supabaseUrl = (
    process.env.SUPABASE_URL ||
    process.env.VITE_SUPABASE_URL ||
    ''
  ).trim();
  const supabaseKey = (
    process.env.SUPABASE_PUBLISHABLE_KEY ||
    process.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
    process.env.VITE_SUPABASE_PUBLISHABLE_DEFAULT_KEY ||
    process.env.VITE_SUPABASE_ANON_KEY ||
    ''
  ).trim();

  // If Supabase is not configured on this deployment, allow local/dev usage
  if (!supabaseUrl || !supabaseKey) {
    return { ok: true };
  }

  if (!authHeader || !authHeader.toLowerCase().startsWith('bearer ')) {
    return {
      ok: false,
      status: 401,
      error: 'Please sign in with Google to use AI Chapter Cheat Sheets.',
    };
  }

  const token = authHeader.slice(7).trim();
  if (!token) {
    return {
      ok: false,
      status: 401,
      error: 'Missing session token. Please sign in again.',
    };
  }

  const resp = await fetch(`${supabaseUrl}/auth/v1/user`, {
    method: 'GET',
    headers: {
      apikey: supabaseKey,
      Authorization: `Bearer ${token}`,
    },
  });

  if (!resp.ok) {
    return {
      ok: false,
      status: 401,
      error: 'Session expired. Please sign in again.',
    };
  }

  const user = (await resp.json()) as { email?: string };
  const allowlistRaw = (process.env.AI_ALLOWED_EMAILS || '').trim();
  if (allowlistRaw) {
    const allowed = allowlistRaw
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    const email = (user.email || '').toLowerCase();
    if (!email || !allowed.includes(email)) {
      return {
        ok: false,
        status: 403,
        error: 'AI summaries are currently restricted to the owner of this Spreads workspace.',
      };
    }
  }

  return { ok: true, email: user.email };
}

function buildSystemInstruction(outputLanguage: 'auto' | 'en' | 'id'): string {
  const langRule =
    outputLanguage === 'en'
      ? 'Write explanations and card titles in concise English while preserving exact original terms, equations, or foreign-language expressions from the chapter.'
      : outputLanguage === 'id'
        ? 'Write explanations and card titles in concise Indonesian (Bahasa Indonesia) while preserving exact original terms, math formulas, or foreign-language expressions (e.g. Korean/English grammar) from the chapter.'
        : 'Match the primary explanation language of the chapter (or English if mixed), while preserving exact formulas, symbols, and foreign-language expressions verbatim.';

  return [
    'You are a concise, high-signal textbook study assistant creating margin cheat-sheet cards for a student.',
    langRule,
    'Detect the subject automatically and extract ONLY the most important, high-yield study items:',
    '- Math / Physics / Chemistry: exact formulas, equations, variable meanings, laws, and key conditions.',
    '- Languages (English, Korean, Japanese, etc.): grammar formulas/patterns (e.g. V3 / past participle, verb endings, particles), conjugation rules, core vocabulary, and 1 short example per rule.',
    '- Theory / Biology / History / CS / Economics: key definitions, frameworks, cause-and-effect, dates, or common exam traps.',
    'Rules:',
    '- Return strictly valid JSON matching this schema:',
    '  {"subject":"string","summary":"1-2 sentence overview","cards":[{"title":"string","category":"formula|grammar|vocab|concept|tip","bullets":["short bullet"]}]}',
    '- Produce 2 to 4 focused cards. Each card should have 3 to 7 crisp, scannable bullets (no fluff or long paragraphs).',
    '- Use plain Unicode math symbols (×, ÷, √, ², ³, ≠, ≤, ≥, →, ∑, π, θ) instead of raw LaTeX backslashes so cards read cleanly as plain notes.',
    '- Never invent formulas or facts not supported by the chapter material.',
  ].join('\n');
}

function sanitizeResponse(raw: unknown): ChapterCheatSheetResponse {
  const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const subject =
    typeof obj.subject === 'string' && obj.subject.trim()
      ? obj.subject.trim().slice(0, 60)
      : 'Study Notes';
  const summary =
    typeof obj.summary === 'string' && obj.summary.trim()
      ? obj.summary.trim().slice(0, 320)
      : 'Key takeaways extracted from this chapter.';

  const rawCards = Array.isArray(obj.cards) ? obj.cards : [];
  const cards: CheatSheetCard[] = [];

  for (const item of rawCards.slice(0, 5)) {
    if (!item || typeof item !== 'object') continue;
    const c = item as Record<string, unknown>;
    const title =
      typeof c.title === 'string' && c.title.trim()
        ? c.title.trim().slice(0, 80)
        : 'Key Points';
    const rawCat = typeof c.category === 'string' ? c.category.toLowerCase() : 'concept';
    const category = (
      VALID_CATEGORIES.has(rawCat) ? rawCat : 'concept'
    ) as CheatSheetCard['category'];

    const bullets = (Array.isArray(c.bullets) ? c.bullets : [])
      .filter((b): b is string => typeof b === 'string' && b.trim().length > 0)
      .map((b) => b.replace(/^[•\-*]\s*/, '').trim())
      .slice(0, 8);

    if (bullets.length > 0) {
      cards.push({ title, category, bullets });
    }
  }

  return { subject, summary, cards };
}

function parseJsonLoose(text: string): unknown {
  const trimmed = text.trim();
  try {
    return JSON.parse(trimmed);
  } catch {
    const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fenced && fenced[1]) {
      return JSON.parse(fenced[1].trim());
    }
    const start = trimmed.indexOf('{');
    const end = trimmed.lastIndexOf('}');
    if (start !== -1 && end > start) {
      return JSON.parse(trimmed.slice(start, end + 1));
    }
    throw new Error('Invalid JSON returned by AI model.');
  }
}

const EXCLUDED_MODEL_PARTS = [
  'embedding',
  'imagen',
  'veo',
  'tts',
  'audio',
  'image',
  'live',
  'robotics',
  'computer-use',
  'aqa',
  'gemma',
];

function extractModelVersionScore(name: string): number {
  const m = name.match(/gemini-(\d+(?:\.\d+)?)/i);
  return m ? parseFloat(m[1]) : 0;
}

async function discoverFlashModels(apiKey: string): Promise<string[]> {
  try {
    const resp = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(
        apiKey
      )}&pageSize=100`
    );
    if (!resp.ok) return [];
    const json = (await resp.json()) as {
      models?: Array<{
        name?: string;
        supportedGenerationMethods?: string[];
      }>;
    };
    const names = (json.models ?? [])
      .filter((m) =>
        Array.isArray(m.supportedGenerationMethods)
          ? m.supportedGenerationMethods.includes('generateContent')
          : false
      )
      .map((m) => (m.name ?? '').replace(/^models\//, ''))
      .filter((name) => {
        const lower = name.toLowerCase();
        if (!lower.startsWith('gemini-') || !lower.includes('flash')) return false;
        return !EXCLUDED_MODEL_PARTS.some((bad) => lower.includes(bad));
      });

    // Rank: highest Gemini version first, stable before preview/exp, flash before flash-lite
    names.sort((a, b) => {
      const aVer = extractModelVersionScore(a);
      const bVer = extractModelVersionScore(b);
      if (bVer !== aVer) return bVer - aVer;
      const aPreview = /preview|exp|latest/i.test(a) ? 1 : 0;
      const bPreview = /preview|exp|latest/i.test(b) ? 1 : 0;
      if (aPreview !== bPreview) return aPreview - bPreview;
      const aLite = /lite/i.test(a) ? 1 : 0;
      const bLite = /lite/i.test(b) ? 1 : 0;
      return aLite - bLite;
    });

    return names.slice(0, 6);
  } catch {
    return [];
  }
}

export default async function handler(
  req: {
    method?: string;
    headers?: Record<string, string | string[] | undefined>;
    body?: SummarizeRequestBody | string;
  },
  res: {
    status: (code: number) => { json: (body: unknown) => void };
  }
): Promise<void> {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) {
    res.status(503).json({
      error:
        'AI summaries are not configured yet. Add GEMINI_API_KEY from Google AI Studio (free) to your Vercel Environment Variables and redeploy.',
    });
    return;
  }

  const authCheck = await verifySupabaseUser(getHeader(req.headers, 'authorization'));
  if (!authCheck.ok) {
    res.status(authCheck.status || 401).json({ error: authCheck.error });
    return;
  }

  let body: SummarizeRequestBody;
  try {
    body =
      typeof req.body === 'string'
        ? (JSON.parse(req.body) as SummarizeRequestBody)
        : (req.body ?? {});
  } catch {
    res.status(400).json({ error: 'Invalid JSON request body.' });
    return;
  }

  const chapterTitle = (body.chapterTitle || 'Chapter').trim().slice(0, 140);
  const pageRangeLabel = (body.pageRangeLabel || '').trim().slice(0, 40);
  const outputLanguage: 'auto' | 'en' | 'id' =
    body.outputLanguage === 'en' || body.outputLanguage === 'id'
      ? body.outputLanguage
      : 'auto';

  const rawText = typeof body.text === 'string' ? body.text.trim() : '';
  const rawImages = Array.isArray(body.images) ? body.images.slice(0, MAX_IMAGES) : [];

  if (!rawText && rawImages.length === 0) {
    res.status(400).json({
      error: 'No readable text or page images were provided for this chapter.',
    });
    return;
  }

  const parts: Array<
    | { text: string }
    | { inline_data: { mime_type: string; data: string } }
  > = [
    {
      text: `Create a high-yield study cheat sheet for chapter "${chapterTitle}"${
        pageRangeLabel ? ` (${pageRangeLabel})` : ''
      }. Focus on exact formulas, grammar rules, key vocabulary, or must-know concepts.`,
    },
  ];

  if (rawText) {
    parts.push({
      text: `CHAPTER TEXT:\n${rawText.slice(0, MAX_TEXT_CHARS)}`,
    });
  }

  for (const img of rawImages) {
    if (!img || typeof img.data !== 'string' || !img.data.trim()) continue;
    parts.push({
      inline_data: {
        mime_type: img.mimeType || 'image/jpeg',
        data: img.data,
      },
    });
  }

  const customModel = (process.env.GEMINI_MODEL || '').trim();
  const initialModels = [
    ...(customModel ? [customModel] : []),
    'gemini-flash-latest',
    'gemini-2.5-flash',
    'gemini-2.5-flash-lite',
    'gemini-flash-lite-latest',
  ].filter((m, idx, arr) => arr.indexOf(m) === idx);

  const triedModels = new Set<string>();
  const queue = [...initialModels];
  let discoveredOnce = false;

  let lastError = 'Gemini API request failed.';
  let lastStatus = 502;
  let rateLimitError: string | null = null;

  while (queue.length > 0) {
    const model = queue.shift()!;
    if (triedModels.has(model)) continue;
    triedModels.add(model);

    try {
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
        model
      )}:generateContent?key=${encodeURIComponent(apiKey)}`;

      const geminiRes = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          system_instruction: {
            parts: [{ text: buildSystemInstruction(outputLanguage) }],
          },
          contents: [{ role: 'user', parts }],
          generationConfig: {
            temperature: 0.25,
            maxOutputTokens: 1400,
            responseMimeType: 'application/json',
          },
        }),
      });

      if (!geminiRes.ok) {
        const errPayload = await geminiRes.text();
        lastStatus = geminiRes.status;
        if (geminiRes.status === 429) {
          rateLimitError =
            'Free Gemini daily/minute rate limit reached. Wait a minute and try again.';
          lastError = rateLimitError;
        } else {
          lastError = `AI request failed (${geminiRes.status}): ${errPayload.slice(0, 200)}`;
        }

        // If static model names are deprecated (404) or rate-limited (429/503), discover active Flash models live!
        if (
          geminiRes.status === 429 ||
          geminiRes.status === 404 ||
          geminiRes.status === 503
        ) {
          if (queue.length === 0 && !discoveredOnce) {
            discoveredOnce = true;
            const discovered = await discoverFlashModels(apiKey);
            for (const m of discovered) {
              if (!triedModels.has(m)) queue.push(m);
            }
          }
          continue;
        }

        res.status(lastStatus).json({ error: lastError });
        return;
      }

      const data = (await geminiRes.json()) as {
        candidates?: Array<{
          content?: { parts?: Array<{ text?: string }> };
        }>;
        usageMetadata?: {
          promptTokenCount?: number;
          candidatesTokenCount?: number;
          totalTokenCount?: number;
        };
      };

      const rawOutput =
        data.candidates?.[0]?.content?.parts
          ?.map((p) => p.text ?? '')
          .join('')
          .trim() ?? '';

      if (!rawOutput) {
        lastError = 'AI returned an empty response. Try selecting fewer pages.';
        continue;
      }

      const parsed = sanitizeResponse(parseJsonLoose(rawOutput));
      if (parsed.cards.length === 0) {
        lastError = 'Could not extract structured key points from these pages.';
        continue;
      }

      const usage = data.usageMetadata
        ? {
            promptTokens: Number(data.usageMetadata.promptTokenCount ?? 0),
            outputTokens: Number(data.usageMetadata.candidatesTokenCount ?? 0),
            totalTokens: Number(data.usageMetadata.totalTokenCount ?? 0),
          }
        : undefined;

      res.status(200).json({
        ...parsed,
        modelUsed: model,
        ...(usage ? { usage } : {}),
      });
      return;
    } catch (err) {
      lastError =
        err instanceof Error ? err.message : 'Unexpected error calling Gemini API.';
    }
  }

  if (rateLimitError) {
    res.status(429).json({ error: rateLimitError });
    return;
  }

  res.status(lastStatus === 429 ? 429 : 502).json({ error: lastError });
}
