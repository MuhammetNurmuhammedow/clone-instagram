"use client";

import { useState } from "react";
import { useQuery, useMutation, useQueryClient, useInfiniteQuery } from "@tanstack/react-query";
import Image from "next/image";
import Link from "next/link";
import { Grid, Film, Settings, PlusSquare, Users, UserCheck, UserPlus, Bookmark, Send, Ban, Unlock, ShieldAlert, LogOut, Loader2, AlertCircle, Crown } from "lucide-react";
import api, { resolveMediaUrl } from "@/lib/api";
import { useAuthStore } from "@/store/authStore";
import CreatePostModal from "@/components/post/CreatePostModal";
import EditProfileModal from "@/components/profile/EditProfileModal";
import PremiumBadge from "@/components/ui/PremiumBadge";
import type { UserProfile, User } from "@/types";

interface ProfilePageProps {
  username?: string;
  isOwnProfile?: boolean;
}

type ProfileTab = "posts" | "friends" | "followers" | "following" | "saved";

export default function ProfilePage({ username: initialUsername, isOwnProfile = false }: ProfilePageProps) {
  const queryClient = useQueryClient();
  const { user: currentUser, logout, refreshToken } = useAuthStore();
  const [showCreate, setShowCreate] = useState(false);
  const [showEdit, setShowEdit] = useState(false);
  const [activeTab, setActiveTab] = useState<ProfileTab>("posts");

  const handleLogout = async () => {
    try {
      if (refreshToken) {
        await api.post("/auth/logout", { refresh_token: refreshToken });
      }
    } catch {
      // Ignore network errors on logout
    } finally {
      logout();
    }
  };

  // Clean and resolve target username
  const rawUsername = initialUsername && initialUsername !== "undefined" && initialUsername !== "null"
    ? decodeURIComponent(initialUsername)
    : currentUser?.username;

  const targetUsername = rawUsername || "";
  const isOwn = isOwnProfile || (!!currentUser?.username && currentUser.username === targetUsername);

  // Profile data
  const { data: profile, isLoading, isError } = useQuery({
    queryKey: ["profile", targetUsername],
    queryFn: async () => {
      if (!targetUsername) throw new Error("No username");
      const { data } = await api.get<UserProfile>(`/users/${targetUsername}`);
      return data;
    },
    enabled: !!targetUsername,
    staleTime: 30_000,
  });

  // Follow/unfollow
  const followMutation = useMutation({
    mutationFn: () => api.post(`/follows/${profile?.id}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["profile", targetUsername] });
      queryClient.invalidateQueries({ queryKey: ["profile-friends", profile?.id] });
      queryClient.invalidateQueries({ queryKey: ["profile-followers", profile?.id] });
      queryClient.invalidateQueries({ queryKey: ["profile-following", profile?.id] });
    },
  });

  // Block / Unblock mutations
  const blockMutation = useMutation({
    mutationFn: () => api.post(`/users/id/${profile?.id}/block`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["profile", targetUsername] });
      queryClient.invalidateQueries({ queryKey: ["conversations"] });
    },
  });

  const unblockMutation = useMutation({
    mutationFn: () => api.post(`/users/id/${profile?.id}/unblock`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["profile", targetUsername] });
      queryClient.invalidateQueries({ queryKey: ["conversations"] });
    },
  });

  // 1. User Posts
  const { data: postsData, fetchNextPage, hasNextPage, isFetchingNextPage } =
    useInfiniteQuery({
      queryKey: ["user-posts", profile?.id],
      queryFn: async ({ pageParam }) => {
        const params = pageParam ? `?cursor_id=${pageParam}&limit=12` : "?limit=12";
        const { data } = await api.get(`/users/id/${profile?.id}/posts${params}`);
        return data;
      },
      initialPageParam: undefined as number | undefined,
      getNextPageParam: (last) => last.has_more ? last.next_cursor : undefined,
      enabled: !!profile?.id && activeTab === "posts",
    });

  // 2. Friends
  const { data: friendsData, isLoading: loadingFriends } = useQuery({
    queryKey: ["profile-friends", profile?.id],
    queryFn: async () => {
      const { data } = await api.get(`/follows/${profile?.id}/friends?limit=50`);
      return data.users as User[];
    },
    enabled: !!profile?.id && activeTab === "friends",
  });

  // 3. Followers
  const { data: followersData, isLoading: loadingFollowers } = useQuery({
    queryKey: ["profile-followers", profile?.id],
    queryFn: async () => {
      const { data } = await api.get(`/follows/${profile?.id}/followers?limit=50`);
      return data.users as User[];
    },
    enabled: !!profile?.id && activeTab === "followers",
  });

  // 4. Following
  const { data: followingData, isLoading: loadingFollowing } = useQuery({
    queryKey: ["profile-following", profile?.id],
    queryFn: async () => {
      const { data } = await api.get(`/follows/${profile?.id}/following?limit=50`);
      return data.users as User[];
    },
    enabled: !!profile?.id && activeTab === "following",
  });

  // 5. Saved Posts (only for own profile)
  const { data: savedPostsData, isLoading: loadingSaved } = useQuery({
    queryKey: ["saved-posts"],
    queryFn: async () => {
      const { data } = await api.get("/posts/saved?limit=30");
      return data.posts || [];
    },
    enabled: isOwn && activeTab === "saved",
  });

  const allPosts = postsData?.pages.flatMap((p) => p.posts) ?? [];

  const isWaitingUsername = !targetUsername;

  if (isLoading || isWaitingUsername) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-8 animate-pulse">
        <div className="flex items-center gap-6 mb-8">
          <div className="w-24 h-24 rounded-full bg-gray-200 dark:bg-gray-700" />
          <div className="flex-1 space-y-3">
            <div className="h-5 bg-gray-200 dark:bg-gray-700 rounded w-32" />
            <div className="h-3 bg-gray-200 dark:bg-gray-700 rounded w-48" />
          </div>
        </div>
        <div className="grid grid-cols-3 gap-1">
          {[...Array(9)].map((_, i) => (
            <div key={i} className="aspect-square bg-gray-200 dark:bg-gray-700" />
          ))}
        </div>
      </div>
    );
  }

  if (isError || !profile) {
    return (
      <div className="max-w-md mx-auto py-20 text-center">
        <div className="w-16 h-16 bg-gray-100 dark:bg-gray-800 rounded-full flex items-center justify-center mx-auto mb-4 text-gray-400">
          ?
        </div>
        <h2 className="text-xl font-bold dark:text-white mb-2">Kullanıcı Bulunamadı</h2>
        <p className="text-sm text-gray-500 mb-6">Aradığınız profil mevcut değil veya silinmiş olabilir.</p>
        <Link href="/" className="px-5 py-2.5 bg-blue-500 text-white font-medium rounded-xl text-sm hover:bg-blue-600 transition">
          Ana Sayfaya Dön
        </Link>
      </div>
    );
  }

  return (
    <div className="max-w-3xl mx-auto px-4 py-8">
      {/* Profile Header */}
      <div className="flex flex-col sm:flex-row sm:items-center gap-5 sm:gap-10 mb-8">
        {/* Avatar */}
        <div
          className={`w-20 h-20 md:w-32 md:h-32 rounded-full overflow-hidden bg-gradient-to-br from-purple-500 to-pink-500 flex-shrink-0 ring-2 ring-offset-2 ring-offset-white dark:ring-offset-gray-950 ${
            profile.is_premium ? "ring-amber-400" : "ring-purple-300"
          }`}
        >
          {profile.avatar_url ? (
            <Image
              src={resolveMediaUrl(profile.avatar_url) || ""}
              alt={profile.username}
              width={128}
              height={128}
              className="w-full h-full object-cover"
            />
          ) : (
            <div className="w-full h-full flex items-center justify-center text-white text-4xl font-bold">
              {profile.username[0]?.toUpperCase()}
            </div>
          )}
        </div>

        {/* Info */}
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-3 mb-4 flex-wrap">
            <h1 className="text-xl font-bold dark:text-white truncate inline-flex items-center gap-2">
              <span>{profile.username}</span>
              <PremiumBadge isPremium={profile.is_premium} size="md" showLabel />
            </h1>
            {isOwn ? (
              <div className="flex items-center gap-2 flex-wrap">
                <button
                  onClick={() => setShowEdit(true)}
                  className="px-3.5 py-1.5 border border-gray-300 dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-800 rounded-lg text-xs font-semibold dark:text-white transition flex items-center gap-1.5"
                >
                  <Settings size={14} />
                  <span>Profili Düzenle</span>
                </button>
                <button
                  onClick={() => setShowCreate(true)}
                  className="px-3.5 py-1.5 bg-blue-500 hover:bg-blue-600 text-white rounded-lg text-xs font-semibold transition flex items-center gap-1.5 shadow-sm"
                >
                  <PlusSquare size={14} />
                  <span>Yeni Paylaşım</span>
                </button>
                <Link
                  href="/premium"
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition flex items-center gap-1.5 shadow-sm ${
                    profile.is_premium
                      ? "bg-gradient-to-r from-amber-500 to-orange-500 text-white hover:opacity-90"
                      : "border border-amber-300 dark:border-amber-700 text-amber-600 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/30"
                  }`}
                >
                  <Crown size={14} />
                  <span>{profile.is_premium ? "Premium Aktif" : "Premium'a Geç"}</span>
                </Link>
                <button
                  onClick={handleLogout}
                  className="px-3.5 py-1.5 border border-red-200 dark:border-red-900/60 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 rounded-lg text-xs font-semibold transition flex items-center gap-1.5"
                  title="Hesaptan Çıkış Yap"
                >
                  <LogOut size={14} />
                  <span>Çıkış Yap</span>
                </button>
              </div>
            ) : (
              <div className="flex items-center gap-2 flex-wrap">
                {profile.is_blocked_by_other ? (
                  <div className="flex items-center gap-1.5 px-3.5 py-1.5 bg-red-50 dark:bg-red-950/40 text-red-600 dark:text-red-400 text-xs font-semibold rounded-lg border border-red-200 dark:border-red-900">
                    <ShieldAlert size={14} />
                    <span>Bu kullanıcı sizi engelledi</span>
                  </div>
                ) : profile.is_blocked_by_me ? (
                  <button
                    onClick={() => unblockMutation.mutate()}
                    disabled={unblockMutation.isPending}
                    className="px-4 py-1.5 bg-red-600 hover:bg-red-700 text-white rounded-lg text-sm font-semibold transition flex items-center gap-1.5 shadow-sm"
                  >
                    <Unlock size={14} />
                    <span>Engeli Kaldır</span>
                  </button>
                ) : (
                  <>
                    <button
                      onClick={() => followMutation.mutate()}
                      disabled={followMutation.isPending}
                      className={`px-5 py-1.5 rounded-lg text-sm font-semibold transition ${
                        profile.is_following
                          ? "bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-300 hover:bg-red-50 hover:text-red-500"
                          : "bg-blue-500 text-white hover:bg-blue-600"
                      }`}
                    >
                      {profile.is_following ? "Takip Ediliyor" : profile.is_followed_by ? "Geri Takip Et" : "Takip Et"}
                    </button>

                    <Link
                      href={`/direct?userId=${profile.id}`}
                      className="px-4 py-1.5 bg-gray-100 dark:bg-gray-800 hover:bg-gray-200 dark:hover:bg-gray-700 text-gray-800 dark:text-gray-200 text-sm font-semibold rounded-lg transition flex items-center gap-1.5"
                    >
                      <Send size={14} />
                      <span>Mesaj</span>
                    </Link>

                    <button
                      onClick={() => {
                        if (confirm(`${profile.username} adlı kullanıcıyı engellemek istediğinize emin misiniz?`)) {
                          blockMutation.mutate();
                        }
                      }}
                      disabled={blockMutation.isPending}
                      className="p-1.5 text-gray-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 rounded-lg transition"
                      title="Kullanıcıyı Engelle"
                    >
                      <Ban size={16} />
                    </button>
                  </>
                )}
              </div>
            )}
            {profile.is_mutual && (
              <span className="text-xs bg-purple-50 dark:bg-purple-950/40 text-purple-600 dark:text-purple-300 px-2 py-0.5 rounded-full font-medium">
                Arkadaşlar ✓
              </span>
            )}
          </div>

          {/* Stats */}
          <div className="flex gap-6 mb-3">
            <button onClick={() => setActiveTab("posts")} className="text-left">
              <span className="font-bold dark:text-white">{profile.post_count.toLocaleString()}</span>
              <span className="text-gray-500 text-sm ml-1">gönderi</span>
            </button>
            <button onClick={() => setActiveTab("followers")} className="text-left hover:underline">
              <span className="font-bold dark:text-white">{profile.follower_count.toLocaleString()}</span>
              <span className="text-gray-500 text-sm ml-1">takipçi</span>
            </button>
            <button onClick={() => setActiveTab("following")} className="text-left hover:underline">
              <span className="font-bold dark:text-white">{profile.following_count.toLocaleString()}</span>
              <span className="text-gray-500 text-sm ml-1">takip</span>
            </button>
          </div>

          {/* Bio */}
          {profile.full_name && (
            <p className="font-semibold text-sm dark:text-white">{profile.full_name}</p>
          )}
          {profile.bio && (
            <p className="text-sm text-gray-700 dark:text-gray-300 mt-1 whitespace-pre-wrap">{profile.bio}</p>
          )}
        </div>
      </div>

      {/* Tabs Menu */}
      <div className="flex border-t border-b border-gray-200 dark:border-gray-800 justify-start sm:justify-center gap-4 md:gap-8 mb-4 overflow-x-auto no-scrollbar px-1">
        {[
          { key: "posts", label: "Gönderiler", icon: Grid },
          { key: "friends", label: "Arkadaşlar", icon: UserCheck },
          { key: "followers", label: "Takipçiler", icon: Users },
          { key: "following", label: "Takip Edilenler", icon: UserPlus },
          ...(isOwn ? [{ key: "saved", label: "Kaydedilenler", icon: Bookmark }] : []),
        ].map(({ key, label, icon: Icon }) => (
          <button
            key={key}
            onClick={() => setActiveTab(key as ProfileTab)}
            className={`flex items-center gap-2 py-3 text-xs md:text-sm font-semibold tracking-wider transition-colors border-t-2 -mt-[1px] whitespace-nowrap flex-shrink-0 ${
              activeTab === key
                ? "border-black dark:border-white text-black dark:text-white"
                : "border-transparent text-gray-400 hover:text-gray-600 dark:hover:text-gray-300"
            }`}
          >
            <Icon size={16} />
            {label}
          </button>
        ))}
      </div>

      {/* Tab 1: Posts Grid */}
      {activeTab === "posts" && (
        <>
          {allPosts.length === 0 ? (
            <div className="py-16 text-center">
              <div className="w-16 h-16 border-2 border-dashed border-gray-300 dark:border-gray-700 rounded-full flex items-center justify-center mx-auto mb-4 text-gray-400">
                <Grid size={24} />
              </div>
              <h3 className="font-bold text-lg dark:text-white mb-1">Henüz Paylaşım Yok</h3>
              <p className="text-sm text-gray-500 dark:text-gray-400 mb-6 max-w-sm mx-auto">
                {isOwn
                  ? "İlk fotoğrafını veya videonu paylaşarak profilini hareketlendir!"
                  : "Bu kullanıcı henüz hiçbir fotoğraf veya video paylaşmadı."}
              </p>
              {isOwn && (
                <button
                  onClick={() => setShowCreate(true)}
                  className="px-5 py-2.5 bg-blue-500 hover:bg-blue-600 text-white font-medium text-sm rounded-xl transition shadow-sm"
                >
                  İlk Gönderini Paylaş
                </button>
              )}
            </div>
          ) : (
          <div className="grid grid-cols-3 gap-1 md:gap-2">
              {allPosts.map((post: { id: number; post_type: string; thumbnail_url?: string | null; status?: string }) => (
                <Link
                  key={post.id}
                  href={`/p/${post.id}`}
                  className="relative aspect-square group cursor-pointer overflow-hidden bg-gray-100 dark:bg-gray-800 rounded-sm"
                >
                  {post.thumbnail_url ? (
                    <Image
                      src={resolveMediaUrl(post.thumbnail_url) || ""}
                      alt="Post thumbnail"
                      fill
                      className="object-cover group-hover:scale-105 transition duration-300"
                      sizes="(max-width: 768px) 33vw, 300px"
                    />
                  ) : (
                    <div className="w-full h-full bg-gray-200 dark:bg-gray-700 flex items-center justify-center group-hover:opacity-80 transition">
                      {post.post_type === "video" ? (
                        <Film className="text-gray-400" size={28} />
                      ) : (
                        <Grid className="text-gray-400" size={20} />
                      )}
                    </div>
                  )}

                  {/* Processing overlay — spinner */}
                  {post.status === "processing" && (
                    <div className="absolute inset-0 bg-black/50 flex flex-col items-center justify-center gap-1">
                      <div className="w-6 h-6 border-2 border-white border-t-transparent rounded-full animate-spin" />
                      <span className="text-white text-[10px] font-medium">İşleniyor</span>
                    </div>
                  )}

                  {/* Failed overlay — red error icon */}
                  {post.status === "failed" && (
                    <div className="absolute inset-0 bg-red-900/60 flex flex-col items-center justify-center gap-1">
                      <svg className="w-6 h-6 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                        <circle cx="12" cy="12" r="10" />
                        <line x1="12" y1="8" x2="12" y2="12" />
                        <line x1="12" y1="16" x2="12.01" y2="16" />
                      </svg>
                      <span className="text-white text-[10px] font-medium">Başarısız</span>
                    </div>
                  )}

                  {post.post_type === "video" && post.status === "ready" && (
                    <div className="absolute top-2 right-2 text-white drop-shadow-md">
                      <Film size={18} />
                    </div>
                  )}
                  {post.post_type === "video" && !post.status && (
                    <div className="absolute top-2 right-2 text-white drop-shadow-md">
                      <Film size={18} />
                    </div>
                  )}
                </Link>
              ))}
            </div>
          )}

          {hasNextPage && (
            <div className="text-center mt-6">
              <button
                onClick={() => fetchNextPage()}
                disabled={isFetchingNextPage}
                className="text-sm text-blue-500 hover:underline disabled:text-gray-400"
              >
                {isFetchingNextPage ? "Yükleniyor..." : "Daha fazla yükle"}
              </button>
            </div>
          )}
        </>
      )}

      {/* Tab 2, 3, 4: Users List (Friends, Followers, Following) */}
      {activeTab !== "posts" && activeTab !== "saved" && (
        <div>
          {(() => {
            const list =
              activeTab === "friends"
                ? friendsData || []
                : activeTab === "followers"
                ? followersData || []
                : followingData || [];

            const isTabLoading =
              (activeTab === "friends" && loadingFriends) ||
              (activeTab === "followers" && loadingFollowers) ||
              (activeTab === "following" && loadingFollowing);

            if (isTabLoading) {
              return (
                <div className="space-y-3">
                  {[...Array(4)].map((_, i) => (
                    <div key={i} className="flex items-center justify-between p-3 bg-gray-50 dark:bg-gray-800/40 rounded-xl animate-pulse">
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-full bg-gray-200 dark:bg-gray-700" />
                        <div className="space-y-1.5">
                          <div className="w-24 h-3.5 bg-gray-200 dark:bg-gray-700 rounded" />
                          <div className="w-16 h-3 bg-gray-200 dark:bg-gray-700 rounded" />
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              );
            }

            if (list.length === 0) {
              return (
                <div className="text-center py-12 text-gray-400">
                  <Users className="mx-auto mb-2 opacity-50" size={32} />
                  <p className="text-sm">
                    {activeTab === "friends"
                      ? "Henüz karşılıklı takipleştiğiniz arkadaşınız bulunmuyor."
                      : activeTab === "followers"
                      ? "Henüz takipçi yok."
                      : "Henüz kimse takip edilmiyor."}
                  </p>
                </div>
              );
            }

            return (
              <div className="bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-xl divide-y divide-gray-100 dark:divide-gray-800 overflow-hidden">
                {list.map((u) => (
                  <div key={u.id} className="flex items-center justify-between p-3.5 hover:bg-gray-50 dark:hover:bg-gray-800/30 transition">
                    <Link href={`/profile/${u.username}`} className="flex items-center gap-3 flex-1 min-w-0">
                      <div className="w-10 h-10 rounded-full overflow-hidden bg-gradient-to-br from-purple-500 to-pink-500 flex-shrink-0">
                        {u.avatar_url ? (
                          <Image src={resolveMediaUrl(u.avatar_url) || ""} alt={u.username} width={40} height={40} className="w-full h-full object-cover" />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center text-white font-bold text-sm">
                            {u.username[0]?.toUpperCase()}
                          </div>
                        )}
                      </div>
                      <div className="min-w-0">
                        <p className="font-semibold text-sm dark:text-white truncate hover:underline inline-flex items-center gap-1">
                          <span>{u.username}</span>
                          <PremiumBadge isPremium={u.is_premium} size="xs" />
                        </p>
                        {u.full_name && <p className="text-xs text-gray-500 truncate">{u.full_name}</p>}
                      </div>
                    </Link>
                    <Link
                      href={`/profile/${u.username}`}
                      className="text-xs font-semibold px-3 py-1.5 bg-gray-100 dark:bg-gray-800 hover:bg-gray-200 dark:hover:bg-gray-700 text-gray-700 dark:text-gray-300 rounded-lg transition"
                    >
                      Profili Gör
                    </Link>
                  </div>
                ))}
              </div>
            );
          })()}
        </div>
      )}

      {/* Tab 5: Saved Posts */}
      {activeTab === "saved" && isOwn && (
        <div>
          {loadingSaved ? (
            <div className="grid grid-cols-3 gap-1 md:gap-2">
              {[...Array(6)].map((_, i) => (
                <div key={i} className="aspect-square bg-gray-200 dark:bg-gray-800 animate-pulse rounded-sm" />
              ))}
            </div>
          ) : !savedPostsData || savedPostsData.length === 0 ? (
            <div className="py-16 text-center text-gray-400">
              <Bookmark className="mx-auto mb-2 opacity-40" size={32} />
              <h3 className="font-bold text-base dark:text-white mb-1">Henüz Kaydedilen Yok</h3>
              <p className="text-xs text-gray-500 max-w-xs mx-auto">
                Beğendiğiniz fotoğraf ve videoları daha sonra tekrar görmek için kaydedebilirsiniz.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-3 gap-1 md:gap-2">
              {savedPostsData.map((post: any) => {
                const thumb =
                  post.media?.[0]?.thumbnail_path ||
                  post.media?.[0]?.small_path ||
                  post.media?.[0]?.medium_path ||
                  post.media?.[0]?.original_path;
                return (
                  <Link
                    key={post.id}
                    href={`/p/${post.id}`}
                    className="relative aspect-square group cursor-pointer overflow-hidden bg-gray-100 dark:bg-gray-800 rounded-sm"
                  >
                    {thumb ? (
                      <Image
                        src={resolveMediaUrl(thumb) || ""}
                        alt="Saved thumbnail"
                        fill
                        className="object-cover group-hover:scale-105 transition duration-300"
                        sizes="(max-width: 768px) 33vw, 300px"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center bg-gray-200 dark:bg-gray-700">
                        {post.post_type === "video" ? <Film size={24} className="text-gray-400" /> : <Grid size={24} className="text-gray-400" />}
                      </div>
                    )}
                    {post.post_type === "video" && (
                      <div className="absolute top-2 right-2 text-white drop-shadow-md">
                        <Film size={16} />
                      </div>
                    )}
                  </Link>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Modals */}
      {showCreate && <CreatePostModal onClose={() => setShowCreate(false)} />}
      {showEdit && profile && <EditProfileModal profile={profile} onClose={() => setShowEdit(false)} />}
    </div>
  );
}
