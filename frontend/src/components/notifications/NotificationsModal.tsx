"use client";

import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import Image from "next/image";
import Link from "next/link";
import { Heart, MessageCircle, UserPlus, CheckCheck, X, Send, Crown } from "lucide-react";
import api, { resolveMediaUrl } from "@/lib/api";
import type { Notification, NotificationsResponse } from "@/types";

interface NotificationsModalProps {
  onClose: () => void;
}

export default function NotificationsModal({ onClose }: NotificationsModalProps) {
  const queryClient = useQueryClient();

  const { data, isLoading } = useQuery<NotificationsResponse>({
    queryKey: ["notifications"],
    queryFn: async () => {
      const { data } = await api.get("/notifications?limit=30");
      return data;
    },
  });

  const markAllReadMutation = useMutation({
    mutationFn: () => api.patch("/notifications/read-all"),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["notifications"] });
      queryClient.invalidateQueries({ queryKey: ["unread-notifications-count"] });
    },
  });

  const timeAgo = (dateStr: string) => {
    const diff = Date.now() - new Date(dateStr).getTime();
    const mins = Math.floor(diff / 60000);
    if (mins < 60) return `${mins}dk`;
    const hrs = Math.floor(mins / 60);
    if (hrs < 24) return `${hrs}sa`;
    return `${Math.floor(hrs / 24)}g`;
  };

  const getIcon = (type: string) => {
    switch (type) {
      case "like":
        return <Heart size={14} className="text-red-500 fill-red-500" />;
      case "comment_like":
        return <Heart size={14} className="text-pink-500 fill-pink-500" />;
      case "comment":
      case "comment_reply":
        return <MessageCircle size={14} className="text-blue-500 fill-blue-500" />;
      case "follow":
        return <UserPlus size={14} className="text-purple-500" />;
      case "message":
        return <Send size={14} className="text-green-500" />;
      case "premium_request":
        return <Crown size={14} className="text-amber-500" />;
      case "premium_approved":
        return <Crown size={14} className="text-amber-500 fill-amber-400" />;
      case "premium_rejected":
        return <Crown size={14} className="text-red-500" />;
      default:
        return null;
    }
  };

  const getActionText = (notif: Notification) => {
    switch (notif.type) {
      case "like":
        return "gönderini beğendi.";
      case "comment":
        return `yorum yaptı: "${notif.comment_text || ""}"`;
      case "comment_reply":
        return `yorumuna yanıt verdi: "${notif.comment_text || ""}"`;
      case "comment_like":
        return `yorumunu beğendi: "${notif.comment_text || ""}"`;
      case "follow":
        return "seni takip etmeye başladı.";
      case "message":
        return notif.comment_text
          ? `mesaj gönderdi: "${notif.comment_text}"`
          : "sana bir mesaj gönderdi.";
      case "premium_request":
        return `Premium üyelik talebi gönderdi (${notif.comment_text || ""}).`;
      case "premium_approved":
        return `Premium üyelik talebini onayladı (${notif.comment_text || ""}).`;
      case "premium_rejected":
        return `Premium talebini reddetti: "${notif.comment_text || ""}"`;
      default:
        return "etkileşimde bulundu.";
    }
  };

  const notifications = data?.notifications || [];

  return (
    <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-start justify-center pt-16 px-4">
      <div className="bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-2xl max-w-md w-full shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100 dark:border-gray-800">
          <div className="flex items-center gap-2">
            <h2 className="font-bold text-base dark:text-white">Bildirimler</h2>
            {data && data.unread_count > 0 && (
              <span className="px-2 py-0.5 text-xs bg-red-500 text-white font-semibold rounded-full">
                {data.unread_count}
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            {data && data.unread_count > 0 && (
              <button
                onClick={() => markAllReadMutation.mutate()}
                disabled={markAllReadMutation.isPending}
                className="text-xs text-blue-500 hover:text-blue-600 font-medium flex items-center gap-1 transition"
                title="Tümünü Okundu İşaretle"
              >
                <CheckCheck size={14} /> Okundu Say
              </button>
            )}
            <button
              onClick={onClose}
              className="p-1 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 rounded-lg"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {/* Content */}
        <div className="max-h-[70vh] overflow-y-auto divide-y divide-gray-100 dark:divide-gray-800">
          {isLoading ? (
            <div className="p-4 space-y-3">
              {[...Array(4)].map((_, i) => (
                <div key={i} className="flex items-center gap-3 animate-pulse">
                  <div className="w-10 h-10 rounded-full bg-gray-200 dark:bg-gray-700" />
                  <div className="flex-1 space-y-1.5">
                    <div className="w-32 h-3 bg-gray-200 dark:bg-gray-700 rounded" />
                    <div className="w-20 h-2.5 bg-gray-200 dark:bg-gray-700 rounded" />
                  </div>
                </div>
              ))}
            </div>
          ) : notifications.length === 0 ? (
            <div className="py-16 text-center text-gray-400">
              <Heart size={32} className="mx-auto mb-2 opacity-30 text-pink-500" />
              <p className="text-sm font-semibold dark:text-white">Henüz Bildirim Yok</p>
              <p className="text-xs text-gray-500 mt-0.5">
                Biri seni takip ettiğinde veya gönderini beğendiğinde burada görünecek.
              </p>
            </div>
          ) : (
            notifications.map((n) => {
              const targetHref =
                n.type === "premium_request"
                  ? "/admin"
                  : n.type === "premium_approved" || n.type === "premium_rejected"
                  ? "/premium"
                  : n.type === "message"
                  ? `/direct?userId=${n.sender.id}`
                  : n.post_id
                  ? `/p/${n.post_id}`
                  : `/profile/${n.sender.username}`;
              return (
                <Link
                  key={n.id}
                  href={targetHref}
                  onClick={onClose}
                  className={`flex items-center gap-3.5 px-4 py-3 hover:bg-gray-50 dark:hover:bg-gray-800/40 transition ${
                    !n.is_read ? "bg-blue-50/40 dark:bg-blue-950/20" : ""
                  }`}
                >
                  <div className="relative flex-shrink-0">
                    <div className="w-10 h-10 rounded-full overflow-hidden bg-gradient-to-br from-purple-500 to-pink-500">
                      {n.sender.avatar_url ? (
                        <Image
                          src={resolveMediaUrl(n.sender.avatar_url)}
                          alt={n.sender.username}
                          width={40}
                          height={40}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center text-white font-bold text-sm">
                          {n.sender.username[0]?.toUpperCase()}
                        </div>
                      )}
                    </div>
                    <span className="absolute -bottom-1 -right-1 p-0.5 bg-white dark:bg-gray-900 rounded-full">
                      {getIcon(n.type)}
                    </span>
                  </div>

                  <div className="flex-1 min-w-0 text-xs">
                    <p className="text-gray-900 dark:text-gray-100">
                      <span className="font-bold hover:underline">{n.sender.username}</span>{" "}
                      {getActionText(n)}
                    </p>
                    <p className="text-[10px] text-gray-400 mt-0.5">{timeAgo(n.created_at)}</p>
                  </div>
                </Link>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}

