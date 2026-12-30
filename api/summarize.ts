declare const process: { env: Record<string, string | undefined> };

interface SummarizeRequestBody {
  chapterTitle?: string;
  pageRangeLabel?: string;
  outputLanguage?: 'auto' | 'en' | 'id';
  speed?: 'balanced' | 'fast';
  text?: string;
  images?: Array<{ mimeType?: string; data: string }>;
}

interface CheatSheetFormulaItem {
  expression: string;
  meaning: string;
  example?: string;
}

type CheatSheetBlock =
  | {
      id: string;
      kind: 'formula';
      title: string;
      items: CheatSheetFormulaItem[];
    }
  | {
      id: string;
      kind: 'table';
      title: string;
      headers: string[];
      rows: string[][];
    }
  | {
      id: string;
      kind: 'bullets';
      title: string;
      items: string[];
    }
  | {
      id: string;
      kind: 'callout';
      title: string;
      items: string[];
    };

interface ChapterCheatSheetResponse {
  subject: string;
  summary: string;
  blocks: CheatSheetBlock[];
  modelUsed?: string;
  usage?: {
    promptTokens: number;
    outputTokens: number;
    totalTokens: number;
  };
}

const MAX_TEXT_CHARS = 36_000;
const MAX_IMAGES = 12; // Up to 12 stitched 2-up spreads (= 24 textbook pages) in 1 request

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
      .map((s: string) => s.trim().toLowerCase())
      .filter(Boolean);
    const email = (user.email || '').toLowerCase();
    if (!email || !allowed.includes(email)) {
      return {
        ok: false,
        status: 403,
        error:
          'AI summaries are currently restricted to allowed accounts on this Spreads workspace.',
      };
    }
  }

  return { ok: true, email: user.email };
}

function buildSystemInstruction(outputLanguage: 'auto' | 'en' | 'id'): string {
  const langRule =
    outputLanguage === 'en'
      ? 'Write explanations, headings, and meanings in crisp English while keeping exact original formulas, symbols, or foreign-language phrases verbatim.'
      : outputLanguage === 'id'
        ? 'Write explanations, headings, and meanings in crisp Indonesian (Bahasa Indonesia) while keeping exact original formulas, symbols, or foreign-language phrases (e.g. Korean/English grammar) verbatim.'
        : 'Match the primary explanation language of the chapter (or English if mixed), while keeping exact original formulas, symbols, and foreign-language expressions verbatim.';

  return [
    'You design high-signal, print-quality study reference cheat sheets for textbook chapters.',
    langRule,
    'Auto-detect the subject and pick the cleanest mix of structured blocks (2 to 5 blocks total):',
    '1. kind="formula": For math/science equations OR language grammar patterns (e.g. "have / has + V3", "N + 이에요 / 예요", "a² + b² = c²"). Each item has { "expression", "meaning", "example" (optional short 1-line example) }.',
    '2. kind="table": Compact 2- or 3-column lookup tables for key vocabulary, irregular verb forms (e.g. ["V1","V2","V3"] or ["Term","Meaning","Example"]), symbols/units, or comparisons. Keep 4 to 10 high-value rows.',
    '3. kind="bullets": Crisp key takeaways, definitions, or step-by-step rules (3 to 6 short bullets).',
    '4. kind="callout": A short "Watch out" block for common mistakes, exceptions, or exam traps (2 to 4 crisp points).',
    'Output strictly valid JSON matching this schema:',
    '{"subject":"string","summary":"1-2 sentence overview","blocks":[...]}',
    'Formatting rules:',
    '- Use clean Unicode math symbols (×, ÷, √, ², ³, ≠, ≤, ≥, →, ∑, π, θ) instead of raw LaTeX backslashes.',
    '- Keep every expression, cell, and bullet tight and scannable — never write long prose paragraphs.',
    '- Only include facts, rules, or vocabulary grounded in the chapter material.',
  ].join('\n');
}

function makeBlockId(index: number): string {
  return `blk_${Date.now().toString(36)}_${index}`;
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
      : 'Key formulas, rules, and takeaways from this chapter.';

  const rawBlocks = Array.isArray(obj.blocks) ? obj.blocks : [];
  const blocks: CheatSheetBlock[] = [];

  for (let i = 0; i < Math.min(rawBlocks.length, 6); i++) {
    const item = rawBlocks[i];
    if (!item || typeof item !== 'object') continue;
    const b = item as Record<string, unknown>;
    const kind = typeof b.kind === 'string' ? b.kind.toLowerCase() : '';
    const title =
      typeof b.title === 'string' && b.title.trim()
        ? b.title.trim().slice(0, 80)
        : 'Key Reference';

    if (kind === 'formula') {
      const rawItems = Array.isArray(b.items) ? b.items : [];
      const items: CheatSheetFormulaItem[] = [];
      for (const fi of rawItems.slice(0, 8)) {
        if (!fi || typeof fi !== 'object') continue;
        const f = fi as Record<string, unknown>;
        const expression =
          typeof f.expression === 'string' ? f.expression.trim() : '';
        const meaning = typeof f.meaning === 'string' ? f.meaning.trim() : '';
        const example =
          typeof f.example === 'string' && f.example.trim()
            ? f.example.trim()
            : undefined;
        if (expression && meaning) {
          items.push({ expression, meaning, ...(example ? { example } : {}) });
        }
      }
      if (items.length > 0) {
        blocks.push({ id: makeBlockId(i), kind: 'formula', title, items });
      }
    } else if (kind === 'table') {
      const headers = (Array.isArray(b.headers) ? b.headers : [])
        .filter((h): h is string => typeof h === 'string' && h.trim().length > 0)
        .map((h) => h.trim().slice(0, 40))
        .slice(0, 3);
      const colCount = headers.length;
      if (colCount >= 2) {
        const rawRows = Array.isArray(b.rows) ? b.rows : [];
        const rows: string[][] = [];
        for (const r of rawRows.slice(0, 12)) {
          if (!Array.isArray(r)) continue;
          const cells = r
            .slice(0, colCount)
            .map((c) => (typeof c === 'string' ? c.trim() : String(c ?? '').trim()));
          while (cells.length < colCount) cells.push('');
          if (cells.some((c) => c.length > 0)) {
            rows.push(cells);
          }
        }
        if (rows.length > 0) {
          blocks.push({ id: makeBlockId(i), kind: 'table', title, headers, rows });
        }
      }
    } else if (kind === 'bullets' || kind === 'callout') {
      const items = (Array.isArray(b.items) ? b.items : [])
        .filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
        .map((x) => x.replace(/^[•\-*]\s*/, '').trim())
        .slice(0, 8);
      if (items.length > 0) {
        blocks.push({ id: makeBlockId(i), kind, title, items });
      }
    }
  }

  return { subject, summary, blocks };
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
      text: `Create a structured study reference cheat sheet for chapter "${chapterTitle}"${
        pageRangeLabel ? ` (${pageRangeLabel})` : ''
      }. Note: each attached image may contain 2 consecutive textbook pages stitched side-by-side (left page, then right page) — read both pages carefully. Include formula/grammar pattern blocks, compact lookup tables (e.g. vocab, V1/V2/V3, symbols), key concepts, and watch-out traps where relevant.`,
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
  const preferFast = body.speed === 'fast';
  // Stick cleanly to the 2 active aliases (Flash <-> Flash Lite fallback on 429/503/404/timeout)
  const initialModels = [
    ...(customModel ? [customModel] : []),
    ...(preferFast
      ? ['gemini-flash-lite-latest', 'gemini-flash-latest']
      : ['gemini-flash-latest', 'gemini-flash-lite-latest']),
  ].filter((m, idx, arr) => arr.indexOf(m) === idx);

  const triedModels = new Set<string>();
  const queue = [...initialModels];
  let discoveredOnce = false;

  let lastError = 'Gemini API request failed.';
  let lastStatus = 502;
  let rateLimitError: string | null = null;
  let timedOutOnce = false;

  while (queue.length > 0) {
    const model = queue.shift()!;
    if (triedModels.has(model)) continue;
    triedModels.add(model);

    // Keep each attempt bounded so a stalled model falls back cleanly well within 60s
    const timeoutMs = triedModels.size === 1 ? 28_000 : 26_000;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
        model
      )}:generateContent?key=${encodeURIComponent(apiKey)}`;

      const geminiRes = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          system_instruction: {
            parts: [{ text: buildSystemInstruction(outputLanguage) }],
          },
          contents: [{ role: 'user', parts }],
          generationConfig: {
            temperature: 0.25,
            // Generous cap so reasoning/thinking tokens never truncate JSON mid-response
            maxOutputTokens: 3200,
            responseMimeType: 'application/json',
          },
        }),
      });
      clearTimeout(timer);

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

        // Only discover new models if both static aliases returned 404 (retired)
        if (geminiRes.status === 404 && queue.length === 0 && !discoveredOnce) {
          discoveredOnce = true;
          const discovered = await discoverFlashModels(apiKey);
          for (const m of discovered.slice(0, 2)) {
            if (!triedModels.has(m)) queue.push(m);
          }
          continue;
        }

        // Fall back to Flash Lite on rate limit or temporary overload
        if (geminiRes.status === 429 || geminiRes.status === 503 || geminiRes.status === 404) {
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
      if (parsed.blocks.length === 0) {
        lastError = 'Could not extract structured study sections from these pages.';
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
      clearTimeout(timer);
      const isAbort =
        err instanceof Error &&
        (err.name === 'AbortError' || err.message.toLowerCase().includes('aborted'));
      if (isAbort) {
        timedOutOnce = true;
        lastStatus = 504;
        lastError =
          'AI took too long to respond. Try Fast mode or a smaller page range (e.g. 5–8 pages).';
        continue;
      }
      lastError =
        err instanceof Error ? err.message : 'Unexpected error calling Gemini API.';
      // Stop after 1 retry on unexpected parse/network error rather than fanning out across models
      if (triedModels.size >= 2) break;
    }
  }

  if (rateLimitError) {
    res.status(429).json({ error: rateLimitError });
    return;
  }

  res
    .status(timedOutOnce ? 504 : lastStatus === 429 ? 429 : 502)
    .json({ error: lastError });
}
