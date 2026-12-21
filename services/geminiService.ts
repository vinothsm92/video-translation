import { TranslationResult, SubtitleSegment, SupportedLanguage } from "../types";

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

/**
 * Client service calling backend Gemini endpoints
 */
export const translateSummaryWithGemini = async (
  text: string,
  targetLang: SupportedLanguage,
  model?: string
): Promise<string> => {
  if (!text || !text.trim()) return '';

  try {
    const res = await fetch('/api/gemini/translate-summary', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ text, targetLang, model }),
    });

    if (!res.ok) {
      const errData = await res.json().catch(() => ({ error: 'Translation request failed' }));
      throw new Error(errData.error || `HTTP ${res.status}`);
    }

    const data = await res.json();
    return data.translatedText || text;
  } catch (err) {
    console.error('Error in translateSummaryWithGemini:', err);
    return text;
  }
};

export const processVideoWithGemini = async (
  input: string,
  type: 'FILE' | 'LINK',
  mimeType?: string,
  videoDuration?: number,
  model?: string
): Promise<TranslationResult> => {
  const res = await fetch('/api/gemini/process-video', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      input,
      type,
      mimeType,
      videoDuration,
      model,
    }),
  });

  if (!res.ok) {
    const errData = await res.json().catch(() => ({ error: 'Video processing failed' }));
    throw new Error(errData.error || `Server responded with status ${res.status}`);
  }

  const result: TranslationResult = await res.json();
  return result;
};
