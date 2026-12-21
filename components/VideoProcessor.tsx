import React, { useState, useRef, useEffect, useCallback } from 'react';
import { AppStatus, TranslationResult, Position, SupportedLanguage, SubtitleSegment, VideoItem, GeminiModelId, AVAILABLE_AI_MODELS } from '../types';
import { processVideoWithGemini, translateSummaryWithGemini, sanitizeSubtitles } from '../services/geminiService';
import { extractAudioFromBlob, detectMediaMimeType, blobToBase64, formatGeminiError } from '../services/audioHelper';

const LANGUAGE_OPTIONS: { id: SupportedLanguage; label: string; native: string; flag: string }[] = [
  { id: 'english', label: 'English', native: 'English', flag: '🌐' },
  { id: 'tamil', label: 'Tamil', native: 'தமிழ்', flag: '🇮🇳' },
  { id: 'hindi', label: 'Hindi', native: 'हिंदी', flag: '🇮🇳' },
  { id: 'telugu', label: 'Telugu', native: 'తెలుగు', flag: '🇮🇳' },
  { id: 'kannada', label: 'Kannada', native: 'ಕನ್ನಡ', flag: '🇮🇳' },
  { id: 'malayalam', label: 'Malayalam', native: 'മലയാളം', flag: '🇮🇳' },
];

const SPEED_OPTIONS = [0.5, 0.75, 1, 1.25, 1.5, 2];

const extractVideoDuration = (videoSrc: string): Promise<number> => {
  return new Promise<number>((resolve) => {
    if (!videoSrc) return resolve(0);
    const tempVideo = document.createElement('video');
    tempVideo.preload = 'metadata';
    let settled = false;

    const handleSuccess = () => {
      if (!settled) {
        settled = true;
        const d = tempVideo.duration;
        resolve(d && !isNaN(d) && isFinite(d) && d > 0 ? d : 0);
        tempVideo.removeAttribute('src');
        tempVideo.load();
      }
    };

    tempVideo.onloadedmetadata = handleSuccess;
    tempVideo.ondurationchange = handleSuccess;
    tempVideo.onloadeddata = handleSuccess;
    tempVideo.onerror = () => {
      if (!settled) {
        settled = true;
        resolve(0);
      }
    };

    setTimeout(() => {
      if (!settled) {
        settled = true;
        const d = tempVideo.duration;
        resolve(d && !isNaN(d) && isFinite(d) && d > 0 ? d : 0);
      }
    }, 4500);

    tempVideo.src = videoSrc;
  });
};

export const VideoProcessor: React.FC = () => {
  // Multi-video list state
  const [videos, setVideos] = useState<VideoItem[]>([]);
  const [selectedVideoId, setSelectedVideoId] = useState<string | null>(null);

  // Active video & subtitles state
  const [activeSubtitle, setActiveSubtitle] = useState<SubtitleSegment | null>(null);
  const [activeSegmentIndex, setActiveSegmentIndex] = useState<number | null>(null);

  // Video Player Controls
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTimeDisplay, setCurrentTimeDisplay] = useState(0);
  const [durationDisplay, setDurationDisplay] = useState(0);
  const [progress, setProgress] = useState(0);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [volume, setVolume] = useState(1);
  const [isMuted, setIsMuted] = useState(false);
  const [playbackSpeed, setPlaybackSpeed] = useState(1);
  const [seekFeedback, setSeekFeedback] = useState<{ type: 'forward' | 'rewind' } | null>(null);
  const [hasEnded, setHasEnded] = useState(false);

  // Subtitles & Settings
  const [subtitleEnabled, setSubtitleEnabled] = useState(true);
  const [subtitleLang, setSubtitleLang] = useState<SupportedLanguage>('english');
  const [subtitleFontSize, setSubtitleFontSize] = useState<'sm' | 'md' | 'lg' | 'xl'>('lg');
  const [showSubMenu, setShowSubMenu] = useState(false);
  const [showSpeedMenu, setShowSpeedMenu] = useState(false);
  const [activeTab, setActiveTab] = useState<'timeline' | 'transcript' | 'summary'>('timeline');
  const [isTimelineCollapsed, setIsTimelineCollapsed] = useState(false);
  const [autoScrollTimeline, setAutoScrollTimeline] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [copiedState, setCopiedState] = useState<string | null>(null);
  const [translatingSummaryLang, setTranslatingSummaryLang] = useState<string | null>(null);

  // Subtitle Position Dragging
  const [subPosition, setSubPosition] = useState<Position>({ x: 50, y: 82 });
  const [isDragging, setIsDragging] = useState(false);
  const dragStart = useRef<{ x: number; y: number } | null>(null);

  // Segment Inline Editing
  const [editingSegmentIdx, setEditingSegmentIdx] = useState<number | null>(null);
  const [editedText, setEditedText] = useState('');

  // Link input & RapidAPI state
  const [instagramUrl, setInstagramUrl] = useState('');
  const [showUrlModal, setShowUrlModal] = useState(false);
  const [urlInputTab, setUrlInputTab] = useState<'instagram' | 'direct'>('instagram');
  const [rapidApiKey, setRapidApiKey] = useState(() => {
    return localStorage.getItem('rapidapi_key') || '7169fbcb74msh81da4e14b6b4e1ap161b92jsn5dc836179a67';
  });
  const [showRapidApiSettings, setShowRapidApiSettings] = useState(false);

  const saveRapidApiKey = (key: string) => {
    setRapidApiKey(key);
    localStorage.setItem('rapidapi_key', key.trim());
  };

  // Selected AI Model state (stored in localStorage)
  const [customModelInput, setCustomModelInput] = useState(() => {
    return localStorage.getItem('indic_custom_model_input') || '';
  });
  const [isCustomMode, setIsCustomMode] = useState(() => {
    const saved = localStorage.getItem('indic_gemini_model');
    return saved === 'custom' || (saved ? !AVAILABLE_AI_MODELS.some(m => m.id === saved) : false);
  });

  const [selectedModel, setSelectedModel] = useState<GeminiModelId>(() => {
    const saved = localStorage.getItem('indic_gemini_model') as GeminiModelId;
    if (saved) {
      if (AVAILABLE_AI_MODELS.some(m => m.id === saved)) return saved;
      if (saved !== 'custom') return saved;
      const customSaved = localStorage.getItem('indic_custom_model_input');
      if (customSaved?.trim()) return customSaved.trim();
    }
    return 'gemini-3.8-flash';
  });

  const changeModel = useCallback((modelId: GeminiModelId) => {
    if (modelId === 'custom') {
      setIsCustomMode(true);
      const customName = (customModelInput || localStorage.getItem('indic_custom_model_input') || '').trim();
      if (customName) {
        setSelectedModel(customName);
        localStorage.setItem('indic_gemini_model', customName);
      } else {
        localStorage.setItem('indic_gemini_model', 'custom');
      }
    } else {
      setIsCustomMode(false);
      setSelectedModel(modelId);
      localStorage.setItem('indic_gemini_model', modelId);
    }
  }, [customModelInput]);

  const handleApplyCustomModel = useCallback((name: string) => {
    const clean = name.trim();
    setCustomModelInput(clean);
    localStorage.setItem('indic_custom_model_input', clean);
    if (clean) {
      setSelectedModel(clean);
      localStorage.setItem('indic_gemini_model', clean);
    }
  }, []);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const controlsTimeout = useRef<number | null>(null);
  const timelineItemRefs = useRef<{ [key: number]: HTMLDivElement | null }>({});

  // Video Queue Scroll Navigation Refs & State
  const queueScrollRef = useRef<HTMLDivElement>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);
  const isQueueDraggingRef = useRef(false);
  const queueStartXRef = useRef(0);
  const queueScrollLeftRef = useRef(0);
  const [isQueueDragging, setIsQueueDragging] = useState(false);

  const updateQueueScrollButtons = useCallback(() => {
    if (queueScrollRef.current) {
      const { scrollLeft, scrollWidth, clientWidth } = queueScrollRef.current;
      setCanScrollLeft(scrollLeft > 6);
      setCanScrollRight(scrollLeft < scrollWidth - clientWidth - 6);
    }
  }, []);

  const scrollQueue = (direction: 'left' | 'right') => {
    if (queueScrollRef.current) {
      const scrollAmount = 280;
      queueScrollRef.current.scrollBy({
        left: direction === 'left' ? -scrollAmount : scrollAmount,
        behavior: 'smooth',
      });
      setTimeout(updateQueueScrollButtons, 350);
    }
  };

  const handleQueueWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (queueScrollRef.current) {
      if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
        queueScrollRef.current.scrollLeft += e.deltaY;
        updateQueueScrollButtons();
      }
    }
  };

  const handleQueueMouseDown = (e: React.MouseEvent) => {
    if ((e.target as HTMLElement).closest('button')) return;
    if (!queueScrollRef.current) return;
    isQueueDraggingRef.current = true;
    setIsQueueDragging(true);
    queueStartXRef.current = e.pageX - queueScrollRef.current.offsetLeft;
    queueScrollLeftRef.current = queueScrollRef.current.scrollLeft;
  };

  const handleQueueMouseMove = (e: React.MouseEvent) => {
    if (!isQueueDraggingRef.current || !queueScrollRef.current) return;
    e.preventDefault();
    const x = e.pageX - queueScrollRef.current.offsetLeft;
    const walk = (x - queueStartXRef.current) * 1.5;
    queueScrollRef.current.scrollLeft = queueScrollLeftRef.current - walk;
    updateQueueScrollButtons();
  };

  const handleQueueMouseUpOrLeave = () => {
    isQueueDraggingRef.current = false;
    setIsQueueDragging(false);
  };

  // Active selected video object
  const currentVideo = videos.find(v => v.id === selectedVideoId) || (videos.length > 0 ? videos[0] : null);
  const currentResult = currentVideo?.result || null;
  const currentStatus = currentVideo?.status || AppStatus.IDLE;

  // Video playlist positioning and navigation
  const currentVideoIndex = videos.findIndex(v => v.id === (currentVideo?.id || selectedVideoId));
  const hasPrevVideo = currentVideoIndex > 0;
  const hasNextVideo = currentVideoIndex >= 0 && currentVideoIndex < videos.length - 1;
  const shouldAutoPlayNextRef = useRef(false);

  const handleNavigateVideo = useCallback((direction: 'prev' | 'next') => {
    const currentIndex = videos.findIndex(v => v.id === (currentVideo?.id || selectedVideoId));
    if (currentIndex === -1) return;

    const targetIndex = direction === 'next' ? currentIndex + 1 : currentIndex - 1;
    if (targetIndex >= 0 && targetIndex < videos.length) {
      const targetVideo = videos[targetIndex];
      setSelectedVideoId(targetVideo.id);
      setHasEnded(false);
      setIsPlaying(true);
      shouldAutoPlayNextRef.current = true;
    }
  }, [videos, currentVideo?.id, selectedVideoId]);

  // Track processing in-flight ids to avoid duplicates
  const processingRef = useRef<{ [id: string]: boolean }>({});

  // Process a single video item through Gemini / Instagram Resolver
  const processVideoItem = useCallback(async (item: VideoItem, modelOverride?: GeminiModelId) => {
    if (processingRef.current[item.id]) return;
    processingRef.current[item.id] = true;

    const activeModel = modelOverride || selectedModel;

    setVideos(prev =>
      prev.map(v => (v.id === item.id ? { ...v, status: AppStatus.PROCESSING, errorMessage: undefined } : v))
    );

    try {
      if (item.sourceType === 'INSTAGRAM') {
        // Call backend Instagram resolver
        const currentRapidKey = localStorage.getItem('rapidapi_key') || rapidApiKey || '';
        const response = await fetch('/api/resolve-instagram', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            url: item.originalUrl || item.previewUrl,
            rapidApiKey: currentRapidKey,
          }),
        });
        const data = await response.json();

        if (!data.success || !data.base64Data) {
          throw new Error(data.error || 'Unable to download Instagram video stream directly.');
        }

        // Convert base64 into a local Blob URL for immediate, reliable HTML5 playback
        const binaryString = atob(data.base64Data);
        const len = binaryString.length;
        const bytes = new Uint8Array(len);
        // Process in chunks to prevent memory stack overflows on large video payloads
        const chunkSize = 65536;
        for (let i = 0; i < len; i += chunkSize) {
          const end = Math.min(i + chunkSize, len);
          for (let j = i; j < end; j++) {
            bytes[j] = binaryString.charCodeAt(j);
          }
        }
        const blob = new Blob([bytes], { type: data.mimeType || 'video/mp4' });
        const localBlobUrl = URL.createObjectURL(blob);

        // Extract video duration from blob metadata if possible
        const videoDuration = await extractVideoDuration(localBlobUrl);

        // Update video title & preview URL with instant local blob
        setVideos(prev =>
          prev.map(v =>
            v.id === item.id
              ? {
                  ...v,
                  name: data.title || v.name,
                  previewUrl: localBlobUrl,
                  author: data.author,
                }
              : v
          )
        );

        // Process with Gemini: try extracted compact audio first for speed and zero-container error
        let res: TranslationResult;
        let audioExtraction: { base64: string; mimeType: string; duration: number } | null = null;
        try {
          audioExtraction = await extractAudioFromBlob(blob);
        } catch (audioErr) {
          console.warn('Audio extraction from Instagram blob failed, using video payload:', audioErr);
        }

        if (audioExtraction) {
          res = await processVideoWithGemini(audioExtraction.base64, 'FILE', 'audio/wav', videoDuration || audioExtraction.duration, activeModel);
        } else {
          res = await processVideoWithGemini(data.base64Data, 'FILE', data.mimeType || 'video/mp4', videoDuration, activeModel);
        }

        setVideos(prev =>
          prev.map(v =>
            v.id === item.id
              ? {
                  ...v,
                  status: AppStatus.COMPLETED,
                  result: res,
                  processedByModel: res.usedModel || activeModel,
                  name: data.title || v.name,
                  previewUrl: localBlobUrl,
                }
              : v
          )
        );
      } else if (item.sourceType === 'FILE' && item.file) {
        const file = item.file;
        
        // Extract duration from file preview URL
        let fileDuration = 0;
        if (item.previewUrl) {
          fileDuration = await extractVideoDuration(item.previewUrl);
        }

        const detectedMime = await detectMediaMimeType(file);

        try {
          let res: TranslationResult;
          // Step 1: Extract compact, clean 16kHz mono audio track from the media file.
          // This prevents the 400 INVALID_ARGUMENT error caused by large video payloads or SnapInsta MP4 header quirks.
          let audioExtraction: { base64: string; mimeType: string; duration: number } | null = null;
          try {
            audioExtraction = await extractAudioFromBlob(file);
          } catch (audioErr) {
            console.warn('Audio extraction attempt failed:', audioErr);
          }

          if (audioExtraction) {
            res = await processVideoWithGemini(
              audioExtraction.base64,
              'FILE',
              'audio/wav',
              fileDuration || audioExtraction.duration,
              activeModel
            );
          } else {
            // Step 2: Fallback to reading raw file base64 with normalized MIME type
            const base64Data = await blobToBase64(file);
            res = await processVideoWithGemini(base64Data, 'FILE', detectedMime, fileDuration, activeModel);
          }

          setVideos(prev =>
            prev.map(v => (v.id === item.id ? { ...v, status: AppStatus.COMPLETED, result: res, processedByModel: res.usedModel || activeModel } : v))
          );
        } catch (err: any) {
          console.error('Error processing video file:', err);
          
          // Step 3: If initial attempt failed with INVALID_ARGUMENT or similar, and we can extract audio, attempt automatic audio recovery
          let recovered = false;
          try {
            const audioRecovery = await extractAudioFromBlob(file);
            if (audioRecovery) {
              const res = await processVideoWithGemini(
                audioRecovery.base64,
                'FILE',
                'audio/wav',
                fileDuration || audioRecovery.duration,
                activeModel
              );
              setVideos(prev =>
                prev.map(v => (v.id === item.id ? { ...v, status: AppStatus.COMPLETED, result: res, processedByModel: res.usedModel || activeModel } : v))
              );
              recovered = true;
            }
          } catch (retryErr) {
            console.warn('Audio fallback recovery failed:', retryErr);
          }

          if (!recovered) {
            setVideos(prev =>
              prev.map(v =>
                v.id === item.id
                  ? { ...v, status: AppStatus.ERROR, errorMessage: formatGeminiError(err) }
                  : v
              )
            );
          }
        } finally {
          delete processingRef.current[item.id];
        }
      } else if (item.sourceType === 'LINK') {
        const res = await processVideoWithGemini(item.previewUrl, 'LINK', undefined, undefined, activeModel);
        setVideos(prev =>
          prev.map(v => (v.id === item.id ? { ...v, status: AppStatus.COMPLETED, result: res, processedByModel: res.usedModel || activeModel } : v))
        );
      }
    } catch (err: any) {
      console.error('Error processing item:', err);
      setVideos(prev =>
        prev.map(v =>
          v.id === item.id
            ? { ...v, status: AppStatus.ERROR, errorMessage: formatGeminiError(err) }
            : v
        )
      );
    } finally {
      delete processingRef.current[item.id];
    }
  }, [selectedModel]);

  // Background queue runner: auto-trigger processing for queued videos
  useEffect(() => {
    const queuedItem = videos.find(v => v.status === AppStatus.UPLOADING && !processingRef.current[v.id]);
    if (queuedItem) {
      processVideoItem(queuedItem);
    }
  }, [videos, processVideoItem]);

  // Handle multiple or single file uploads
  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    const newVideoItems: VideoItem[] = [];
    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      const previewUrl = URL.createObjectURL(file);
      const newItem: VideoItem = {
        id: `vid_${Date.now()}_${Math.random().toString(36).substring(2, 7)}_${i}`,
        name: file.name.replace(/\.[^/.]+$/, ''),
        sourceType: 'FILE',
        file: file,
        previewUrl: previewUrl,
        status: AppStatus.UPLOADING,
        uploadedAt: Date.now(),
      };
      newVideoItems.push(newItem);
    }

    setVideos(prev => [...prev, ...newVideoItems]);

    if (!selectedVideoId || videos.length === 0) {
      setSelectedVideoId(newVideoItems[0].id);
    }

    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  // Handle Instagram / URL submission
  const handleUrlSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!instagramUrl.trim()) return;

    const rawUrl = instagramUrl.trim();
    const isInsta = /instagram\.com\/(reel|reels|p|tv)\//i.test(rawUrl) || /^[A-Za-z0-9_-]{10,13}$/.test(rawUrl);

    const newItem: VideoItem = {
      id: `vid_url_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      name: isInsta ? 'Instagram Reel' : (rawUrl.length > 35 ? rawUrl.substring(0, 32) + '...' : rawUrl),
      sourceType: isInsta ? 'INSTAGRAM' : 'LINK',
      previewUrl: rawUrl,
      originalUrl: rawUrl,
      status: AppStatus.UPLOADING,
      uploadedAt: Date.now(),
    };

    setVideos(prev => [...prev, newItem]);
    if (!selectedVideoId || videos.length === 0) {
      setSelectedVideoId(newItem.id);
    }
    setInstagramUrl('');
    setShowUrlModal(false);
  };

  // Remove a video from the list
  const handleRemoveVideo = (id: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    const target = videos.find(v => v.id === id);
    if (target?.previewUrl?.startsWith('blob:')) {
      URL.revokeObjectURL(target.previewUrl);
    }
    const remaining = videos.filter(v => v.id !== id);
    setVideos(remaining);
    delete processingRef.current[id];

    if (selectedVideoId === id) {
      if (remaining.length > 0) {
        setSelectedVideoId(remaining[0].id);
      } else {
        setSelectedVideoId(null);
      }
    }
  };

  // Reset everything
  const handleResetAll = () => {
    videos.forEach(v => {
      if (v.previewUrl?.startsWith('blob:')) {
        URL.revokeObjectURL(v.previewUrl);
      }
    });
    setVideos([]);
    setSelectedVideoId(null);
    setActiveSubtitle(null);
    setActiveSegmentIndex(null);
    setIsPlaying(false);
    setHasEnded(false);
    processingRef.current = {};
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  // Video Controls Visibility
  const handleShowControls = useCallback(() => {
    setControlsVisible(true);
    if (controlsTimeout.current) window.clearTimeout(controlsTimeout.current);
    controlsTimeout.current = window.setTimeout(() => {
      if (isPlaying) setControlsVisible(false);
    }, 3000);
  }, [isPlaying]);

  const toggleFullscreen = useCallback((e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    if (!containerRef.current) return;
    if (!document.fullscreenElement) {
      containerRef.current.requestFullscreen().catch(err => {
        console.error(`Error entering full-screen mode: ${err.message}`);
      });
      setIsFullscreen(true);
    } else {
      document.exitFullscreen();
      setIsFullscreen(false);
    }
  }, []);

  const seekByAmount = useCallback((amount: number) => {
    if (videoRef.current) {
      const newTime = Math.max(0, Math.min(videoRef.current.duration || 0, videoRef.current.currentTime + amount));
      videoRef.current.currentTime = newTime;
      setSeekFeedback({ type: amount > 0 ? 'forward' : 'rewind' });
      setTimeout(() => setSeekFeedback(null), 500);
    }
  }, []);

  const togglePlay = useCallback((e?: React.MouseEvent | KeyboardEvent) => {
    if (e && 'stopPropagation' in e) e.stopPropagation();
    if (videoRef.current) {
      if (videoRef.current.paused) {
        if (hasEnded || (videoRef.current.duration && videoRef.current.currentTime >= videoRef.current.duration - 0.2)) {
          videoRef.current.currentTime = 0;
          setHasEnded(false);
        }
        const playPromise = videoRef.current.play();
        if (playPromise !== undefined) {
          playPromise
            .then(() => {
              setIsPlaying(true);
              setHasEnded(false);
            })
            .catch((err) => {
              console.warn('Playback autoplay restriction or error:', err);
              // Fallback to muted playback if browser blocks unmuted audio
              if (videoRef.current) {
                videoRef.current.muted = true;
                setIsMuted(true);
                videoRef.current.play().then(() => {
                  setIsPlaying(true);
                  setHasEnded(false);
                }).catch(console.error);
              }
            });
        }
      } else {
        videoRef.current.pause();
        setIsPlaying(false);
      }
    }
  }, [hasEnded]);

  // Keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (['input', 'textarea'].includes((document.activeElement?.tagName || '').toLowerCase())) {
        return;
      }
      if (e.code === 'Space') {
        e.preventDefault();
        togglePlay(e);
      } else if (e.code === 'ArrowLeft') {
        e.preventDefault();
        seekByAmount(-5);
      } else if (e.code === 'ArrowRight') {
        e.preventDefault();
        seekByAmount(5);
      } else if (e.code === 'KeyM') {
        e.preventDefault();
        setIsMuted(prev => !prev);
      } else if (e.code === 'KeyF') {
        e.preventDefault();
        toggleFullscreen();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [togglePlay, seekByAmount, toggleFullscreen]);

  // Subtitle synchronization loop
  useEffect(() => {
    let animationFrameId: number;

    const checkSubtitles = () => {
      if (videoRef.current && currentResult?.subtitles) {
        const currentTime = videoRef.current.currentTime;
        setCurrentTimeDisplay(currentTime);

        if (videoRef.current.duration) {
          setDurationDisplay(videoRef.current.duration);
          setProgress((currentTime / videoRef.current.duration) * 100);
        }

        const currentSubIndex = currentResult.subtitles.findIndex(
          s => currentTime >= s.startTime && currentTime <= s.endTime
        );

        if (currentSubIndex !== -1) {
          const currentSub = currentResult.subtitles[currentSubIndex];
          setActiveSubtitle(currentSub);
          setActiveSegmentIndex(currentSubIndex);
        } else {
          setActiveSubtitle(null);
          setActiveSegmentIndex(null);
        }
      }
      animationFrameId = requestAnimationFrame(checkSubtitles);
    };

    animationFrameId = requestAnimationFrame(checkSubtitles);
    return () => cancelAnimationFrame(animationFrameId);
  }, [currentResult]);

  // Auto scroll active segment into view in timeline tab (only within its container if auto-scroll is enabled and not collapsed)
  useEffect(() => {
    if (autoScrollTimeline && !isTimelineCollapsed && activeSegmentIndex !== null && activeTab === 'timeline') {
      const el = timelineItemRefs.current[activeSegmentIndex];
      if (el) {
        // Use scrollIntoView with block: 'nearest' to avoid whole page jumping
        el.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });
      }
    }
  }, [activeSegmentIndex, activeTab, autoScrollTimeline, isTimelineCollapsed]);

  // Fullscreen change listener
  useEffect(() => {
    const handleFullscreenChange = () => {
      setIsFullscreen(!!document.fullscreenElement);
    };
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', handleFullscreenChange);
  }, []);

  // Update video queue scroll indicator state
  useEffect(() => {
    updateQueueScrollButtons();
    const handleResize = () => updateQueueScrollButtons();
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [videos.length, updateQueueScrollButtons]);

  // Auto-scroll selected video into view in the queue
  useEffect(() => {
    if (selectedVideoId && queueScrollRef.current) {
      const selectedEl = queueScrollRef.current.querySelector(`[data-video-id="${selectedVideoId}"]`) as HTMLElement;
      if (selectedEl) {
        selectedEl.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });
      }
      setTimeout(updateQueueScrollButtons, 300);
    }
  }, [selectedVideoId, updateQueueScrollButtons]);

  // Update volume & playback rate on video element
  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.volume = isMuted ? 0 : volume;
      videoRef.current.muted = isMuted;
      videoRef.current.playbackRate = playbackSpeed;
    }
  }, [volume, isMuted, playbackSpeed, selectedVideoId]);

  // Reset player playback status when switching active video
  useEffect(() => {
    setHasEnded(false);
    setCurrentTimeDisplay(0);
    setProgress(0);
    setActiveSubtitle(null);
    setActiveSegmentIndex(null);
  }, [selectedVideoId]);

  // Subtitle Dragging Handlers
  const handleMouseDown = (e: React.MouseEvent) => {
    e.stopPropagation();
    setIsDragging(true);
    dragStart.current = { x: e.clientX, y: e.clientY };
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (!isDragging || !dragStart.current || !containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * 100;
    const y = ((e.clientY - rect.top) / rect.height) * 100;
    setSubPosition({
      x: Math.max(5, Math.min(95, x)),
      y: Math.max(5, Math.min(95, y)),
    });
  };

  const handleMouseUp = () => {
    setIsDragging(false);
    dragStart.current = null;
  };

  const formatTime = (timeInSeconds: number) => {
    if (typeof timeInSeconds !== 'number' || isNaN(timeInSeconds) || timeInSeconds < 0) return '0:00';
    const mins = Math.floor(timeInSeconds / 60);
    const secs = Math.floor(timeInSeconds % 60);
    return `${mins}:${secs.toString().padStart(2, '0')}`;
  };

  const formatSrtTime = (seconds: number) => {
    const hrs = Math.floor(seconds / 3600);
    const mins = Math.floor((seconds % 3600) / 60);
    const secs = Math.floor(seconds % 60);
    const millis = Math.floor((seconds % 1) * 1000);
    return `${hrs.toString().padStart(2, '0')}:${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')},${millis.toString().padStart(3, '0')}`;
  };

  const formatVttTime = (seconds: number) => {
    const hrs = Math.floor(seconds / 3600);
    const mins = Math.floor((seconds % 3600) / 60);
    const secs = Math.floor(seconds % 60);
    const millis = Math.floor((seconds % 1) * 1000);
    return `${hrs.toString().padStart(2, '0')}:${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}.${millis.toString().padStart(3, '0')}`;
  };

  const exportSubtitles = (format: 'srt' | 'vtt' | 'txt') => {
    if (!currentResult?.subtitles) return;
    let content = '';

    if (format === 'srt') {
      currentResult.subtitles.forEach((sub, i) => {
        content += `${i + 1}\n`;
        content += `${formatSrtTime(sub.startTime)} --> ${formatSrtTime(sub.endTime)}\n`;
        content += `${sub.translations[subtitleLang] || sub.translations.english}\n\n`;
      });
    } else if (format === 'vtt') {
      content = 'WEBVTT\n\n';
      currentResult.subtitles.forEach((sub, i) => {
        content += `${i + 1}\n`;
        content += `${formatVttTime(sub.startTime)} --> ${formatVttTime(sub.endTime)}\n`;
        content += `${sub.translations[subtitleLang] || sub.translations.english}\n\n`;
      });
    } else {
      content = `Indic Video Translation - English Transcript\nVideo: ${currentVideo?.name}\nOriginal Language: ${currentResult.originalLanguage}\n\nSummary:\n${currentResult.summary}\n\nEnglish Translation:\n${currentResult.englishTranslation}\n\nOriginal Transcription:\n${currentResult.transcription}`;
    }

    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${currentVideo?.name || 'subtitles'}_${subtitleLang}.${format}`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleCopy = (text: string, type: string) => {
    navigator.clipboard.writeText(text);
    setCopiedState(type);
    setTimeout(() => setCopiedState(null), 2000);
  };

  const handleSummaryLanguageChange = async (lang: SupportedLanguage) => {
    setSubtitleLang(lang);
    if (!currentVideo || !currentResult) return;

    // If summary for this language is not yet generated, translate it with Gemini on-demand
    const existingSummary = currentResult.summaries?.[lang];
    if (!existingSummary && lang !== 'english') {
      const baseSummary = currentResult.summaries?.english || currentResult.summary || currentResult.englishTranslation || '';
      if (baseSummary) {
        try {
          setTranslatingSummaryLang(lang);
          const translated = await translateSummaryWithGemini(baseSummary, lang, selectedModel);
          if (translated) {
            setVideos(prev =>
              prev.map(v => {
                if (v.id === currentVideo.id && v.result) {
                  const updatedSummaries = {
                    ...(v.result.summaries || { english: v.result.summary || baseSummary }),
                    [lang]: translated,
                  };
                  return {
                    ...v,
                    result: {
                      ...v.result,
                      summaries: updatedSummaries as any,
                    },
                  };
                }
                return v;
              })
            );
          }
        } catch (err) {
          console.error('Error translating summary on-demand:', err);
        } finally {
          setTranslatingSummaryLang(null);
        }
      }
    }
  };

  const handleSaveSegmentEdit = (idx: number) => {
    if (!currentResult || !currentResult.subtitles[idx] || !selectedVideoId) return;
    const updatedSubtitles = [...currentResult.subtitles];
    updatedSubtitles[idx].translations[subtitleLang] = editedText;

    const updatedResult = {
      ...currentResult,
      subtitles: updatedSubtitles,
    };

    setVideos(prev =>
      prev.map(v => (v.id === selectedVideoId ? { ...v, result: updatedResult } : v))
    );
    setEditingSegmentIdx(null);
    setEditedText('');
  };

  const filteredSubtitles = currentResult?.subtitles
    ? currentResult.subtitles.filter(sub => {
        if (!searchQuery.trim()) return true;
        const q = searchQuery.toLowerCase();
        const englishText = (sub.translations.english || '').toLowerCase();
        const currentLangText = (sub.translations[subtitleLang] || '').toLowerCase();
        return englishText.includes(q) || currentLangText.includes(q);
      })
    : [];

  const processingCount = videos.filter(v => v.status === AppStatus.PROCESSING || v.status === AppStatus.UPLOADING).length;

  return (
    <div className="w-full max-w-6xl mx-auto space-y-6">
      {/* Hidden Multi-file Input */}
      <input
        type="file"
        ref={fileInputRef}
        onChange={handleFileUpload}
        accept="video/*"
        multiple
        className="hidden"
      />

      {/* GLOBAL AI MODEL SELECTOR BAR */}
      <div className="bg-white/95 dark:bg-slate-900/90 backdrop-blur-md px-4 py-2.5 rounded-2xl border border-slate-200/90 dark:border-slate-800 shadow-sm flex flex-wrap items-center justify-between gap-3 transition-all">
        <div className="flex items-center gap-2">
          <span className="text-sm">⚡</span>
          <span className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-slate-100 tracking-tight whitespace-nowrap">Choose Model:</span>
        </div>

        <div className="flex items-center gap-2 flex-wrap flex-1 justify-end">
          {/* Model Selection Dropdown (Select) */}
          <div className="relative min-w-[200px] max-w-xs flex-1">
            <select
              id="ai-model-select"
              value={AVAILABLE_AI_MODELS.some(m => m.id === selectedModel) ? selectedModel : 'custom'}
              onChange={(e) => changeModel(e.target.value as GeminiModelId)}
              className="w-full appearance-none bg-slate-50 hover:bg-slate-100 dark:bg-slate-800 dark:hover:bg-slate-700/80 text-slate-800 dark:text-slate-100 font-bold text-xs py-2 pl-3 pr-8 rounded-xl border border-slate-300 dark:border-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 cursor-pointer shadow-xs transition-colors"
            >
              {AVAILABLE_AI_MODELS.map((model) => (
                <option key={model.id} value={model.id} className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">
                  {model.id === 'gemini-3.1-flash-lite' ? '⚡ ' : (model.id === 'gemini-flash-latest' ? '🛡️ ' : '✨ ')}
                  {model.name} ({model.badge})
                </option>
              ))}
              <option value="custom" className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">✏️ Custom Model Name...</option>
            </select>
            <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center px-2.5 text-slate-500 dark:text-slate-400">
              <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 9l-7 7-7-7" />
              </svg>
            </div>
          </div>

          {/* Custom Model Input when custom is chosen */}
          {(isCustomMode || !AVAILABLE_AI_MODELS.some(m => m.id === selectedModel)) && (
            <div className="flex items-center gap-1.5 w-full sm:w-auto">
              <input
                type="text"
                placeholder="e.g. gemini-3.8-pro"
                value={customModelInput}
                onChange={(e) => handleApplyCustomModel(e.target.value)}
                className="px-3 py-1.5 text-xs bg-indigo-50/70 dark:bg-indigo-950/60 text-indigo-950 dark:text-indigo-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 font-bold border border-indigo-300 dark:border-indigo-500/40 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500 font-mono w-full sm:w-52 shadow-xs"
              />
              <span className="text-[10px] text-indigo-700 dark:text-indigo-300 bg-indigo-100/90 dark:bg-indigo-500/20 px-2 py-1 rounded-lg font-bold shrink-0">
                Custom
              </span>
            </div>
          )}
        </div>
      </div>

      {/* MULTI-VIDEO PLAYLIST & QUEUE BAR (Visible when at least 1 video is in workspace) */}
      {videos.length > 0 && (
        <div className="bg-white dark:bg-slate-900 p-3 md:p-4 rounded-3xl border border-slate-200/90 dark:border-slate-800 shadow-sm space-y-3 transition-colors">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-indigo-600 dark:bg-indigo-400 animate-pulse"></span>
              <h3 className="text-xs md:text-sm font-extrabold text-slate-900 dark:text-slate-100 tracking-tight flex items-center gap-2">
                <span>Video Queue</span>
                <span className="bg-indigo-50 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 text-[11px] px-2 py-0.5 rounded-full font-bold">
                  {videos.length} {videos.length === 1 ? 'Video' : 'Videos'}
                </span>
                {processingCount > 0 && (
                  <span className="bg-amber-100 dark:bg-amber-500/20 text-amber-800 dark:text-amber-300 text-[10px] px-2 py-0.5 rounded-full font-bold flex items-center gap-1">
                    <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-ping"></span>
                    {processingCount} Processing
                  </span>
                )}
              </h3>
            </div>

            {/* Action buttons: Upload Next Video & Instagram URL */}
            <div className="flex items-center gap-2">
              <button
                onClick={() => fileInputRef.current?.click()}
                className="px-3.5 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl font-bold shadow-sm shadow-indigo-600/30 transition-all text-xs flex items-center gap-1.5 transform active:scale-95"
              >
                <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M12 4v16m8-8H4" />
                </svg>
                <span>+ Upload Next Video</span>
              </button>

              <button
                onClick={() => {
                  setUrlInputTab('instagram');
                  setShowUrlModal(true);
                }}
                className="px-3 py-1.5 bg-gradient-to-r from-pink-500 via-rose-500 to-amber-500 hover:opacity-90 text-white rounded-xl font-bold transition-all text-xs flex items-center gap-1.5 shadow-sm"
                title="Add Instagram Reel URL"
              >
                <svg className="w-3.5 h-3.5 fill-current" viewBox="0 0 24 24">
                  <path d="M12 2.163c3.204 0 3.584.012 4.85.07 3.252.148 4.771 1.691 4.919 4.919.058 1.265.069 1.645.069 4.849 0 3.205-.012 3.584-.069 4.849-.149 3.225-1.664 4.771-4.919 4.919-1.266.058-1.644.07-4.85.07-3.204 0-3.584-.012-4.849-.07-3.26-.149-4.771-1.699-4.919-4.92-.058-1.265-.07-1.644-.07-4.849 0-3.204.13-3.583.07-4.849.149-3.227 1.664-4.771 4.919-4.919 1.266-.057 1.645-.069 4.849-.069zm0-2.163c-3.259 0-3.667.014-4.947.072-4.358.2-6.78 2.618-6.98 6.98-.059 1.281-.073 1.689-.073 4.948 0 3.259.014 3.668.072 4.948.2 4.358 2.618 6.78 6.98 6.98 1.281.058 1.689.072 4.948.072 3.259 0 3.668-.014 4.948-.072 4.354-.2 6.782-2.618 6.979-6.98.059-1.28.073-1.689.073-4.948 0-3.259-.014-3.667-.072-4.947-.196-4.354-2.617-6.78-6.979-6.98-1.281-.059-1.69-.073-4.949-.073zm0 5.838c-3.403 0-6.162 2.759-6.162 6.162s2.759 6.163 6.162 6.163 6.162-2.759 6.162-6.163c0-3.403-2.759-6.162-6.162-6.162zm0 10.162c-2.209 0-4-1.79-4-4 0-2.209 1.791-4 4-4s4 1.791 4 4c0 2.21-1.791 4-4 4zm6.406-11.845c-.796 0-1.441.645-1.441 1.44s.645 1.44 1.441 1.44c.795 0 1.439-.645 1.439-1.44s-.644-1.44-1.439-1.44z"/>
                </svg>
                <span>Instagram URL</span>
              </button>

              <button
                onClick={handleResetAll}
                className="p-1.5 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/15 rounded-xl transition-all"
                title="Clear all videos"
              >
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                </svg>
              </button>
            </div>
          </div>

          {/* Playlist chips horizontally scrollable with navigation controls */}
          <div className="relative">
            {/* Left Nav Arrow Button */}
            {canScrollLeft && (
              <button
                type="button"
                onClick={() => scrollQueue('left')}
                className="absolute -left-2.5 top-1/2 -translate-y-1/2 z-20 w-8 h-8 rounded-full bg-white/95 dark:bg-slate-800/95 backdrop-blur-md shadow-md border border-slate-200/90 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:text-indigo-600 dark:hover:text-indigo-400 hover:scale-110 active:scale-95 transition-all flex items-center justify-center cursor-pointer"
                title="Scroll queue left"
                aria-label="Scroll left"
              >
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M15 19l-7-7 7-7" />
                </svg>
              </button>
            )}

            {/* Right Nav Arrow Button */}
            {canScrollRight && (
              <button
                type="button"
                onClick={() => scrollQueue('right')}
                className="absolute -right-2.5 top-1/2 -translate-y-1/2 z-20 w-8 h-8 rounded-full bg-white/95 dark:bg-slate-800/95 backdrop-blur-md shadow-md border border-slate-200/90 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:text-indigo-600 dark:hover:text-indigo-400 hover:scale-110 active:scale-95 transition-all flex items-center justify-center cursor-pointer"
                title="Scroll queue right"
                aria-label="Scroll right"
              >
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M9 5l7 7-7 7" />
                </svg>
              </button>
            )}

            {/* Scrollable Container with mouse-wheel & drag support */}
            <div
              ref={queueScrollRef}
              onScroll={updateQueueScrollButtons}
              onWheel={handleQueueWheel}
              onMouseDown={handleQueueMouseDown}
              onMouseMove={handleQueueMouseMove}
              onMouseUp={handleQueueMouseUpOrLeave}
              onMouseLeave={handleQueueMouseUpOrLeave}
              className={`flex gap-2.5 overflow-x-auto pb-2 pt-1 px-1 custom-queue-scrollbar scroll-smooth overscroll-x-contain ${
                isQueueDragging ? 'cursor-grabbing select-none' : 'cursor-grab'
              }`}
            >
              {videos.map((vid, idx) => {
                const isSelected = vid.id === selectedVideoId;
                const isVidProcessing = vid.status === AppStatus.PROCESSING || vid.status === AppStatus.UPLOADING;
                const isVidCompleted = vid.status === AppStatus.COMPLETED;
                const isVidError = vid.status === AppStatus.ERROR;

                return (
                  <div
                    key={vid.id}
                    data-video-id={vid.id}
                    onClick={() => {
                      if (!isQueueDraggingRef.current) {
                        setSelectedVideoId(vid.id);
                      }
                    }}
                    className={`flex items-center gap-2.5 px-3 py-2.5 rounded-2xl border transition-all cursor-pointer shrink-0 min-w-[210px] max-w-[260px] select-none ${
                      isSelected
                        ? 'bg-indigo-50/95 dark:bg-indigo-950/60 border-indigo-300 dark:border-indigo-500/50 ring-2 ring-indigo-500/20 shadow-sm'
                        : 'bg-slate-50/80 dark:bg-slate-800/70 hover:bg-slate-100/90 dark:hover:bg-slate-800 border-slate-200 dark:border-slate-700/80'
                    }`}
                  >
                    <div className="w-7 h-7 rounded-xl bg-indigo-100/80 dark:bg-indigo-500/20 text-indigo-700 dark:text-indigo-300 flex items-center justify-center text-[10px] font-black shrink-0 shadow-inner">
                      {vid.sourceType === 'INSTAGRAM' ? '📸' : idx + 1}
                    </div>

                    <div className="text-left flex-1 min-w-0">
                      <p className="text-xs font-bold text-slate-800 dark:text-slate-100 break-words break-all line-clamp-2 leading-snug" title={vid.name}>
                        {vid.name}
                      </p>
                      <div className="flex items-center gap-1 text-[10px] mt-0.5">
                        {isVidProcessing && (
                          <span className="text-amber-600 dark:text-amber-400 font-bold flex items-center gap-1">
                            <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-spin"></span>
                            Translating...
                          </span>
                        )}
                        {isVidCompleted && (
                          <span className="text-emerald-700 dark:text-emerald-400 font-semibold flex items-center gap-1">
                            <span>✓ Ready</span>
                            {vid.result?.originalLanguage && (
                              <span className="bg-emerald-100 dark:bg-emerald-500/20 text-emerald-800 dark:text-emerald-300 px-1.5 py-0.2 rounded font-bold uppercase text-[9px]">
                                {vid.result.originalLanguage}
                              </span>
                            )}
                          </span>
                        )}
                        {isVidError && (
                          <span className="text-rose-600 dark:text-rose-400 font-semibold">⚠️ Failed</span>
                        )}
                      </div>
                    </div>

                    <button
                      onClick={(e) => handleRemoveVideo(vid.id, e)}
                      className="p-1 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/15 rounded-lg transition-all"
                      title="Remove video from queue"
                    >
                      <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12" />
                      </svg>
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* URL / INSTAGRAM INPUT MODAL */}
      {showUrlModal && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-3xl p-6 max-w-md w-full border border-slate-200 dark:border-slate-800 shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="w-7 h-7 rounded-lg bg-gradient-to-tr from-pink-500 to-amber-500 flex items-center justify-center text-white">
                  <svg className="w-4 h-4 fill-current" viewBox="0 0 24 24">
                    <path d="M12 2.163c3.204 0 3.584.012 4.85.07 3.252.148 4.771 1.691 4.919 4.919.058 1.265.069 1.645.069 4.849 0 3.205-.012 3.584-.069 4.849-.149 3.225-1.664 4.771-4.919 4.919-1.266.058-1.644.07-4.85.07-3.204 0-3.584-.012-4.849-.07-3.26-.149-4.771-1.699-4.919-4.92-.058-1.265-.07-1.644-.07-4.849 0-3.204.13-3.583.07-4.849.149-3.227 1.664-4.771 4.919-4.919 1.266-.057 1.645-.069 4.849-.069zm0-2.163c-3.259 0-3.667.014-4.947.072-4.358.2-6.78 2.618-6.98 6.98-.059 1.281-.073 1.689-.073 4.948 0 3.259.014 3.668.072 4.948.2 4.358 2.618 6.78 6.98 6.98 1.281.058 1.689.072 4.948.072 3.259 0 3.668-.014 4.948-.072 4.354-.2 6.782-2.618 6.979-6.98.059-1.28.073-1.689.073-4.948 0-3.259-.014-3.667-.072-4.947-.196-4.354-2.617-6.78-6.979-6.98-1.281-.059-1.69-.073-4.949-.073zm0 5.838c-3.403 0-6.162 2.759-6.162 6.162s2.759 6.163 6.162 6.163 6.162-2.759 6.162-6.163c0-3.403-2.759-6.162-6.162-6.162zm0 10.162c-2.209 0-4-1.79-4-4 0-2.209 1.791-4 4-4s4 1.791 4 4c0 2.21-1.791 4-4 4zm6.406-11.845c-.796 0-1.441.645-1.441 1.44s.645 1.44 1.441 1.44c.795 0 1.439-.645 1.439-1.44s-.644-1.44-1.439-1.44z"/>
                  </svg>
                </div>
                <h3 className="text-base font-extrabold text-slate-900 dark:text-white">Add Instagram Reel / URL</h3>
              </div>
              <button
                onClick={() => setShowUrlModal(false)}
                className="p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 rounded-lg transition-colors"
              >
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>

            <form onSubmit={handleUrlSubmit} className="space-y-3">
              <div>
                <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                  Paste Instagram Reel Link
                </label>
                <input
                  type="url"
                  placeholder="https://www.instagram.com/reel/C..."
                  value={instagramUrl}
                  onChange={(e) => setInstagramUrl(e.target.value)}
                  autoFocus
                  className="w-full px-4 py-3 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 rounded-xl focus:outline-none focus:ring-2 focus:ring-pink-500"
                />
              </div>

              {/* Collapsible RapidAPI Settings */}
              <div className="border border-slate-200/80 dark:border-slate-700/80 rounded-2xl p-3 bg-slate-50/50 dark:bg-slate-800/50 space-y-2">
                <button
                  type="button"
                  onClick={() => setShowRapidApiSettings(prev => !prev)}
                  className="w-full flex items-center justify-between text-[11px] font-bold text-slate-700 dark:text-slate-200 hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors"
                >
                  <span className="flex items-center gap-1.5">
                    <span>🔑</span>
                    <span>RapidAPI Key (Optional for 100% Guaranteed Extraction)</span>
                  </span>
                  <span className="text-slate-400">{showRapidApiSettings ? '▲' : '▼'}</span>
                </button>

                {showRapidApiSettings && (
                  <div className="space-y-2 pt-1 border-t border-slate-200/60 dark:border-slate-700/60">
                    <input
                      type="password"
                      placeholder="Paste your RapidAPI Key here..."
                      value={rapidApiKey}
                      onChange={(e) => saveRapidApiKey(e.target.value)}
                      className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                    <p className="text-[10px] text-slate-500 dark:text-slate-400 leading-tight">
                      Free RapidAPI keys from Instagram Downloader APIs bypass all cloud rate limits. Key is saved locally in your browser.
                    </p>
                  </div>
                )}
              </div>

              <div className="bg-pink-50/60 dark:bg-pink-950/40 p-3 rounded-xl border border-pink-100 dark:border-pink-500/30 text-[11px] text-pink-900 dark:text-pink-200 leading-snug">
                💡 <span className="font-semibold">Tip:</span> Works with public reels. The app extracts stream, translates with Gemini 3 Flash, and synchronizes English subtitles!
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowUrlModal(false)}
                  className="px-4 py-2 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-xl text-xs font-bold transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={!instagramUrl.trim()}
                  className="px-5 py-2 bg-gradient-to-r from-pink-500 via-rose-500 to-amber-500 hover:opacity-90 disabled:opacity-50 text-white rounded-xl text-xs font-bold shadow-md shadow-pink-500/20"
                >
                  Fetch & Translate
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* STATE 1: IDLE / ZERO VIDEOS UPLOADED */}
      {videos.length === 0 && (
        <div className="space-y-8">
          <div className="bg-white dark:bg-slate-900 p-8 md:p-14 rounded-[2.5rem] border border-slate-200/80 dark:border-slate-800 shadow-xl dark:shadow-black/30 text-center space-y-6 transition-colors">
            <div className="w-20 h-20 bg-indigo-50 dark:bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 rounded-3xl mx-auto flex items-center justify-center shadow-inner">
              <svg className="w-10 h-10" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M7 16a4 4 0 01-.88-7.903A5 5 0 1115.9 6L16 6a5 5 0 011 9.9M15 13l-3-3m0 0l-3 3m3-3v12" />
              </svg>
            </div>
            <div className="max-w-xl mx-auto">
              <h2 className="text-2xl md:text-3xl font-extrabold text-slate-900 dark:text-white tracking-tight">
                Upload Indian Video / Instagram Reel
              </h2>
              <p className="text-sm md:text-base text-slate-500 dark:text-slate-400 mt-2 leading-relaxed">
                Upload video files or paste <span className="font-bold text-pink-600 dark:text-pink-400">Instagram Reel URLs</span> in <span className="font-semibold text-indigo-600 dark:text-indigo-400">Tamil, Hindi, Telugu, Kannada, or Malayalam</span> to automatically translate and generate English subtitles.
              </p>
            </div>

            {/* Main Action Buttons */}
            <div className="pt-2 flex flex-col sm:flex-row items-center justify-center gap-4">
              <button
                onClick={() => fileInputRef.current?.click()}
                className="w-full sm:w-auto px-8 py-4 bg-indigo-600 hover:bg-indigo-700 text-white rounded-2xl font-bold shadow-lg shadow-indigo-600/30 transition-all transform active:scale-95 text-sm uppercase tracking-wider flex items-center justify-center gap-2"
              >
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12" />
                </svg>
                <span>Select Video File(s)</span>
              </button>

              <button
                onClick={() => {
                  setUrlInputTab('instagram');
                  setShowUrlModal(true);
                }}
                className="w-full sm:w-auto px-6 py-4 bg-gradient-to-r from-pink-500 via-rose-500 to-amber-500 hover:opacity-95 text-white rounded-2xl font-bold shadow-lg shadow-pink-500/25 transition-all transform active:scale-95 text-sm uppercase tracking-wider flex items-center justify-center gap-2"
              >
                <svg className="w-5 h-5 fill-current" viewBox="0 0 24 24">
                  <path d="M12 2.163c3.204 0 3.584.012 4.85.07 3.252.148 4.771 1.691 4.919 4.919.058 1.265.069 1.645.069 4.849 0 3.205-.012 3.584-.069 4.849-.149 3.225-1.664 4.771-4.919 4.919-1.266.058-1.644.07-4.85.07-3.204 0-3.584-.012-4.849-.07-3.26-.149-4.771-1.699-4.919-4.92-.058-1.265-.07-1.644-.07-4.849 0-3.204.13-3.583.07-4.849.149-3.227 1.664-4.771 4.919-4.919 1.266-.057 1.645-.069 4.849-.069zm0-2.163c-3.259 0-3.667.014-4.947.072-4.358.2-6.78 2.618-6.98 6.98-.059 1.281-.073 1.689-.073 4.948 0 3.259.014 3.668.072 4.948.2 4.358 2.618 6.78 6.98 6.98 1.281.058 1.689.072 4.948.072 3.259 0 3.668-.014 4.948-.072 4.354-.2 6.782-2.618 6.979-6.98.059-1.28.073-1.689.073-4.948 0-3.259-.014-3.667-.072-4.947-.196-4.354-2.617-6.78-6.979-6.98-1.281-.059-1.69-.073-4.949-.073zm0 5.838c-3.403 0-6.162 2.759-6.162 6.162s2.759 6.163 6.162 6.163 6.162-2.759 6.162-6.163c0-3.403-2.759-6.162-6.162-6.162zm0 10.162c-2.209 0-4-1.79-4-4 0-2.209 1.791-4 4-4s4 1.791 4 4c0 2.21-1.791 4-4 4zm6.406-11.845c-.796 0-1.441.645-1.441 1.44s.645 1.44 1.441 1.44c.795 0 1.439-.645 1.439-1.44s-.644-1.44-1.439-1.44z"/>
                </svg>
                <span>Paste Instagram URL</span>
              </button>
            </div>

            {/* Quick Instagram Paste Box */}
            <div className="pt-6 border-t border-slate-100 dark:border-slate-800 max-w-lg mx-auto">
              <p className="text-xs font-semibold text-slate-400 dark:text-slate-500 uppercase tracking-widest mb-3">Or Paste Instagram Reel / Video URL</p>
              <form onSubmit={handleUrlSubmit} className="flex gap-2">
                <input
                  type="url"
                  placeholder="https://www.instagram.com/reel/..."
                  value={instagramUrl}
                  onChange={(e) => setInstagramUrl(e.target.value)}
                  className="flex-1 px-4 py-3 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 rounded-xl focus:outline-none focus:ring-2 focus:ring-pink-500"
                />
                <button
                  type="submit"
                  disabled={!instagramUrl.trim()}
                  className="px-5 py-3 bg-slate-900 hover:bg-slate-800 dark:bg-indigo-600 dark:hover:bg-indigo-500 disabled:opacity-50 text-white rounded-xl font-bold text-xs transition-all"
                >
                  Analyze
                </button>
              </form>
            </div>

            <div className="pt-4 flex flex-wrap justify-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              <span className="bg-slate-100 dark:bg-slate-800 px-3 py-1 rounded-full">Instagram Reels</span>
              <span className="bg-slate-100 dark:bg-slate-800 px-3 py-1 rounded-full">MP4, WebM, MOV</span>
              <span className="bg-slate-100 dark:bg-slate-800 px-3 py-1 rounded-full">Multi-Video Queue</span>
              <span className="bg-slate-100 dark:bg-slate-800 px-3 py-1 rounded-full">Gemini 3 Flash Powered</span>
            </div>
          </div>
        </div>
      )}

      {/* STATE 2: CURRENT SELECTED VIDEO IS PROCESSING OR UPLOADING */}
      {(currentStatus === AppStatus.UPLOADING || currentStatus === AppStatus.PROCESSING) && currentVideo && (
        <div className="bg-white dark:bg-slate-900 p-8 md:p-14 rounded-[2.5rem] border border-slate-100 dark:border-slate-800 shadow-xl dark:shadow-black/30 text-center space-y-6 transition-colors">
          <div className="relative w-24 h-24 mx-auto">
            <div className={`w-24 h-24 border-4 rounded-full animate-spin ${
              currentVideo.sourceType === 'INSTAGRAM' ? 'border-pink-100 dark:border-pink-500/20 border-t-pink-600 dark:border-t-pink-400' : 'border-indigo-100 dark:border-indigo-500/20 border-t-indigo-600 dark:border-t-indigo-400'
            }`}></div>
            <div className="absolute inset-0 flex items-center justify-center font-black text-xl">
              {currentVideo.sourceType === 'INSTAGRAM' ? '📸' : '✨'}
            </div>
          </div>

          <div className="max-w-xl mx-auto space-y-2">
            <div className={`inline-block px-4 py-2 text-xs font-bold rounded-2xl mb-1 max-w-full break-words break-all leading-relaxed shadow-sm border ${
              currentVideo.sourceType === 'INSTAGRAM'
                ? 'bg-pink-50 dark:bg-pink-950/50 text-pink-700 dark:text-pink-300 border-pink-200 dark:border-pink-500/30'
                : 'bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 border-indigo-200 dark:border-indigo-500/30'
            }`}>
              <span className="opacity-75">{currentVideo.sourceType === 'INSTAGRAM' ? 'Instagram Reel: ' : 'Video File: '}</span>
              <span className="font-extrabold break-words break-all [overflow-wrap:anywhere]">{currentVideo.name}</span>
            </div>
            <h3 className="text-xl font-extrabold text-slate-900 dark:text-white">
              {currentVideo.sourceType === 'INSTAGRAM' ? 'Fetching Reel & Translating...' : 'Translating & Generating Subtitles...'}
            </h3>
            <p className="text-xs md:text-sm text-slate-500 dark:text-slate-400">
              Analyzing Indian speech nuances with Gemini 3 Flash, creating English translation, and generating timestamped subtitles.
            </p>
          </div>

          {/* PROMINENT UPLOAD NEXT VIDEO BUTTON DURING PROCESSING */}
          <div className="pt-4 border-t border-slate-100 dark:border-slate-800 max-w-lg mx-auto flex flex-col sm:flex-row items-center justify-center gap-3">
            <button
              onClick={() => fileInputRef.current?.click()}
              className="w-full sm:w-auto px-6 py-3.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-2xl font-bold shadow-md shadow-indigo-500/20 transition-all text-xs uppercase tracking-wider flex items-center justify-center gap-2 transform active:scale-95"
            >
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M12 4v16m8-8H4" />
              </svg>
              <span>+ Upload Next Video</span>
            </button>

            <button
              onClick={() => {
                setUrlInputTab('instagram');
                setShowUrlModal(true);
              }}
              className="w-full sm:w-auto px-5 py-3.5 bg-gradient-to-r from-pink-500 via-rose-500 to-amber-500 hover:opacity-90 text-white rounded-2xl font-bold transition-all text-xs uppercase tracking-wider flex items-center justify-center gap-2 shadow-sm"
            >
              <svg className="w-4 h-4 fill-current" viewBox="0 0 24 24">
                <path d="M12 2.163c3.204 0 3.584.012 4.85.07 3.252.148 4.771 1.691 4.919 4.919.058 1.265.069 1.645.069 4.849 0 3.205-.012 3.584-.069 4.849-.149 3.225-1.664 4.771-4.919 4.919-1.266.058-1.644.07-4.85.07-3.204 0-3.584-.012-4.849-.07-3.26-.149-4.771-1.699-4.919-4.92-.058-1.265-.07-1.644-.07-4.849 0-3.204.13-3.583.07-4.849.149-3.227 1.664-4.771 4.919-4.919 1.266-.057 1.645-.069 4.849-.069zm0-2.163c-3.259 0-3.667.014-4.947.072-4.358.2-6.78 2.618-6.98 6.98-.059 1.281-.073 1.689-.073 4.948 0 3.259.014 3.668.072 4.948.2 4.358 2.618 6.78 6.98 6.98 1.281.058 1.689.072 4.948.072 3.259 0 3.668-.014 4.948-.072 4.354-.2 6.782-2.618 6.979-6.98.059-1.28.073-1.689.073-4.948 0-3.259-.014-3.667-.072-4.947-.196-4.354-2.617-6.78-6.979-6.98-1.281-.059-1.69-.073-4.949-.073zm0 5.838c-3.403 0-6.162 2.759-6.162 6.162s2.759 6.163 6.162 6.163 6.162-2.759 6.162-6.163c0-3.403-2.759-6.162-6.162-6.162zm0 10.162c-2.209 0-4-1.79-4-4 0-2.209 1.791-4 4-4s4 1.791 4 4c0 2.21-1.791 4-4 4zm6.406-11.845c-.796 0-1.441.645-1.441 1.44s.645 1.44 1.441 1.44c.795 0 1.439-.645 1.439-1.44s-.644-1.44-1.439-1.44z"/>
              </svg>
              <span>+ Add Instagram Reel</span>
            </button>
          </div>
        </div>
      )}

      {/* STATE 3: CURRENT SELECTED VIDEO ERROR VIEW */}
      {currentStatus === AppStatus.ERROR && currentVideo && (
        <div className="bg-white dark:bg-slate-900 p-8 md:p-12 rounded-[2.5rem] border border-rose-100 dark:border-rose-500/30 shadow-xl dark:shadow-black/30 text-center space-y-6 transition-colors">
          <div className="w-16 h-16 bg-rose-50 dark:bg-rose-500/15 text-rose-600 dark:text-rose-400 rounded-2xl mx-auto flex items-center justify-center">
            <svg className="w-8 h-8" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
            </svg>
          </div>
          <div className="max-w-xl mx-auto space-y-2">
            <h3 className="text-lg font-bold text-slate-900 dark:text-white break-words break-all leading-snug">
              {currentVideo.sourceType === 'INSTAGRAM' ? 'Instagram Video Notice' : 'Processing Failed'}: <span className="text-rose-700 dark:text-rose-400">{currentVideo.name}</span>
            </h3>
            <p className="text-xs text-rose-600 dark:text-rose-300 font-medium break-words">
              {currentVideo.errorMessage || 'Could not process this video.'}
            </p>

            {currentVideo.sourceType === 'INSTAGRAM' && (currentVideo.errorMessage?.includes('Cloud Protection') || currentVideo.errorMessage?.includes('Unable to download')) && (
              <div className="bg-amber-50/90 dark:bg-amber-950/40 p-4 rounded-2xl border border-amber-200 dark:border-amber-500/30 text-left text-xs text-amber-900 dark:text-amber-200 space-y-2 mt-3 shadow-sm">
                <p className="font-bold flex items-center gap-1.5 text-amber-950 dark:text-amber-100">
                  <span>💡 ஏன் இந்த அறிவிப்பு? (Why this happens):</span>
                </p>
                <p className="leading-relaxed">
                  Instagram-ன் Cloud Bot Protection காரணமாக, சில பொதுவான ரீல்களை சர்வர் மூலம் நேரடியாகப் பெறத் தடை ஏற்படுகிறது.
                </p>
                <div className="pt-1 flex flex-wrap items-center gap-2">
                  <a
                    href="https://snapinsta.app"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 px-3 py-1.5 bg-pink-600 hover:bg-pink-700 text-white rounded-lg font-bold text-[11px] transition-all shadow-sm"
                  >
                    <span>1-Click Save Reel (SnapInsta)</span>
                    <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14" />
                    </svg>
                  </a>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">அப்புறம் கீழே உள்ள பட்டன் மூலம் பதிவேற்றலாம்!</span>
                </div>
              </div>
            )}
            {currentVideo.errorMessage && (currentVideo.errorMessage.includes('high demand') || currentVideo.errorMessage.includes('503') || currentVideo.errorMessage.includes('UNAVAILABLE') || currentVideo.errorMessage.includes('பயன்பாட்டில்')) && (
              <div className="bg-indigo-50/90 dark:bg-indigo-950/50 p-4 rounded-2xl border border-indigo-200 dark:border-indigo-500/30 text-left text-xs text-indigo-900 dark:text-indigo-200 space-y-3 mt-3 shadow-sm">
                <div className="flex items-center justify-between">
                  <p className="font-bold flex items-center gap-1.5 text-indigo-950 dark:text-indigo-100">
                    <span>⚡ தற்காலிக மாதிரி சுமை (Temporary Model Demand Spike):</span>
                  </p>
                  <span className="text-[10px] bg-indigo-200/80 dark:bg-indigo-500/30 text-indigo-800 dark:text-indigo-200 font-bold px-2 py-0.5 rounded-full">
                    HTTP 503
                  </span>
                </div>
                <p className="leading-relaxed text-indigo-800 dark:text-indigo-200">
                  {AVAILABLE_AI_MODELS.find(m => m.id === selectedModel)?.name} மாதிரி தற்போது கூகிள் சர்வரில் அதிக பயன்பாட்டில் உள்ளது (Spikes in demand are temporary). கீழே உள்ள <b>Flash Lite</b> அல்லது <b>Gemini 2.5</b> மாதிரியை தேர்வு செய்து உடனே இயக்கலாம்!
                </p>

                <p className="text-[11px] text-indigo-700 dark:text-indigo-300">
                  💡 <b>Tip:</b> கீழே உள்ள <b>Select AI Model</b> தேர்வுப் பட்டியலைப் பயன்படுத்தி <b>Gemini 3.1 Flash Lite</b>-க்கு மாற்றினால் சுமை இல்லாமல் உடனே செயலாக்கப்படும்!
                </p>
              </div>
            )}

            {/* In-Card Model Select Dropdown */}
            <div className="bg-slate-50 dark:bg-slate-800/70 p-3.5 rounded-2xl border border-slate-200/80 dark:border-slate-700 text-left space-y-2 mt-2">
              <div className="flex items-center justify-between flex-wrap gap-1">
                <span className="text-xs font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
                  <span>⚙️ Select AI Model (மாதிரி தேர்வு):</span>
                </span>
                <span className="text-[10px] text-slate-500 dark:text-slate-400">Choose model and re-analyze</span>
              </div>
              <div className="relative">
                <select
                  value={AVAILABLE_AI_MODELS.some(m => m.id === selectedModel) ? selectedModel : 'custom'}
                  onChange={(e) => {
                    const newModel = e.target.value as GeminiModelId;
                    changeModel(newModel);
                    if (newModel !== 'custom') {
                      processVideoItem(currentVideo, newModel);
                    }
                  }}
                  className="w-full appearance-none bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 font-bold text-xs py-2.5 pl-3.5 pr-9 rounded-xl border border-slate-300 dark:border-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-500 cursor-pointer shadow-xs transition-colors"
                >
                  {AVAILABLE_AI_MODELS.map((model) => (
                    <option key={model.id} value={model.id} className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">
                      {model.id === 'gemini-3.1-flash-lite' ? '⚡ ' : (model.id === 'gemini-flash-latest' ? '🛡️ ' : '✨ ')}
                      {model.name} — {model.badge} ({model.speed})
                    </option>
                  ))}
                  <option value="custom" className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">✏️ Custom Model Name...</option>
                </select>
                <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center px-3 text-slate-500 dark:text-slate-400">
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 9l-7 7-7-7" />
                  </svg>
                </div>
              </div>

              {/* Custom Model Input in Error Card */}
              {(isCustomMode || !AVAILABLE_AI_MODELS.some(m => m.id === selectedModel)) && (
                <div className="flex items-center gap-2 pt-1">
                  <input
                    type="text"
                    placeholder="Enter custom model (e.g. gemini-3.8-pro)"
                    value={customModelInput}
                    onChange={(e) => handleApplyCustomModel(e.target.value)}
                    className="flex-1 px-3 py-2 text-xs bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 font-bold border border-indigo-300 dark:border-indigo-500/40 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500 font-mono shadow-xs"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (customModelInput.trim()) {
                        processVideoItem(currentVideo, customModelInput.trim());
                      }
                    }}
                    className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold transition-all shadow-sm active:scale-95 shrink-0"
                  >
                    Run Model
                  </button>
                </div>
              )}
            </div>
          </div>

          <div className="flex flex-wrap justify-center gap-3 pt-2">
            <button
              onClick={() => processVideoItem(currentVideo)}
              className="px-6 py-3 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl font-bold text-xs uppercase tracking-wider transition-all flex items-center gap-2 shadow-md shadow-indigo-600/25 active:scale-95"
            >
              <svg className="w-4 h-4 fill-none stroke-current" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
              </svg>
              <span>Retry with {AVAILABLE_AI_MODELS.find(m => m.id === selectedModel)?.name || selectedModel}</span>
            </button>
            <button
              onClick={() => fileInputRef.current?.click()}
              className="px-5 py-3 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 rounded-xl font-bold text-xs uppercase tracking-wider transition-all flex items-center gap-2"
            >
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12" />
              </svg>
              <span>Upload Video File Directly</span>
            </button>
          </div>
        </div>
      )}

      {/* STATE 4: COMPLETED STATE - VIDEO PLAYER + TRANSLATION WORKSPACE */}
      {currentStatus === AppStatus.COMPLETED && currentResult && currentVideo && (
        <div className="space-y-6">
          {/* Quick Header Bar */}
          <div className="bg-white dark:bg-slate-900 p-4 md:p-5 rounded-3xl border border-slate-200/80 dark:border-slate-800 shadow-sm flex flex-wrap items-center justify-between gap-3 transition-colors">
            <div className="flex items-center gap-3">
              <div className={`w-10 h-10 rounded-2xl flex items-center justify-center font-black ${
                currentVideo.sourceType === 'INSTAGRAM' ? 'bg-gradient-to-tr from-pink-500 to-amber-500 text-white' : 'bg-indigo-50 dark:bg-indigo-500/15 border border-indigo-100 dark:border-indigo-500/30 text-indigo-600 dark:text-indigo-400'
              }`}>
                {currentVideo.sourceType === 'INSTAGRAM' ? '📸' : '🎬'}
              </div>
              <div className="min-w-0 flex-1">
                <h2 className="text-sm md:text-base font-black text-slate-900 dark:text-white flex flex-wrap items-center gap-2">
                  <span className="break-words break-all max-w-full leading-snug">{currentVideo.name}</span>
                  <span className="text-[10px] bg-emerald-100 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 px-2 py-0.5 rounded-full font-bold uppercase shrink-0">
                    {currentResult.originalLanguage}
                  </span>
                  {(() => {
                    const actualModel = currentVideo.processedByModel || currentResult.usedModel || selectedModel;
                    const actualModelDisplayName = AVAILABLE_AI_MODELS.find(m => m.id === actualModel)?.name || actualModel;
                    const hasModelDifference = actualModel !== selectedModel;
                    return (
                      <>
                        <span
                          className="text-[10px] bg-indigo-50 dark:bg-indigo-500/15 border border-indigo-200/80 dark:border-indigo-500/30 text-indigo-700 dark:text-indigo-300 px-2.5 py-0.5 rounded-full font-bold flex items-center gap-1 shrink-0"
                          title={`Video processed by: ${actualModel}`}
                        >
                          <span>⚡</span>
                          <span>Model: {actualModelDisplayName}</span>
                        </span>

                        {hasModelDifference && (
                          <button
                            type="button"
                            onClick={() => processVideoItem(currentVideo, selectedModel)}
                            className="text-[10px] px-2.5 py-0.5 bg-amber-50 hover:bg-amber-100 dark:bg-amber-500/15 dark:hover:bg-amber-500/25 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-500/40 rounded-full font-bold transition-all flex items-center gap-1 shadow-xs active:scale-95 shrink-0"
                            title={`Re-run video processing with newly selected model ${selectedModel}`}
                          >
                            <span>🔄 Re-analyze with {AVAILABLE_AI_MODELS.find(m => m.id === selectedModel)?.name || selectedModel}</span>
                          </button>
                        )}
                      </>
                    );
                  })()}
                  {currentVideo.author && (
                    <span className="text-[10px] bg-pink-100 dark:bg-pink-500/20 text-pink-800 dark:text-pink-300 px-2 py-0.5 rounded-full font-bold shrink-0">
                      @{currentVideo.author}
                    </span>
                  )}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {currentResult.subtitles.length} dialogue segments • English Subtitles Ready
                </p>
              </div>
            </div>

            {/* Header Action Buttons */}
            <div className="flex items-center gap-2 flex-wrap">
              {videos.length > 1 && (
                <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-2xl border border-slate-200 dark:border-slate-700">
                  <button
                    disabled={!hasPrevVideo}
                    onClick={() => handleNavigateVideo('prev')}
                    className={`px-2.5 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1 transition-all ${
                      !hasPrevVideo
                        ? 'text-slate-400 dark:text-slate-600 opacity-40 cursor-not-allowed'
                        : 'text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-slate-700 hover:shadow-sm active:scale-95'
                    }`}
                    title={!hasPrevVideo ? 'First video in playlist' : 'Play previous video'}
                  >
                    <svg className="w-3.5 h-3.5 fill-current" viewBox="0 0 24 24"><path d="M6 6h2v12H6zm3.5 6l8.5 6V6z"/></svg>
                    <span className="hidden sm:inline text-[11px]">Prev</span>
                  </button>
                  <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300 px-2 font-mono">
                    {currentVideoIndex + 1} / {videos.length}
                  </span>
                  <button
                    disabled={!hasNextVideo}
                    onClick={() => handleNavigateVideo('next')}
                    className={`px-2.5 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1 transition-all ${
                      !hasNextVideo
                        ? 'text-slate-400 dark:text-slate-600 opacity-40 cursor-not-allowed'
                        : 'text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-slate-700 hover:shadow-sm active:scale-95'
                    }`}
                    title={!hasNextVideo ? 'Last video in playlist' : 'Play next video'}
                  >
                    <span className="hidden sm:inline text-[11px]">Next</span>
                    <svg className="w-3.5 h-3.5 fill-current" viewBox="0 0 24 24"><path d="M6 18l8.5-6L6 6v12zM16 6v12h2V6h-2z"/></svg>
                  </button>
                </div>
              )}

              <button
                onClick={() => fileInputRef.current?.click()}
                className="px-4 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-2xl font-bold shadow-md shadow-indigo-500/20 transition-all text-xs uppercase tracking-wider flex items-center gap-2"
              >
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M12 4v16m8-8H4" />
                </svg>
                <span>Upload Next Video</span>
              </button>

              <button
                onClick={() => {
                  setUrlInputTab('instagram');
                  setShowUrlModal(true);
                }}
                className="px-3.5 py-2.5 bg-gradient-to-r from-pink-500 via-rose-500 to-amber-500 hover:opacity-90 text-white rounded-2xl font-bold transition-all text-xs uppercase tracking-wider flex items-center gap-1.5 shadow-sm"
              >
                <svg className="w-3.5 h-3.5 fill-current" viewBox="0 0 24 24">
                  <path d="M12 2.163c3.204 0 3.584.012 4.85.07 3.252.148 4.771 1.691 4.919 4.919.058 1.265.069 1.645.069 4.849 0 3.205-.012 3.584-.069 4.849-.149 3.225-1.664 4.771-4.919 4.919-1.266.058-1.644.07-4.85.07-3.204 0-3.584-.012-4.849-.07-3.26-.149-4.771-1.699-4.919-4.92-.058-1.265-.07-1.644-.07-4.849 0-3.204.13-3.583.07-4.849.149-3.227 1.664-4.771 4.919-4.919 1.266-.057 1.645-.069 4.849-.069zm0-2.163c-3.259 0-3.667.014-4.947.072-4.358.2-6.78 2.618-6.98 6.98-.059 1.281-.073 1.689-.073 4.948 0 3.259.014 3.668.072 4.948.2 4.358 2.618 6.78 6.98 6.98 1.281.058 1.689.072 4.948.072 3.259 0 3.668-.014 4.948-.072 4.354-.2 6.782-2.618 6.979-6.98.059-1.28.073-1.689.073-4.948 0-3.259-.014-3.667-.072-4.947-.196-4.354-2.617-6.78-6.979-6.98-1.281-.059-1.69-.073-4.949-.073zm0 5.838c-3.403 0-6.162 2.759-6.162 6.162s2.759 6.163 6.162 6.163 6.162-2.759 6.162-6.163c0-3.403-2.759-6.162-6.162-6.162zm0 10.162c-2.209 0-4-1.79-4-4 0-2.209 1.791-4 4-4s4 1.791 4 4c0 2.21-1.791 4-4 4zm6.406-11.845c-.796 0-1.441.645-1.441 1.44s.645 1.44 1.441 1.44c.795 0 1.439-.645 1.439-1.44s-.644-1.44-1.439-1.44z"/>
                </svg>
                <span>+ Instagram</span>
              </button>
            </div>
          </div>

          {/* Main Video Player Container */}
          <div
            ref={containerRef}
            onMouseMove={handleShowControls}
            onMouseLeave={() => isPlaying && setControlsVisible(false)}
            onClick={() => togglePlay()}
            className="relative w-full aspect-video bg-black rounded-3xl overflow-hidden shadow-2xl border border-slate-800 cursor-pointer select-none group"
          >
            <video
              ref={videoRef}
              key={currentVideo.id}
              src={currentVideo.previewUrl || undefined}
              onLoadedMetadata={() => {
                if (videoRef.current && videoRef.current.duration) {
                  const dur = videoRef.current.duration;
                  setDurationDisplay(dur);

                  if (shouldAutoPlayNextRef.current) {
                    shouldAutoPlayNextRef.current = false;
                    videoRef.current.currentTime = 0;
                    videoRef.current.play().then(() => {
                      setIsPlaying(true);
                      setHasEnded(false);
                    }).catch(err => console.warn('Autoplay prevented:', err));
                  }

                  // Safeguard: If subtitles were generated without known duration and are clumped at 0:00, re-sanitize them
                  if (currentVideo?.result?.subtitles && dur > 3) {
                    const subs = currentVideo.result.subtitles;
                    const zeroCount = subs.filter(s => s.startTime === 0).length;
                    const anyLaterZero = subs.some((s, idx) => idx > 0 && s.startTime === 0);
                    const maxStart = Math.max(...subs.map(s => s.startTime));
                    const minStart = Math.min(...subs.map(s => s.startTime));
                    const isClumped = subs.length > 1 && (
                      zeroCount >= 2 ||
                      anyLaterZero ||
                      maxStart <= 1.0 ||
                      (subs.length > 2 && (maxStart - minStart) <= 1.5)
                    );
                    if (isClumped) {
                      const fixedSubs = sanitizeSubtitles(subs, dur);
                      setVideos(prev => prev.map(v => v.id === currentVideo.id ? {
                        ...v,
                        result: { ...v.result!, subtitles: fixedSubs }
                      } : v));
                    }
                  }
                }
              }}
              onCanPlay={() => {
                if (shouldAutoPlayNextRef.current && videoRef.current) {
                  shouldAutoPlayNextRef.current = false;
                  videoRef.current.currentTime = 0;
                  videoRef.current.play().then(() => {
                    setIsPlaying(true);
                    setHasEnded(false);
                  }).catch(console.warn);
                }
              }}
              onDurationChange={() => {
                if (videoRef.current && videoRef.current.duration) {
                  setDurationDisplay(videoRef.current.duration);
                }
              }}
              onTimeUpdate={() => {
                if (videoRef.current) {
                  const curr = videoRef.current.currentTime;
                  setCurrentTimeDisplay(curr);
                  if (videoRef.current.duration) {
                    setDurationDisplay(videoRef.current.duration);
                    setProgress((curr / videoRef.current.duration) * 100);
                  }
                }
              }}
              onEnded={() => {
                setIsPlaying(false);
                setHasEnded(true);
              }}
              onPlay={() => setIsPlaying(true)}
              onPause={() => setIsPlaying(false)}
              className="w-full h-full object-contain pointer-events-none"
              playsInline
              preload="auto"
            />

            {/* Video Ended Overlay */}
            {hasEnded && (
              <div
                onClick={(e) => e.stopPropagation()}
                className="absolute inset-0 z-40 bg-black/85 backdrop-blur-md flex items-center justify-center p-4 md:p-6"
              >
                <div className="max-w-md w-full bg-slate-900 border border-white/20 rounded-3xl p-6 text-center text-white shadow-2xl space-y-4 animate-in fade-in zoom-in-95 duration-200">
                  <div className="w-12 h-12 bg-indigo-600 rounded-2xl mx-auto flex items-center justify-center shadow-lg">
                    <svg className="w-6 h-6 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M5 13l4 4L19 7" />
                    </svg>
                  </div>
                  <div>
                    <h3 className="text-lg font-bold text-white">Video Finished</h3>
                    <p className="text-xs text-slate-400 mt-1">
                      {videos.length > 1
                        ? `Video ${currentVideoIndex + 1} of ${videos.length}: "${currentVideo.name}"`
                        : 'Review the translation below or upload your next video.'}
                    </p>
                  </div>

                  <div className="space-y-2.5 pt-1">
                    {/* Play Next / Prev Video buttons (only displayed when more than 1 video uploaded; disabled on first and last video) */}
                    {videos.length > 1 && (
                      <div className="grid grid-cols-2 gap-2.5">
                        <button
                          disabled={!hasPrevVideo}
                          onClick={() => handleNavigateVideo('prev')}
                          className={`py-3 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-2 transition-all ${
                            !hasPrevVideo
                              ? 'bg-white/5 text-slate-500 border border-white/5 cursor-not-allowed opacity-40'
                              : 'bg-white/10 hover:bg-white/20 text-white border border-white/15 active:scale-95 shadow-sm'
                          }`}
                          title={!hasPrevVideo ? 'First video (No previous video)' : 'Play Previous Video'}
                        >
                          <svg className="w-4 h-4 fill-current shrink-0" viewBox="0 0 24 24">
                            <path d="M6 6h2v12H6zm3.5 6l8.5 6V6z" />
                          </svg>
                          <span>Play Prev Video</span>
                        </button>

                        <button
                          disabled={!hasNextVideo}
                          onClick={() => handleNavigateVideo('next')}
                          className={`py-3 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-2 transition-all ${
                            !hasNextVideo
                              ? 'bg-white/5 text-slate-500 border border-white/5 cursor-not-allowed opacity-40'
                              : 'bg-indigo-600 hover:bg-indigo-500 text-white shadow-lg shadow-indigo-600/30 active:scale-95'
                          }`}
                          title={!hasNextVideo ? 'Last video (No next video)' : 'Play Next Video'}
                        >
                          <span>Play Next Video</span>
                          <svg className="w-4 h-4 fill-current shrink-0" viewBox="0 0 24 24">
                            <path d="M6 18l8.5-6L6 6v12zM16 6v12h2V6h-2z" />
                          </svg>
                        </button>
                      </div>
                    )}

                    <button
                      onClick={() => fileInputRef.current?.click()}
                      className={`w-full py-3 ${
                        videos.length > 1
                          ? 'bg-white/10 hover:bg-white/20 text-white border border-white/10'
                          : 'bg-indigo-600 hover:bg-indigo-500 text-white shadow-lg shadow-indigo-600/30'
                      } font-bold rounded-xl text-xs uppercase tracking-wider flex items-center justify-center gap-2 transition-all active:scale-95`}
                    >
                      <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M12 4v16m8-8H4" />
                      </svg>
                      <span>Upload Next Video</span>
                    </button>

                    <button
                      onClick={() => {
                        if (videoRef.current) {
                          videoRef.current.currentTime = 0;
                          setHasEnded(false);
                          videoRef.current.play();
                          setIsPlaying(true);
                        }
                      }}
                      className="w-full py-2.5 bg-white/5 hover:bg-white/10 text-slate-300 hover:text-white font-bold rounded-xl text-xs uppercase tracking-wider transition-all active:scale-95 flex items-center justify-center gap-1.5"
                    >
                      <span>🔁 Replay</span>
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Seek visual feedback */}
            {seekFeedback && (
              <div className="absolute inset-0 z-50 flex items-center justify-center pointer-events-none">
                <div className="bg-white/10 backdrop-blur-md rounded-full p-6 animate-ping">
                  <span className="text-white text-2xl font-black">
                    {seekFeedback.type === 'forward' ? '⏩ +5s' : '⏪ -5s'}
                  </span>
                </div>
              </div>
            )}

            {/* Clean Subtitle Overlay (Draggable) */}
            {subtitleEnabled && activeSubtitle && (
              <div
                style={{
                  left: `${subPosition.x}%`,
                  top: `${subPosition.y}%`,
                  transform: 'translate(-50%, -50%)',
                }}
                onMouseDown={handleMouseDown}
                onMouseMove={handleMouseMove}
                onMouseUp={handleMouseUp}
                onClick={(e) => e.stopPropagation()}
                className={`absolute z-30 max-w-[90%] text-center cursor-move transition-all duration-75`}
              >
                <div
                  className={`inline-block px-4 py-2 bg-black/85 backdrop-blur-md text-white rounded-2xl border border-white/20 shadow-2xl font-medium tracking-wide ${
                    subtitleFontSize === 'sm'
                      ? 'text-xs md:text-sm'
                      : subtitleFontSize === 'md'
                      ? 'text-sm md:text-base'
                      : subtitleFontSize === 'lg'
                      ? 'text-base md:text-xl'
                      : 'text-lg md:text-2xl'
                  }`}
                >
                  <span>{activeSubtitle.translations[subtitleLang] || activeSubtitle.translations.english}</span>
                </div>
              </div>
            )}

            {/* Video Controls Bar */}
            <div
              onClick={(e) => e.stopPropagation()}
              className={`absolute bottom-0 inset-x-0 bg-gradient-to-t from-black/90 via-black/60 to-transparent p-4 md:p-6 transition-opacity duration-300 z-30 ${
                controlsVisible ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
              }`}
            >
              {/* Progress Slider */}
              <div className="relative mb-3 flex items-center group/slider">
                <input
                  type="range"
                  min="0"
                  max="100"
                  step="0.1"
                  value={progress}
                  onChange={(e) => {
                    if (videoRef.current) {
                      const seekTime = (parseFloat(e.target.value) / 100) * (videoRef.current.duration || 0);
                      videoRef.current.currentTime = seekTime;
                      setProgress(parseFloat(e.target.value));
                      setHasEnded(false);
                    }
                  }}
                  className="w-full h-1.5 bg-white/30 rounded-lg appearance-none cursor-pointer accent-indigo-500 hover:h-2.5 transition-all"
                />
              </div>

              {/* Controls row */}
              <div className="flex items-center justify-between text-white text-xs">
                <div className="flex items-center gap-2.5">
                  {/* Prev Video Button (if multiple videos exist) */}
                  {videos.length > 1 && (
                    <button
                      disabled={!hasPrevVideo}
                      onClick={() => handleNavigateVideo('prev')}
                      title={!hasPrevVideo ? 'First video in playlist' : 'Play previous video'}
                      className={`p-1.5 rounded-lg transition-all ${
                        !hasPrevVideo ? 'text-white/20 cursor-not-allowed opacity-40' : 'hover:bg-white/20 text-white active:scale-95'
                      }`}
                    >
                      <svg className="w-4 h-4 fill-current" viewBox="0 0 24 24">
                        <path d="M6 6h2v12H6zm3.5 6l8.5 6V6z" />
                      </svg>
                    </button>
                  )}

                  <button
                    onClick={() => togglePlay()}
                    className="w-9 h-9 rounded-full bg-white/20 hover:bg-white/30 flex items-center justify-center transition-all active:scale-95"
                  >
                    {isPlaying ? (
                      <svg className="w-4 h-4 fill-current" viewBox="0 0 24 24"><path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z"/></svg>
                    ) : (
                      <svg className="w-4 h-4 fill-current ml-0.5" viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg>
                    )}
                  </button>

                  {/* Next Video Button (if multiple videos exist) */}
                  {videos.length > 1 && (
                    <button
                      disabled={!hasNextVideo}
                      onClick={() => handleNavigateVideo('next')}
                      title={!hasNextVideo ? 'Last video in playlist' : 'Play next video'}
                      className={`p-1.5 rounded-lg transition-all ${
                        !hasNextVideo ? 'text-white/20 cursor-not-allowed opacity-40' : 'hover:bg-white/20 text-white active:scale-95'
                      }`}
                    >
                      <svg className="w-4 h-4 fill-current" viewBox="0 0 24 24">
                        <path d="M6 18l8.5-6L6 6v12zM16 6v12h2V6h-2z" />
                      </svg>
                    </button>
                  )}

                  <button
                    onClick={() => seekByAmount(-5)}
                    title="Rewind 5s"
                    className="p-1.5 hover:bg-white/20 rounded-lg transition-all"
                  >
                    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12.066 11.2a1 1 0 000 1.6l5.334 4A1 1 0 0019 16V8a1 1 0 00-1.6-.8l-5.333 4zM4.066 11.2a1 1 0 000 1.6l5.334 4A1 1 0 0011 16V8a1 1 0 00-1.6-.8l-5.334 4z" /></svg>
                  </button>

                  <button
                    onClick={() => seekByAmount(5)}
                    title="Forward 5s"
                    className="p-1.5 hover:bg-white/20 rounded-lg transition-all"
                  >
                    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M11.933 12.8a1 1 0 000-1.6L6.6 7.2A1 1 0 005 8v8a1 1 0 001.6.8l5.333-4zM19.933 12.8a1 1 0 000-1.6l-5.333-4A1 1 0 0013 8v8a1 1 0 001.6.8l5.333-4z" /></svg>
                  </button>

                  {/* Volume Control */}
                  <div className="flex items-center gap-1.5">
                    <button
                      onClick={() => setIsMuted(!isMuted)}
                      className="p-1.5 hover:bg-white/20 rounded-lg transition-all"
                    >
                      {isMuted || volume === 0 ? (
                        <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M5.586 15H4a1 1 0 01-1-1v-4a1 1 0 011-1h1.586l4.707-4.707C10.923 3.663 12 4.109 12 5v14c0 .891-1.077 1.337-1.707.707L5.586 15z" /><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M17 14l2-2m0 0l2-2m-2 2l-2-2m2 2l2 2" /></svg>
                      ) : (
                        <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15.536 8.464a5 5 0 010 7.072m2.828-9.9a9 9 0 010 12.728M5.586 15H4a1 1 0 01-1-1v-4a1 1 0 011-1h1.586l4.707-4.707C10.923 3.663 12 4.109 12 5v14c0 .891-1.077 1.337-1.707.707L5.586 15z" /></svg>
                      )}
                    </button>
                    <input
                      type="range"
                      min="0"
                      max="1"
                      step="0.05"
                      value={isMuted ? 0 : volume}
                      onChange={(e) => {
                        setVolume(parseFloat(e.target.value));
                        setIsMuted(false);
                      }}
                      className="w-16 h-1 bg-white/30 rounded-lg accent-indigo-500"
                    />
                  </div>

                  <span className="font-mono text-[11px] opacity-80">
                    {formatTime(currentTimeDisplay)} / {formatTime(durationDisplay)}
                  </span>
                </div>

                <div className="flex items-center gap-2 relative">
                  {/* Subtitle Toggle & Menu */}
                  <div className="relative">
                    <button
                      onClick={() => setShowSubMenu(!showSubMenu)}
                      className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all flex items-center gap-1 ${
                        subtitleEnabled ? 'bg-indigo-600 text-white' : 'bg-white/10 text-white/70'
                      }`}
                    >
                      <span>CC</span>
                      <span className="text-[10px] uppercase font-normal">({subtitleLang.slice(0, 2)})</span>
                    </button>

                    {showSubMenu && (
                      <div className="absolute bottom-full right-0 mb-2 w-48 bg-slate-900/95 backdrop-blur-md rounded-2xl border border-white/20 shadow-2xl p-2 z-50 text-white text-xs space-y-2">
                        <div className="flex items-center justify-between px-2 py-1 border-b border-white/10 font-bold">
                          <span>Subtitles</span>
                          <button
                            onClick={() => setSubtitleEnabled(!subtitleEnabled)}
                            className={`text-[10px] px-2 py-0.5 rounded-full font-bold uppercase ${
                              subtitleEnabled ? 'bg-emerald-500 text-white' : 'bg-white/20 text-white/70'
                            }`}
                          >
                            {subtitleEnabled ? 'ON' : 'OFF'}
                          </button>
                        </div>

                        <div className="space-y-1">
                          <p className="text-[10px] font-bold text-slate-400 px-2 uppercase">Language</p>
                          {LANGUAGE_OPTIONS.map((l) => (
                            <button
                              key={l.id}
                              onClick={() => {
                                setSubtitleLang(l.id);
                                setShowSubMenu(false);
                              }}
                              className={`w-full text-left px-2.5 py-1.5 rounded-lg flex items-center justify-between text-xs transition-all ${
                                subtitleLang === l.id ? 'bg-indigo-600 text-white font-bold' : 'hover:bg-white/10 text-slate-300'
                              }`}
                            >
                              <span>{l.flag} {l.label}</span>
                              <span className="text-[10px] opacity-70">{l.native}</span>
                            </button>
                          ))}
                        </div>

                        <div className="pt-2 border-t border-white/10 flex items-center justify-between px-2">
                          <span className="text-[10px] text-slate-400">Size:</span>
                          <div className="flex gap-1">
                            {(['sm', 'md', 'lg', 'xl'] as const).map((size) => (
                              <button
                                key={size}
                                onClick={() => setSubtitleFontSize(size)}
                                className={`px-1.5 py-0.5 rounded text-[10px] uppercase font-bold ${
                                  subtitleFontSize === size ? 'bg-indigo-600 text-white' : 'bg-white/10 hover:bg-white/20'
                                }`}
                              >
                                {size}
                              </button>
                            ))}
                          </div>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Playback Speed Menu */}
                  <div className="relative">
                    <button
                      onClick={() => setShowSpeedMenu(!showSpeedMenu)}
                      className="px-2 py-1 bg-white/10 hover:bg-white/20 rounded-lg text-xs font-bold transition-all"
                    >
                      {playbackSpeed}x
                    </button>

                    {showSpeedMenu && (
                      <div className="absolute bottom-full right-0 mb-2 w-28 bg-slate-900/95 backdrop-blur-md rounded-2xl border border-white/20 shadow-2xl p-1.5 z-50 text-white text-xs space-y-1">
                        <p className="text-[10px] font-bold text-slate-400 px-2 uppercase">Speed</p>
                        {SPEED_OPTIONS.map((spd) => (
                          <button
                            key={spd}
                            onClick={() => {
                              setPlaybackSpeed(spd);
                              setShowSpeedMenu(false);
                            }}
                            className={`w-full text-left px-2 py-1 rounded-lg text-xs transition-all ${
                              playbackSpeed === spd ? 'bg-indigo-600 text-white font-bold' : 'hover:bg-white/10 text-slate-300'
                            }`}
                          >
                            {spd}x
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Fullscreen Button */}
                  <button onClick={toggleFullscreen} className="p-1.5 hover:bg-white/20 rounded-lg transition-all">
                    {isFullscreen ? (
                      <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12" /></svg>
                    ) : (
                      <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 8V4m0 0h4M4 4l5 5m11-1V4m0 0h-4m4 0l-5 5M4 16v4m0 0h4m-4 0l5-5m11 5l-5-5m5 5v-4m0 4h-4" /></svg>
                    )}
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Results Navigation Tabs & Subtitle Workspace */}
          <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200/80 dark:border-slate-800 shadow-sm overflow-hidden transition-colors">
            {/* Tabs Header */}
            <div className="flex flex-wrap items-center justify-between border-b border-slate-100 dark:border-slate-800 px-4 md:px-6 pt-3 gap-2 bg-slate-50/50 dark:bg-slate-950/40">
              <div className="flex space-x-2">
                <button
                  onClick={() => setActiveTab('timeline')}
                  className={`pb-3 px-3 text-xs md:text-sm font-bold border-b-2 transition-all flex items-center gap-1.5 ${
                    activeTab === 'timeline'
                      ? 'border-indigo-600 dark:border-indigo-400 text-indigo-600 dark:text-indigo-400'
                      : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                  }`}
                >
                  <span>⏱️ Interactive Timeline</span>
                  <span className="bg-slate-200/80 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-[10px] px-1.5 py-0.5 rounded-full">
                    {currentResult.subtitles.length}
                  </span>
                </button>

                <button
                  onClick={() => setActiveTab('transcript')}
                  className={`pb-3 px-3 text-xs md:text-sm font-bold border-b-2 transition-all flex items-center gap-1.5 ${
                    activeTab === 'transcript'
                      ? 'border-indigo-600 dark:border-indigo-400 text-indigo-600 dark:text-indigo-400'
                      : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                  }`}
                >
                  <span>📝 Full Translation & Script</span>
                </button>

                <button
                  onClick={() => setActiveTab('summary')}
                  className={`pb-3 px-3 text-xs md:text-sm font-bold border-b-2 transition-all flex items-center gap-1.5 ${
                    activeTab === 'summary'
                      ? 'border-indigo-600 dark:border-indigo-400 text-indigo-600 dark:text-indigo-400'
                      : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                  }`}
                >
                  <span>💡 Video Summary</span>
                </button>
              </div>

              {/* Subtitle Export Dropdown */}
              <div className="pb-2 flex items-center gap-1.5">
                <span className="text-[11px] text-slate-400 dark:text-slate-500 font-semibold uppercase">Export:</span>
                <button
                  onClick={() => exportSubtitles('srt')}
                  className="px-2.5 py-1 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold border border-slate-200 dark:border-slate-700 rounded-lg text-[11px] transition-all"
                >
                  .SRT
                </button>
                <button
                  onClick={() => exportSubtitles('vtt')}
                  className="px-2.5 py-1 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold border border-slate-200 dark:border-slate-700 rounded-lg text-[11px] transition-all"
                >
                  .VTT
                </button>
                <button
                  onClick={() => exportSubtitles('txt')}
                  className="px-2.5 py-1 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold border border-slate-200 dark:border-slate-700 rounded-lg text-[11px] transition-all"
                >
                  .TXT
                </button>
              </div>
            </div>

            {/* Tab 1: Interactive Subtitle Timeline */}
            {activeTab === 'timeline' && (
              <div className="p-4 md:p-6 space-y-4">
                {/* Search Bar, Controls & Collapse Toggle */}
                <div className="flex flex-wrap items-center justify-between gap-3 bg-slate-50/80 dark:bg-slate-800/50 p-3 rounded-2xl border border-slate-200/80 dark:border-slate-700/80">
                  <div className="relative flex-1 min-w-[200px]">
                    <input
                      type="text"
                      placeholder="Search spoken dialogue in subtitles..."
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      className="w-full pl-9 pr-4 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500 shadow-sm"
                    />
                    <svg className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
                    </svg>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <div className="flex items-center gap-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-2.5 py-1.5 shadow-sm">
                      <span className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">View:</span>
                      <select
                        value={subtitleLang}
                        onChange={(e) => setSubtitleLang(e.target.value as SupportedLanguage)}
                        className="text-xs font-bold bg-transparent text-slate-700 dark:text-slate-100 focus:outline-none cursor-pointer"
                      >
                        {LANGUAGE_OPTIONS.map((l) => (
                          <option key={l.id} value={l.id} className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">{l.flag} {l.label} ({l.native})</option>
                        ))}
                      </select>
                    </div>

                    {/* Auto-scroll toggle */}
                    <button
                      type="button"
                      onClick={() => setAutoScrollTimeline(!autoScrollTimeline)}
                      className={`px-3 py-1.5 rounded-xl border text-xs font-bold transition-all flex items-center gap-1.5 ${
                        autoScrollTimeline
                          ? 'bg-indigo-50 dark:bg-indigo-500/20 text-indigo-700 dark:text-indigo-300 border-indigo-200 dark:border-indigo-500/40 shadow-xs'
                          : 'bg-white dark:bg-slate-900 text-slate-500 dark:text-slate-400 border-slate-200 dark:border-slate-700 hover:text-slate-700 dark:hover:text-slate-200'
                      }`}
                      title={autoScrollTimeline ? 'Disable automatic list scrolling as video plays' : 'Enable automatic list scrolling as video plays'}
                    >
                      <span className={`w-2 h-2 rounded-full ${autoScrollTimeline ? 'bg-indigo-600 dark:bg-indigo-400 animate-pulse' : 'bg-slate-300 dark:bg-slate-600'}`} />
                      <span>{autoScrollTimeline ? 'Auto-Follow: ON' : 'Auto-Follow: OFF'}</span>
                    </button>

                    {/* Collapse / Expand Timeline Toggle */}
                    <button
                      type="button"
                      onClick={() => setIsTimelineCollapsed(!isTimelineCollapsed)}
                      className="px-3 py-1.5 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 shadow-sm"
                      title={isTimelineCollapsed ? 'Expand timeline' : 'Collapse timeline'}
                    >
                      <span>{isTimelineCollapsed ? '▼ Expand Timeline' : '▲ Collapse'}</span>
                    </button>
                  </div>
                </div>

                {/* Collapsed Compact State Preview */}
                {isTimelineCollapsed && (
                  <div
                    onClick={() => setIsTimelineCollapsed(false)}
                    className="p-3.5 bg-indigo-50/70 dark:bg-indigo-950/50 border border-indigo-200/80 dark:border-indigo-500/30 rounded-2xl cursor-pointer hover:bg-indigo-100/70 dark:hover:bg-indigo-950/80 transition-all flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="flex items-center gap-2.5 truncate">
                      <span className="font-bold text-indigo-700 dark:text-indigo-300 bg-white dark:bg-slate-900 px-2 py-0.5 rounded-lg border border-indigo-200 dark:border-indigo-500/30 shrink-0">
                        {activeSubtitle ? formatTime(activeSubtitle.startTime) : '⏸️'}
                      </span>
                      <span className="font-semibold text-slate-800 dark:text-slate-100 truncate">
                        {activeSubtitle
                          ? activeSubtitle.translations[subtitleLang] || activeSubtitle.translations.english
                          : 'Timeline is collapsed. Playing video without list scroll.'}
                      </span>
                    </div>
                    <span className="text-indigo-600 dark:text-indigo-400 font-bold shrink-0 text-[11px] underline">
                      Click to Expand ({currentResult.subtitles.length} Segments)
                    </span>
                  </div>
                )}

                {/* Subtitle Segments List (Hidden when collapsed) */}
                {!isTimelineCollapsed && (
                  <div className="space-y-2.5 max-h-[480px] overflow-y-auto pr-1">
                    {filteredSubtitles.map((sub, idx) => {
                      const originalIdx = currentResult.subtitles.indexOf(sub);
                      const isActive = activeSegmentIndex === originalIdx;

                      return (
                        <div
                          key={originalIdx}
                          ref={(el) => {
                            timelineItemRefs.current[originalIdx] = el;
                          }}
                          onClick={() => {
                            if (videoRef.current) {
                              videoRef.current.currentTime = sub.startTime;
                              setHasEnded(false);
                              if (videoRef.current.paused) {
                                videoRef.current.play();
                                setIsPlaying(true);
                              }
                            }
                          }}
                          className={`p-3.5 rounded-2xl border transition-all cursor-pointer flex items-start justify-between gap-3 ${
                            isActive
                              ? 'bg-indigo-50/80 dark:bg-indigo-950/60 border-indigo-300 dark:border-indigo-500/50 ring-2 ring-indigo-500/20 shadow-sm'
                              : 'bg-slate-50/60 dark:bg-slate-800/50 hover:bg-slate-100/80 dark:hover:bg-slate-800 border-slate-200/70 dark:border-slate-700/70'
                          }`}
                        >
                          <div className="flex items-start gap-3 flex-1">
                            <button
                              className={`px-2 py-1 rounded-lg font-mono text-[11px] font-bold shrink-0 transition-all ${
                                isActive ? 'bg-indigo-600 text-white shadow-sm' : 'bg-slate-200/80 dark:bg-slate-700 text-slate-700 dark:text-slate-200'
                              }`}
                            >
                              {formatTime(sub.startTime)}
                            </button>

                            <div className="space-y-1 flex-1">
                              {editingSegmentIdx === originalIdx ? (
                                <div className="space-y-2" onClick={(e) => e.stopPropagation()}>
                                  <input
                                    type="text"
                                    value={editedText}
                                    onChange={(e) => setEditedText(e.target.value)}
                                    className="w-full text-xs font-semibold px-3 py-1.5 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-indigo-300 dark:border-indigo-500/50 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                                  />
                                  <div className="flex gap-2">
                                    <button
                                      onClick={() => handleSaveSegmentEdit(originalIdx)}
                                      className="px-3 py-1 bg-indigo-600 hover:bg-indigo-700 text-white rounded text-[10px] font-bold"
                                    >
                                      Save
                                    </button>
                                    <button
                                      onClick={() => setEditingSegmentIdx(null)}
                                      className="px-3 py-1 bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 rounded text-[10px] font-bold"
                                    >
                                      Cancel
                                    </button>
                                  </div>
                                </div>
                              ) : (
                                <div>
                                  <p className="text-xs md:text-sm font-semibold text-slate-900 dark:text-slate-100 leading-snug">
                                    {sub.translations[subtitleLang] || sub.translations.english}
                                  </p>
                                  {subtitleLang !== 'english' && (
                                    <p className="text-[11px] text-slate-500 dark:text-slate-400 italic mt-0.5">
                                      English: {sub.translations.english}
                                    </p>
                                  )}
                                </div>
                              )}

                              {sub.speakerGender && (
                                <div className="flex items-center gap-1 text-[10px] text-slate-400 dark:text-slate-500 font-medium pt-0.5">
                                  <span>{sub.speakerGender === 'female' ? '👩 Female Voice' : '👨 Male Voice'}</span>
                                  {sub.speakerTone && <span>• Tone: {sub.speakerTone}</span>}
                                </div>
                              )}
                            </div>
                          </div>

                          {/* Edit Segment Button */}
                          <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
                            <button
                              onClick={() => {
                                setEditingSegmentIdx(originalIdx);
                                setEditedText(sub.translations[subtitleLang] || sub.translations.english);
                              }}
                              title="Edit this subtitle"
                              className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded transition-all"
                            >
                              <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
                              </svg>
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* Tab 2: Full Transcription & Translation */}
            {activeTab === 'transcript' && (
              <div className="p-4 md:p-6 grid grid-cols-1 md:grid-cols-2 gap-6">
                {/* English Translation */}
                <div className="bg-indigo-50/40 dark:bg-indigo-950/35 p-5 rounded-2xl border border-indigo-100 dark:border-indigo-500/30 space-y-3">
                  <div className="flex items-center justify-between">
                    <h4 className="text-xs font-black text-indigo-900 dark:text-indigo-200 uppercase tracking-wider flex items-center gap-1.5">
                      <span>🌐 Fluent English Translation</span>
                    </h4>
                    <button
                      onClick={() => handleCopy(currentResult.englishTranslation, 'english')}
                      className="px-2.5 py-1 bg-white dark:bg-slate-800 hover:bg-indigo-50 dark:hover:bg-slate-700 text-indigo-700 dark:text-indigo-300 font-bold border border-indigo-200 dark:border-indigo-500/30 rounded-lg text-[10px] transition-all flex items-center gap-1"
                    >
                      {copiedState === 'english' ? '✓ Copied' : 'Copy Text'}
                    </button>
                  </div>
                  <p className="text-xs md:text-sm text-slate-800 dark:text-slate-200 leading-relaxed whitespace-pre-line">
                    {currentResult.englishTranslation}
                  </p>
                </div>

                {/* Original Indian Script Transcription */}
                <div className="bg-slate-50 dark:bg-slate-800/60 p-5 rounded-2xl border border-slate-200 dark:border-slate-700/80 space-y-3">
                  <div className="flex items-center justify-between">
                    <h4 className="text-xs font-black text-slate-800 dark:text-slate-100 uppercase tracking-wider flex items-center gap-1.5">
                      <span>📜 Original Transcription ({currentResult.originalLanguage})</span>
                    </h4>
                    <button
                      onClick={() => handleCopy(currentResult.transcription, 'original')}
                      className="px-2.5 py-1 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold border border-slate-200 dark:border-slate-700 rounded-lg text-[10px] transition-all flex items-center gap-1"
                    >
                      {copiedState === 'original' ? '✓ Copied' : 'Copy Text'}
                    </button>
                  </div>
                  <p className="text-xs md:text-sm text-slate-700 dark:text-slate-300 leading-relaxed whitespace-pre-line">
                    {currentResult.transcription}
                  </p>
                </div>
              </div>
            )}

            {/* Tab 3: Concise Multi-Language Summary */}
            {activeTab === 'summary' && (() => {
              const activeLangObj = LANGUAGE_OPTIONS.find(l => l.id === subtitleLang) || LANGUAGE_OPTIONS[0];
              const summaryText = currentResult.summaries?.[subtitleLang] 
                || (subtitleLang === 'english' ? currentResult.summary : (currentResult.summaries?.english || currentResult.summary || currentResult.englishTranslation));
              const isTranslating = translatingSummaryLang === subtitleLang;

              return (
                <div className="p-4 md:p-6 space-y-5">
                  {/* Language Selector Pills for Summary */}
                  <div className="bg-slate-50 dark:bg-slate-800/60 p-4 rounded-2xl border border-slate-200/90 dark:border-slate-700/80 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] font-extrabold text-slate-600 dark:text-slate-300 uppercase tracking-wider flex items-center gap-1.5">
                        <span>🌐 Choose Summary Language:</span>
                      </span>
                      <span className="text-[11px] font-bold text-amber-900 dark:text-amber-200 bg-amber-100 dark:bg-amber-500/20 px-2.5 py-0.5 rounded-full border border-amber-200 dark:border-amber-500/30">
                        Active: {activeLangObj.native} ({activeLangObj.label})
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pt-0.5">
                      {LANGUAGE_OPTIONS.map((lang) => {
                        const isSelected = subtitleLang === lang.id;
                        const hasCached = !!currentResult.summaries?.[lang.id];

                        return (
                          <button
                            key={lang.id}
                            onClick={() => handleSummaryLanguageChange(lang.id)}
                            disabled={isTranslating}
                            className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-2 ${
                              isSelected
                                ? 'bg-amber-600 text-white shadow-md shadow-amber-600/25 ring-2 ring-amber-400 scale-[1.02]'
                                : 'bg-white dark:bg-slate-900 hover:bg-amber-50/80 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 shadow-sm hover:border-amber-300 dark:hover:border-amber-500/50'
                            }`}
                          >
                            <span>{lang.flag}</span>
                            <span className="font-extrabold">{lang.native}</span>
                            <span className={`text-[10px] ${isSelected ? 'text-amber-100' : 'text-slate-400 dark:text-slate-500'} font-medium`}>
                              ({lang.label})
                            </span>
                            {hasCached && !isSelected && (
                              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" title="Ready" />
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Summary Content Card */}
                  <div className="bg-amber-50/70 dark:bg-amber-950/35 p-6 rounded-2xl border border-amber-200/90 dark:border-amber-500/30 space-y-3 relative overflow-hidden shadow-sm">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <h4 className="text-xs font-black text-amber-950 dark:text-amber-200 uppercase tracking-wider flex items-center gap-2">
                        <span>💡 Video Summary</span>
                        <span className="bg-amber-200/90 dark:bg-amber-500/20 text-amber-900 dark:text-amber-200 px-2.5 py-0.5 rounded-lg text-[11px] font-black border border-amber-300 dark:border-amber-500/30">
                          {activeLangObj.native} ({activeLangObj.label})
                        </span>
                      </h4>
                      
                      <div className="flex items-center gap-2">
                        <button
                          onClick={() => handleCopy(summaryText, `summary_${subtitleLang}`)}
                          className="px-3 py-1.5 bg-white dark:bg-slate-900 hover:bg-amber-100 dark:hover:bg-slate-800 text-amber-900 dark:text-amber-200 font-bold border border-amber-300 dark:border-amber-500/40 rounded-xl text-[11px] transition-all flex items-center gap-1.5 shadow-sm"
                        >
                          {copiedState === `summary_${subtitleLang}` ? '✓ Copied' : 'Copy Summary'}
                        </button>
                      </div>
                    </div>

                    {isTranslating ? (
                      <div className="py-8 flex flex-col items-center justify-center gap-2.5 text-amber-900 dark:text-amber-200 bg-amber-100/50 dark:bg-amber-500/10 rounded-xl border border-amber-200 dark:border-amber-500/30">
                        <div className="w-6 h-6 border-2 border-amber-600 dark:border-amber-400 border-t-transparent rounded-full animate-spin" />
                        <p className="text-xs font-bold animate-pulse">
                          Translating summary into {activeLangObj.label} ({activeLangObj.native}) with Gemini...
                        </p>
                      </div>
                    ) : (
                      <p className="text-xs md:text-sm text-slate-900 dark:text-slate-100 font-medium leading-relaxed whitespace-pre-line break-words">
                        {summaryText}
                      </p>
                    )}
                  </div>

                  {/* Additional Metadata Grid */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-1">
                    <div className="p-4 bg-slate-50 dark:bg-slate-800/60 rounded-xl border border-slate-200 dark:border-slate-700/80 text-center">
                      <p className="text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase">Original Language</p>
                      <p className="text-sm font-extrabold text-slate-800 dark:text-slate-100 mt-1">{currentResult.originalLanguage}</p>
                    </div>
                    <div className="p-4 bg-slate-50 dark:bg-slate-800/60 rounded-xl border border-slate-200 dark:border-slate-700/80 text-center">
                      <p className="text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase">Speaker Gender</p>
                      <p className="text-sm font-extrabold text-slate-800 dark:text-slate-100 mt-1 capitalize">{currentResult.detectedSpeakerGender || 'Detected'}</p>
                    </div>
                    <div className="p-4 bg-slate-50 dark:bg-slate-800/60 rounded-xl border border-slate-200 dark:border-slate-700/80 text-center">
                      <p className="text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase">Dialogue Count</p>
                      <p className="text-sm font-extrabold text-slate-800 dark:text-slate-100 mt-1">{currentResult.subtitles.length} Segments</p>
                    </div>
                  </div>
                </div>
              );
            })()}
          </div>

          {/* Bottom Action Bar */}
          <div className="bg-white dark:bg-slate-900 p-6 rounded-3xl border border-slate-200/80 dark:border-slate-800 shadow-sm flex flex-wrap items-center justify-between gap-4 transition-colors">
            <div>
              <h4 className="text-sm font-bold text-slate-800 dark:text-slate-100">Add More Videos to Process</h4>
              <p className="text-xs text-slate-500 dark:text-slate-400">Upload multiple Indian regional videos or paste Instagram Reels anytime.</p>
            </div>
            <div className="flex items-center gap-3">
              <button
                onClick={() => fileInputRef.current?.click()}
                className="px-5 py-3 bg-indigo-600 hover:bg-indigo-700 text-white rounded-2xl font-bold shadow-md shadow-indigo-600/25 transition-all text-xs uppercase tracking-wider flex items-center gap-2"
              >
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M12 4v16m8-8H4" />
                </svg>
                <span>Upload Next Video</span>
              </button>

              <button
                onClick={() => {
                  setUrlInputTab('instagram');
                  setShowUrlModal(true);
                }}
                className="px-4 py-3 bg-gradient-to-r from-pink-500 via-rose-500 to-amber-500 hover:opacity-90 text-white rounded-2xl font-bold transition-all text-xs uppercase tracking-wider flex items-center gap-2 shadow-sm"
              >
                <svg className="w-4 h-4 fill-current" viewBox="0 0 24 24">
                  <path d="M12 2.163c3.204 0 3.584.012 4.85.07 3.252.148 4.771 1.691 4.919 4.919.058 1.265.069 1.645.069 4.849 0 3.205-.012 3.584-.069 4.849-.149 3.225-1.664 4.771-4.919 4.919-1.266.058-1.644.07-4.85.07-3.204 0-3.584-.012-4.849-.07-3.26-.149-4.771-1.699-4.919-4.92-.058-1.265-.07-1.644-.07-4.849 0-3.204.13-3.583.07-4.849.149-3.227 1.664-4.771 4.919-4.919 1.266-.057 1.645-.069 4.849-.069zm0-2.163c-3.259 0-3.667.014-4.947.072-4.358.2-6.78 2.618-6.98 6.98-.059 1.281-.073 1.689-.073 4.948 0 3.259.014 3.668.072 4.948.2 4.358 2.618 6.78 6.98 6.98 1.281.058 1.689.072 4.948.072 3.259 0 3.668-.014 4.948-.072 4.354-.2 6.782-2.618 6.979-6.98.059-1.28.073-1.689.073-4.948 0-3.259-.014-3.667-.072-4.947-.196-4.354-2.617-6.78-6.979-6.98-1.281-.059-1.69-.073-4.949-.073zm0 5.838c-3.403 0-6.162 2.759-6.162 6.162s2.759 6.163 6.162 6.163 6.162-2.759 6.162-6.163c0-3.403-2.759-6.162-6.162-6.162zm0 10.162c-2.209 0-4-1.79-4-4 0-2.209 1.791-4 4-4s4 1.791 4 4c0 2.21-1.791 4-4 4zm6.406-11.845c-.796 0-1.441.645-1.441 1.44s.645 1.44 1.441 1.44c.795 0 1.439-.645 1.439-1.44s-.644-1.44-1.439-1.44z"/>
                </svg>
                <span>Add Instagram Reel</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
