"use client";

import { memo, useCallback, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useInView } from "react-intersection-observer";
import VideoPlayer from "@/components/video/VideoPlayer";
import type { Post } from "@/types";
import {
  Heart,
  MessageCircle,
  Bookmark,
  MoreHorizontal,
  ChevronLeft,
  ChevronRight,
  Edit2,
  Trash2,
  X,
} from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import api, { resolveMediaUrl } from "@/lib/api";
import { useAuthStore } from "@/store/authStore";
import AuthPromptModal from "@/components/ui/AuthPromptModal";

interface PostCardProps {
  post: Post;
}

function PostCard({ post }: PostCardProps) {
  const queryClient = useQueryClient();
  const { user: currentUser, isAuthenticated } = useAuthStore();
  const isOwner = currentUser?.id === post.user_id;

  const [liked, setLiked] = useState(post.is_liked);
  const [likeCount, setLikeCount] = useState(post.like_count);
  const [saved, setSaved] = useState(!!post.is_saved);
  const [showComments, setShowComments] = useState(false);
  const [commentText, setCommentText] = useState("");
  const [currentMediaIdx, setCurrentMediaIdx] = useState(0);

  // Menu & Modals
  const [showMenu, setShowMenu] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [editCaption, setEditCaption] = useState(post.caption || "");
  const [isDeleting, setIsDeleting] = useState(false);
  const [showAuthPrompt, setShowAuthPrompt] = useState(false);

  // Auto-play video only when in viewport
  const { ref: inViewRef, inView } = useInView({ threshold: 0.5 });

  // ── Like Mutation ──
  const likeMutation = useMutation({
    mutationFn: () => api.post(`/likes/${post.id}`),
    onMutate: () => {
      // Optimistic update
      const newLiked = !liked;
      setLiked(newLiked);
      setLikeCount((c) => Math.max(0, c + (newLiked ? 1 : -1)));
    },
    onError: () => {
      // Rollback
      setLiked(post.is_liked);
      setLikeCount(post.like_count);
    },
    onSuccess: (data) => {
      // Use server truth
      setLiked(data.data.is_liked);
      setLikeCount(data.data.like_count);
      queryClient.invalidateQueries({ queryKey: ["feed"] });
    },
  });

  // ── Save / Bookmark Mutation ──
  const saveMutation = useMutation({
    mutationFn: () => api.post(`/posts/${post.id}/save`),
    onMutate: () => {
      setSaved((s) => !s);
    },
    onError: () => {
      setSaved((s) => !s);
    },
    onSuccess: (res) => {
      setSaved(res.data.is_saved);
      queryClient.invalidateQueries({ queryKey: ["saved-posts"] });
    },
  });

  // ── Edit Post Caption Mutation ──
  const editMutation = useMutation({
    mutationFn: (newCaption: string) =>
      api.patch(`/posts/${post.id}`, { caption: newCaption }),
    onSuccess: () => {
      setIsEditing(false);
      queryClient.invalidateQueries({ queryKey: ["feed"] });
      queryClient.invalidateQueries({ queryKey: ["user-posts"] });
      queryClient.invalidateQueries({ queryKey: ["saved-posts"] });
    },
  });

  // ── Delete Post Mutation ──
  const deleteMutation = useMutation({
    mutationFn: () => api.delete(`/posts/${post.id}`),
    onSuccess: () => {
      setIsDeleting(false);
      const removedId = post.id;

      // Instantly remove post from infinite feed cache
      queryClient.setQueriesData(
        { queryKey: ["feed"], exact: false },
        (old: any) => {
          if (!old?.pages) return old;
          return {
            ...old,
            pages: old.pages.map((page: any) => ({
              ...page,
              posts: (page.posts as any[]).filter((p) => p.id !== removedId),
            })),
          };
        }
      );

      // Instantly remove from user-posts infinite cache
      queryClient.setQueriesData(
        { queryKey: ["user-posts"], exact: false },
        (old: any) => {
          if (!old?.pages) return old;
          return {
            ...old,
            pages: old.pages.map((page: any) => ({
              ...page,
              posts: (page.posts as any[]).filter((p) => p.id !== removedId),
            })),
          };
        }
      );

      queryClient.invalidateQueries({ queryKey: ["profile"] });
      queryClient.invalidateQueries({ queryKey: ["saved-posts"] });
    },
    onError: () => {
      setIsDeleting(false);
    },
  });

  // ── Comments ──
  const { data: commentsData } = useQuery<{ comments: any[] }>({
    queryKey: ["comments", post.id],
    queryFn: async () => {
      const { data } = await api.get(`/comments/${post.id}?limit=10`);
      return data;
    },
    enabled: showComments,
  });

  const commentMutation = useMutation({
    mutationFn: (content: string) =>
      api.post(`/comments/${post.id}`, { content }),
    onSuccess: () => {
      setCommentText("");
      queryClient.invalidateQueries({ queryKey: ["comments", post.id] });
      queryClient.invalidateQueries({ queryKey: ["feed"] });
    },
  });

  const handleAddComment = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAuthenticated) {
      setShowAuthPrompt(true);
      return;
    }
    if (!commentText.trim()) return;
    commentMutation.mutate(commentText.trim());
  };

  const handleLike = useCallback(() => {
    if (!isAuthenticated) {
      setShowAuthPrompt(true);
      return;
    }
    likeMutation.mutate();
  }, [isAuthenticated, likeMutation]);

  const handleSave = useCallback(() => {
    if (!isAuthenticated) {
      setShowAuthPrompt(true);
      return;
    }
    saveMutation.mutate();
  }, [isAuthenticated, saveMutation]);

  const mediaList = post.media || [];
  const currentMedia = mediaList[currentMediaIdx] || mediaList[0];
  const hasMultipleMedia = mediaList.length > 1;
  const hasVideo = post.post_type === "video" && post.video_variants?.length > 0;

  const timeAgo = (dateStr: string) => {
    const diff = Date.now() - new Date(dateStr).getTime();
    const mins = Math.floor(diff / 60000);
    if (mins < 60) return `${mins}m`;
    const hrs = Math.floor(mins / 60);
    if (hrs < 24) return `${hrs}h`;
    return `${Math.floor(hrs / 24)}d`;
  };

  return (
    <article className="relative bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-2xl overflow-hidden mb-6 shadow-sm transition">
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3">
        <Link
          href={`/profile/${post.author?.username}`}
          className="flex items-center gap-3"
        >
          <div className="w-9 h-9 rounded-full overflow-hidden bg-gradient-to-br from-purple-500 to-pink-500 ring-1 ring-gray-200 dark:ring-gray-700">
            {post.author?.avatar_url ? (
              <Image
                src={resolveMediaUrl(post.author.avatar_url)}
                alt={post.author.username}
                width={36}
                height={36}
                className="w-full h-full object-cover"
              />
            ) : (
              <div className="w-full h-full flex items-center justify-center text-white font-bold text-sm">
                {post.author?.username?.[0]?.toUpperCase()}
              </div>
            )}
          </div>
          <div>
            <p className="font-semibold text-sm dark:text-white hover:underline">
              {post.author?.username}
            </p>
            <p className="text-[11px] text-gray-400">{timeAgo(post.created_at)}</p>
          </div>
        </Link>

        {isOwner && (
          <div className="relative">
            <button
              onClick={() => setShowMenu((prev) => !prev)}
              className="p-1.5 rounded-lg text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800 transition"
              title="Seçenekler"
            >
              <MoreHorizontal size={18} />
            </button>

            {showMenu && (
              <div className="absolute right-0 top-8 z-30 w-36 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-xl shadow-lg py-1 divide-y divide-gray-100 dark:divide-gray-700 animate-in fade-in zoom-in-95 duration-100">
                <button
                  onClick={() => {
                    setShowMenu(false);
                    setIsEditing(true);
                  }}
                  className="w-full px-3 py-2 text-left text-xs font-medium text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-700/50 flex items-center gap-2"
                >
                  <Edit2 size={13} /> Düzenle
                </button>
                <button
                  onClick={() => {
                    setShowMenu(false);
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

      {/* Media with Carousel */}
      <div ref={inViewRef} className="relative select-none bg-black">
        {hasVideo ? (
          <VideoPlayer
            variants={post.video_variants}
            thumbnail={resolveMediaUrl(currentMedia?.thumbnail_path)}
            autoPlay={inView}
            muted
          />
        ) : post.post_type === "video" && post.status === "processing" ? (
          <div className="aspect-video bg-gray-950 flex flex-col items-center justify-center p-6 text-center text-white">
            <div className="w-10 h-10 border-3 border-blue-500 border-t-transparent rounded-full animate-spin mb-3" />
            <p className="font-semibold text-sm">Video fMP4 HLS Formatına İşleniyor...</p>
            <p className="text-xs text-gray-400 mt-1">Birkaç saniye içinde hazır olacak</p>
          </div>
        ) : currentMedia?.original_path || currentMedia?.large_path || currentMedia?.medium_path ? (
          <div className="relative aspect-square w-full bg-gray-100 dark:bg-gray-900">
            <Image
              src={resolveMediaUrl(currentMedia.original_path || currentMedia.large_path || currentMedia.medium_path!)}
              alt={post.caption || "Post media"}
              fill
              className="object-contain"
              sizes="(max-width: 640px) 100vw, 640px"
              loading="lazy"
              unoptimized={!!currentMedia.original_path}
            />

            {/* Carousel navigation arrows */}
            {hasMultipleMedia && (
              <>
                {currentMediaIdx > 0 && (
                  <button
                    onClick={() => setCurrentMediaIdx((idx) => idx - 1)}
                    className="absolute left-2.5 top-1/2 -translate-y-1/2 p-1.5 rounded-full bg-black/60 hover:bg-black/80 text-white shadow-md backdrop-blur-sm transition"
                    aria-label="Önceki"
                  >
                    <ChevronLeft size={18} />
                  </button>
                )}
                {currentMediaIdx < mediaList.length - 1 && (
                  <button
                    onClick={() => setCurrentMediaIdx((idx) => idx + 1)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 rounded-full bg-black/60 hover:bg-black/80 text-white shadow-md backdrop-blur-sm transition"
                    aria-label="Sonraki"
                  >
                    <ChevronRight size={18} />
                  </button>
                )}

                {/* Dots indicator */}
                <div className="absolute bottom-3 left-1/2 -translate-x-1/2 flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-black/40 backdrop-blur-sm">
                  {mediaList.map((_, i) => (
                    <span
                      key={i}
                      className={`h-1.5 rounded-full transition-all ${
                        i === currentMediaIdx
                          ? "w-4 bg-white"
                          : "w-1.5 bg-white/50"
                      }`}
                    />
                  ))}
                </div>
              </>
            )}
          </div>
        ) : (
          <div className="aspect-square bg-gray-200 dark:bg-gray-800 animate-pulse" />
        )}
      </div>

      {/* Actions */}
      <div className="px-4 py-3">
        <div className="flex items-center justify-between mb-2">
          <div className="flex items-center gap-4">
            <button
              onClick={handleLike}
              className={`transition-transform active:scale-125 ${
                liked ? "text-red-500" : "text-gray-700 dark:text-gray-300"
              }`}
              aria-label={liked ? "Unlike" : "Like"}
            >
              <Heart size={24} fill={liked ? "currentColor" : "none"} />
            </button>
            <button
              className="text-gray-700 dark:text-gray-300 hover:text-black dark:hover:text-white transition"
              onClick={() => setShowComments((s) => !s)}
              aria-label="Yorumlar"
            >
              <MessageCircle size={24} />
            </button>
          </div>

          <button
            onClick={handleSave}
            className={`transition-colors active:scale-125 ${
              saved
                ? "text-blue-500"
                : "text-gray-700 dark:text-gray-300 hover:text-black dark:hover:text-white"
            }`}
            title={saved ? "Kaydedildi" : "Kaydet"}
            aria-label="Kaydet"
          >
            <Bookmark size={24} fill={saved ? "currentColor" : "none"} />
          </button>
        </div>

        {likeCount > 0 && (
          <p className="font-semibold text-sm dark:text-white mb-1">
            {likeCount.toLocaleString()} beğenme
          </p>
        )}

        {post.caption && (
          <p className="text-sm dark:text-gray-200">
            <Link
              href={`/profile/${post.author?.username}`}
              className="font-semibold mr-1.5 hover:underline"
            >
              {post.author?.username}
            </Link>
            {post.caption}
          </p>
        )}

        {post.hashtags?.length > 0 && (
          <div className="flex flex-wrap gap-1.5 mt-1.5">
            {post.hashtags.map((tag) => (
              <Link
                key={tag}
                href={`/explore?tag=${tag}`}
                className="text-blue-500 text-xs font-medium hover:underline"
              >
                #{tag}
              </Link>
            ))}
          </div>
        )}

        {post.comment_count > 0 && (
          <button
            className="text-xs text-gray-500 mt-2 block hover:underline"
            onClick={() => setShowComments((s) => !s)}
          >
            {showComments ? "Yorumları gizle" : `${post.comment_count} yorumun tümünü gör`}
          </button>
        )}

        {/* Inline Comments */}
        {showComments && (
          <div className="mt-3 pt-3 border-t border-gray-100 dark:border-gray-800 space-y-2">
            {commentsData?.comments?.map((c: any) => (
              <div key={c.id} className="text-xs flex gap-1.5">
                <Link
                  href={`/profile/${c.author?.username}`}
                  className="font-semibold dark:text-white hover:underline"
                >
                  {c.author?.username || "kullanıcı"}:
                </Link>
                <span className="text-gray-700 dark:text-gray-300">{c.content}</span>
              </div>
            ))}

            <form onSubmit={handleAddComment} className="flex gap-2 pt-1.5">
              <input
                type="text"
                placeholder={isAuthenticated ? "Yorum ekle..." : "Yorum yapmak için giriş yapın..."}
                value={commentText}
                onChange={(e) => setCommentText(e.target.value)}
                onFocus={() => {
                  if (!isAuthenticated) {
                    setShowAuthPrompt(true);
                  }
                }}
                className="flex-1 text-xs px-3 py-2 bg-gray-50 dark:bg-gray-800/80 border border-gray-200 dark:border-gray-700 rounded-xl outline-none focus:ring-1 focus:ring-blue-500 dark:text-white"
              />
              <button
                type="submit"
                disabled={!commentText.trim() || commentMutation.isPending}
                className="text-xs font-semibold px-3 py-2 bg-blue-500 hover:bg-blue-600 disabled:opacity-40 text-white rounded-xl transition"
              >
                Paylaş
              </button>
            </form>
          </div>
        )}
      </div>

      {/* ── Edit Caption Modal ── */}
      {isEditing && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-2xl max-w-sm w-full p-5 shadow-2xl animate-in fade-in zoom-in-95">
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
        </div>
      )}

      {/* ── Delete Confirmation Modal ── */}
      {isDeleting && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-2xl max-w-sm w-full p-6 text-center shadow-2xl animate-in fade-in zoom-in-95">
            <div className="w-12 h-12 bg-red-100 dark:bg-red-950/40 text-red-500 rounded-full flex items-center justify-center mx-auto mb-3">
              <Trash2 size={22} />
            </div>
            <h3 className="font-bold text-base dark:text-white mb-1">Gönderiyi Sil</h3>
            <p className="text-xs text-gray-500 dark:text-gray-400 mb-5">
              Bu gönderiyi silmek istediğinizden emin misiniz? Bu işlem geri alınamaz.
            </p>
            <div className="flex gap-2">
              <button
                onClick={() => setIsDeleting(false)}
                className="flex-1 py-2.5 text-xs font-semibold bg-gray-100 dark:bg-gray-800 hover:bg-gray-200 dark:hover:bg-gray-700 text-gray-700 dark:text-gray-300 rounded-xl transition"
              >
                Vazgeç
              </button>
              <button
                onClick={() => deleteMutation.mutate()}
                disabled={deleteMutation.isPending}
                className="flex-1 py-2.5 text-xs font-semibold bg-red-500 hover:bg-red-600 disabled:opacity-50 text-white rounded-xl transition"
              >
                {deleteMutation.isPending ? "Siliniyor..." : "Evet, Sil"}
              </button>
            </div>
          </div>
        </div>
      )}
      {/* ── Auth Prompt Modal for guests ── */}
      <AuthPromptModal
        isOpen={showAuthPrompt}
        onClose={() => setShowAuthPrompt(false)}
        title="Hesap Gerekiyor"
        description="Gönderileri beğenmek, kaydetmek veya yorum yapmak için lütfen giriş yapın veya hemen kaydolun."
      />
    </article>
  );
}

export default memo(PostCard);
