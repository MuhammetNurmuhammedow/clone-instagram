"use client";

import { useEffect, useState, useCallback } from "react";
import Image from "next/image";
import { X, ChevronLeft, ChevronRight, Trash2, Volume2, VolumeX } from "lucide-react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import api, { resolveMediaUrl } from "@/lib/api";
import { useAuthStore } from "@/store/authStore";
import type { StoryUserGroup, Story } from "@/types";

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
  const [isMuted, setIsMuted] = useState(false);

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
    setProgress(0);
    if (currentStory?.media_type === "video") {
      return;
    }

    const interval = 50; // update every 50ms
    const step = (interval / STORY_DURATION_MS) * 100;

    const timer = setInterval(() => {
      setProgress((prev) => {
        if (prev >= 100) {
          handleNext();
          return 0;
        }
        return prev + step;
      });
    }, interval);

    return () => clearInterval(timer);
  }, [groupIdx, storyIdx, currentStory?.media_type, handleNext]);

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

  if (!currentGroup || !currentStory) return null;

  const timeAgo = (dateStr: string) => {
    const diff = Date.now() - new Date(dateStr).getTime();
    const mins = Math.floor(diff / 60000);
    if (mins < 60) return `${mins}dk`;
    return `${Math.floor(mins / 60)}sa`;
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/90 backdrop-blur-xl flex items-center justify-center select-none">
      {/* Close button */}
      <button
        onClick={onClose}
        className="absolute top-5 right-5 z-40 p-2 text-white/70 hover:text-white bg-black/40 hover:bg-black/60 rounded-full transition"
      >
        <X size={22} />
      </button>

      {/* Prev / Next group buttons */}
      {groupIdx > 0 && (
        <button
          onClick={handlePrev}
          className="absolute left-6 z-40 hidden md:flex items-center justify-center w-11 h-11 rounded-full bg-white/20 hover:bg-white/40 text-white backdrop-blur-md transition"
        >
          <ChevronLeft size={24} />
        </button>
      )}
      {groupIdx < groups.length - 1 && (
        <button
          onClick={handleNext}
          className="absolute right-6 z-40 hidden md:flex items-center justify-center w-11 h-11 rounded-full bg-white/20 hover:bg-white/40 text-white backdrop-blur-md transition"
        >
          <ChevronRight size={24} />
        </button>
      )}

      {/* Story Box */}
      <div className="relative w-full max-w-[420px] aspect-[9/16] max-h-[92vh] bg-neutral-900 rounded-3xl overflow-hidden shadow-2xl flex flex-col justify-between">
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
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-full overflow-hidden bg-gradient-to-br from-pink-500 to-purple-600 ring-2 ring-white/60">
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
              <div>
                <p className="font-bold text-sm text-white drop-shadow-sm">
                  {currentGroup.user.username}
                </p>
                <p className="text-[10px] text-white/70">
                  {timeAgo(currentStory.created_at)}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              {currentStory.media_type === "video" && (
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    setIsMuted((m) => !m);
                  }}
                  className="p-2 text-white/80 hover:text-white bg-black/40 hover:bg-black/60 rounded-full transition"
                  title={isMuted ? "Sesi Aç" : "Sesi Kapat"}
                  aria-label={isMuted ? "Sesi Aç" : "Sesi Kapat"}
                >
                  {isMuted ? <VolumeX size={16} /> : <Volume2 size={16} className="text-blue-400" />}
                </button>
              )}

              {isOwner && (
                <button
                  onClick={() => deleteStoryMutation.mutate(currentStory.id)}
                  disabled={deleteStoryMutation.isPending}
                  className="p-2 text-white/70 hover:text-red-400 bg-black/30 hover:bg-black/60 rounded-full transition"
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

          {/* Invisible click targets for Left / Right tap navigation */}
          <div
            onClick={handlePrev}
            className="absolute left-0 top-16 bottom-0 w-1/3 cursor-pointer z-20"
          />
          <div
            onClick={handleNext}
            className="absolute right-0 top-16 bottom-0 w-2/3 cursor-pointer z-20"
          />
        </div>
      </div>
    </div>
  );
}

