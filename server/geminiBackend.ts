import { GoogleGenAI, Type } from "@google/genai";
import type { TranslationResult, SubtitleSegment, SupportedLanguage } from "../types.ts";

/**
 * Robust timestamp parser supporting numbers, float strings, MM:SS, HH:MM:SS, "3.5s", ranges, etc.
 */
export const parseTimestamp = (val: any): number => {
  if (typeof val === 'number') {
    return isNaN(val) ? 0 : Math.max(0, val);
  }
  if (!val && val !== 0) return 0;

  // Handle nested object timestamps
  if (typeof val === 'object') {
    const candidate = val.seconds ?? val.secs ?? val.start ?? val.startTime ?? val.time ?? val.value ?? val.offset;
    if (candidate !== undefined) {
      return parseTimestamp(candidate);
    }
  }

  const str = String(val).trim();

  // Direct float/int string: e.g. "3.5", "12"
  const directNum = Number(str);
  if (!isNaN(directNum)) {
    return Math.max(0, directNum);
  }

  // Suffix like "3.5s", "12s", "4.2sec", "4.2 seconds"
  const secMatch = str.match(/^([\d.]+)\s*(?:s|sec|secs|seconds)?$/i);
  if (secMatch) {
    const n = parseFloat(secMatch[1]);
    if (!isNaN(n)) return Math.max(0, n);
  }

  // Format "MM:SS" or "MM:SS.mmm" or "HH:MM:SS" or "HH:MM:SS.mmm" or "HH:MM:SS,mmm"
  const timeParts = str.replace(',', '.').split(':');
  if (timeParts.length === 2) {
    const mins = parseFloat(timeParts[0]);
    const secs = parseFloat(timeParts[1]);
    if (!isNaN(mins) && !isNaN(secs)) {
      return Math.max(0, mins * 60 + secs);
    }
  } else if (timeParts.length === 3) {
    const hrs = parseFloat(timeParts[0]);
    const mins = parseFloat(timeParts[1]);
    const secs = parseFloat(timeParts[2]);
    if (!isNaN(hrs) && !isNaN(mins) && !isNaN(secs)) {
      return Math.max(0, hrs * 3600 + mins * 60 + secs);
    }
  }

  // Format "1m 30s" or "1m30s" or "2 min 15 sec"
  const minSecMatch = str.match(/^(\d+)\s*(?:m|min|mins|minute|minutes)\s*(?:and\s*)?(\d+(?:\.\d+)?)\s*(?:s|sec|secs|second|seconds)?$/i);
  if (minSecMatch) {
    const m = parseFloat(minSecMatch[1]);
    const s = parseFloat(minSecMatch[2]);
    if (!isNaN(m) && !isNaN(s)) {
      return Math.max(0, m * 60 + s);
    }
  }

  // Range format: "0:01 - 0:04" -> take start
  const rangeMatch = str.match(/^([0-9:.]+)\s*(?:-|–|to)\s*([0-9:.]+)$/i);
  if (rangeMatch) {
    return parseTimestamp(rangeMatch[1]);
  }

  return 0;
};

const extractJson = (text: string) => {
  let cleaned = text.replace(/```json/gi, '').replace(/```/g, '').trim();
  const firstBrace = cleaned.indexOf('{');
  if (firstBrace === -1) return '{}';
  const lastBrace = cleaned.lastIndexOf('}');
  if (lastBrace !== -1 && lastBrace > firstBrace) {
    cleaned = cleaned.substring(firstBrace, lastBrace + 1);
  } else {
    cleaned = cleaned.substring(firstBrace);
    // Auto-close open strings, brackets, and braces if response ended near boundary
    let openBraces = 0;
    let openBrackets = 0;
    let inString = false;
    for (let i = 0; i < cleaned.length; i++) {
      const c = cleaned[i];
      if (c === '"' && (i === 0 || cleaned[i - 1] !== '\\')) inString = !inString;
      if (!inString) {
        if (c === '{') openBraces++;
        else if (c === '}') openBraces = Math.max(0, openBraces - 1);
        else if (c === '[') openBrackets++;
        else if (c === ']') openBrackets = Math.max(0, openBrackets - 1);
      }
    }
    if (inString) cleaned += '"';
    while (openBrackets > 0) { cleaned += ']'; openBrackets--; }
    while (openBraces > 0) { cleaned += '}'; openBraces--; }
  }
  return cleaned;
};

const sanitizeSummaries = (rawSummaries: any, rawSummary: any, fallbackText?: string): Record<SupportedLanguage, string> => {
  const sumObj = (rawSummaries && typeof rawSummaries === 'object')
    ? rawSummaries
    : ((rawSummary && typeof rawSummary === 'object') ? rawSummary : {});

  const baseEnglish = typeof rawSummary === 'string' && rawSummary.trim()
    ? rawSummary.trim()
    : (typeof sumObj.english === 'string' && sumObj.english.trim() ? sumObj.english.trim() : (fallbackText || ''));

  return {
    english: String(sumObj.english || baseEnglish || '').trim(),
    tamil: String(sumObj.tamil || sumObj.english || baseEnglish || '').trim(),
    hindi: String(sumObj.hindi || sumObj.english || baseEnglish || '').trim(),
    telugu: String(sumObj.telugu || sumObj.english || baseEnglish || '').trim(),
    kannada: String(sumObj.kannada || sumObj.english || baseEnglish || '').trim(),
    malayalam: String(sumObj.malayalam || sumObj.english || baseEnglish || '').trim(),
  };
};

export const sanitizeSubtitles = (subtitles: any[], knownDuration?: number): SubtitleSegment[] => {
  if (!Array.isArray(subtitles) || subtitles.length === 0) return [];

  const cleaned: SubtitleSegment[] = subtitles.map((s: any) => {
    let rawStart = s.startTime ?? s.start_time ?? s.start ?? s.timestamp ?? s.time_start ?? s.time ?? s.from ?? s.startSec ?? s.startSeconds ?? s.begin ?? s.offset ?? s.in;
    let rawEnd = s.endTime ?? s.end_time ?? s.end ?? s.time_end ?? s.to ?? s.until ?? s.endSec ?? s.endSeconds ?? s.finish ?? s.out;

    if (s.time && typeof s.time === 'object') {
      rawStart = rawStart ?? s.time.start ?? s.time.startTime ?? s.time.from;
      rawEnd = rawEnd ?? s.time.end ?? s.time.endTime ?? s.time.to;
    }

    const parsedStart = parseTimestamp(rawStart);
    let parsedEnd = parseTimestamp(rawEnd);

    if (!parsedEnd || parsedEnd <= parsedStart) {
      parsedEnd = parsedStart + 2.8;
    }

    const rawTrans = s.translations || {};
    const defaultEng = typeof s.text === 'string' ? s.text : (typeof s.dialogue === 'string' ? s.dialogue : (typeof s.transcript === 'string' ? s.transcript : (rawTrans.english || '')));

    const translations: Record<SupportedLanguage, string> = {
      english: String(rawTrans.english || defaultEng || '').trim(),
      tamil: String(rawTrans.tamil || defaultEng || '').trim(),
      hindi: String(rawTrans.hindi || defaultEng || '').trim(),
      telugu: String(rawTrans.telugu || defaultEng || '').trim(),
      kannada: String(rawTrans.kannada || defaultEng || '').trim(),
      malayalam: String(rawTrans.malayalam || defaultEng || '').trim(),
    };

    return {
      startTime: parsedStart,
      endTime: parsedEnd,
      speakerGender: s.speakerGender === 'female' ? 'female' : 'male',
      speakerTone: s.speakerTone || undefined,
      speakerName: s.speakerName || undefined,
      translations,
    };
  });

  if (cleaned.length === 1) {
    if (cleaned[0].startTime === 0) {
      cleaned[0].startTime = 0.5;
    }
    if (knownDuration && knownDuration > 1) {
      cleaned[0].endTime = Math.min(knownDuration, Math.max(cleaned[0].startTime + 2.0, knownDuration - 0.5));
    }
    return cleaned;
  }

  const maxStart = Math.max(...cleaned.map(s => s.startTime));
  const minStart = Math.min(...cleaned.map(s => s.startTime));
  if (knownDuration && knownDuration > 25 && maxStart > 0 && maxStart <= (knownDuration / 35)) {
    for (const s of cleaned) {
      s.startTime = parseFloat((s.startTime * 60).toFixed(2));
      s.endTime = parseFloat((s.endTime * 60).toFixed(2));
    }
  }

  const zeroCount = cleaned.filter(s => s.startTime === 0).length;
  const anyLaterZero = cleaned.some((s, idx) => idx > 0 && s.startTime === 0);
  const currentMaxStart = Math.max(...cleaned.map(s => s.startTime));
  const currentMinStart = Math.min(...cleaned.map(s => s.startTime));
  const allSubOneSecond = currentMaxStart <= 1.0;
  const tinySpan = cleaned.length > 2 && (currentMaxStart - currentMinStart) <= 1.5;
  const isClumpedOrZero = zeroCount >= 2 || anyLaterZero || allSubOneSecond || tinySpan;

  if (isClumpedOrZero) {
    if (knownDuration && knownDuration > 4) {
      const textWeights = cleaned.map(c => {
        const textSample = c.translations.english || c.translations.tamil || c.translations.hindi || '';
        return Math.max(10, Math.min(140, textSample.trim().length));
      });
      const totalWeight = textWeights.reduce((a, b) => a + b, 0) || 1;

      const usableSpan = Math.max(3.0, knownDuration - 0.8);
      const pauseDuration = Math.min(0.35, usableSpan / (cleaned.length * 6));
      const speechSpan = Math.max(2.0, usableSpan - (pauseDuration * (cleaned.length - 1)));

      let currentOffset = 0.5;
      for (let i = 0; i < cleaned.length; i++) {
        const allocatedSecs = (textWeights[i] / totalWeight) * speechSpan;
        const boundedSecs = Math.max(1.8, Math.min(8.5, allocatedSecs));
        cleaned[i].startTime = parseFloat(currentOffset.toFixed(2));
        cleaned[i].endTime = parseFloat(Math.min(knownDuration, currentOffset + boundedSecs).toFixed(2));
        currentOffset = parseFloat((cleaned[i].endTime + pauseDuration).toFixed(2));
        if (currentOffset >= knownDuration - 0.4 && i < cleaned.length - 1) {
          currentOffset = Math.max(0.5, knownDuration - (cleaned.length - i) * 1.5);
        }
      }
    } else {
      let currentOffset = 0.5;
      for (let i = 0; i < cleaned.length; i++) {
        const textSample = cleaned[i].translations.english || cleaned[i].translations.tamil || cleaned[i].translations.hindi || '';
        const estimatedSecs = Math.min(6.5, Math.max(2.2, textSample.length / 13));
        cleaned[i].startTime = parseFloat(currentOffset.toFixed(2));
        cleaned[i].endTime = parseFloat((currentOffset + estimatedSecs).toFixed(2));
        currentOffset = parseFloat((cleaned[i].endTime + 0.35).toFixed(2));
      }
    }
  } else {
    cleaned.sort((a, b) => a.startTime - b.startTime);

    for (let i = 0; i < cleaned.length; i++) {
      if (i > 0) {
        if (cleaned[i].startTime <= cleaned[i - 1].startTime) {
          cleaned[i].startTime = parseFloat((cleaned[i - 1].endTime + 0.2).toFixed(2));
        }
      }
      if (cleaned[i].endTime <= cleaned[i].startTime) {
        const textSample = cleaned[i].translations.english || cleaned[i].translations.tamil || '';
        const estimated = Math.min(6.0, Math.max(2.0, textSample.length / 13));
        cleaned[i].endTime = parseFloat((cleaned[i].startTime + estimated).toFixed(2));
      }

      if (i < cleaned.length - 1) {
        if (cleaned[i].endTime > cleaned[i + 1].startTime && cleaned[i + 1].startTime > cleaned[i].startTime) {
          cleaned[i].endTime = Math.max(cleaned[i].startTime + 0.8, cleaned[i + 1].startTime);
        }
      }
    }
  }

  if (knownDuration && knownDuration > 3 && cleaned.length > 0) {
    for (const sub of cleaned) {
      if (sub.startTime >= knownDuration) {
        sub.startTime = Math.max(0, knownDuration - 2.0);
      }
      if (sub.endTime > knownDuration) {
        sub.endTime = knownDuration;
      }
    }
  }

  return cleaned;
};

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY || process.env.API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY environment variable is not configured. Please ensure it is set in Settings > Secrets.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

/**
 * Exponential backoff and jitter retry wrapper for transient errors like 503 UNAVAILABLE or 429 RESOURCE_EXHAUSTED
 */
async function callGeminiWithRetry<T>(
  action: () => Promise<T>,
  retries = 3,
  baseDelayMs = 1200,
  context = 'Gemini generation'
): Promise<T> {
  let lastErr: any;
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      return await action();
    } catch (err: any) {
      lastErr = err;
      const status = err?.status || err?.code || (err?.message?.includes('503') ? 503 : (err?.message?.includes('429') ? 429 : 0));
      const msg = (err?.message || '').toLowerCase();
      const isTransient =
        status === 503 ||
        status === 429 ||
        msg.includes('high demand') ||
        msg.includes('unavailable') ||
        msg.includes('rate limit') ||
        msg.includes('resource_exhausted') ||
        msg.includes('spikes in demand');

      if (!isTransient || attempt === retries) {
        throw err;
      }

      const delay = baseDelayMs * Math.pow(1.8, attempt - 1) + Math.random() * 400;
      console.warn(`[${context}] Attempt ${attempt} encountered high demand/busy status. Retrying in ${Math.round(delay)}ms...`);
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
  throw lastErr;
}

function resolveModelList(preferredModel?: string): { models: string[]; isCustom: boolean } {
  const STANDARD_MODELS = ['gemini-3.8-flash', 'gemini-3.1-flash-lite', 'gemini-flash-latest'];
  const clean = (preferredModel || '').trim();
  if (clean && !STANDARD_MODELS.includes(clean)) {
    // Custom model specifically requested: do NOT fall back to other models silently!
    return { models: [clean], isCustom: true };
  }
  if (clean && STANDARD_MODELS.includes(clean)) {
    return { models: [clean, ...STANDARD_MODELS.filter(m => m !== clean)], isCustom: false };
  }
  return { models: STANDARD_MODELS, isCustom: false };
}

export const translateSummaryOnServer = async (
  text: string,
  targetLang: SupportedLanguage,
  preferredModel?: string
): Promise<string> => {
  if (!text || !text.trim()) return '';
  const ai = getGeminiClient();

  const { models: modelsToTry } = resolveModelList(preferredModel);

  const langNames: Record<SupportedLanguage, string> = {
    english: 'English',
    tamil: 'Tamil (தமிழ்)',
    hindi: 'Hindi (हिंदी)',
    telugu: 'Telugu (తెలుగు)',
    kannada: 'Kannada (ಕನ್ನಡ)',
    malayalam: 'Malayalam (മലയാളം)',
  };

  const translatePrompt = `Translate this video executive summary accurately and naturally into ${langNames[targetLang]}. Output ONLY the translated summary text in natural regional script with no meta commentary or surrounding markdown quotes:\n\n${text}`;

  for (const model of modelsToTry) {
    try {
      const res = await callGeminiWithRetry(
        () =>
          ai.models.generateContent({
            model,
            contents: [{ parts: [{ text: translatePrompt }] }],
            config: { maxOutputTokens: 4096 },
          }),
        2,
        1000,
        `translateSummary-${model}`
      );
      if (res.text && res.text.trim()) {
        return res.text.trim();
      }
    } catch (err) {
      console.warn(`translateSummaryOnServer failed on model ${model}:`, err);
    }
  }

  return text;
};

export const processVideoOnServer = async (
  input: string,
  type: 'FILE' | 'LINK',
  mimeType?: string,
  videoDuration?: number,
  preferredModel?: string
): Promise<TranslationResult> => {
  const ai = getGeminiClient();

  if (type === 'FILE') {
    let effectiveMime = (mimeType || '').trim();
    if (!effectiveMime || effectiveMime === 'application/octet-stream') {
      effectiveMime = input.startsWith('UklGR') ? 'audio/wav' : 'video/mp4';
    }

    const formattedDuration = videoDuration && videoDuration > 0
      ? `${Math.round(videoDuration)} seconds (${Math.floor(videoDuration / 60)}m ${Math.round(videoDuration % 60)}s)`
      : null;

    const durationNotice = formattedDuration
      ? `CRITICAL TIMELINE & DURATION (TOTAL DURATION: ${formattedDuration}):
      - The media duration is ${formattedDuration}.
      - YOU MUST TRANSCRIBE AND GENERATE SUBTITLES FOR THE ENTIRE MEDIA FROM 00:00 ALL THE WAY TO ${formattedDuration}!
      - DO NOT STOP AT 60 SECONDS (1 MINUTE)!
      - Subtitle segment timestamps MUST extend chronologically across the entire duration beyond 60s (e.g., timestamps like 65.2, 85.0, 110.5, 140.0, 175.5, 220.0, etc.) until the final dialogue spoken at the very end.
      - Every single dialogue line must have its own timed segment.`
      : `CRITICAL TIMELINE & DURATION:
      - YOU MUST transcribe and create dialogue subtitles covering the FULL duration of this media from start to finish.
      - If longer than 1 minute (2 minutes, 3 minutes, 5 minutes, 10+ minutes), YOU ARE STRICTLY REQUIRED TO CONTINUE GENERATING SUBTITLES PAST 60 SECONDS!
      - Timestamps must continue seamlessly past 60s, 90s, 120s, 180s, etc., covering all speech until the media ends.
      - Do not stop or cut off after the first minute.`;

    const prompt = `
      You are an expert audio-visual forensic linguist and video subtitle timing specialist.
      Carefully listen to the speech audio from the very start (00:00) to the very end of the media.

      ${durationNotice}

      KEY ANALYSIS TASKS:
      1. Identify the primary regional Indian language (e.g., Tamil, Hindi, Telugu, Kannada, Malayalam, etc.).
      2. Detect the overall tone and dominant speaker gender ('male' | 'female' | 'mixed').
      3. Provide full transcript in the original Indian script covering the entire media length.
      4. Provide fluent, natural English translation of the entire spoken content from start to finish.
      5. Provide concise, engaging executive summaries in all 6 regional languages:
         - 'english': Natural executive summary in English.
         - 'tamil': Summary in Tamil (தமிழ்).
         - 'hindi': Summary in Hindi (हिंदी).
         - 'telugu': Summary in Telugu (తెలుగు).
         - 'kannada': Summary in Kannada (ಕನ್ನಡ).
         - 'malayalam': Summary in Malayalam (മലയാളം).
      6. BREAK THE ENTIRE MEDIA INTO GRANULAR DIALOGUE-BY-DIALOGUE SUBTITLE SEGMENTS WITH ACCURATE TIMESTAMPS SPANNING THE FULL DURATION:
         - 'startTime': Exact numeric float in seconds when speaker begins that dialogue (e.g. 0.8, 3.5, 7.2, 12.0...).
         - 'endTime': Exact numeric float in seconds when that dialogue finishes (e.g. 3.2, 6.8, 11.5, 16.0...).
         - CRITICAL TIMELINE RULE: Timestamps MUST strictly advance chronologically matching spoken audio. NEVER output 0.0 for multiple segments! Only the very first segment may start near 0.0, every subsequent segment must have its own advancing startTime.
         - 'speakerGender': 'male' or 'female'.
         - 'speakerTone': e.g. "excited", "informative", "humorous", "serious".
         - 'translations': Provide accurate translations for each segment in:
           * 'english': Natural English subtitle text.
           * 'tamil', 'hindi', 'telugu', 'kannada', 'malayalam': Regional language translations.

      Output strictly in valid JSON matching the schema.
    `;

    const systemInstruction = "You are a professional video subtitle synchronizer and Indian language translator. Output complete dialogue subtitles spanning the entire duration from 0:00 to the very end (even if 2, 3, 5, or 10+ minutes long, timestamps must continue past 60s all the way to the end) with precise sequential start and end timestamps in seconds matching the audio speech timeline, and full summaries in all 6 regional languages.";

    const responseSchema = {
      type: Type.OBJECT,
      properties: {
        originalLanguage: { type: Type.STRING },
        detectedSpeakerGender: { type: Type.STRING, enum: ["male", "female", "mixed"] },
        detectedSpeakerTone: { type: Type.STRING },
        transcription: { type: Type.STRING },
        englishTranslation: { type: Type.STRING },
        summary: { type: Type.STRING },
        summaries: {
          type: Type.OBJECT,
          properties: {
            english: { type: Type.STRING },
            tamil: { type: Type.STRING },
            hindi: { type: Type.STRING },
            telugu: { type: Type.STRING },
            kannada: { type: Type.STRING },
            malayalam: { type: Type.STRING }
          },
          required: ["english", "tamil", "hindi", "telugu", "kannada", "malayalam"]
        },
        subtitles: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              startTime: { type: Type.NUMBER, description: "Exact start time in seconds (e.g. 1.2, 4.5, 8.2). Must advance chronologically for each dialogue." },
              endTime: { type: Type.NUMBER, description: "Exact end time in seconds (e.g. 3.8, 7.5, 12.0). Must be greater than startTime." },
              speakerGender: { type: Type.STRING, enum: ["male", "female"] },
              speakerTone: { type: Type.STRING },
              speakerName: { type: Type.STRING },
              translations: {
                type: Type.OBJECT,
                properties: {
                  english: { type: Type.STRING },
                  tamil: { type: Type.STRING },
                  hindi: { type: Type.STRING },
                  telugu: { type: Type.STRING },
                  kannada: { type: Type.STRING },
                  malayalam: { type: Type.STRING }
                },
                required: ["english"]
              }
            },
            required: ["startTime", "endTime", "translations"]
          }
        }
      },
      required: ["originalLanguage", "transcription", "englishTranslation", "summary", "summaries", "subtitles"]
    };

    try {
      const { models: modelsToTry, isCustom } = resolveModelList(preferredModel);

      let responseText = '';
      let lastModelError: any = null;
      let usedModelName = '';

      for (const currentModel of modelsToTry) {
        console.log(`[processVideoOnServer] Processing video with model: ${currentModel}`);
        // Attempt A: with structured schema
        try {
          const res = await callGeminiWithRetry(
            () =>
              ai.models.generateContent({
                model: currentModel,
                contents: [{
                  parts: [
                    { inlineData: { data: input, mimeType: effectiveMime } },
                    { text: prompt }
                  ]
                }],
                config: {
                  systemInstruction,
                  responseMimeType: "application/json",
                  maxOutputTokens: 8192,
                  responseSchema: responseSchema as any
                }
              }),
            2,
            1200,
            `video-${currentModel}-schema`
          );
          if (res.text && res.text.trim().length > 10) {
            responseText = res.text;
            usedModelName = currentModel;
            console.log(`[processVideoOnServer] Success using ${currentModel} (schema mode)`);
            break;
          }
        } catch (errSchema: any) {
          lastModelError = errSchema;
          console.warn(`[processVideoOnServer] Model ${currentModel} schema attempt failed:`, errSchema?.message || errSchema);

          const isNotFound = errSchema?.status === 404 || errSchema?.code === 404 || (errSchema?.message && (errSchema.message.includes('404') || errSchema.message.toLowerCase().includes('not found')));
          if (isCustom && isNotFound) {
            throw new Error(`Model "${currentModel}" was not found on Google Gemini API. Please check your model identifier.`);
          }

          // Attempt B: with JSON responseMimeType without strict schema
          try {
            const res = await callGeminiWithRetry(
              () =>
                ai.models.generateContent({
                  model: currentModel,
                  contents: [{
                    parts: [
                      { inlineData: { data: input, mimeType: effectiveMime } },
                      { text: `${prompt}\nIMPORTANT: Respond ONLY in valid JSON strictly complying with keys: originalLanguage, transcription, englishTranslation, summary, summaries (object containing english, tamil, hindi, telugu, kannada, malayalam), subtitles (array with sequential startTime float, endTime float, speakerGender, speakerTone, translations object containing english, tamil, hindi, telugu, kannada, malayalam). Subtitles MUST cover the entire duration.` }
                    ]
                  }],
                  config: {
                    systemInstruction,
                    responseMimeType: "application/json",
                    maxOutputTokens: 8192,
                  }
                }),
              2,
              1200,
              `video-${currentModel}-json`
            );
            if (res.text && res.text.trim().length > 10) {
              responseText = res.text;
              usedModelName = currentModel;
              console.log(`[processVideoOnServer] Success using ${currentModel} (json mode)`);
              break;
            }
          } catch (errJson: any) {
            lastModelError = errJson;
            console.warn(`[processVideoOnServer] Model ${currentModel} json mode failed:`, errJson?.message || errJson);
            if (isCustom) {
              throw new Error(`Custom model "${currentModel}" failed: ${errJson?.message || 'Model execution error'}`);
            }
          }
        }
      }

      if (!responseText) {
        throw lastModelError || new Error("Failed to process video with selected Gemini model. All fallback models were exhausted.");
      }

      const jsonText = extractJson(responseText || '{}');
      const parsed = JSON.parse(jsonText) as TranslationResult;
      parsed.usedModel = usedModelName;
      
      parsed.summaries = sanitizeSummaries(parsed.summaries, parsed.summary, parsed.englishTranslation);
      parsed.summary = parsed.summaries.english || parsed.summary;

      if (parsed.subtitles) {
        parsed.subtitles = sanitizeSubtitles(parsed.subtitles, videoDuration);
      }
      return parsed;
    } catch (e: any) {
      console.error("Gemini API Error on server:", e);
      throw new Error(e.message || "Failed to process video with AI. Please try again.");
    }
  } else {
    const formattedDuration = videoDuration && videoDuration > 0
      ? `${Math.round(videoDuration)} seconds (${Math.floor(videoDuration / 60)}m ${Math.round(videoDuration % 60)}s)`
      : null;

    const prompt = `
      ACT AS A DIGITAL FORENSIC VIDEO ANALYST AND SUBTITLE TIMING SPECIALIST.
      Target URL: ${input}
      ${formattedDuration ? `Known Video Duration: ${formattedDuration}.` : ''}
      
      STRICT INSTRUCTIONS:
      1. Use Google Search to find metadata, speech content, and transcripts for this specific video across its entire duration.
      2. Identify the regional Indian language.
      3. Provide full transcript in original script and fluent English translation covering the complete video.
      4. Provide concise summary in English and all regional languages (English, Tamil, Hindi, Telugu, Kannada, Malayalam).
      5. Break into sequential dialogue subtitle segments with CHRONOLOGICAL NON-ZERO TIMESTAMPS in seconds (startTime and endTime) spanning the ENTIRE video. NEVER output 0.0 for multiple segments! Each subsequent segment MUST have an advancing startTime matching the speech audio progression. If longer than 60 seconds, timestamps MUST continue past 60s (e.g. 70s, 95s, 125s, 180s, etc.).
      6. Provide translations for: English, Tamil, Hindi, Telugu, Kannada, and Malayalam.
      
      Output strictly in JSON format.
    `;

    try {
      const { models: modelsToTry, isCustom } = resolveModelList(preferredModel);

      let response: any;
      let lastLinkError: any = null;
      let usedModelName = '';

      for (const currentModel of modelsToTry) {
        try {
          response = await callGeminiWithRetry(
            () =>
              ai.models.generateContent({
                model: currentModel,
                contents: [{ parts: [{ text: prompt }] }],
                config: {
                  tools: [{ googleSearch: {} }],
                  responseMimeType: "application/json",
                  maxOutputTokens: 8192,
                }
              }),
            2,
            1200,
            `link-${currentModel}`
          );
          if (response?.text && response.text.trim().length > 10) {
            console.log(`[processVideoOnServer-Link] Success using ${currentModel}`);
            usedModelName = currentModel;
            break;
          }
        } catch (errSearch: any) {
          lastLinkError = errSearch;
          console.warn(`[processVideoOnServer-Link] ${currentModel} link search failed:`, errSearch?.message || errSearch);
          if (isCustom) {
            throw new Error(`Model "${currentModel}" was not found or failed: ${errSearch?.message || 'Invalid model'}`);
          }
        }
      }

      if (!response || !response.text) {
        throw lastLinkError || new Error("The AI was unable to find specific metadata for this link.");
      }

      const jsonText = extractJson(response.text || '{}');
      const result = JSON.parse(jsonText) as TranslationResult;
      result.usedModel = usedModelName;
      result.groundingChunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks as any;
      
      result.summaries = sanitizeSummaries(result.summaries, result.summary, result.englishTranslation);
      result.summary = result.summaries.english || result.summary;

      if (result.subtitles) {
        result.subtitles = sanitizeSubtitles(result.subtitles, videoDuration);
      }
      return result;
    } catch (e: any) {
      console.error("Gemini Link Error on server:", e);
      throw new Error(e.message || "The AI was unable to find specific metadata for this link.");
    }
  }
};
