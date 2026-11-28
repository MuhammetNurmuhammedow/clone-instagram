"use client";

import { useState } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Heart, CornerDownRight, Trash2, X, Send } from "lucide-react";
import api from "@/lib/api";
import { useAuthStore } from "@/store/authStore";
import PremiumBadge from "@/components/ui/PremiumBadge";
import type { Comment, CommentLikeResponse, CommentsResponse } from "@/types";

interface CommentSectionProps {
  postId: number;
  postOwnerId: number;
  compact?: boolean;
  onRequireAuth?: () => void;
}

export default function CommentSection({
  postId,
  postOwnerId,
  compact = false,
  onRequireAuth,
}: CommentSectionProps) {
  const queryClient = useQueryClient();
  const { user: currentUser, isAuthenticated } = useAuthStore();

  const [commentText, setCommentText] = useState("");
  const [replyTarget, setReplyTarget] = useState<{
    parentId: number;
    username: string;
  } | null>(null);
  const [expandedParents, setExpandedParents] = useState<Record<number, boolean>>({});

  const limit = compact ? 10 : 50;

  const { data: commentsData, isLoading } = useQuery<CommentsResponse>({
    queryKey: ["comments", postId, limit],
    queryFn: async () => {
      const { data } = await api.get(`/comments/${postId}?limit=${limit}`);
      return data;
    },
    enabled: !!postId,
  });

  const comments = commentsData?.comments ?? [];

  const invalidateAllCommentQueries = () => {
    queryClient.invalidateQueries({ queryKey: ["comments", postId] });
    queryClient.invalidateQueries({ queryKey: ["post", postId] });
    queryClient.invalidateQueries({ queryKey: ["feed"] });
  };

  const addMutation = useMutation({
    mutationFn: async ({ content, parentId }: { content: string; parentId?: number | null }) => {
      const { data } = await api.post<Comment>(`/comments/${postId}`, {
        content,
        parent_id: parentId ?? null,
      });
      return data;
    },
    onSuccess: (created) => {
      setCommentText("");
      if (created.parent_id) {
        setExpandedParents((prev) => ({ ...prev, [created.parent_id!]: true }));
      }
      setReplyTarget(null);
      invalidateAllCommentQueries();
    },
  });

  const likeCommentMutation = useMutation({
    mutationFn: async (commentId: number) => {
      const { data } = await api.post<CommentLikeResponse>(`/comments/${commentId}/like`);
      return data;
    },
    onSuccess: (res) => {
      queryClient.setQueryData<CommentsResponse>(
        ["comments", postId, limit],
        (old) => {
          if (!old) return old;
          const patchItem = (c: Comment): Comment => ({
            ...c,
            is_liked: c.id === res.comment_id ? res.is_liked : c.is_liked,
            like_count: c.id === res.comment_id ? res.like_count : c.like_count,
            replies: c.replies ? c.replies.map(patchItem) : [],
          });
          return {
            ...old,
            comments: old.comments.map(patchItem),
          };
        }
      );
    },
  });

  const deleteCommentMutation = useMutation({
    mutationFn: (commentId: number) => api.delete(`/comments/${commentId}`),
    onSuccess: () => {
      invalidateAllCommentQueries();
    },
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAuthenticated) {
      onRequireAuth?.();
      return;
    }
    const clean = commentText.trim();
    if (!clean || addMutation.isPending) return;
    addMutation.mutate({
      content: clean,
      parentId: replyTarget?.parentId ?? null,
    });
  };

  const handleReplyClick = (rootParentId: number, username: string) => {
    if (!isAuthenticated) {
      onRequireAuth?.();
      return;
    }
    setReplyTarget({ parentId: rootParentId, username });
    if (!commentText.startsWith(`@${username} `)) {
      setCommentText(`@${username} `);
    }
  };

  const handleToggleLike = (commentId: number) => {
    if (!isAuthenticated) {
      onRequireAuth?.();
      return;
    }
    likeCommentMutation.mutate(commentId);
  };

  const canDelete = (commentUserId: number) =>
    !!currentUser &&
    (currentUser.id === commentUserId ||
      currentUser.id === postOwnerId ||
      !!currentUser.is_admin);

  const timeAgo = (dateStr: string) => {
    const diff = Date.now() - new Date(dateStr).getTime();
    const mins = Math.max(0, Math.floor(diff / 60000));
    if (mins < 1) return "şimdi";
    if (mins < 60) return `${mins}dk`;
    const hrs = Math.floor(mins / 60);
    if (hrs < 24) return `${hrs}sa`;
    return `${Math.floor(hrs / 24)}g`;
  };

  const renderCommentRow = (c: Comment, rootParentId: number, isReply = false) => {
    const uname = c.author?.username || "kullanıcı";
    return (
      <div
        key={c.id}
        className={`flex items-start justify-between gap-2 group ${
          isReply ? "pl-3 border-l-2 border-gray-200 dark:border-gray-700" : ""
        }`}
      >
        <div className="min-w-0 flex-1">
          <div className={`${compact ? "text-xs" : "text-sm"} leading-snug break-words`}>
            <Link
              href={`/profile/${uname}`}
              className="inline-flex items-center gap-1 font-semibold dark:text-white hover:underline mr-1.5"
            >
              <span>{uname}</span>
              <PremiumBadge isPremium={c.author?.is_premium} size="xs" />
            </Link>
            <span className="text-gray-700 dark:text-gray-300">{c.content}</span>
          </div>

          <div className="flex items-center gap-3 mt-1 text-[11px] text-gray-400">
            <span>{timeAgo(c.created_at)}</span>
            {c.like_count > 0 && (
              <span className="font-medium text-gray-500 dark:text-gray-400">
                {c.like_count} beğeni
              </span>
            )}
            <button
              type="button"
              onClick={() => handleReplyClick(rootParentId, uname)}
              className="font-semibold hover:text-gray-700 dark:hover:text-gray-200 transition"
            >
              Yanıtla
            </button>
            {canDelete(c.user_id) && (
              <button
                type="button"
                onClick={() => deleteCommentMutation.mutate(c.id)}
                disabled={deleteCommentMutation.isPending}
                className="opacity-70 hover:opacity-100 text-red-500 hover:text-red-600 transition flex items-center gap-0.5"
                title="Yorumu Sil"
              >
                <Trash2 size={11} />
              </button>
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={() => handleToggleLike(c.id)}
          className={`p-1 flex-shrink-0 transition-transform active:scale-125 ${
            c.is_liked
              ? "text-red-500"
              : "text-gray-400 hover:text-gray-600 dark:hover:text-gray-200"
          }`}
          aria-label={c.is_liked ? "Yorum beğenisini kaldır" : "Yorumu beğen"}
        >
          <Heart size={compact ? 13 : 15} fill={c.is_liked ? "currentColor" : "none"} />
        </button>
      </div>
    );
  };

  return (
    <div className={compact ? "space-y-2.5" : "space-y-3"}>
      {isLoading ? (
        <p className="text-xs text-gray-400">Yorumlar yükleniyor...</p>
      ) : (
        <div className={compact ? "space-y-2.5" : "space-y-3"}>
          {comments.map((c) => {
            const replies = c.replies ?? [];
            const isExpanded = !!expandedParents[c.id];
            return (
              <div key={c.id} className="space-y-2">
                {renderCommentRow(c, c.id, false)}

                {replies.length > 0 && (
                  <div className="ml-4 space-y-2">
                    {!isExpanded ? (
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedParents((prev) => ({ ...prev, [c.id]: true }))
                        }
                        className="flex items-center gap-1.5 text-[11px] font-semibold text-gray-500 hover:text-gray-800 dark:hover:text-gray-200 transition"
                      >
                        <CornerDownRight size={12} />
                        <span>{replies.length} yanıtı gör</span>
                      </button>
                    ) : (
                      <>
                        {replies.map((rep) => renderCommentRow(rep, c.id, true))}
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedParents((prev) => ({ ...prev, [c.id]: false }))
                          }
                          className="text-[11px] text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 transition"
                        >
                          Yanıtları gizle
                        </button>
                      </>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Reply indicator banner */}
      {replyTarget && (
        <div className="flex items-center justify-between px-3 py-1.5 bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-900 rounded-xl text-xs text-blue-700 dark:text-blue-300">
          <span>
            <span className="font-semibold">@{replyTarget.username}</span> yorumuna yanıt
            veriliyor
          </span>
          <button
            type="button"
            onClick={() => setReplyTarget(null)}
            className="p-0.5 hover:bg-blue-100 dark:hover:bg-blue-900/60 rounded"
            aria-label="Yanıtı iptal et"
          >
            <X size={13} />
          </button>
        </div>
      )}

      {/* Composer */}
      <form onSubmit={handleSubmit} className="flex items-center gap-2 pt-1">
        <input
          type="text"
          placeholder={
            replyTarget
              ? `@${replyTarget.username} için yanıt yaz...`
              : isAuthenticated
              ? "Yorum ekle..."
              : "Yorum yapmak için giriş yapın..."
          }
          value={commentText}
          onChange={(e) => setCommentText(e.target.value)}
          onFocus={() => {
            if (!isAuthenticated) {
              onRequireAuth?.();
            }
          }}
          className={`flex-1 px-3 py-2 bg-gray-50 dark:bg-gray-800/80 border border-gray-200 dark:border-gray-700 rounded-xl outline-none focus:ring-1 focus:ring-blue-500 dark:text-white ${
            compact ? "text-xs" : "text-sm"
          }`}
        />
        {compact ? (
          <button
            type="submit"
            disabled={!commentText.trim() || addMutation.isPending}
            className="text-xs font-semibold px-3 py-2 bg-blue-500 hover:bg-blue-600 disabled:opacity-40 text-white rounded-xl transition"
          >
            Paylaş
          </button>
        ) : (
          <button
            type="submit"
            disabled={!commentText.trim() || addMutation.isPending}
            className="p-2 text-blue-500 hover:text-blue-600 disabled:opacity-40"
            aria-label="Paylaş"
          >
            <Send size={18} />
          </button>
        )}
      </form>
    </div>
  );
}
