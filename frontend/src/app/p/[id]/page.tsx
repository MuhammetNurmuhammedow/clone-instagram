"use client";

import { use, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import Image from "next/image";
import Link from "next/link";
import VideoPlayer from "@/components/video/VideoPlayer";
import { Heart, MessageCircle, Send, ArrowLeft } from "lucide-react";
import api, { resolveMediaUrl } from "@/lib/api";
import { useAuthStore } from "@/store/authStore";
import AuthPromptModal from "@/components/ui/AuthPromptModal";
import type { Post, Comment } from "@/types";

interface PostDetailPageProps {
  params: Promise<{ id: string }>;
}

export default function PostDetailPage({ params }: PostDetailPageProps) {
  const { id } = use(params);
  const postId = Number(id);
  const queryClient = useQueryClient();
  const { isAuthenticated } = useAuthStore();
  const [commentText, setCommentText] = useState("");
  const [showAuthPrompt, setShowAuthPrompt] = useState(false);

  // Post detail query
  const { data: post, isLoading } = useQuery<Post>({
    queryKey: ["post", postId],
    queryFn: async () => {
      const { data } = await api.get(`/posts/${postId}`);
      return data;
    },
  });

  // Comments query
  const { data: commentsData } = useQuery<{ comments: Comment[] }>({
    queryKey: ["comments", postId],
    queryFn: async () => {
      const { data } = await api.get(`/comments/${postId}?limit=50`);
      return data;
    },
    enabled: !!postId,
  });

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
    },
  });

  // Add comment mutation
  const commentMutation = useMutation({
    mutationFn: (content: string) =>
      api.post(`/comments/${postId}`, { content }),
    onSuccess: () => {
      setCommentText("");
      queryClient.invalidateQueries({ queryKey: ["comments", postId] });
      queryClient.invalidateQueries({ queryKey: ["post", postId] });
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
        <p className="text-gray-500">Gönderi bulunamadı.</p>
        <Link href="/" className="text-blue-500 text-sm mt-2 inline-block">
          Ana Sayfaya Dön
        </Link>
      </div>
    );
  }

  const mediaItem = post.media?.[0];
  const hasVideo = post.post_type === "video" && post.video_variants?.length > 0;
  const comments = commentsData?.comments ?? [];

  return (
    <div className="max-w-5xl mx-auto px-4 py-6">
      <Link
        href="/"
        className="inline-flex items-center gap-2 text-sm text-gray-500 hover:text-black dark:hover:text-white mb-4 transition"
      >
        <ArrowLeft size={16} /> Geri
      </Link>

      <div className="bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-2xl overflow-hidden shadow-sm grid grid-cols-1 md:grid-cols-12">
        {/* Media Side (Left) */}
        <div className="md:col-span-7 bg-black flex items-center justify-center min-h-[400px]">
          {hasVideo ? (
            <VideoPlayer
              variants={post.video_variants}
              thumbnail={mediaItem?.thumbnail_path}
              autoPlay={true}
              muted={false}
            />
          ) : post.post_type === "video" && post.status === "processing" ? (
            <div className="flex flex-col items-center justify-center p-8 text-center text-gray-300">
              <div className="w-12 h-12 border-4 border-blue-500 border-t-transparent rounded-full animate-spin mb-4" />
              <p className="font-semibold text-lg">Video Hazırlanıyor...</p>
              <p className="text-xs text-gray-400 mt-1">fMP4 HLS çoklu kalite (360p / 720p / 1080p) formatına dönüştürülüyor.</p>
            </div>
          ) : mediaItem?.original_path || mediaItem?.large_path || mediaItem?.medium_path ? (
            <div className="relative w-full aspect-square group">
              <Image
                src={resolveMediaUrl(mediaItem.original_path || mediaItem.large_path || mediaItem.medium_path) || ""}
                alt={post.caption || "Post media"}
                fill
                className="object-contain"
                sizes="(max-width: 768px) 100vw, 800px"
                priority
                unoptimized={!!mediaItem.original_path}
              />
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
        <div className="md:col-span-5 flex flex-col h-full border-t md:border-t-0 md:border-l border-gray-200 dark:border-gray-800">
          {/* Header */}
          <div className="p-4 border-b border-gray-100 dark:border-gray-800 flex items-center gap-3">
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
            <div>
              <Link
                href={`/profile/${post.author?.username}`}
                className="font-semibold text-sm dark:text-white hover:underline"
              >
                {post.author?.username}
              </Link>
              <p className="text-xs text-gray-400">
                {new Date(post.created_at).toLocaleDateString()}
              </p>
            </div>
          </div>

          {/* Comments and Caption Scroll Area */}
          <div className="flex-1 p-4 overflow-y-auto max-h-[400px] space-y-4">
            {post.caption && (
              <div className="text-sm">
                <span className="font-semibold mr-1 dark:text-white">
                  {post.author?.username}
                </span>
                <span className="text-gray-800 dark:text-gray-200">{post.caption}</span>
              </div>
            )}

            {comments.map((comment) => (
              <div key={comment.id} className="text-sm flex gap-2">
                <span className="font-semibold dark:text-white">
                  {comment.author?.username || "kullanıcı"}:
                </span>
                <span className="text-gray-700 dark:text-gray-300">
                  {comment.content}
                </span>
              </div>
            ))}
          </div>

          {/* Action Bar */}
          <div className="p-4 border-t border-gray-100 dark:border-gray-800">
            <div className="flex items-center gap-4 mb-2">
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
              >
                <Heart size={24} fill={post.is_liked ? "currentColor" : "none"} />
              </button>
              <MessageCircle size={24} className="text-gray-700 dark:text-gray-300" />
            </div>

            <p className="font-semibold text-sm dark:text-white mb-2">
              {post.like_count.toLocaleString()} beğeni
            </p>

            {/* Comment Input */}
            <form onSubmit={handleAddComment} className="flex items-center gap-2 mt-2">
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
                className="flex-1 px-3 py-2 bg-gray-50 dark:bg-gray-800 rounded-xl text-sm outline-none focus:ring-1 focus:ring-blue-500 dark:text-white"
              />
              <button
                type="submit"
                disabled={!commentText.trim() || commentMutation.isPending}
                className="p-2 text-blue-500 hover:text-blue-600 disabled:opacity-40"
              >
                <Send size={18} />
              </button>
            </form>
          </div>
        </div>
      </div>

      <AuthPromptModal
        isOpen={showAuthPrompt}
        onClose={() => setShowAuthPrompt(false)}
        title="Hesap Gerekiyor"
        description="Gönderiyi beğenmek veya yorum yapmak için lütfen giriş yapın veya hemen kaydolun."
      />
    </div>
  );
}

