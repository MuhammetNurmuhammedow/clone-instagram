"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import Image from "next/image";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Shield,
  Users,
  Image as ImageIcon,
  MessageSquare,
  Crown,
  Ban,
  CheckCircle2,
  Trash2,
  Search,
  RefreshCw,
  ExternalLink,
  ShieldAlert,
  Film,
  Send,
  Heart,
  XCircle,
  Clock,
} from "lucide-react";
import api, { resolveMediaUrl } from "@/lib/api";
import { useAuthStore } from "@/store/authStore";
import PremiumBadge from "@/components/ui/PremiumBadge";
import type {
  AdminCommentsResponse,
  AdminPostsResponse,
  AdminPremiumRequestsResponse,
  AdminStats,
  AdminUsersResponse,
} from "@/types";

type AdminTab = "overview" | "requests" | "users" | "posts" | "comments";
type UserFilter = "all" | "premium" | "banned" | "admin";
type PostStatusFilter = "all" | "ready" | "processing" | "failed";
type RequestStatusFilter = "pending" | "all" | "approved" | "rejected";

export default function AdminPage() {
  const queryClient = useQueryClient();
  const { user: currentUser, isAuthenticated } = useAuthStore();

  const [tab, setTab] = useState<AdminTab>("overview");
  const [userSearch, setUserSearch] = useState("");
  const [debouncedUserSearch, setDebouncedUserSearch] = useState("");
  const [userFilter, setUserFilter] = useState<UserFilter>("all");
  const [userPage, setUserPage] = useState(1);

  const [postSearch, setPostSearch] = useState("");
  const [debouncedPostSearch, setDebouncedPostSearch] = useState("");
  const [postStatus, setPostStatus] = useState<PostStatusFilter>("all");
  const [postPage, setPostPage] = useState(1);

  const [commentSearch, setCommentSearch] = useState("");
  const [debouncedCommentSearch, setDebouncedCommentSearch] = useState("");
  const [commentPage, setCommentPage] = useState(1);

  const [reqFilter, setReqFilter] = useState<RequestStatusFilter>("pending");
  const [reqPage, setReqPage] = useState(1);
  const [adminNotes, setAdminNotes] = useState<Record<number, string>>({});

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedUserSearch(userSearch.trim());
      setUserPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [userSearch]);

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedPostSearch(postSearch.trim());
      setPostPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [postSearch]);

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedCommentSearch(commentSearch.trim());
      setCommentPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [commentSearch]);

  const isAdmin = isAuthenticated && !!currentUser?.is_admin;

  const { data: stats, isLoading: loadingStats, refetch: refetchStats } = useQuery<AdminStats>({
    queryKey: ["admin-stats"],
    queryFn: async () => {
      const { data } = await api.get("/admin/stats");
      return data;
    },
    enabled: isAdmin,
  });

  const { data: usersData, isLoading: loadingUsers } = useQuery<AdminUsersResponse>({
    queryKey: ["admin-users", debouncedUserSearch, userFilter, userPage],
    queryFn: async () => {
      const params = new URLSearchParams({
        filter: userFilter,
        page: String(userPage),
        limit: "20",
      });
      if (debouncedUserSearch) params.set("q", debouncedUserSearch);
      const { data } = await api.get(`/admin/users?${params.toString()}`);
      return data;
    },
    enabled: isAdmin && tab === "users",
  });

  const { data: postsData, isLoading: loadingPosts } = useQuery<AdminPostsResponse>({
    queryKey: ["admin-posts", debouncedPostSearch, postStatus, postPage],
    queryFn: async () => {
      const params = new URLSearchParams({
        status: postStatus,
        page: String(postPage),
        limit: "20",
      });
      if (debouncedPostSearch) params.set("q", debouncedPostSearch);
      const { data } = await api.get(`/admin/posts?${params.toString()}`);
      return data;
    },
    enabled: isAdmin && tab === "posts",
  });

  const { data: commentsData, isLoading: loadingComments } = useQuery<AdminCommentsResponse>({
    queryKey: ["admin-comments", debouncedCommentSearch, commentPage],
    queryFn: async () => {
      const params = new URLSearchParams({
        page: String(commentPage),
        limit: "20",
      });
      if (debouncedCommentSearch) params.set("q", debouncedCommentSearch);
      const { data } = await api.get(`/admin/comments?${params.toString()}`);
      return data;
    },
    enabled: isAdmin && tab === "comments",
  });

  const { data: requestsData, isLoading: loadingRequests } = useQuery<AdminPremiumRequestsResponse>({
    queryKey: ["admin-premium-requests", reqFilter, reqPage],
    queryFn: async () => {
      const params = new URLSearchParams({
        status: reqFilter,
        page: String(reqPage),
        limit: "20",
      });
      const { data } = await api.get(`/admin/premium-requests?${params.toString()}`);
      return data;
    },
    enabled: isAdmin && tab === "requests",
  });

  const approveRequestMutation = useMutation({
    mutationFn: ({ requestId, adminNote }: { requestId: number; adminNote?: string }) =>
      api.post(`/admin/premium-requests/${requestId}/approve`, { admin_note: adminNote || null }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-premium-requests"] });
      queryClient.invalidateQueries({ queryKey: ["admin-stats"] });
      queryClient.invalidateQueries({ queryKey: ["admin-users"] });
    },
  });

  const rejectRequestMutation = useMutation({
    mutationFn: ({ requestId, adminNote }: { requestId: number; adminNote?: string }) =>
      api.post(`/admin/premium-requests/${requestId}/reject`, { admin_note: adminNote || null }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-premium-requests"] });
      queryClient.invalidateQueries({ queryKey: ["admin-stats"] });
    },
  });

  const updateUserMutation = useMutation({
    mutationFn: ({
      userId,
      body,
    }: {
      userId: number;
      body: { is_active?: boolean; is_premium?: boolean; is_admin?: boolean };
    }) => api.patch(`/admin/users/${userId}`, body),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-users"] });
      queryClient.invalidateQueries({ queryKey: ["admin-stats"] });
    },
  });

  const deleteUserMutation = useMutation({
    mutationFn: (userId: number) => api.delete(`/admin/users/${userId}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-users"] });
      queryClient.invalidateQueries({ queryKey: ["admin-stats"] });
    },
  });

  const deletePostMutation = useMutation({
    mutationFn: (postId: number) => api.delete(`/admin/posts/${postId}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-posts"] });
      queryClient.invalidateQueries({ queryKey: ["admin-stats"] });
      queryClient.invalidateQueries({ queryKey: ["feed"] });
    },
  });

  const deleteCommentMutation = useMutation({
    mutationFn: (commentId: number) => api.delete(`/admin/comments/${commentId}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-comments"] });
      queryClient.invalidateQueries({ queryKey: ["admin-stats"] });
    },
  });

  if (!isAuthenticated || !currentUser?.is_admin) {
    return (
      <div className="max-w-md mx-auto py-24 px-4 text-center">
        <div className="w-16 h-16 rounded-2xl bg-red-50 dark:bg-red-950/40 text-red-500 flex items-center justify-center mx-auto mb-4">
          <ShieldAlert size={30} />
        </div>
        <h1 className="text-xl font-bold dark:text-white mb-2">Yetkisiz Erişim</h1>
        <p className="text-sm text-gray-500 dark:text-gray-400 mb-6">
          Bu sayfayı görüntülemek için yönetici (admin) yetkisine sahip olmanız gerekir.
        </p>
        <Link
          href="/"
          className="inline-block px-5 py-2.5 bg-blue-500 hover:bg-blue-600 text-white font-semibold rounded-xl text-sm transition"
        >
          Ana Sayfaya Dön
        </Link>
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto px-4 py-8 space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold dark:text-white flex items-center gap-2.5">
            <Shield className="text-blue-500" size={26} />
            <span>Admin Kontrol Paneli</span>
          </h1>
          <p className="text-xs text-gray-400 mt-1">
            Platform istatistikleri, kullanıcı yönetimi, Premium kontrolü ve içerik moderasyonu
          </p>
        </div>

        <button
          onClick={() => {
            refetchStats();
            queryClient.invalidateQueries({ queryKey: ["admin-premium-requests"] });
            queryClient.invalidateQueries({ queryKey: ["admin-users"] });
            queryClient.invalidateQueries({ queryKey: ["admin-posts"] });
            queryClient.invalidateQueries({ queryKey: ["admin-comments"] });
          }}
          className="self-start sm:self-auto px-3.5 py-2 border border-gray-200 dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-800 rounded-xl text-xs font-semibold dark:text-white flex items-center gap-1.5 transition"
        >
          <RefreshCw size={14} />
          <span>Yenile</span>
        </button>
      </div>

      {/* Tabs */}
      <div className="flex gap-2 border-b border-gray-200 dark:border-gray-800 pb-2 overflow-x-auto">
        {[
          { key: "overview", label: "Genel Bakış", icon: Shield, badge: 0 },
          {
            key: "requests",
            label: "Premium Talepleri",
            icon: Crown,
            badge: stats?.pending_premium_requests || 0,
          },
          { key: "users", label: "Kullanıcılar", icon: Users, badge: 0 },
          { key: "posts", label: "Gönderiler", icon: ImageIcon, badge: 0 },
          { key: "comments", label: "Yorumlar", icon: MessageSquare, badge: 0 },
        ].map(({ key, label, icon: Icon, badge }) => (
          <button
            key={key}
            onClick={() => setTab(key as AdminTab)}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold transition whitespace-nowrap ${
              tab === key
                ? "bg-blue-500 text-white shadow-sm"
                : "text-gray-600 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800"
            }`}
          >
            <Icon size={16} />
            <span>{label}</span>
            {badge > 0 && (
              <span
                className={`px-1.5 py-0.5 text-[10px] font-bold rounded-full ${
                  tab === key ? "bg-white text-blue-600" : "bg-amber-500 text-white"
                }`}
              >
                {badge}
              </span>
            )}
          </button>
        ))}
      </div>

      {/* TAB 1: OVERVIEW */}
      {tab === "overview" && (
        <div className="space-y-6">
          {loadingStats || !stats ? (
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4 animate-pulse">
              {[...Array(8)].map((_, i) => (
                <div key={i} className="h-24 bg-gray-200 dark:bg-gray-800 rounded-2xl" />
              ))}
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
              {[
                { label: "Toplam Kullanıcı", value: stats.total_users, sub: `+${stats.new_users_24h} son 24s`, icon: Users, color: "text-blue-500" },
                {
                  label: "Premium Üyeler",
                  value: stats.premium_users,
                  sub: `${stats.admin_users} admin • ${stats.pending_premium_requests} bekleyen talep`,
                  icon: Crown,
                  color: "text-amber-500",
                },
                { label: "Aktif / Banlı", value: stats.active_users, sub: `${stats.banned_users} askıya alındı`, icon: CheckCircle2, color: "text-green-500" },
                { label: "Toplam Gönderi", value: stats.total_posts, sub: `+${stats.new_posts_24h} son 24s`, icon: ImageIcon, color: "text-purple-500" },
                { label: "Hazır / İşleniyor", value: stats.ready_posts, sub: `${stats.processing_posts} işleniyor • ${stats.failed_posts} hatalı`, icon: Film, color: "text-indigo-500" },
                { label: "Toplam Yorum", value: stats.total_comments, sub: "Yanıtlar dahil", icon: MessageSquare, color: "text-sky-500" },
                { label: "Toplam Beğeni", value: stats.total_likes, sub: "Gönderi beğenileri", icon: Heart, color: "text-rose-500" },
                { label: "Hikaye & Mesaj", value: stats.total_messages, sub: `${stats.total_stories} hikaye`, icon: Send, color: "text-teal-500" },
              ].map(({ label, value, sub, icon: Icon, color }) => (
                <div
                  key={label}
                  className="bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-2xl p-5 shadow-sm"
                >
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-medium text-gray-500 dark:text-gray-400">{label}</span>
                    <Icon size={18} className={color} />
                  </div>
                  <p className="text-2xl font-extrabold dark:text-white">{value.toLocaleString()}</p>
                  <p className="text-[11px] text-gray-400 mt-1">{sub}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 1.5: PREMIUM REQUESTS */}
      {tab === "requests" && (
        <div className="space-y-4">
          <div className="flex items-center justify-between flex-wrap gap-3">
            <div className="flex gap-1.5 flex-wrap">
              {(
                [
                  { k: "pending", label: "Bekleyenler" },
                  { k: "all", label: "Tümü" },
                  { k: "approved", label: "Onaylananlar" },
                  { k: "rejected", label: "Reddedilenler" },
                ] as { k: RequestStatusFilter; label: string }[]
              ).map((f) => (
                <button
                  key={f.k}
                  onClick={() => {
                    setReqFilter(f.k);
                    setReqPage(1);
                  }}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition ${
                    reqFilter === f.k
                      ? "bg-gray-900 text-white dark:bg-white dark:text-gray-900"
                      : "bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-300"
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
            {requestsData && (
              <span className="text-xs text-gray-500">
                Bekleyen: <strong className="text-amber-600 dark:text-amber-400">{requestsData.pending_count}</strong>
              </span>
            )}
          </div>

          <div className="bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-2xl overflow-hidden shadow-sm">
            {loadingRequests ? (
              <div className="p-8 text-center text-sm text-gray-400">Premium talepleri yükleniyor...</div>
            ) : !requestsData || requestsData.requests.length === 0 ? (
              <div className="p-8 text-center text-sm text-gray-400">Bu filtrede Premium talebi bulunmuyor.</div>
            ) : (
              <div className="divide-y divide-gray-100 dark:divide-gray-800">
                {requestsData.requests.map((r) => (
                  <div
                    key={r.id}
                    className="p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:bg-gray-50 dark:hover:bg-gray-800/30 transition"
                  >
                    <div className="flex items-start gap-3 min-w-0">
                      <div className="w-10 h-10 rounded-full overflow-hidden bg-gradient-to-br from-amber-500 to-orange-500 flex-shrink-0">
                        {r.avatar_url ? (
                          <Image
                            src={resolveMediaUrl(r.avatar_url)}
                            alt={r.username}
                            width={40}
                            height={40}
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center text-white font-bold text-sm">
                            {r.username[0]?.toUpperCase()}
                          </div>
                        )}
                      </div>
                      <div className="min-w-0 space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <Link
                            href={`/profile/${r.username}`}
                            className="font-bold text-sm dark:text-white hover:underline"
                          >
                            {r.username}
                          </Link>
                          <PremiumBadge isPremium={r.is_premium} size="xs" showLabel />
                          <span className="px-2 py-0.5 text-[10px] font-bold rounded-full bg-amber-100 dark:bg-amber-900/40 text-amber-700 dark:text-amber-300">
                            {r.plan === "yearly" ? "Yıllık • $39.99 USD" : "Aylık • $4.99 USD"}
                          </span>
                          <span
                            className={`px-2 py-0.5 text-[10px] font-bold rounded-full ${
                              r.status === "approved"
                                ? "bg-green-100 text-green-700 dark:bg-green-900/40 dark:text-green-300"
                                : r.status === "rejected"
                                ? "bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300"
                                : r.status === "canceled"
                                ? "bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-400"
                                : "bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300"
                            }`}
                          >
                            {r.status === "pending"
                              ? "Beklemede"
                              : r.status === "approved"
                              ? "Onaylandı"
                              : r.status === "rejected"
                              ? "Reddedildi"
                              : "İptal"}
                          </span>
                        </div>
                        <p className="text-xs text-gray-500">
                          {r.email} • Yöntem: {r.payment_method} •{" "}
                          {new Date(r.created_at).toLocaleString("tr-TR")}
                        </p>
                        {r.note && (
                          <p className="text-xs text-gray-700 dark:text-gray-300 bg-gray-100 dark:bg-gray-800 px-2.5 py-1.5 rounded-lg">
                            Kullanıcı Notu: {r.note}
                          </p>
                        )}
                        {r.admin_note && (
                          <p className="text-xs text-gray-500">Yönetici Notu: {r.admin_note}</p>
                        )}
                      </div>
                    </div>

                    {r.status === "pending" && (
                      <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 flex-shrink-0">
                        <input
                          type="text"
                          value={adminNotes[r.id] || ""}
                          onChange={(e) => setAdminNotes((prev) => ({ ...prev, [r.id]: e.target.value }))}
                          placeholder="Not (opsiyonel)..."
                          className="px-3 py-1.5 bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg text-xs outline-none focus:ring-2 focus:ring-blue-500 dark:text-white"
                        />
                        <button
                          onClick={() =>
                            approveRequestMutation.mutate({
                              requestId: r.id,
                              adminNote: adminNotes[r.id],
                            })
                          }
                          disabled={approveRequestMutation.isPending || rejectRequestMutation.isPending}
                          className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-green-600 hover:bg-green-700 text-white disabled:opacity-50 transition flex items-center justify-center gap-1"
                        >
                          <CheckCircle2 size={13} />
                          <span>Onayla</span>
                        </button>
                        <button
                          onClick={() =>
                            rejectRequestMutation.mutate({
                              requestId: r.id,
                              adminNote: adminNotes[r.id],
                            })
                          }
                          disabled={approveRequestMutation.isPending || rejectRequestMutation.isPending}
                          className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-red-50 dark:bg-red-950/40 text-red-600 dark:text-red-400 hover:bg-red-100 disabled:opacity-50 transition flex items-center justify-center gap-1"
                        >
                          <XCircle size={13} />
                          <span>Reddet</span>
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: USERS */}
      {tab === "users" && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row gap-3 justify-between">
            <div className="relative flex-1 max-w-md">
              <Search size={16} className="absolute left-3.5 top-3 text-gray-400" />
              <input
                type="text"
                value={userSearch}
                onChange={(e) => setUserSearch(e.target.value)}
                placeholder="Kullanıcı adı, e-posta veya isim ara..."
                className="w-full pl-9 pr-4 py-2 bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-xl text-sm outline-none focus:ring-2 focus:ring-blue-500 dark:text-white"
              />
            </div>

            <div className="flex gap-1.5 flex-wrap">
              {(
                [
                  { k: "all", label: "Tümü" },
                  { k: "premium", label: "Premium" },
                  { k: "banned", label: "Banlı" },
                  { k: "admin", label: "Admin" },
                ] as { k: UserFilter; label: string }[]
              ).map((f) => (
                <button
                  key={f.k}
                  onClick={() => {
                    setUserFilter(f.k);
                    setUserPage(1);
                  }}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition ${
                    userFilter === f.k
                      ? "bg-gray-900 text-white dark:bg-white dark:text-gray-900"
                      : "bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-300"
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          <div className="bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-2xl overflow-hidden shadow-sm">
            {loadingUsers ? (
              <div className="p-8 text-center text-sm text-gray-400">Kullanıcılar yükleniyor...</div>
            ) : !usersData || usersData.users.length === 0 ? (
              <div className="p-8 text-center text-sm text-gray-400">Kullanıcı bulunamadı.</div>
            ) : (
              <div className="divide-y divide-gray-100 dark:divide-gray-800">
                {usersData.users.map((u) => {
                  const isSelf = u.id === currentUser.id;
                  return (
                    <div
                      key={u.id}
                      className="flex flex-col md:flex-row md:items-center justify-between gap-3 p-4 hover:bg-gray-50 dark:hover:bg-gray-800/30 transition"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-10 h-10 rounded-full overflow-hidden bg-gradient-to-br from-purple-500 to-pink-500 flex-shrink-0">
                          {u.avatar_url ? (
                            <Image
                              src={resolveMediaUrl(u.avatar_url)}
                              alt={u.username}
                              width={40}
                              height={40}
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center text-white font-bold text-sm">
                              {u.username[0]?.toUpperCase()}
                            </div>
                          )}
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <Link
                              href={`/profile/${u.username}`}
                              className="font-bold text-sm dark:text-white hover:underline"
                            >
                              {u.username}
                            </Link>
                            <PremiumBadge isPremium={u.is_premium} size="xs" showLabel />
                            {u.is_admin && (
                              <span className="px-1.5 py-0.5 text-[10px] font-bold bg-blue-100 dark:bg-blue-900/50 text-blue-700 dark:text-blue-300 rounded-full">
                                ADMIN
                              </span>
                            )}
                            {!u.is_active && (
                              <span className="px-1.5 py-0.5 text-[10px] font-bold bg-red-100 dark:bg-red-900/50 text-red-700 dark:text-red-300 rounded-full">
                                BANLI
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-gray-500 truncate">
                            {u.email} • {u.post_count} gönderi • {u.follower_count} takipçi
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 flex-wrap">
                        <button
                          onClick={() =>
                            updateUserMutation.mutate({
                              userId: u.id,
                              body: { is_premium: !u.is_premium },
                            })
                          }
                          disabled={updateUserMutation.isPending}
                          className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold transition flex items-center gap-1 ${
                            u.is_premium
                              ? "bg-amber-100 dark:bg-amber-900/40 text-amber-700 dark:text-amber-300"
                              : "bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-300 hover:bg-amber-50"
                          }`}
                        >
                          <Crown size={13} />
                          <span>{u.is_premium ? "Premium Al" : "Premium Ver"}</span>
                        </button>

                        <button
                          onClick={() =>
                            updateUserMutation.mutate({
                              userId: u.id,
                              body: { is_admin: !u.is_admin },
                            })
                          }
                          disabled={isSelf || updateUserMutation.isPending}
                          className="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-gray-100 dark:bg-gray-800 hover:bg-blue-50 dark:hover:bg-blue-950/30 text-gray-700 dark:text-gray-300 disabled:opacity-40 transition flex items-center gap-1"
                        >
                          <Shield size={13} />
                          <span>{u.is_admin ? "Admin Al" : "Admin Yap"}</span>
                        </button>

                        <button
                          onClick={() =>
                            updateUserMutation.mutate({
                              userId: u.id,
                              body: { is_active: !u.is_active },
                            })
                          }
                          disabled={isSelf || updateUserMutation.isPending}
                          className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold disabled:opacity-40 transition flex items-center gap-1 ${
                            u.is_active
                              ? "bg-red-50 dark:bg-red-950/40 text-red-600 dark:text-red-400 hover:bg-red-100"
                              : "bg-green-50 dark:bg-green-950/40 text-green-600 dark:text-green-400 hover:bg-green-100"
                          }`}
                        >
                          {u.is_active ? <Ban size={13} /> : <CheckCircle2 size={13} />}
                          <span>{u.is_active ? "Banla" : "Aktifleştir"}</span>
                        </button>

                        <button
                          onClick={() => {
                            if (confirm(`${u.username} kullanıcısını kalıcı olarak silmek istiyor musunuz?`)) {
                              deleteUserMutation.mutate(u.id);
                            }
                          }}
                          disabled={isSelf || deleteUserMutation.isPending}
                          className="p-1.5 rounded-lg text-gray-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 disabled:opacity-30 transition"
                          title="Kullanıcıyı Sil"
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {usersData && usersData.pages > 1 && (
            <div className="flex items-center justify-center gap-3 text-xs">
              <button
                onClick={() => setUserPage((p) => Math.max(1, p - 1))}
                disabled={userPage <= 1}
                className="px-3 py-1.5 border rounded-lg disabled:opacity-40 dark:border-gray-700 dark:text-white"
              >
                Önceki
              </button>
              <span className="text-gray-500">
                Sayfa {usersData.page} / {usersData.pages}
              </span>
              <button
                onClick={() => setUserPage((p) => Math.min(usersData.pages, p + 1))}
                disabled={userPage >= usersData.pages}
                className="px-3 py-1.5 border rounded-lg disabled:opacity-40 dark:border-gray-700 dark:text-white"
              >
                Sonraki
              </button>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: POSTS */}
      {tab === "posts" && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row gap-3 justify-between">
            <div className="relative flex-1 max-w-md">
              <Search size={16} className="absolute left-3.5 top-3 text-gray-400" />
              <input
                type="text"
                value={postSearch}
                onChange={(e) => setPostSearch(e.target.value)}
                placeholder="Açıklama veya yazar kullanıcı adı ara..."
                className="w-full pl-9 pr-4 py-2 bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-xl text-sm outline-none focus:ring-2 focus:ring-blue-500 dark:text-white"
              />
            </div>

            <div className="flex gap-1.5 flex-wrap">
              {(
                [
                  { k: "all", label: "Tümü" },
                  { k: "ready", label: "Hazır" },
                  { k: "processing", label: "İşleniyor" },
                  { k: "failed", label: "Hatalı" },
                ] as { k: PostStatusFilter; label: string }[]
              ).map((s) => (
                <button
                  key={s.k}
                  onClick={() => {
                    setPostStatus(s.k);
                    setPostPage(1);
                  }}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition ${
                    postStatus === s.k
                      ? "bg-gray-900 text-white dark:bg-white dark:text-gray-900"
                      : "bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-300"
                  }`}
                >
                  {s.label}
                </button>
              ))}
            </div>
          </div>

          <div className="bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-2xl overflow-hidden shadow-sm">
            {loadingPosts ? (
              <div className="p-8 text-center text-sm text-gray-400">Gönderiler yükleniyor...</div>
            ) : !postsData || postsData.posts.length === 0 ? (
              <div className="p-8 text-center text-sm text-gray-400">Gönderi bulunamadı.</div>
            ) : (
              <div className="divide-y divide-gray-100 dark:divide-gray-800">
                {postsData.posts.map((p) => (
                  <div
                    key={p.id}
                    className="flex items-center justify-between gap-3 p-4 hover:bg-gray-50 dark:hover:bg-gray-800/30 transition"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-12 h-12 rounded-lg overflow-hidden bg-gray-100 dark:bg-gray-800 flex-shrink-0 relative flex items-center justify-center">
                        {p.thumbnail_url ? (
                          <Image src={resolveMediaUrl(p.thumbnail_url)} alt="" fill className="object-cover" />
                        ) : p.post_type === "video" ? (
                          <Film size={18} className="text-gray-400" />
                        ) : (
                          <ImageIcon size={18} className="text-gray-400" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-sm dark:text-white">@{p.author_username}</span>
                          <span
                            className={`px-1.5 py-0.5 text-[10px] font-bold rounded-full ${
                              p.status === "ready"
                                ? "bg-green-100 dark:bg-green-900/40 text-green-700 dark:text-green-300"
                                : p.status === "processing"
                                ? "bg-blue-100 dark:bg-blue-900/40 text-blue-700 dark:text-blue-300"
                                : "bg-red-100 dark:bg-red-900/40 text-red-700 dark:text-red-300"
                            }`}
                          >
                            {p.status}
                          </span>
                        </div>
                        <p className="text-xs text-gray-600 dark:text-gray-300 truncate max-w-md">
                          {p.caption || `Gönderi #${p.id}`}
                        </p>
                        <p className="text-[11px] text-gray-400 flex items-center gap-2 mt-0.5">
                          <span className="inline-flex items-center gap-1">
                            <Heart size={11} className="text-rose-500" />
                            {p.like_count}
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <MessageSquare size={11} className="text-blue-500" />
                            {p.comment_count}
                          </span>
                          <span>• {new Date(p.created_at).toLocaleDateString("tr-TR")}</span>
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 flex-shrink-0">
                      <Link
                        href={`/p/${p.id}`}
                        className="p-1.5 rounded-lg text-gray-400 hover:text-blue-500 hover:bg-blue-50 dark:hover:bg-blue-950/30 transition"
                        title="Gönderiye Git"
                      >
                        <ExternalLink size={16} />
                      </Link>
                      <button
                        onClick={() => {
                          if (confirm(`#${p.id} numaralı gönderiyi silmek istediğinize emin misiniz?`)) {
                            deletePostMutation.mutate(p.id);
                          }
                        }}
                        disabled={deletePostMutation.isPending}
                        className="p-1.5 rounded-lg text-gray-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 transition"
                        title="Gönderiyi Sil"
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {postsData && postsData.pages > 1 && (
            <div className="flex items-center justify-center gap-3 text-xs">
              <button
                onClick={() => setPostPage((p) => Math.max(1, p - 1))}
                disabled={postPage <= 1}
                className="px-3 py-1.5 border rounded-lg disabled:opacity-40 dark:border-gray-700 dark:text-white"
              >
                Önceki
              </button>
              <span className="text-gray-500">
                Sayfa {postsData.page} / {postsData.pages}
              </span>
              <button
                onClick={() => setPostPage((p) => Math.min(postsData.pages, p + 1))}
                disabled={postPage >= postsData.pages}
                className="px-3 py-1.5 border rounded-lg disabled:opacity-40 dark:border-gray-700 dark:text-white"
              >
                Sonraki
              </button>
            </div>
          )}
        </div>
      )}

      {/* TAB 4: COMMENTS */}
      {tab === "comments" && (
        <div className="space-y-4">
          <div className="relative max-w-md">
            <Search size={16} className="absolute left-3.5 top-3 text-gray-400" />
            <input
              type="text"
              value={commentSearch}
              onChange={(e) => setCommentSearch(e.target.value)}
              placeholder="Yorum metni veya yazar ara..."
              className="w-full pl-9 pr-4 py-2 bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-xl text-sm outline-none focus:ring-2 focus:ring-blue-500 dark:text-white"
            />
          </div>

          <div className="bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-2xl overflow-hidden shadow-sm">
            {loadingComments ? (
              <div className="p-8 text-center text-sm text-gray-400">Yorumlar yükleniyor...</div>
            ) : !commentsData || commentsData.comments.length === 0 ? (
              <div className="p-8 text-center text-sm text-gray-400">Yorum bulunamadı.</div>
            ) : (
              <div className="divide-y divide-gray-100 dark:divide-gray-800">
                {commentsData.comments.map((c) => (
                  <div
                    key={c.id}
                    className="flex items-center justify-between gap-3 p-4 hover:bg-gray-50 dark:hover:bg-gray-800/30 transition"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-xs">
                        <span className="font-bold dark:text-white">@{c.author_username}</span>
                        {c.parent_id && (
                          <span className="px-1.5 py-0.5 bg-gray-100 dark:bg-gray-800 text-gray-500 rounded text-[10px]">
                            Yanıt
                          </span>
                        )}
                        <span className="text-gray-400 inline-flex items-center gap-1.5">
                          <Heart size={11} className="text-rose-500" />
                          <span>{c.like_count}</span>
                          <span>• {new Date(c.created_at).toLocaleDateString("tr-TR")}</span>
                        </span>
                      </div>
                      <p className="text-sm text-gray-700 dark:text-gray-300 mt-1 break-words">{c.content}</p>
                    </div>

                    <div className="flex items-center gap-2 flex-shrink-0">
                      <Link
                        href={`/p/${c.post_id}`}
                        className="p-1.5 rounded-lg text-gray-400 hover:text-blue-500 hover:bg-blue-50 dark:hover:bg-blue-950/30 transition"
                        title="Gönderiye Git"
                      >
                        <ExternalLink size={16} />
                      </Link>
                      <button
                        onClick={() => deleteCommentMutation.mutate(c.id)}
                        disabled={deleteCommentMutation.isPending}
                        className="p-1.5 rounded-lg text-gray-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 transition"
                        title="Yorumu Sil"
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {commentsData && commentsData.pages > 1 && (
            <div className="flex items-center justify-center gap-3 text-xs">
              <button
                onClick={() => setCommentPage((p) => Math.max(1, p - 1))}
                disabled={commentPage <= 1}
                className="px-3 py-1.5 border rounded-lg disabled:opacity-40 dark:border-gray-700 dark:text-white"
              >
                Önceki
              </button>
              <span className="text-gray-500">
                Sayfa {commentsData.page} / {commentsData.pages}
              </span>
              <button
                onClick={() => setCommentPage((p) => Math.min(commentsData.pages, p + 1))}
                disabled={commentPage >= commentsData.pages}
                className="px-3 py-1.5 border rounded-lg disabled:opacity-40 dark:border-gray-700 dark:text-white"
              >
                Sonraki
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
