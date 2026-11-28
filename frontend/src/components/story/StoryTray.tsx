"use client";

import { useState } from "react";
import Image from "next/image";
import { Plus } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import api, { resolveMediaUrl } from "@/lib/api";
import { useAuthStore } from "@/store/authStore";
import type { StoryUserGroup } from "@/types";
import CreateStoryModal from "./CreateStoryModal";
import StoryViewer from "./StoryViewer";
import AuthPromptModal from "@/components/ui/AuthPromptModal";
import PremiumBadge from "@/components/ui/PremiumBadge";

export default function StoryTray() {
  const { user: currentUser, isAuthenticated } = useAuthStore();
  const [showCreate, setShowCreate] = useState(false);
  const [showAuthPrompt, setShowAuthPrompt] = useState(false);
  const [viewerIndex, setViewerIndex] = useState<number | null>(null);

  const { data: groups = [], isLoading } = useQuery<StoryUserGroup[]>({
    queryKey: ["stories-feed", isAuthenticated],
    queryFn: async () => {
      const { data } = await api.get("/stories/feed");
      return data;
    },
    staleTime: 60_000,
  });

  const myGroupIndex = groups.findIndex((g) => g.user.id === currentUser?.id);
  const myGroup = myGroupIndex !== -1 ? groups[myGroupIndex] : null;

  return (
    <>
      <div className="bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-2xl p-4 mb-6 shadow-sm overflow-x-auto no-scrollbar">
        <div className="flex items-center gap-4">
          {/* 1. Current user circle */}
          <div className="flex flex-col items-center gap-1.5 flex-shrink-0 cursor-pointer group">
            <div className="relative">
              <div
                onClick={() => {
                  if (myGroup) {
                    setViewerIndex(myGroupIndex);
                  } else if (isAuthenticated) {
                    setShowCreate(true);
                  } else {
                    setShowAuthPrompt(true);
                  }
                }}
                className={`w-16 h-16 rounded-full p-[2.5px] transition-transform group-hover:scale-105 ${
                  myGroup
                    ? "bg-gradient-to-tr from-yellow-400 via-pink-500 to-purple-600"
                    : "border-2 border-dashed border-gray-300 dark:border-gray-700"
                }`}
              >
                <div className="w-full h-full rounded-full overflow-hidden bg-white dark:bg-gray-900 p-[2px]">
                  {currentUser?.avatar_url ? (
                    <Image
                      src={resolveMediaUrl(currentUser.avatar_url) || ""}
                      alt="Avatar"
                      width={64}
                      height={64}
                      className="w-full h-full object-cover rounded-full"
                    />
                  ) : (
                    <div className="w-full h-full rounded-full bg-gradient-to-br from-purple-500 to-pink-500 flex items-center justify-center text-white font-bold text-base">
                      {currentUser?.username?.[0]?.toUpperCase() || "+"}
                    </div>
                  )}
                </div>
              </div>

              {/* Add Story Button (+) */}
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  if (isAuthenticated) {
                    setShowCreate(true);
                  } else {
                    setShowAuthPrompt(true);
                  }
                }}
                className="absolute bottom-0 right-0 w-5 h-5 bg-blue-500 text-white rounded-full flex items-center justify-center ring-2 ring-white dark:ring-gray-900 hover:bg-blue-600 transition"
                title="Hikaye Ekle"
              >
                <Plus size={14} strokeWidth={3} />
              </button>
            </div>
            <span className="text-[11px] font-medium text-gray-700 dark:text-gray-300 truncate max-w-[70px]">
              Hikayen
            </span>
          </div>

          {/* 2. Other users' stories */}
          {isLoading ? (
            <div className="flex gap-4">
              {[...Array(4)].map((_, i) => (
                <div key={i} className="flex flex-col items-center gap-1.5 flex-shrink-0 animate-pulse">
                  <div className="w-16 h-16 rounded-full bg-gray-200 dark:bg-gray-800" />
                  <div className="w-12 h-2.5 bg-gray-200 dark:bg-gray-800 rounded" />
                </div>
              ))}
            </div>
          ) : (
            groups
              .filter((g) => g.user.id !== currentUser?.id)
              .map((g, idx) => {
                // Find index in original groups array
                const originalIndex = groups.findIndex((grp) => grp.user.id === g.user.id);
                return (
                  <div
                    key={g.user.id}
                    onClick={() => setViewerIndex(originalIndex)}
                    className="flex flex-col items-center gap-1.5 flex-shrink-0 cursor-pointer group"
                  >
                    <div className="w-16 h-16 rounded-full p-[2.5px] bg-gradient-to-tr from-yellow-400 via-pink-500 to-purple-600 transition-transform group-hover:scale-105">
                      <div className="w-full h-full rounded-full overflow-hidden bg-white dark:bg-gray-900 p-[2px]">
                        {g.user.avatar_url ? (
                          <Image
                            src={resolveMediaUrl(g.user.avatar_url) || ""}
                            alt={g.user.username}
                            width={64}
                            height={64}
                            className="w-full h-full object-cover rounded-full"
                          />
                        ) : (
                          <div className="w-full h-full rounded-full bg-gradient-to-br from-purple-500 to-pink-500 flex items-center justify-center text-white font-bold text-base">
                            {g.user.username[0]?.toUpperCase()}
                          </div>
                        )}
                      </div>
                    </div>
                    <span className="text-[11px] font-medium text-gray-700 dark:text-gray-300 truncate max-w-[76px] inline-flex items-center gap-0.5">
                      <span className="truncate">{g.user.username}</span>
                      <PremiumBadge isPremium={g.user.is_premium} size="xs" />
                    </span>
                  </div>
                );
              })
          )}
        </div>
      </div>

      {/* Modals */}
      {showCreate && <CreateStoryModal onClose={() => setShowCreate(false)} />}
      <AuthPromptModal
        isOpen={showAuthPrompt}
        onClose={() => setShowAuthPrompt(false)}
        title="Hikaye Paylaşmak İçin Giriş Yapın"
        description="24 saatlik geçici fotoğraf ve videolar paylaşmak için bir hesaba giriş yapmanız gerekmektedir."
      />
      {viewerIndex !== null && (
        <StoryViewer
          groups={groups}
          initialGroupIndex={viewerIndex}
          onClose={() => setViewerIndex(null)}
        />
      )}
    </>
  );
}

