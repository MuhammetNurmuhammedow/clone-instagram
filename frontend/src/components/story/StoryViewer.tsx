"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Image from "next/image";
import { ChevronLeft, ChevronRight, Trash2, Volume2, VolumeX, X } from "lucide-react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import api, { resolveMediaUrl } from "@/lib/api";
import { formatTimeAgo } from "@/lib/time";
import { useAuthStore } from "@/store/authStore";
import { useMediaStore } from "@/store/mediaStore";
import PremiumBadge from "@/components/ui/PremiumBadge";
import type { StoryUserGroup } from "@/types";

interface StoryViewerProps {
  groups: StoryUserGroup[];
  initialGroupIndex: number;
  onClose: () => void;
}

const STORY_DURATION_MS = 5000;

export default function StoryViewer({ groups, initialGroupIndex, onClose }: StoryViewerProps) {
  const queryClient = useQueryClient();
  const { user: currentUser } = useAuthStore();

  const [groupIdx, setGroupIdx] = useState(initialGroupIndex);
  const [storyIdx, setStoryIdx] = useState(0);
  const [progress, setProgress] = useState(0);
  const { isMuted, setMuted } = useMediaStore();

  const startedOnBackdropRef = useRef(false);
  const advancingRef = useRef(false);

  const currentGroup = groups[groupIdx];
  const stories = currentGroup?.stories || [];
  const currentStory = stories[storyIdx];
  const isOwner = currentUser?.id === currentStory?.user_id;

  const deleteStoryMutation = useMutation({
    mutationFn: (id: number) => api.delete(`/stories/${id}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["stories-feed"] });
      onClose();
    },
  });

  const handleNext = useCallback(() => {
    if (storyIdx < stories.length - 1) {
      setStoryIdx((idx) => idx + 1);
      setProgress(0);
    } else if (groupIdx < groups.length - 1) {
      setGroupIdx((g) => g + 1);
      setStoryIdx(0);
      setProgress(0);
    } else {
      onClose();
    }
  }, [storyIdx, stories.length, groupIdx, groups.length, onClose]);

  const handlePrev = useCallback(() => {
    if (storyIdx > 0) {
      setStoryIdx((idx) => idx - 1);
      setProgress(0);
    } else if (groupIdx > 0) {
      setGroupIdx((g) => g - 1);
      setStoryIdx(0);
      setProgress(0);
    }
  }, [storyIdx, groupIdx]);

  // Auto-progress timer for photos (videos driven by onTimeUpdate & onEnded)
  useEffect(() => {
    advancingRef.current = false;
    setProgress(0);
    if (!currentStory || currentStory.media_type === "video") {
      return;
    }

    const startTime = Date.now();
    const timer = setInterval(() => {
      const elapsed = Date.now() - startTime;
      const pct = Math.min(100, (elapsed / STORY_DURATION_MS) * 100);
      setProgress(pct);
      if (elapsed >= STORY_DURATION_MS && !advancingRef.current) {
        advancingRef.current = true;
        clearInterval(timer);
        handleNext();
      }
    }, 50);

    return () => clearInterval(timer);
  }, [groupIdx, storyIdx, currentStory, handleNext]);

  // Keyboard navigation
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key === "ArrowRight") handleNext();
      if (e.key === "ArrowLeft") handlePrev();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [handleNext, handlePrev, onClose]);

  if (!currentGroup || !currentStory || typeof document === "undefined") return null;

  const hasPrev = storyIdx > 0 || groupIdx > 0;
  const hasNext = storyIdx < stories.length - 1 || groupIdx < groups.length - 1;

  return createPortal(
    <div
      className="fixed inset-0 z-50 bg-black/90 backdrop-blur-xl flex items-center justify-center sm:p-6 select-none cursor-pointer animate-fade-in"
      onMouseDown={(e) => {
        startedOnBackdropRef.current = e.target === e.currentTarget;
      }}
      onClick={(e) => {
        if (startedOnBackdropRef.current && e.target === e.currentTarget) {
          onClose();
        }
        startedOnBackdropRef.current = false;
      }}
    >
      {/* Close button */}
      <button
        onClick={(e) => {
          e.stopPropagation();
          onClose();
        }}
        className="absolute top-4 right-4 sm:top-5 sm:right-5 z-40 p-2 text-white/75 hover:text-white bg-black/45 hover:bg-black/70 rounded-full transition"
        aria-label="Hikayeyi Kapat"
      >
        <X size={22} />
      </button>

      {/* Prev / Next buttons outside frame */}
      {hasPrev && (
        <button
          onClick={(e) => {
            e.stopPropagation();
            handlePrev();
          }}
          className="absolute left-4 sm:left-6 z-40 hidden md:flex items-center justify-center w-11 h-11 rounded-full bg-white/20 hover:bg-white/35 text-white backdrop-blur-md transition"
          aria-label="Önceki hikaye"
        >
          <ChevronLeft size={24} />
        </button>
      )}
      {hasNext && (
        <button
          onClick={(e) => {
            e.stopPropagation();
            handleNext();
          }}
          className="absolute right-4 sm:right-6 z-40 hidden md:flex items-center justify-center w-11 h-11 rounded-full bg-white/20 hover:bg-white/35 text-white backdrop-blur-md transition"
          aria-label="Sonraki hikaye"
        >
          <ChevronRight size={24} />
        </button>
      )}

      {/* Story Frame — clicking outside this box closes the viewer */}
      <div
        onClick={(e) => e.stopPropagation()}
        onMouseDown={(e) => e.stopPropagation()}
        className="relative w-full h-full sm:h-[90vh] sm:w-auto sm:aspect-[9/16] sm:max-w-[420px] bg-neutral-900 sm:rounded-3xl overflow-hidden shadow-2xl flex flex-col justify-between cursor-default animate-modal-in"
      >
        {/* Top Progress Bars & User Info */}
        <div className="absolute top-0 left-0 right-0 z-30 p-4 bg-gradient-to-b from-black/80 via-black/30 to-transparent">
          {/* Multi-story progress bars */}
          <div className="flex gap-1.5 mb-3">
            {stories.map((s, idx) => (
              <div key={s.id} className="h-1 flex-1 bg-white/30 rounded-full overflow-hidden">
                <div
                  className="h-full bg-white transition-all duration-75"
                  style={{
                    width:
                      idx < storyIdx ? "100%" : idx === storyIdx ? `${progress}%` : "0%",
                  }}
                />
              </div>
            ))}
          </div>

          {/* User Info Header */}
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-full overflow-hidden bg-gradient-to-br from-pink-500 to-purple-600 ring-2 ring-white/60 flex-shrink-0">
                {currentGroup.user.avatar_url ? (
                  <Image
                    src={resolveMediaUrl(currentGroup.user.avatar_url)}
                    alt={currentGroup.user.username}
                    width={36}
                    height={36}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-white font-bold text-sm">
                    {currentGroup.user.username[0]?.toUpperCase()}
                  </div>
                )}
              </div>
              <div className="min-w-0">
                <p className="font-bold text-sm text-white drop-shadow-sm inline-flex items-center gap-1 truncate max-w-full">
                  <span className="truncate">{currentGroup.user.username}</span>
                  <PremiumBadge isPremium={currentGroup.user.is_premium} size="xs" />
                </p>
                <p className="text-[10px] text-white/75">
                  {formatTimeAgo(currentStory.created_at)}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5 flex-shrink-0">
              {currentStory.media_type === "video" && (
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    setMuted(!isMuted);
                  }}
                  className="p-2 text-white/80 hover:text-white bg-black/40 hover:bg-black/60 rounded-full transition"
                  title={isMuted ? "Sesi Aç" : "Sesi Kapat"}
                  aria-label={isMuted ? "Sesi Aç" : "Sesi Kapat"}
                >
                  {isMuted ? (
                    <VolumeX size={16} />
                  ) : (
                    <Volume2 size={16} className="text-blue-400" />
                  )}
                </button>
              )}

              {isOwner && (
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    deleteStoryMutation.mutate(currentStory.id);
                  }}
                  disabled={deleteStoryMutation.isPending}
                  className="p-2 text-white/75 hover:text-red-400 bg-black/35 hover:bg-black/60 rounded-full transition"
                  title="Hikayeyi Sil"
                >
                  <Trash2 size={16} />
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Media */}
        <div className="relative w-full h-full flex items-center justify-center bg-black">
          {currentStory.media_type === "video" ? (
            <video
              key={currentStory.id}
              src={resolveMediaUrl(currentStory.media_url)}
              className="w-full h-full object-contain"
              autoPlay
              playsInline
              muted={isMuted}
              onTimeUpdate={(e) => {
                const v = e.currentTarget;
                if (v.duration) {
                  setProgress((v.currentTime / v.duration) * 100);
                }
              }}
              onEnded={handleNext}
            />
          ) : (
            <Image
              src={resolveMediaUrl(currentStory.media_url)}
              alt="Story"
              fill
              className="object-contain"
              priority
              unoptimized
            />
          )}

          {/* Invisible tap targets for Left / Right navigation inside frame */}
          <div
            onClick={(e) => {
              e.stopPropagation();
              handlePrev();
            }}
            className="absolute left-0 top-16 bottom-0 w-1/3 cursor-pointer z-20"
          />
          <div
            onClick={(e) => {
              e.stopPropagation();
              handleNext();
            }}
            className="absolute right-0 top-16 bottom-0 w-2/3 cursor-pointer z-20"
          />
        </div>
      </div>
    </div>,
    document.body
  );
}
