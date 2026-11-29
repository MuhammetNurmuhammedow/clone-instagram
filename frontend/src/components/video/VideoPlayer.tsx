"use client";

import { useRef, useEffect, useState, memo } from "react";
import Hls from "hls.js";
import { Volume2, VolumeX } from "lucide-react";
import type { VideoVariant } from "@/types";
import { resolveMediaUrl } from "@/lib/api";
import { useMediaStore } from "@/store/mediaStore";

interface VideoPlayerProps {
  variants: VideoVariant[];
  thumbnail?: string;
  autoPlay?: boolean;
  muted?: boolean;
  rounded?: boolean;
}

type Quality = "auto" | "360p" | "720p" | "2k";

function VideoPlayer({
  variants,
  thumbnail,
  autoPlay = false,
  rounded = false,
}: VideoPlayerProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const hlsRef = useRef<Hls | null>(null);
  const audioPillTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const autoPlayRef = useRef(autoPlay);
  autoPlayRef.current = autoPlay;
  const [quality, setQuality] = useState<Quality>("auto");
  const [isPlaying, setIsPlaying] = useState(false);
  const [isLoaded, setIsLoaded] = useState(false);
  const { isMuted, setMuted } = useMediaStore();
  const [audioPill, setAudioPill] = useState<string | null>(null);

  // Find master.m3u8 from first variant and resolve for current host
  const rawMasterUrl = variants[0]?.master_path;
  const masterUrl = resolveMediaUrl(rawMasterUrl);
  const resolvedThumbnail = resolveMediaUrl(thumbnail);
  const availableResolutions = variants.map((v) => v.resolution);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !masterUrl) return;

    if (Hls.isSupported()) {
      const isMobile = typeof window !== "undefined" && window.innerWidth <= 768;
      const hls = new Hls({
        enableWorker: true,
        lowLatencyMode: false,
        maxBufferLength: isMobile ? 15 : 30,
        maxMaxBufferLength: isMobile ? 30 : 60,
        startLevel: isMobile ? 0 : -1, // on mobile start with compressed 360p for instant load
        abrEwmaDefaultEstimate: 500000,
      });
      hlsRef.current = hls;
      hls.loadSource(masterUrl);
      hls.attachMedia(video);

      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        setIsLoaded(true);
        if (autoPlayRef.current) {
          video.play().catch(() => {});
        }
      });

      hls.on(Hls.Events.ERROR, (_event, data) => {
        if (data.fatal) {
          switch (data.type) {
            case Hls.ErrorTypes.NETWORK_ERROR:
              hls.startLoad();
              break;
            case Hls.ErrorTypes.MEDIA_ERROR:
              hls.recoverMediaError();
              break;
            default:
              hls.destroy();
              break;
          }
        }
      });
    } else if (video.canPlayType("application/vnd.apple.mpegurl")) {
      // Safari / iOS native HLS
      video.src = masterUrl;
      video.addEventListener("loadedmetadata", () => {
        setIsLoaded(true);
        if (autoPlayRef.current) {
          video.play().catch(() => {});
        }
      });
    }

    return () => {
      hlsRef.current?.destroy();
      hlsRef.current = null;
      if (audioPillTimerRef.current) {
        clearTimeout(audioPillTimerRef.current);
      }
    };
  }, [masterUrl]);

  // Sync global mute state across all mounted video players
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    video.muted = isMuted;
    if (!isMuted) {
      video.volume = 1.0;
    }
  }, [isMuted, masterUrl]);

  // Play / pause on viewport change without destroying HLS instance
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    if (autoPlay) {
      video.play().catch(() => {});
    } else if (!video.paused) {
      video.pause();
    }
  }, [autoPlay]);

  // Quality change
  useEffect(() => {
    const hls = hlsRef.current;
    if (!hls) return;

    if (quality === "auto") {
      hls.currentLevel = -1;
    } else {
      const targetHeight = quality === "360p" ? 360 : quality === "720p" ? 720 : 1080;
      const idx = hls.levels.findIndex((l) => l.height === targetHeight);
      if (idx !== -1) {
        hls.currentLevel = idx;
      }
    }
  }, [quality]);

  const togglePlay = () => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) {
      v.play().catch(() => {});
      setIsPlaying(true);
    } else {
      v.pause();
      setIsPlaying(false);
    }
  };

  const toggleMute = (e: React.MouseEvent) => {
    e.stopPropagation();
    const v = videoRef.current;
    if (!v) return;

    const nextMuted = !isMuted;
    v.muted = nextMuted;
    if (!nextMuted) {
      v.volume = 1.0;
      setAudioPill("Ses Açık");
    } else {
      setAudioPill("Sessiz");
    }
    setMuted(nextMuted);

    if (audioPillTimerRef.current) {
      clearTimeout(audioPillTimerRef.current);
    }
    audioPillTimerRef.current = setTimeout(() => {
      setAudioPill(null);
    }, 1500);
  };

  const getQualityLabel = (q: Quality) => {
    if (q === "auto") return "Auto";
    if (q === "2k") return "1080p";
    return q;
  };

  return (
    <div
      className={`relative w-full bg-black overflow-hidden aspect-video group select-none ${
        rounded ? "rounded-lg" : ""
      }`}
    >
      {/* Skeleton */}
      {!isLoaded && (
        <div className="absolute inset-0 bg-gray-900 animate-pulse flex items-center justify-center">
          {resolvedThumbnail && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={resolvedThumbnail} alt="" className="w-full h-full object-cover opacity-50" />
          )}
        </div>
      )}

      <video
        ref={videoRef}
        className="w-full h-full object-contain"
        muted={isMuted}
        playsInline
        preload="metadata"
        poster={resolvedThumbnail}
        onClick={togglePlay}
        onPlay={() => setIsPlaying(true)}
        onPause={() => setIsPlaying(false)}
      />

      {/* Center Audio pill notification */}
      {audioPill && (
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none z-30 animate-fade-in">
          <div className="bg-black/75 backdrop-blur-md text-white text-xs font-semibold px-3 py-1.5 rounded-full shadow-lg flex items-center gap-1.5">
            {isMuted ? <VolumeX size={14} /> : <Volume2 size={14} className="text-blue-400" />}
            <span>{audioPill}</span>
          </div>
        </div>
      )}

      {/* Play/Pause overlay */}
      <div
        className="absolute inset-0 flex items-center justify-center cursor-pointer opacity-0 group-hover:opacity-100 transition-opacity"
        onClick={togglePlay}
      >
        <div className="bg-black/50 rounded-full p-4 text-white">
          {isPlaying ? (
            <svg className="w-8 h-8" fill="currentColor" viewBox="0 0 24 24">
              <rect x="6" y="4" width="4" height="16" />
              <rect x="14" y="4" width="4" height="16" />
            </svg>
          ) : (
            <svg className="w-8 h-8" fill="currentColor" viewBox="0 0 24 24">
              <polygon points="5,3 19,12 5,21" />
            </svg>
          )}
        </div>
      </div>

      {/* Bottom Controls Bar */}
      <div className="absolute bottom-3 left-3 right-3 flex items-center justify-between z-20 pointer-events-auto">
        {/* Audio Mute/Unmute Toggle Button */}
        <button
          onClick={toggleMute}
          className="p-2 rounded-full bg-black/60 hover:bg-black/80 text-white shadow-md backdrop-blur-sm transition-all hover:scale-105 active:scale-95 flex items-center justify-center"
          title={isMuted ? "Sesi Aç" : "Sesi Kapat"}
          aria-label={isMuted ? "Sesi Aç" : "Sesi Kapat"}
        >
          {isMuted ? <VolumeX size={18} /> : <Volume2 size={18} className="text-blue-400" />}
        </button>

        {/* Quality selector */}
        {isLoaded && availableResolutions.length > 0 && (
          <div className="flex gap-1 bg-black/40 backdrop-blur-sm p-1 rounded-lg">
            {(["auto", ...availableResolutions] as Quality[]).map((q) => (
              <button
                key={q}
                onClick={(e) => {
                  e.stopPropagation();
                  setQuality(q);
                }}
                className={`text-xs px-2 py-0.5 rounded font-medium transition-colors ${
                  quality === q
                    ? "bg-white text-black"
                    : "bg-black/60 text-white hover:bg-black/80"
                }`}
              >
                {getQualityLabel(q)}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export default memo(VideoPlayer);
