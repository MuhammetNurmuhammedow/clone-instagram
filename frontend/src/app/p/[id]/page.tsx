"use client";

import { use, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Image from "next/image";
import Link from "next/link";
import VideoPlayer from "@/components/video/VideoPlayer";
import {
  AlertCircle,
  ArrowLeft,
  Bookmark,
  ChevronLeft,
  ChevronRight,
  Edit2,
  Heart,
  Loader2,
  MessageCircle,
  MoreHorizontal,
  Trash2,
  X,
} from "lucide-react";
import api, { resolveMediaUrl } from "@/lib/api";
import { useClickOutside, useEscapeKey } from "@/lib/hooks";
import { useAuthStore } from "@/store/authStore";
import AuthPromptModal from "@/components/ui/AuthPromptModal";
import ModalBackdrop from "@/components/ui/ModalBackdrop";
import PremiumBadge from "@/components/ui/PremiumBadge";
import CommentSection from "@/components/post/CommentSection";
import type { Post } from "@/types";

interface PostDetailPageProps {
  params: Promise<{ id: string }>;
}

export default function PostDetailPage({ params }: PostDetailPageProps) {
  const { id } = use(params);
  const postId = Number(id);
  const router = useRouter();
  const queryClient = useQueryClient();
  const { user: currentUser, isAuthenticated } = useAuthStore();

  const [showAuthPrompt, setShowAuthPrompt] = useState(false);
  const [currentMediaIdx, setCurrentMediaIdx] = useState(0);

  // Menu, Edit & Delete state
  const [showMenu, setShowMenu] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [editCaption, setEditCaption] = useState("");
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const menuRef = useRef<HTMLDivElement>(null);
  const commentsContainerRef = useRef<HTMLDivElement>(null);

  useClickOutside(menuRef, () => setShowMenu(false), showMenu);
  useEscapeKey(() => setShowMenu(false), showMenu);

  // Post detail query with auto-polling if post is processing
  const { data: post, isLoading } = useQuery<Post>({
    queryKey: ["post", postId],
    queryFn: async () => {
      const { data } = await api.get(`/posts/${postId}`);
      return data;
    },
    refetchInterval: (query) => {
      const status = query.state.data?.status;
      return status === "processing" ? 2500 : false;
    },
  });

  // Keep editCaption in sync with loaded post
  useEffect(() => {
    if (post?.caption !== undefined) {
      setEditCaption(post.caption || "");
    }
  }, [post?.caption]);

  // Like mutation
  const likeMutation = useMutation({
    mutationFn: () => api.post(`/likes/${postId}`),
    onSuccess: (res) => {
      queryClient.setQueryData(["post", postId], (old: Post | undefined) => {
        if (!old) return old;
        return {
          ...old,
          is_liked: res.data.is_liked,
          like_count: res.data.like_count,
        };
      });
      queryClient.invalidateQueries({ queryKey: ["feed"] });
    },
  });

  // Save mutation
  const saveMutation = useMutation({
    mutationFn: () => api.post(`/posts/${postId}/save`),
    onSuccess: (res) => {
      queryClient.setQueryData(["post", postId], (old: Post | undefined) => {
        if (!old) return old;
        return {
          ...old,
          is_saved: res.data.is_saved,
        };
      });
      queryClient.invalidateQueries({ queryKey: ["saved-posts"] });
      queryClient.invalidateQueries({ queryKey: ["feed"] });
    },
  });

  // Edit Caption mutation
  const editMutation = useMutation({
    mutationFn: (newCaption: string) =>
      api.patch(`/posts/${postId}`, { caption: newCaption }),
    onSuccess: () => {
      setIsEditing(false);
      queryClient.invalidateQueries({ queryKey: ["post", postId] });
      queryClient.invalidateQueries({ queryKey: ["feed"] });
      queryClient.invalidateQueries({ queryKey: ["user-posts"] });
    },
  });

  // Delete Post mutation
  const deleteMutation = useMutation({
    mutationFn: () => api.delete(`/posts/${postId}`),
    onSuccess: () => {
      setIsDeleting(false);
      queryClient.invalidateQueries({ queryKey: ["feed"] });
      queryClient.invalidateQueries({ queryKey: ["user-posts"] });
      queryClient.invalidateQueries({ queryKey: ["profile"] });
      queryClient.removeQueries({ queryKey: ["post", postId] });
      if (currentUser?.username) {
        router.push(`/profile/${currentUser.username}`);
      } else {
        router.push("/");
      }
    },
    onError: (err: any) => {
      setDeleteError(
        err.response?.data?.detail || "Gönderi silinirken bir hata oluştu."
      );
    },
  });

  const handleFocusComment = () => {
    const input = commentsContainerRef.current?.querySelector<HTMLInputElement>(
      'input[type="text"]'
    );
    if (input) {
      input.scrollIntoView({ behavior: "smooth", block: "center" });
      input.focus();
    }
  };

  if (isLoading) {
    return (
      <div className="max-w-4xl mx-auto px-4 py-8 animate-pulse">
        <div className="aspect-video bg-gray-200 dark:bg-gray-800 rounded-2xl" />
      </div>
    );
  }

  if (!post) {
    return (
      <div className="max-w-md mx-auto py-20 text-center">
        <p className="text-gray-500">Gönderi bulunamadı veya silinmiş olabilir.</p>
        <Link href="/" className="text-blue-500 text-sm mt-2 inline-block">
          Ana Sayfaya Dön
        </Link>
      </div>
    );
  }

  const isOwner = currentUser?.id === post.user_id;
  const canDelete = isOwner || !!currentUser?.is_admin;
  const mediaList = post.media || [];
  const mediaItem = mediaList[currentMediaIdx] || mediaList[0];
  const hasMultipleMedia = mediaList.length > 1;
  const hasVideo = post.post_type === "video" && post.video_variants?.length > 0;
  const isVideoProcessing = post.post_type === "video" && post.status === "processing";
  const isVideoFailed = post.post_type === "video" && post.status === "failed";

  return (
    <div className="max-w-5xl mx-auto px-4 py-6">
      <div className="flex items-center justify-between mb-4">
        <button
          onClick={() => router.back()}
          className="inline-flex items-center gap-2 text-sm text-gray-500 hover:text-black dark:hover:text-white transition"
        >
          <ArrowLeft size={16} /> Geri
        </button>
      </div>

      <div className="bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-2xl overflow-hidden shadow-sm grid grid-cols-1 md:grid-cols-12 md:min-h-[540px] md:max-h-[680px]">
        {/* Media Side (Left) */}
        <div className="md:col-span-7 bg-black flex items-center justify-center min-h-[360px] w-full overflow-hidden">
          {hasVideo ? (
            <VideoPlayer
              variants={post.video_variants}
              thumbnail={resolveMediaUrl(mediaItem?.thumbnail_path)}
              autoPlay={true}
              muted={false}
            />
          ) : isVideoProcessing ? (
            <div className="flex flex-col items-center justify-center p-8 text-center text-gray-300">
              <div className="w-12 h-12 border-4 border-blue-500 border-t-transparent rounded-full animate-spin mb-4" />
              <p className="font-semibold text-lg">Video Hazırlanıyor...</p>
              <p className="text-xs text-gray-400 mt-1 max-w-xs">
                fMP4 HLS çoklu kalite (360p / 720p / 1080p) formatına dönüştürülüyor.
              </p>
              {isOwner && (
                <button
                  onClick={() => setIsDeleting(true)}
                  className="mt-6 px-4 py-1.5 bg-red-600/80 hover:bg-red-600 text-white rounded-xl text-xs font-semibold transition flex items-center gap-1.5"
                >
                  <Trash2 size={13} /> İşlemi İptal Et ve Sil
                </button>
              )}
            </div>
          ) : isVideoFailed ? (
            <div className="flex flex-col items-center justify-center p-8 text-center text-gray-300">
              <div className="w-12 h-12 rounded-full bg-red-950/60 text-red-500 flex items-center justify-center mb-3">
                <AlertCircle size={28} />
              </div>
              <p className="font-semibold text-lg text-red-400">Video İşlenemedi</p>
              <p className="text-xs text-gray-400 mt-1 max-w-xs mb-4">
                Video kodlama işlemi sırasında bir sorun oluştu. Bu gönderiyi silebilir veya videoyu
                tekrar yükleyebilirsiniz.
              </p>
              {isOwner && (
                <button
                  onClick={() => setIsDeleting(true)}
                  className="px-5 py-2 bg-red-600 hover:bg-red-700 text-white rounded-xl text-xs font-semibold transition flex items-center gap-1.5 shadow"
                >
                  <Trash2 size={14} /> Videoyu Sil
                </button>
              )}
            </div>
          ) : mediaItem?.original_path || mediaItem?.large_path || mediaItem?.medium_path ? (
            <div className="relative w-full aspect-square max-h-[680px] group">
              <Image
                src={
                  resolveMediaUrl(
                    mediaItem.original_path || mediaItem.large_path || mediaItem.medium_path
                  ) || ""
                }
                alt={post.caption || "Post media"}
                fill
                className="object-contain"
                sizes="(max-width: 768px) 100vw, 800px"
                priority
                unoptimized={!!mediaItem.original_path}
              />

              {hasMultipleMedia && (
                <>
                  {currentMediaIdx > 0 && (
                    <button
                      onClick={() => setCurrentMediaIdx((idx) => idx - 1)}
                      className="absolute left-3 top-1/2 -translate-y-1/2 p-1.5 rounded-full bg-black/60 hover:bg-black/80 text-white shadow-md backdrop-blur-sm transition"
                      aria-label="Önceki"
                    >
                      <ChevronLeft size={18} />
                    </button>
                  )}
                  {currentMediaIdx < mediaList.length - 1 && (
                    <button
                      onClick={() => setCurrentMediaIdx((idx) => idx + 1)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 p-1.5 rounded-full bg-black/60 hover:bg-black/80 text-white shadow-md backdrop-blur-sm transition"
                      aria-label="Sonraki"
                    >
                      <ChevronRight size={18} />
                    </button>
                  )}
                  <div className="absolute bottom-3 left-1/2 -translate-x-1/2 flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-black/45 backdrop-blur-sm">
                    {mediaList.map((_, i) => (
                      <span
                        key={i}
                        className={`h-1.5 rounded-full transition-all ${
                          i === currentMediaIdx ? "w-4 bg-white" : "w-1.5 bg-white/50"
                        }`}
                      />
                    ))}
                  </div>
                </>
              )}

              {mediaItem.original_path && (
                <a
                  href={resolveMediaUrl(mediaItem.original_path) || "#"}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="absolute bottom-3 right-3 bg-black/60 hover:bg-black/80 text-white text-xs px-3 py-1.5 rounded-lg opacity-0 group-hover:opacity-100 transition shadow"
                >
                  Orijinali Aç ↗
                </a>
              )}
            </div>
          ) : (
            <div className="text-gray-500">Medya yüklenemedi</div>
          )}
        </div>

        {/* Info & Comments Side (Right) */}
        <div className="md:col-span-5 flex flex-col h-full min-h-0 border-t md:border-t-0 md:border-l border-gray-200 dark:border-gray-800">
          {/* Header */}
          <div className="p-4 border-b border-gray-100 dark:border-gray-800 flex items-center justify-between gap-3 flex-shrink-0">
            <div className="flex items-center gap-3 min-w-0">
              <Link
                href={`/profile/${post.author?.username}`}
                className="w-10 h-10 rounded-full overflow-hidden bg-gradient-to-br from-purple-500 to-pink-500 flex-shrink-0"
              >
                {post.author?.avatar_url ? (
                  <Image
                    src={resolveMediaUrl(post.author.avatar_url) || ""}
                    alt={post.author.username}
                    width={40}
                    height={40}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-white font-bold">
                    {post.author?.username?.[0]?.toUpperCase()}
                  </div>
                )}
              </Link>
              <div className="min-w-0">
                <Link
                  href={`/profile/${post.author?.username}`}
                  className="font-semibold text-sm dark:text-white hover:underline inline-flex items-center gap-1.5 truncate max-w-full"
                >
                  <span className="truncate">{post.author?.username}</span>
                  <PremiumBadge isPremium={post.author?.is_premium} size="xs" />
                </Link>
                <p className="text-xs text-gray-400">
                  {new Date(post.created_at).toLocaleDateString("tr-TR")}
                </p>
              </div>
            </div>

            {canDelete && (
              <div ref={menuRef} className="relative">
                <button
                  onClick={() => setShowMenu((prev) => !prev)}
                  className="p-1.5 rounded-lg text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800 transition"
                  title="Seçenekler"
                >
                  <MoreHorizontal size={18} />
                </button>

                {showMenu && (
                  <div className="absolute right-0 top-8 z-30 w-36 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-xl shadow-lg py-1 divide-y divide-gray-100 dark:divide-gray-700 animate-modal-in">
                    {isOwner && (
                      <button
                        onClick={() => {
                          setShowMenu(false);
                          setIsEditing(true);
                        }}
                        className="w-full px-3 py-2 text-left text-xs font-medium text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-700/50 flex items-center gap-2"
                      >
                        <Edit2 size={13} /> Düzenle
                      </button>
                    )}
                    <button
                      onClick={() => {
                        setShowMenu(false);
                        setDeleteError(null);
                        setIsDeleting(true);
                      }}
                      className="w-full px-3 py-2 text-left text-xs font-medium text-red-500 hover:bg-red-50 dark:hover:bg-red-950/30 flex items-center gap-2"
                    >
                      <Trash2 size={13} /> Gönderiyi Sil
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Comments and Caption Scroll Area */}
          <div
            ref={commentsContainerRef}
            className="flex-1 min-h-0 p-4 overflow-y-auto space-y-4"
          >
            {post.caption && (
              <div className="text-sm pb-3 border-b border-gray-100 dark:border-gray-800">
                <span className="font-semibold mr-1.5 dark:text-white inline-flex items-center gap-1">
                  <span>{post.author?.username}</span>
                  <PremiumBadge isPremium={post.author?.is_premium} size="xs" />
                </span>
                <span className="text-gray-800 dark:text-gray-200">{post.caption}</span>
              </div>
            )}

            <CommentSection
              postId={postId}
              postOwnerId={post.user_id}
              onRequireAuth={() => setShowAuthPrompt(true)}
            />
          </div>

          {/* Action Bar */}
          <div className="p-4 border-t border-gray-100 dark:border-gray-800 flex-shrink-0">
            <div className="flex items-center justify-between mb-2">
              <div className="flex items-center gap-4">
                <button
                  onClick={() => {
                    if (!isAuthenticated) {
                      setShowAuthPrompt(true);
                      return;
                    }
                    likeMutation.mutate();
                  }}
                  className={`transition-transform active:scale-125 ${
                    post.is_liked ? "text-red-500" : "text-gray-700 dark:text-gray-300"
                  }`}
                  aria-label={post.is_liked ? "Beğenmekten vazgeç" : "Beğen"}
                >
                  <Heart size={24} fill={post.is_liked ? "currentColor" : "none"} />
                </button>
                <button
                  onClick={handleFocusComment}
                  className="text-gray-700 dark:text-gray-300 hover:text-black dark:hover:text-white transition"
                  aria-label="Yorum yap"
                >
                  <MessageCircle size={24} />
                </button>
              </div>

              <button
                onClick={() => {
                  if (!isAuthenticated) {
                    setShowAuthPrompt(true);
                    return;
                  }
                  saveMutation.mutate();
                }}
                className={`transition-colors active:scale-125 ${
                  post.is_saved
                    ? "text-blue-500"
                    : "text-gray-700 dark:text-gray-300 hover:text-black dark:hover:text-white"
                }`}
                title={post.is_saved ? "Kaydedildi" : "Kaydet"}
                aria-label="Kaydet"
              >
                <Bookmark size={24} fill={post.is_saved ? "currentColor" : "none"} />
              </button>
            </div>

            <p className="font-semibold text-sm dark:text-white">
              {post.like_count.toLocaleString()} beğeni
            </p>
          </div>
        </div>
      </div>

      {/* ── Edit Caption Modal ── */}
      {isEditing && (
        <ModalBackdrop onClose={() => setIsEditing(false)} disabled={editMutation.isPending}>
          <div className="bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-2xl max-w-sm w-full p-5 shadow-2xl animate-modal-in">
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-bold text-base dark:text-white">Açıklamayı Düzenle</h3>
              <button
                onClick={() => setIsEditing(false)}
                className="p-1 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200"
              >
                <X size={18} />
              </button>
            </div>
            <textarea
              value={editCaption}
              onChange={(e) => setEditCaption(e.target.value)}
              rows={3}
              className="w-full p-3 bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-xl text-sm outline-none focus:ring-2 focus:ring-blue-500 dark:text-white resize-none"
              placeholder="Yeni açıklama..."
            />
            <div className="flex justify-end gap-2 mt-4">
              <button
                onClick={() => setIsEditing(false)}
                className="px-4 py-2 text-xs font-semibold text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800 rounded-xl transition"
              >
                İptal
              </button>
              <button
                onClick={() => editMutation.mutate(editCaption)}
                disabled={editMutation.isPending}
                className="px-4 py-2 text-xs font-semibold bg-blue-500 hover:bg-blue-600 disabled:opacity-50 text-white rounded-xl transition"
              >
                {editMutation.isPending ? "Kaydediliyor..." : "Kaydet"}
              </button>
            </div>
          </div>
        </ModalBackdrop>
      )}

      {/* ── Delete Confirmation Modal ── */}
      {isDeleting && (
        <ModalBackdrop onClose={() => setIsDeleting(false)} disabled={deleteMutation.isPending}>
          <div className="bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-2xl max-w-sm w-full p-6 text-center shadow-2xl animate-modal-in">
            <div className="w-12 h-12 bg-red-100 dark:bg-red-950/40 text-red-500 rounded-full flex items-center justify-center mx-auto mb-3">
              <Trash2 size={22} />
            </div>
            <h3 className="font-bold text-base dark:text-white mb-1">Gönderiyi Sil</h3>
            <p className="text-xs text-gray-500 dark:text-gray-400 mb-4">
              Bu gönderiyi ve tüm medya dosyalarını silmek istediğinizden emin misiniz? Bu işlem
              geri alınamaz.
            </p>

            {deleteError && (
              <div className="mb-4 p-2.5 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 rounded-xl text-xs text-red-600 dark:text-red-400">
                {deleteError}
              </div>
            )}

            <div className="flex gap-2">
              <button
                onClick={() => {
                  setIsDeleting(false);
                  setDeleteError(null);
                }}
                disabled={deleteMutation.isPending}
                className="flex-1 py-2.5 text-xs font-semibold bg-gray-100 dark:bg-gray-800 hover:bg-gray-200 dark:hover:bg-gray-700 text-gray-700 dark:text-gray-300 rounded-xl transition"
              >
                Vazgeç
              </button>
              <button
                onClick={() => deleteMutation.mutate()}
                disabled={deleteMutation.isPending}
                className="flex-1 py-2.5 text-xs font-semibold bg-red-500 hover:bg-red-600 disabled:opacity-50 text-white rounded-xl transition flex items-center justify-center gap-1.5"
              >
                {deleteMutation.isPending ? (
                  <>
                    <Loader2 size={13} className="animate-spin" />
                    <span>Siliniyor...</span>
                  </>
                ) : (
                  "Evet, Sil"
                )}
              </button>
            </div>
          </div>
        </ModalBackdrop>
      )}

      {/* ── Auth Prompt Modal for guests ── */}
      <AuthPromptModal
        isOpen={showAuthPrompt}
        onClose={() => setShowAuthPrompt(false)}
        title="Hesap Gerekiyor"
        description="Gönderiyi beğenmek veya yorum yapmak için lütfen giriş yapın veya hemen kaydolun."
      />
    </div>
  );
}
