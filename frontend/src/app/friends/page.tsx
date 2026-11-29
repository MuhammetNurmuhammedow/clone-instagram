"use client";

import { useState, useEffect } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import Image from "next/image";
import Link from "next/link";
import { Search, Send, Sparkles, UserCheck, UserPlus, Users, X } from "lucide-react";
import api, { resolveMediaUrl } from "@/lib/api";
import { useAuthStore } from "@/store/authStore";
import PremiumBadge from "@/components/ui/PremiumBadge";
import type { User } from "@/types";

type FriendTab = "friends" | "suggestions" | "followers" | "following";

export default function FriendsPage() {
  const queryClient = useQueryClient();
  const { user: currentUser } = useAuthStore();
  const [activeTab, setActiveTab] = useState<FriendTab>("friends");
  const [searchQuery, setSearchQuery] = useState("");
  const [debouncedQ, setDebouncedQ] = useState("");
  const [followedIds, setFollowedIds] = useState<Record<number, boolean>>({});

  const meId = currentUser?.id;

  // Debounce search input
  useEffect(() => {
    const t = setTimeout(() => setDebouncedQ(searchQuery.trim()), 350);
    return () => clearTimeout(t);
  }, [searchQuery]);

  // ── Backend search (runs when debouncedQ has text) ──────────────────────
  const { data: searchData, isLoading: loadingSearch } = useQuery({
    queryKey: ["user-search", debouncedQ],
    queryFn: async () => {
      const { data } = await api.get(`/follows/search?q=${encodeURIComponent(debouncedQ)}&limit=30`);
      return data as { users: User[]; has_more: boolean };
    },
    enabled: debouncedQ.length >= 1,
    staleTime: 15_000,
  });

  // ── Tab data queries ─────────────────────────────────────────────────────

  const { data: friendsData, isLoading: loadingFriends } = useQuery({
    queryKey: ["friends", meId],
    queryFn: async () => {
      const { data } = await api.get(`/follows/me/friends?limit=50`);
      return data as { users: User[] };
    },
    enabled: activeTab === "friends" && !debouncedQ,
  });

  const { data: suggestionsData, isLoading: loadingSuggestions } = useQuery({
    queryKey: ["suggestions"],
    queryFn: async () => {
      const { data } = await api.get("/follows/suggestions?limit=30");
      return data as { users: User[] };
    },
    enabled: activeTab === "suggestions" && !debouncedQ,
  });

  const { data: followersData, isLoading: loadingFollowers } = useQuery({
    queryKey: ["followers", meId],
    queryFn: async () => {
      const { data } = await api.get(`/follows/me/followers?limit=50`);
      return data as { users: User[] };
    },
    enabled: activeTab === "followers" && !debouncedQ,
  });

  const { data: followingData, isLoading: loadingFollowing } = useQuery({
    queryKey: ["following", meId],
    queryFn: async () => {
      const { data } = await api.get(`/follows/me/following?limit=50`);
      return data as { users: User[] };
    },
    enabled: activeTab === "following" && !debouncedQ,
  });

  // Toggle follow
  const followMutation = useMutation({
    mutationFn: async (targetId: number) => {
      const { data } = await api.post(`/follows/${targetId}`);
      return { targetId, is_following: Boolean(data?.is_following) };
    },
    onSuccess: ({ targetId, is_following }) => {
      setFollowedIds((prev) => ({ ...prev, [targetId]: is_following }));
      queryClient.invalidateQueries({ queryKey: ["friends"] });
      queryClient.invalidateQueries({ queryKey: ["suggestions"] });
      queryClient.invalidateQueries({ queryKey: ["followers"] });
      queryClient.invalidateQueries({ queryKey: ["following"] });
      queryClient.invalidateQueries({ queryKey: ["user-search"] });
      queryClient.invalidateQueries({ queryKey: ["profile"] });
    },
  });

  // ── Determine displayed list ─────────────────────────────────────────────
  const getActiveList = (): User[] => {
    if (debouncedQ) return searchData?.users || [];
    switch (activeTab) {
      case "friends":    return friendsData?.users || [];
      case "suggestions": return suggestionsData?.users || [];
      case "followers":  return followersData?.users || [];
      case "following":  return followingData?.users || [];
      default:           return [];
    }
  };

  const isLoading =
    (debouncedQ ? loadingSearch : false) ||
    (!debouncedQ && activeTab === "friends" && loadingFriends) ||
    (!debouncedQ && activeTab === "suggestions" && loadingSuggestions) ||
    (!debouncedQ && activeTab === "followers" && loadingFollowers) ||
    (!debouncedQ && activeTab === "following" && loadingFollowing);

  const displayList = getActiveList();

  return (
    <div className="max-w-3xl mx-auto px-4 py-8">
      {/* Header */}
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold dark:text-white flex items-center gap-2">
            <Users className="text-blue-500" /> Arkadaşlar &amp; Bağlantılar
          </h1>
          <p className="text-xs text-gray-400 mt-1">
            Karşılıklı takipleştiğin arkadaşların, takipçilerin ve yeni bağlantılar
          </p>
        </div>
      </div>

      {/* Search bar */}
      <div className="relative mb-5">
        <Search className="absolute left-3.5 top-3 text-gray-400" size={18} />
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Kullanıcı ara..."
          className="w-full pl-10 pr-10 py-2.5 bg-gray-50 dark:bg-gray-800/80 border border-gray-200 dark:border-gray-700 rounded-xl text-sm outline-none focus:ring-2 focus:ring-blue-500 dark:text-white"
        />
        {searchQuery && (
          <button
            onClick={() => setSearchQuery("")}
            className="absolute right-3 top-3 text-gray-400 hover:text-gray-600"
          >
            <X size={16} />
          </button>
        )}
      </div>

      {/* Tabs (hidden during active search) */}
      {!debouncedQ && (
        <div className="flex border-b border-gray-200 dark:border-gray-800 mb-6 gap-2 overflow-x-auto no-scrollbar pb-1">
          {[
            { key: "friends",     label: "Arkadaşlarım",    icon: UserCheck },
            { key: "suggestions", label: "Önerilenler",      icon: Sparkles },
            { key: "followers",   label: "Takipçiler",       icon: Users },
            { key: "following",   label: "Takip Edilenler",  icon: UserPlus },
          ].map(({ key, label, icon: Icon }) => (
            <button
              key={key}
              onClick={() => setActiveTab(key as FriendTab)}
              className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-medium transition whitespace-nowrap ${
                activeTab === key
                  ? "bg-blue-500 text-white shadow-sm"
                  : "text-gray-600 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800"
              }`}
            >
              <Icon size={16} />
              {label}
            </button>
          ))}
        </div>
      )}

      {/* Search result header */}
      {debouncedQ && (
        <p className="text-sm text-gray-500 dark:text-gray-400 mb-4">
          &quot;<span className="font-semibold text-gray-700 dark:text-gray-200">{debouncedQ}</span>&quot; için sonuçlar
          {searchData ? ` — ${searchData.users.length} kullanıcı` : ""}
        </p>
      )}

      {/* Content */}
      {isLoading ? (
        <div className="space-y-3">
          {[...Array(5)].map((_, i) => (
            <div
              key={i}
              className="flex items-center justify-between p-4 bg-gray-50 dark:bg-gray-800/50 rounded-xl animate-pulse"
            >
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 rounded-full bg-gray-200 dark:bg-gray-700" />
                <div className="space-y-2">
                  <div className="w-28 h-4 bg-gray-200 dark:bg-gray-700 rounded" />
                  <div className="w-20 h-3 bg-gray-200 dark:bg-gray-700 rounded" />
                </div>
              </div>
              <div className="w-20 h-8 bg-gray-200 dark:bg-gray-700 rounded-lg" />
            </div>
          ))}
        </div>
      ) : displayList.length > 0 ? (
        <div className="bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-2xl divide-y divide-gray-100 dark:divide-gray-800 overflow-hidden shadow-sm">
          {displayList.map((person) => {
            const isMe = person.id === currentUser?.id;
            return (
              <div
                key={person.id}
                className="flex items-center justify-between p-4 hover:bg-gray-50 dark:hover:bg-gray-800/40 transition"
              >
                <Link
                  href={`/profile/${person.username}`}
                  className="flex items-center gap-3.5 flex-1 min-w-0"
                >
                  <div className="w-12 h-12 rounded-full overflow-hidden bg-gradient-to-br from-purple-500 to-pink-500 flex-shrink-0">
                    {person.avatar_url ? (
                      <Image
                        src={resolveMediaUrl(person.avatar_url) || ""}
                        alt={person.username}
                        width={48}
                        height={48}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-white font-bold text-lg">
                        {person.username[0]?.toUpperCase()}
                      </div>
                    )}
                  </div>
                  <div className="min-w-0">
                    <p className="font-semibold text-sm dark:text-white truncate hover:underline inline-flex items-center gap-1">
                      <span>{person.username}</span>
                      <PremiumBadge isPremium={person.is_premium} size="xs" />
                    </p>
                    {person.full_name && (
                      <p className="text-xs text-gray-500 truncate">{person.full_name}</p>
                    )}
                    {person.bio && (
                      <p className="text-xs text-gray-400 truncate mt-0.5 max-w-md">
                        {person.bio}
                      </p>
                    )}
                  </div>
                </Link>

                {!isMe && (
                  <div className="ml-4 flex items-center gap-2 flex-shrink-0">
                    <Link
                      href={`/direct?userId=${person.id}`}
                      className="px-3 py-1.5 bg-gray-100 dark:bg-gray-800 hover:bg-gray-200 dark:hover:bg-gray-700 text-gray-700 dark:text-gray-200 font-semibold text-xs rounded-xl transition inline-flex items-center gap-1.5"
                    >
                      <Send size={13} />
                      <span className="hidden sm:inline">Mesaj</span>
                    </Link>

                    {!debouncedQ && (activeTab === "suggestions" || activeTab === "following") ? (
                      <button
                        onClick={() => followMutation.mutate(person.id)}
                        disabled={
                          followMutation.isPending && followMutation.variables === person.id
                        }
                        className={`px-3.5 py-1.5 font-semibold text-xs rounded-xl transition ${
                          (activeTab === "following"
                            ? followedIds[person.id] ?? true
                            : followedIds[person.id] ?? false)
                            ? "bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-300 hover:bg-red-50 hover:text-red-500"
                            : "bg-blue-500 hover:bg-blue-600 text-white"
                        }`}
                      >
                        {(activeTab === "following"
                          ? followedIds[person.id] ?? true
                          : followedIds[person.id] ?? false)
                          ? "Takip Ediliyor"
                          : "Takip Et"}
                      </button>
                    ) : (
                      <Link
                        href={`/profile/${person.username}`}
                        className="px-4 py-1.5 bg-blue-500 hover:bg-blue-600 text-white font-semibold text-xs rounded-xl transition"
                      >
                        Profil
                      </Link>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        <div className="text-center py-16 bg-gray-50 dark:bg-gray-800/30 rounded-2xl border border-dashed border-gray-200 dark:border-gray-800">
          <Users className="mx-auto text-gray-400 mb-2" size={32} />
          <h3 className="font-semibold text-base dark:text-white">
            {debouncedQ ? "Sonuç bulunamadı" : "Henüz Kimse Yok"}
          </h3>
          <p className="text-xs text-gray-400 mt-1 max-w-sm mx-auto">
            {debouncedQ
              ? `"${debouncedQ}" ile eşleşen kullanıcı bulunamadı.`
              : activeTab === "friends"
              ? "Karşılıklı takipleştiğin bir arkadaşın olduğunda burada görünecek."
              : activeTab === "suggestions"
              ? "Şu an için yeni öneri bulunamadı."
              : "Bu listede henüz kullanıcı bulunmuyor."}
          </p>
        </div>
      )}
    </div>
  );
}
