/**
 * Audio helper for media processing:
 * - blobToBase64: converts Blob/File to raw base64 string
 * - detectMediaMimeType: ensures safe MIME type for Gemini
 * - extractAudioFromBlob: uses Web Audio API to decode and encode to 16kHz mono WAV base64
 * - formatGeminiError: formats error messages into user-friendly descriptions
 */

export const blobToBase64 = (blob: Blob): Promise<string> => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const res = reader.result as string;
      if (!res) {
        return reject(new Error('Failed to read blob as base64'));
      }
      const commaIdx = res.indexOf(',');
      resolve(commaIdx !== -1 ? res.slice(commaIdx + 1) : res);
    };
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
};

export const detectMediaMimeType = async (file: File | Blob): Promise<string> => {
  if (file.type && file.type.startsWith('video/') || file.type.startsWith('audio/')) {
    // Normalise quicktime to mp4 if needed
    if (file.type === 'video/quicktime') return 'video/mp4';
    return file.type;
  }
  if ('name' in file && typeof file.name === 'string') {
    const ext = file.name.split('.').pop()?.toLowerCase();
    if (ext === 'mp4') return 'video/mp4';
    if (ext === 'webm') return 'video/webm';
    if (ext === 'mov') return 'video/mp4';
    if (ext === 'mp3') return 'audio/mp3';
    if (ext === 'wav') return 'audio/wav';
    if (ext === 'm4a') return 'audio/mp4';
  }
  return 'video/mp4';
};

// Convert AudioBuffer to 16kHz mono WAV format
function audioBufferToWav(buffer: AudioBuffer): ArrayBuffer {
  const numChannels = 1;
  const sampleRate = 16000;
  const format = 1; // PCM
  const bitDepth = 16;

  // Offline rendering to 16kHz mono if needed
  const samples = buffer.getChannelData(0);
  const dataLength = samples.length * (bitDepth / 8);
  const bufferLength = 44 + dataLength;

  const arrayBuffer = new ArrayBuffer(bufferLength);
  const view = new DataView(arrayBuffer);

  const writeString = (offset: number, string: string) => {
    for (let i = 0; i < string.length; i++) {
      view.setUint8(offset + i, string.charCodeAt(i));
    }
  };

  /* RIFF identifier */
  writeString(0, 'RIFF');
  /* file length */
  view.setUint32(4, 36 + dataLength, true);
  /* RIFF type */
  writeString(8, 'WAVE');
  /* format chunk identifier */
  writeString(12, 'fmt ');
  /* format chunk length */
  view.setUint32(16, 16, true);
  /* sample format (raw) */
  view.setUint16(20, format, true);
  /* channel count */
  view.setUint16(22, numChannels, true);
  /* sample rate */
  view.setUint32(24, sampleRate, true);
  /* byte rate (sample rate * block align) */
  view.setUint32(28, sampleRate * numChannels * (bitDepth / 8), true);
  /* block align (channel count * bytes per sample) */
  view.setUint16(32, numChannels * (bitDepth / 8), true);
  /* bits per sample */
  view.setUint16(34, bitDepth, true);
  /* data chunk identifier */
  writeString(36, 'data');
  /* data chunk length */
  view.setUint32(40, dataLength, true);

  // Write PCM samples
  let offset = 44;
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    offset += 2;
  }

  return arrayBuffer;
}

export const extractAudioFromBlob = async (
  blob: Blob
): Promise<{ base64: string; mimeType: string; duration: number } | null> => {
  try {
    const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioContextClass) {
      return null;
    }

    const arrayBuffer = await blob.arrayBuffer();
    const tempCtx = new AudioContextClass();
    let audioBuffer: AudioBuffer;

    try {
      audioBuffer = await tempCtx.decodeAudioData(arrayBuffer);
    } finally {
      if (tempCtx.state !== 'closed') {
        tempCtx.close().catch(() => {});
      }
    }

    if (!audioBuffer || audioBuffer.length === 0) {
      return null;
    }

    const duration = audioBuffer.duration;
    const targetSampleRate = 16000;
    const targetLength = Math.ceil(duration * targetSampleRate);

    // Resample to 16kHz mono
    const offlineCtx = new OfflineAudioContext(1, targetLength, targetSampleRate);
    const source = offlineCtx.createBufferSource();
    source.buffer = audioBuffer;
    source.connect(offlineCtx.destination);
    source.start(0);

    const renderedBuffer = await offlineCtx.startRendering();
    const wavArrayBuffer = audioBufferToWav(renderedBuffer);

    // Convert arrayBuffer to base64
    let binary = '';
    const bytes = new Uint8Array(wavArrayBuffer);
    const len = bytes.byteLength;
    const chunkSize = 8192;
    for (let i = 0; i < len; i += chunkSize) {
      binary += String.fromCharCode.apply(null, Array.from(bytes.subarray(i, i + chunkSize)));
    }
    const base64 = btoa(binary);

    return {
      base64,
      mimeType: 'audio/wav',
      duration,
    };
  } catch (err) {
    console.warn('Failed to extract audio using Web Audio API:', err);
    return null;
  }
};

export const formatGeminiError = (err: any): string => {
  if (!err) return 'Unknown error occurred during processing.';
  let message = err.message || (typeof err === 'string' ? err : JSON.stringify(err));

  // If the error string is raw JSON like {"error":{"code":503,"message":"...","status":"UNAVAILABLE"}}
  try {
    const parsed = typeof err === 'object' && err !== null ? err : JSON.parse(message);
    if (parsed.error?.message) {
      message = parsed.error.message;
    }
  } catch (_) {}

  const lower = message.toLowerCase();

  if (
    lower.includes('503') ||
    lower.includes('high demand') ||
    lower.includes('unavailable') ||
    lower.includes('temporary') ||
    lower.includes('spikes in demand')
  ) {
    return 'The AI model is experiencing a temporary spike in high demand (மாதிரி அதிக பயன்பாட்டில் உள்ளது). Spikes in demand are temporary. Please click "Retry" below to re-submit your video!';
  }

  if (lower.includes('invalid_argument') || lower.includes('400')) {
    return 'The media file format or audio track could not be processed directly. Please click "Retry" or upload the video file again.';
  }

  if (lower.includes('resource_exhausted') || lower.includes('429') || lower.includes('quota')) {
    return 'Rate limit reached. Please wait a few seconds and click "Retry".';
  }

  if (lower.includes('deadline') || lower.includes('timeout')) {
    return 'Processing timed out. Please try clicking "Retry".';
  }

  return message;
};
