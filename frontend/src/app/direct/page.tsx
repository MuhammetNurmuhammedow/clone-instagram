"use client";

import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Image from "next/image";
import Link from "next/link";
import {
  AlertCircle,
  ArrowLeft,
  Ban,
  Check,
  CheckCheck,
  Edit,
  Loader2,
  MessageSquare,
  MoreVertical,
  RefreshCw,
  Reply,
  Search,
  Send,
  ShieldAlert,
  Sparkles,
  Unlock,
  WifiOff,
  X,
} from "lucide-react";
import api, { resolveMediaUrl } from "@/lib/api";
import { useClickOutside, useEscapeKey } from "@/lib/hooks";
import { useRealtime } from "@/lib/realtime";
import { formatMessageTime, formatTimeAgo } from "@/lib/time";
import { useAuthStore } from "@/store/authStore";
import ModalBackdrop from "@/components/ui/ModalBackdrop";
import PremiumBadge from "@/components/ui/PremiumBadge";
import type {
  BlockResponse,
  Conversation,
  ConversationDetail,
  Message,
  SendMessageResponse,
  User,
} from "@/types";

type OptimisticMessage = Message & {
  client_temp_id?: string;
  is_pending?: boolean;
};

function DirectContent() {
  const searchParams = useSearchParams();
  const rawUserId = searchParams.get("userId");
  const initialUserId =
    rawUserId && !isNaN(Number(rawUserId)) ? Number(rawUserId) : null;

  const queryClient = useQueryClient();
  const { user: currentUser, isAuthenticated } = useAuthStore();
  const {
    status: wsStatus,
    onlineUserIds,
    typingUsers,
    sendEvent,
    subscribe,
  } = useRealtime();

  const [selectedUserId, setSelectedUserId] = useState<number | null>(initialUserId);
  const [inputText, setInputText] = useState("");
  const [replyingTo, setReplyingTo] = useState<Message | null>(null);
  const [sendErrorMessage, setSendErrorMessage] = useState<string | null>(null);
  const [showNewChatModal, setShowNewChatModal] = useState(false);
  const [showChatOptions, setShowChatOptions] = useState(false);
  const [userSearchQuery, setUserSearchQuery] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const optionsMenuRef = useRef<HTMLDivElement>(null);
  const lastTypingEmitRef = useRef<number>(0);
  const typingStopTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const prevChatKeyRef = useRef<number | null>(null);

  useClickOutside(optionsMenuRef, () => setShowChatOptions(false), showChatOptions);
  useEscapeKey(() => setShowChatOptions(false), showChatOptions);

  // Debounce search query
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(userSearchQuery.trim());
    }, 250);
    return () => clearTimeout(timer);
  }, [userSearchQuery]);

  // Sync if URL search param changes
  useEffect(() => {
    if (initialUserId && initialUserId !== selectedUserId) {
      setSelectedUserId(initialUserId);
    }
  }, [initialUserId, selectedUserId]);

  const stopTypingNow = useCallback(
    (targetId: number | null) => {
      if (typingStopTimerRef.current) {
        clearTimeout(typingStopTimerRef.current);
        typingStopTimerRef.current = null;
      }
      if (targetId && lastTypingEmitRef.current > 0) {
        lastTypingEmitRef.current = 0;
        sendEvent({ type: "typing:stop", target_user_id: targetId });
      }
    },
    [sendEvent]
  );

  // Update URL state when selected user changes
  const handleSelectUser = (userId: number | null) => {
    if (selectedUserId && selectedUserId !== userId) {
      stopTypingNow(selectedUserId);
    }
    setSelectedUserId(userId);
    setSendErrorMessage(null);
    setReplyingTo(null);
    setShowChatOptions(false);
    if (typeof window !== "undefined") {
      if (userId) {
        window.history.replaceState(null, "", `/direct?userId=${userId}`);
      } else {
        window.history.replaceState(null, "", "/direct");
      }
    }
  };

  // 1. Fetch conversation list (polling disabled when WebSocket is connected)
  const {
    data: conversations = [],
    isLoading: loadingConversations,
  } = useQuery<Conversation[]>({
    queryKey: ["conversations"],
    queryFn: async () => {
      const { data } = await api.get("/messages/conversations");
      return data;
    },
    enabled: isAuthenticated,
    refetchInterval: wsStatus === "connected" ? false : 15_000,
  });

  // 2. Fetch active conversation details & messages (polling disabled when WebSocket is connected)
  const {
    data: activeChat,
    isLoading: loadingActiveChat,
    isError: isChatError,
    error: chatError,
    refetch: refetchActiveChat,
  } = useQuery<ConversationDetail>({
    queryKey: ["chat", selectedUserId],
    queryFn: async () => {
      if (!selectedUserId) throw new Error("No user selected");
      const { data } = await api.get(`/messages/user/${selectedUserId}`);
      return data;
    },
    enabled: isAuthenticated && !!selectedUserId,
    refetchInterval: wsStatus === "connected" ? false : 15_000,
  });

  // Query online presence for visible partners when conversations load
  useEffect(() => {
    if (wsStatus !== "connected") return;
    const ids = conversations.map((c) => c.other_user.id);
    if (selectedUserId && !ids.includes(selectedUserId)) {
      ids.push(selectedUserId);
    }
    if (ids.length > 0) {
      sendEvent({ type: "presence:query", user_ids: ids });
    }
  }, [wsStatus, conversations, selectedUserId, sendEvent]);

  // Clear unread badge on the active chat when fetched via REST
  useEffect(() => {
    if (!selectedUserId || !activeChat || activeChat.is_blocked_by_me) return;
    queryClient.setQueryData<Conversation[]>(["conversations"], (old) => {
      if (!old) return old;
      return old.map((c) =>
        c.other_user.id === selectedUserId && c.unread_count > 0
          ? { ...c, unread_count: 0 }
          : c
      );
    });
    queryClient.invalidateQueries({ queryKey: ["unread-messages-count"] });
  }, [selectedUserId, activeChat?.conversation_id, activeChat?.is_blocked_by_me, queryClient]);

  // Subscribe to real-time WS events specific to the open chat
  useEffect(() => {
    return subscribe((event) => {
      if (event.type === "message:new" && selectedUserId) {
        const msg = event.message as Message | undefined;
        if (
          msg &&
          msg.sender_id === selectedUserId &&
          !activeChat?.is_blocked_by_me &&
          (event.conversation_id || msg.conversation_id)
        ) {
          sendEvent({
            type: "message:read",
            conversation_id: event.conversation_id || msg.conversation_id,
          });
        }
      }

      if (event.type === "message:error" && event.client_temp_id) {
        const failedTempId = String(event.client_temp_id);
        queryClient.setQueryData<ConversationDetail>(["chat", selectedUserId], (old) => {
          if (!old) return old;
          return {
            ...old,
            messages: old.messages.filter(
              (m) => (m as OptimisticMessage).client_temp_id !== failedTempId
            ),
          };
        });
        setSendErrorMessage(
          event.detail || "Mesaj gönderilemedi. Lütfen tekrar deneyin."
        );
      }
    });
  }, [subscribe, selectedUserId, activeChat?.is_blocked_by_me, sendEvent, queryClient]);

  // Cleanup typing timer on unmount
  useEffect(() => {
    return () => {
      if (typingStopTimerRef.current) {
        clearTimeout(typingStopTimerRef.current);
      }
    };
  }, []);

  // 3. Search users for new chat modal
  const { data: searchResults = [], isLoading: loadingSearch } = useQuery<User[]>({
    queryKey: ["search-users-dm", debouncedSearch],
    queryFn: async () => {
      if (!debouncedSearch) return [];
      const { data } = await api.get(
        `/follows/search?q=${encodeURIComponent(debouncedSearch)}&limit=15`
      );
      return data.users || [];
    },
    enabled: showNewChatModal && debouncedSearch.length >= 1,
  });

  // 4. Suggested friends/following for modal when search is empty
  const { data: suggestedFriends = [] } = useQuery<User[]>({
    queryKey: ["dm-suggestions"],
    queryFn: async () => {
      try {
        const { data: friendsData } = await api.get("/follows/me/friends?limit=15");
        if (friendsData.users && friendsData.users.length > 0) {
          return friendsData.users;
        }
        const { data: folData } = await api.get("/follows/me/following?limit=15");
        return folData.users || [];
      } catch {
        return [];
      }
    },
    enabled: showNewChatModal && debouncedSearch.length === 0,
  });

  // Block mutation
  const blockMutation = useMutation({
    mutationFn: async (targetId: number) => {
      const { data } = await api.post<BlockResponse>(`/users/id/${targetId}/block`);
      return data;
    },
    onSuccess: () => {
      setShowChatOptions(false);
      queryClient.invalidateQueries({ queryKey: ["chat", selectedUserId] });
      queryClient.invalidateQueries({ queryKey: ["conversations"] });
    },
  });

  // Unblock mutation
  const unblockMutation = useMutation({
    mutationFn: async (targetId: number) => {
      const { data } = await api.post<BlockResponse>(`/users/id/${targetId}/unblock`);
      return data;
    },
    onSuccess: () => {
      setShowChatOptions(false);
      queryClient.invalidateQueries({ queryKey: ["chat", selectedUserId] });
      queryClient.invalidateQueries({ queryKey: ["conversations"] });
    },
  });

  // Smart auto-scroll: instant when switching chats, smooth when new message arrives
  const isTypingInActive = !!(selectedUserId && typingUsers[selectedUserId]);
  useEffect(() => {
    if (!selectedUserId) return;
    const isChatSwitch = prevChatKeyRef.current !== selectedUserId;
    prevChatKeyRef.current = selectedUserId;
    messagesEndRef.current?.scrollIntoView({
      behavior: isChatSwitch ? "auto" : "smooth",
    });
  }, [selectedUserId, activeChat?.messages?.length, isTypingInActive]);

  // REST fallback send mutation (used only when WebSocket is disconnected)
  const sendMutation = useMutation({
    mutationFn: async ({ text, replyToId }: { text: string; replyToId?: number | null }) => {
      if (!selectedUserId) throw new Error("No user selected");
      const { data } = await api.post<SendMessageResponse>(
        `/messages/user/${selectedUserId}`,
        {
          content: text,
          reply_to_id: replyToId || null,
        }
      );
      return data;
    },
    onSuccess: (data) => {
      setInputText("");
      setReplyingTo(null);
      setSendErrorMessage(null);
      queryClient.setQueryData<ConversationDetail>(["chat", selectedUserId], (old) => {
        if (!old) return old;
        const exists = old.messages.some((m) => m.id === data.message.id);
        return {
          ...old,
          conversation_id: old.conversation_id ?? data.message.conversation_id,
          is_mutual: data.is_mutual,
          has_replied: data.has_replied,
          is_unlimited: data.is_unlimited,
          messages_left: data.messages_left,
          messages: exists ? old.messages : [...old.messages, data.message],
        };
      });
      queryClient.invalidateQueries({ queryKey: ["conversations"] });
      queryClient.invalidateQueries({ queryKey: ["unread-messages-count"] });
    },
    onError: (err: any) => {
      const msg =
        err?.response?.data?.detail || "Mesaj gönderilemedi. Lütfen tekrar deneyin.";
      setSendErrorMessage(msg);
    },
  });

  const handleInputChange = (value: string) => {
    setInputText(value);
    if (sendErrorMessage) setSendErrorMessage(null);

    if (!selectedUserId || wsStatus !== "connected") return;
    if (!value.trim()) {
      stopTypingNow(selectedUserId);
      return;
    }

    const now = Date.now();
    if (now - lastTypingEmitRef.current > 2000) {
      lastTypingEmitRef.current = now;
      sendEvent({ type: "typing:start", target_user_id: selectedUserId });
    }
    if (typingStopTimerRef.current) {
      clearTimeout(typingStopTimerRef.current);
    }
    typingStopTimerRef.current = setTimeout(() => {
      stopTypingNow(selectedUserId);
    }, 2200);
  };

  const handleSendMessage = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = inputText.trim();
    if (!clean || !selectedUserId || !currentUser || sendMutation.isPending) return;
    if (activeChat?.messages_left === 0 && !activeChat?.is_unlimited) return;
    if (activeChat?.is_blocked_by_me || activeChat?.is_blocked_by_other) return;

    setSendErrorMessage(null);
    stopTypingNow(selectedUserId);

    const replyTarget = replyingTo;

    if (wsStatus === "connected") {
      const tempId = `temp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const optimisticMsg: OptimisticMessage = {
        id: -Date.now(),
        client_temp_id: tempId,
        is_pending: true,
        conversation_id: activeChat?.conversation_id || 0,
        sender_id: currentUser.id,
        recipient_id: selectedUserId,
        content: clean,
        is_read: false,
        created_at: new Date().toISOString(),
        sender: currentUser,
        reply_to_id: replyTarget?.id || null,
        reply_to: replyTarget
          ? {
              id: replyTarget.id,
              sender_id: replyTarget.sender_id,
              content: replyTarget.content.slice(0, 200),
            }
          : null,
      };

      const sent = sendEvent({
        type: "message:send",
        target_user_id: selectedUserId,
        content: clean,
        reply_to_id: replyTarget?.id || null,
        client_temp_id: tempId,
      });

      if (sent) {
        queryClient.setQueryData<ConversationDetail>(["chat", selectedUserId], (old) => {
          if (!old) return old;
          return {
            ...old,
            messages: [...old.messages, optimisticMsg],
          };
        });
        setInputText("");
        setReplyingTo(null);
        return;
      }
    }

    sendMutation.mutate({
      text: clean,
      replyToId: replyTarget?.id || null,
    });
  };

  if (!isAuthenticated) {
    return (
      <div className="max-w-md mx-auto py-20 px-4 text-center select-none">
        <div className="w-16 h-16 bg-blue-50 dark:bg-blue-950/40 text-blue-500 rounded-full flex items-center justify-center mx-auto mb-4">
          <Send size={28} />
        </div>
        <h2 className="text-xl font-bold dark:text-white mb-2">Direkt Mesajlar</h2>
        <p className="text-sm text-gray-500 dark:text-gray-400 mb-6">
          Arkadaşlarınızla ve diğer kullanıcılarla mesajlaşmak için lütfen giriş yapın.
        </p>
        <Link
          href="/login"
          className="inline-block px-6 py-2.5 bg-blue-500 hover:bg-blue-600 text-white font-semibold rounded-xl text-sm transition"
        >
          Giriş Yap
        </Link>
      </div>
    );
  }

  const isUnlimited =
    activeChat?.is_unlimited || activeChat?.is_mutual || activeChat?.has_replied;
  const isQuotaLocked = !isUnlimited && activeChat?.messages_left === 0;
  const isBlockedByMe = activeChat?.is_blocked_by_me;
  const isBlockedByOther = activeChat?.is_blocked_by_other;
  const activeOnline = !!(selectedUserId && onlineUserIds.has(selectedUserId));

  return (
    <div
      className={`fixed top-14 left-0 right-0 md:top-0 md:bottom-0 md:left-60 lg:left-64 md:p-4 lg:p-6 z-20 ${
        selectedUserId ? "bottom-0" : "bottom-14"
      }`}
    >
      <div className="max-w-5xl w-full h-full mx-auto bg-white dark:bg-gray-900 md:border border-gray-200 dark:border-gray-800 md:rounded-2xl shadow-sm overflow-hidden flex">
        {/* ── LEFT COLUMN: Conversations List ── */}
        <aside
          className={`w-full md:w-[320px] lg:w-[340px] flex-shrink-0 border-r border-gray-200 dark:border-gray-800 flex flex-col h-full ${
            selectedUserId ? "hidden md:flex" : "flex"
          }`}
        >
          {/* Fixed-height Header */}
          <div className="h-16 px-4 border-b border-gray-100 dark:border-gray-800 flex items-center justify-between flex-shrink-0">
            <div className="flex items-center gap-2 min-w-0">
              <h2 className="font-bold text-base dark:text-white truncate">
                {currentUser?.username || "Mesajlar"}
              </h2>
              {wsStatus === "connected" ? (
                <span
                  className="w-2 h-2 rounded-full bg-emerald-500 flex-shrink-0"
                  title="Canlı bağlantı aktif"
                />
              ) : (
                <span
                  className="inline-flex items-center gap-1 text-[10px] font-medium text-amber-600 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/40 px-1.5 py-0.5 rounded-full flex-shrink-0"
                  title="Yeniden bağlanıyor..."
                >
                  <WifiOff size={10} />
                  <span>Bağlanıyor</span>
                </span>
              )}
            </div>
            <button
              onClick={() => {
                setShowNewChatModal(true);
                setUserSearchQuery("");
                setSendErrorMessage(null);
              }}
              className="p-2 text-gray-600 dark:text-gray-300 hover:text-black dark:hover:text-white hover:bg-gray-100 dark:hover:bg-gray-800 rounded-xl transition flex-shrink-0"
              title="Yeni Sohbet Başlat"
              aria-label="Yeni Sohbet Başlat"
            >
              <Edit size={18} />
            </button>
          </div>

          {/* Conversations Scroll Area */}
          <div className="flex-1 overflow-y-auto divide-y divide-gray-100 dark:divide-gray-800/60">
            {loadingConversations ? (
              <div className="p-4 space-y-3">
                {[...Array(5)].map((_, i) => (
                  <div key={i} className="flex items-center gap-3 h-[56px] animate-pulse">
                    <div className="w-12 h-12 bg-gray-200 dark:bg-gray-800 rounded-full flex-shrink-0" />
                    <div className="flex-1 space-y-2">
                      <div className="h-3.5 bg-gray-200 dark:bg-gray-800 rounded w-1/3" />
                      <div className="h-2.5 bg-gray-200 dark:bg-gray-800 rounded w-2/3" />
                    </div>
                  </div>
                ))}
              </div>
            ) : conversations.length === 0 ? (
              <div className="p-8 text-center text-gray-400">
                <MessageSquare size={36} className="mx-auto mb-2 opacity-30 text-blue-500" />
                <p className="text-sm font-semibold dark:text-white">Henüz Sohbet Yok</p>
                <p className="text-xs text-gray-500 mt-1 mb-4">
                  Yeni bir sohbet başlatmak için yukarıdaki kalem butonuna tıklayın.
                </p>
                <button
                  onClick={() => setShowNewChatModal(true)}
                  className="px-4 py-2 bg-blue-500 hover:bg-blue-600 text-white text-xs font-semibold rounded-xl transition"
                >
                  Yeni Mesaj Gönder
                </button>
              </div>
            ) : (
              conversations.map((conv) => {
                const isSelected = selectedUserId === conv.other_user.id;
                const convUnlimited =
                  conv.is_unlimited || conv.is_mutual || conv.has_replied;
                const isOnline = onlineUserIds.has(conv.other_user.id);
                const isTyping = !!typingUsers[conv.other_user.id];

                return (
                  <div
                    key={conv.id}
                    onClick={() => handleSelectUser(conv.other_user.id)}
                    className={`h-[72px] flex items-center gap-3 px-3.5 cursor-pointer transition select-none ${
                      isSelected
                        ? "bg-blue-50 dark:bg-blue-950/30"
                        : "hover:bg-gray-50 dark:hover:bg-gray-800/40"
                    }`}
                  >
                    <div className="relative flex-shrink-0">
                      <div className="w-12 h-12 rounded-full overflow-hidden bg-gradient-to-br from-purple-500 to-pink-500">
                        {conv.other_user.avatar_url ? (
                          <Image
                            src={resolveMediaUrl(conv.other_user.avatar_url)}
                            alt={conv.other_user.username}
                            width={48}
                            height={48}
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center text-white font-bold text-base">
                            {conv.other_user.username[0]?.toUpperCase()}
                          </div>
                        )}
                      </div>
                      {isOnline && !conv.is_blocked_by_me && (
                        <span className="absolute bottom-0 right-0 w-3.5 h-3.5 rounded-full bg-emerald-500 ring-2 ring-white dark:ring-gray-900" />
                      )}
                    </div>

                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2 mb-0.5">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <p className="font-semibold text-sm dark:text-white truncate">
                            {conv.other_user.username}
                          </p>
                          <PremiumBadge isPremium={conv.other_user.is_premium} size="xs" />
                          {conv.is_mutual && (
                            <span className="text-[10px] bg-purple-100 dark:bg-purple-950/60 text-purple-600 dark:text-purple-300 px-1.5 py-0.5 rounded-full font-medium flex-shrink-0">
                              Arkadaşlar
                            </span>
                          )}
                          {conv.is_blocked_by_me && (
                            <span className="text-[10px] bg-red-100 dark:bg-red-950/60 text-red-600 dark:text-red-300 px-1.5 py-0.5 rounded-full font-medium flex-shrink-0">
                              Engellendi
                            </span>
                          )}
                        </div>
                        <span className="text-[10px] text-gray-400 flex-shrink-0">
                          {formatTimeAgo(conv.last_message_at)}
                        </span>
                      </div>

                      <div className="flex items-center justify-between gap-1.5">
                        <p
                          className={`text-xs truncate ${
                            isTyping
                              ? "text-blue-500 font-medium"
                              : conv.unread_count > 0
                              ? "font-bold text-gray-900 dark:text-white"
                              : "text-gray-500 dark:text-gray-400"
                          }`}
                        >
                          {isTyping
                            ? "yazıyor..."
                            : conv.last_message_text || "Sohbet başladı"}
                        </p>
                        {conv.unread_count > 0 && (
                          <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-blue-500 text-white text-[10px] font-bold flex items-center justify-center flex-shrink-0">
                            {conv.unread_count > 99 ? "99+" : conv.unread_count}
                          </span>
                        )}
                        {!convUnlimited &&
                          conv.messages_left !== null &&
                          !conv.is_blocked_by_me && (
                            <span
                              className={`text-[9px] px-1.5 py-0.5 rounded-full flex-shrink-0 font-medium ${
                                conv.messages_left === 0
                                  ? "bg-red-100 text-red-600 dark:bg-red-950/40 dark:text-red-400"
                                  : "bg-amber-100 text-amber-700 dark:bg-amber-950/40 dark:text-amber-400"
                              }`}
                            >
                              {conv.messages_left === 0
                                ? "Kilitli"
                                : `${conv.messages_left}/3 Hak`}
                            </span>
                          )}
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </aside>

        {/* ── RIGHT COLUMN: Active Chat ── */}
        <section
          className={`flex-1 min-w-0 flex flex-col h-full bg-gray-50/50 dark:bg-gray-950/40 relative ${
            !selectedUserId ? "hidden md:flex" : "flex"
          }`}
        >
          {selectedUserId ? (
            loadingActiveChat && !activeChat ? (
              <div className="flex-1 flex flex-col justify-between h-full">
                <div className="h-16 px-4 bg-white dark:bg-gray-900 border-b border-gray-100 dark:border-gray-800 flex items-center gap-3 flex-shrink-0">
                  <div className="w-10 h-10 rounded-full bg-gray-200 dark:bg-gray-800 animate-pulse" />
                  <div className="space-y-1.5">
                    <div className="h-4 w-28 bg-gray-200 dark:bg-gray-800 rounded animate-pulse" />
                    <div className="h-3 w-16 bg-gray-200 dark:bg-gray-800 rounded animate-pulse" />
                  </div>
                </div>
                <div className="flex flex-col items-center justify-center p-8 text-gray-400 flex-1">
                  <Loader2 size={32} className="animate-spin text-blue-500 mb-2" />
                  <p className="text-xs">Sohbet yükleniyor...</p>
                </div>
                <div className="h-16 px-4 bg-white dark:bg-gray-900 border-t border-gray-100 dark:border-gray-800 flex items-center flex-shrink-0">
                  <div className="h-10 w-full bg-gray-100 dark:bg-gray-800 rounded-xl animate-pulse" />
                </div>
              </div>
            ) : isChatError ? (
              <div className="m-auto text-center p-8 max-w-sm">
                <div className="w-14 h-14 rounded-full bg-red-50 dark:bg-red-950/40 text-red-500 flex items-center justify-center mx-auto mb-3">
                  <AlertCircle size={28} />
                </div>
                <h3 className="font-bold text-sm dark:text-white mb-1">
                  Sohbet Yüklenemedi
                </h3>
                <p className="text-xs text-gray-400 mb-4">
                  {(chatError as any)?.response?.data?.detail ||
                    "Kullanıcı sohbeti yüklenirken bir sorun oluştu."}
                </p>
                <div className="flex items-center justify-center gap-2">
                  <button
                    onClick={() => refetchActiveChat()}
                    className="px-4 py-2 bg-blue-500 hover:bg-blue-600 text-white rounded-xl text-xs font-semibold flex items-center gap-1.5 transition"
                  >
                    <RefreshCw size={13} />
                    <span>Tekrar Dene</span>
                  </button>
                  <button
                    onClick={() => handleSelectUser(null)}
                    className="px-4 py-2 bg-gray-200 dark:bg-gray-800 hover:bg-gray-300 dark:hover:bg-gray-700 text-gray-700 dark:text-gray-200 rounded-xl text-xs font-semibold transition"
                  >
                    Geri Dön
                  </button>
                </div>
              </div>
            ) : activeChat ? (
              <>
                {/* Fixed-height Chat Header */}
                <div className="h-16 px-4 bg-white dark:bg-gray-900 border-b border-gray-100 dark:border-gray-800 flex items-center justify-between gap-2 relative z-10 flex-shrink-0">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <button
                      onClick={() => handleSelectUser(null)}
                      className="md:hidden p-1.5 text-gray-500 hover:text-black dark:hover:text-white flex-shrink-0"
                      aria-label="Sohbet listesine dön"
                    >
                      <ArrowLeft size={18} />
                    </button>

                    <Link
                      href={`/profile/${activeChat.other_user.username}`}
                      className="flex items-center gap-2.5 group min-w-0"
                    >
                      <div className="relative flex-shrink-0">
                        <div className="w-10 h-10 rounded-full overflow-hidden bg-gradient-to-br from-purple-500 to-pink-500 ring-1 ring-gray-200 dark:ring-gray-700">
                          {activeChat.other_user.avatar_url ? (
                            <Image
                              src={resolveMediaUrl(activeChat.other_user.avatar_url)}
                              alt={activeChat.other_user.username}
                              width={40}
                              height={40}
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center text-white font-bold text-sm">
                              {activeChat.other_user.username[0]?.toUpperCase()}
                            </div>
                          )}
                        </div>
                        {activeOnline && !isBlockedByMe && (
                          <span className="absolute bottom-0 right-0 w-3 h-3 rounded-full bg-emerald-500 ring-2 ring-white dark:ring-gray-900" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <p className="font-bold text-sm dark:text-white group-hover:underline truncate inline-flex items-center gap-1 max-w-full">
                          <span className="truncate">{activeChat.other_user.username}</span>
                          <PremiumBadge isPremium={activeChat.other_user.is_premium} size="xs" />
                        </p>
                        <p className="text-[11px] text-gray-400 truncate">
                          {isTypingInActive ? (
                            <span className="text-blue-500 font-medium">yazıyor...</span>
                          ) : activeOnline && !isBlockedByMe ? (
                            <span className="text-emerald-500 font-medium">Çevrimiçi</span>
                          ) : (
                            activeChat.other_user.full_name || "Instaclone kullanıcısı"
                          )}
                        </p>
                      </div>
                    </Link>
                  </div>

                  {/* Header Actions & Status */}
                  <div className="flex items-center gap-2 flex-shrink-0">
                    {isBlockedByMe ? (
                      <div className="flex items-center gap-1.5 px-2.5 py-1 bg-red-50 dark:bg-red-950/40 text-red-600 dark:text-red-400 rounded-full text-xs font-semibold border border-red-200 dark:border-red-900/50 whitespace-nowrap">
                        <Ban size={13} />
                        <span className="hidden sm:inline">Engellediniz</span>
                      </div>
                    ) : isBlockedByOther ? (
                      <div className="flex items-center gap-1.5 px-2.5 py-1 bg-red-50 dark:bg-red-950/40 text-red-600 dark:text-red-400 rounded-full text-xs font-semibold border border-red-200 dark:border-red-900/50 whitespace-nowrap">
                        <ShieldAlert size={13} />
                        <span className="hidden sm:inline">Engellendiniz</span>
                      </div>
                    ) : isUnlimited ? (
                      <div className="flex items-center gap-1.5 px-2.5 py-1 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400 rounded-full text-xs font-semibold border border-emerald-100 dark:border-emerald-900/50 whitespace-nowrap">
                        <Sparkles size={13} />
                        <span className="hidden sm:inline">
                          {activeChat.is_mutual ? "Karşılıklı Takip •" : "Açık •"}
                        </span>
                        <span>Süresiz</span>
                      </div>
                    ) : (
                      <div
                        className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold border whitespace-nowrap ${
                          activeChat.messages_left === 0
                            ? "bg-red-50 dark:bg-red-950/40 text-red-600 dark:text-red-400 border-red-200 dark:border-red-900/50"
                            : "bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-400 border-amber-200 dark:border-amber-900/50"
                        }`}
                      >
                        <AlertCircle size={13} />
                        <span>
                          {activeChat.messages_left === 0
                            ? "Limit Doldu"
                            : `${activeChat.messages_left}/3 Hak`}
                        </span>
                      </div>
                    )}

                    {/* Options Menu Toggle */}
                    <div ref={optionsMenuRef} className="relative">
                      <button
                        onClick={() => setShowChatOptions((prev) => !prev)}
                        className="p-1.5 text-gray-500 hover:text-gray-700 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800 rounded-lg transition"
                        aria-label="Sohbet seçenekleri"
                      >
                        <MoreVertical size={18} />
                      </button>

                      {showChatOptions && (
                        <div className="absolute right-0 top-full mt-1 w-48 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-xl shadow-lg py-1 z-50 animate-modal-in">
                          <Link
                            href={`/profile/${activeChat.other_user.username}`}
                            onClick={() => setShowChatOptions(false)}
                            className="block px-4 py-2 text-xs font-medium text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-700"
                          >
                            Profili Görüntüle
                          </Link>
                          {isBlockedByMe ? (
                            <button
                              onClick={() => unblockMutation.mutate(activeChat.other_user.id)}
                              disabled={unblockMutation.isPending}
                              className="w-full text-left px-4 py-2 text-xs font-semibold text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-950/30 flex items-center gap-2"
                            >
                              <Unlock size={14} />
                              <span>Engeli Kaldır</span>
                            </button>
                          ) : (
                            <button
                              onClick={() => {
                                if (
                                  confirm(
                                    `${activeChat.other_user.username} adlı kullanıcıyı engellemek istediğinize emin misiniz?`
                                  )
                                ) {
                                  blockMutation.mutate(activeChat.other_user.id);
                                }
                              }}
                              disabled={blockMutation.isPending}
                              className="w-full text-left px-4 py-2 text-xs font-semibold text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 flex items-center gap-2"
                            >
                              <Ban size={14} />
                              <span>Kullanıcıyı Engelle</span>
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                {/* Message List */}
                <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
                  {isBlockedByMe && (
                    <div className="p-4 rounded-2xl border border-red-200 dark:border-red-900 bg-red-50/80 dark:bg-red-950/30 text-center space-y-2">
                      <div className="w-10 h-10 rounded-full bg-red-100 dark:bg-red-900/50 text-red-600 flex items-center justify-center mx-auto">
                        <Ban size={20} />
                      </div>
                      <h4 className="font-bold text-sm text-red-700 dark:text-red-300">
                        Bu kullanıcıyı engellediniz
                      </h4>
                      <p className="text-xs text-red-600/90 dark:text-red-400 max-w-sm mx-auto">
                        Engeli kaldırana kadar bu kullanıcının mesajlarını okuyamaz ve yeni mesaj
                        gönderemezsiniz.
                      </p>
                      <button
                        onClick={() => unblockMutation.mutate(activeChat.other_user.id)}
                        disabled={unblockMutation.isPending}
                        className="inline-flex items-center gap-1.5 px-4 py-2 bg-red-600 hover:bg-red-700 text-white text-xs font-semibold rounded-xl transition shadow-sm mt-1"
                      >
                        <Unlock size={14} />
                        <span>Engeli Kaldır</span>
                      </button>
                    </div>
                  )}

                  {isBlockedByOther && !isBlockedByMe && (
                    <div className="p-4 rounded-2xl border border-gray-200 dark:border-gray-800 bg-gray-100 dark:bg-gray-800/60 text-center space-y-1.5">
                      <div className="w-10 h-10 rounded-full bg-gray-200 dark:bg-gray-700 text-gray-600 dark:text-gray-300 flex items-center justify-center mx-auto">
                        <ShieldAlert size={20} />
                      </div>
                      <h4 className="font-bold text-sm text-gray-800 dark:text-gray-200">
                        Mesaj Gönderilemiyor
                      </h4>
                      <p className="text-xs text-gray-500 dark:text-gray-400 max-w-sm mx-auto">
                        Bu kullanıcı tarafından engellendiğiniz için mesaj gönderemezsiniz.
                      </p>
                    </div>
                  )}

                  {!isUnlimited && !isBlockedByMe && !isBlockedByOther && (
                    <div
                      className={`p-3 rounded-xl border text-xs flex items-start gap-2.5 ${
                        activeChat.messages_left === 0
                          ? "bg-red-50 dark:bg-red-950/30 border-red-200 dark:border-red-900 text-red-700 dark:text-red-300"
                          : "bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-900 text-amber-800 dark:text-amber-300"
                      }`}
                    >
                      <ShieldAlert size={16} className="flex-shrink-0 mt-0.5" />
                      <div>
                        <p className="font-semibold">
                          {activeChat.messages_left === 0
                            ? "3 Mesaj Sınırına Ulaştınız"
                            : `Takipleşmediğiniz Kullanıcı (Kalan: ${activeChat.messages_left}/3 Mesaj)`}
                        </p>
                        <p className="mt-0.5 opacity-90">
                          {activeChat.messages_left === 0
                            ? "Karşı taraf mesajınıza yanıt verdiğinde veya karşılıklı takipleştiğinizde sohbet süresiz olarak açılacaktır."
                            : "Karşı taraf yanıt verene veya takipleşene kadar en fazla 3 mesaj gönderebilirsiniz."}
                        </p>
                      </div>
                    </div>
                  )}

                  {!isBlockedByMe && activeChat.messages.length === 0 ? (
                    <div className="py-16 text-center text-gray-400">
                      <div className="w-14 h-14 rounded-full bg-blue-50 dark:bg-blue-950/30 text-blue-500 flex items-center justify-center mx-auto mb-3">
                        <Send size={24} />
                      </div>
                      <p className="font-semibold text-sm dark:text-white">
                        {activeChat.other_user.username} ile sohbeti başlatın
                      </p>
                      <p className="text-xs text-gray-500 mt-1 max-w-xs mx-auto">
                        İlk mesajınızı yazarak gerçek zamanlı iletişime geçin.
                      </p>
                    </div>
                  ) : (
                    !isBlockedByMe &&
                    activeChat.messages.map((msg) => {
                      const optMsg = msg as OptimisticMessage;
                      const isMine = msg.sender_id === currentUser?.id;
                      return (
                        <div
                          key={optMsg.client_temp_id || msg.id}
                          className={`flex items-end gap-2 group ${
                            isMine ? "justify-end" : "justify-start"
                          }`}
                        >
                          {!isMine && (
                            <div className="w-7 h-7 rounded-full overflow-hidden bg-gradient-to-br from-purple-500 to-pink-500 flex-shrink-0 mb-1">
                              {activeChat.other_user.avatar_url ? (
                                <Image
                                  src={resolveMediaUrl(activeChat.other_user.avatar_url)}
                                  alt={activeChat.other_user.username}
                                  width={28}
                                  height={28}
                                  className="w-full h-full object-cover"
                                />
                              ) : (
                                <div className="w-full h-full flex items-center justify-center text-white text-xs font-bold">
                                  {activeChat.other_user.username[0]?.toUpperCase()}
                                </div>
                              )}
                            </div>
                          )}

                          {isMine && !isQuotaLocked && !isBlockedByOther && !optMsg.is_pending && (
                            <button
                              onClick={() => setReplyingTo(msg)}
                              className="opacity-0 group-hover:opacity-100 p-1.5 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 transition flex-shrink-0"
                              title="Yanıtla"
                            >
                              <Reply size={14} />
                            </button>
                          )}

                          <div
                            className={`min-w-[110px] max-w-[75%] sm:max-w-[420px] px-3.5 py-2.5 rounded-2xl text-[14px] leading-5 shadow-sm [overflow-wrap:anywhere] ${
                              isMine
                                ? "bg-blue-500 text-white rounded-br-sm"
                                : "bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100 border border-gray-100 dark:border-gray-700 rounded-bl-sm"
                            } ${optMsg.is_pending ? "opacity-75" : ""}`}
                          >
                            {msg.reply_to && (
                              <div
                                className={`mb-1.5 p-1.5 px-2.5 rounded-lg text-xs border-l-2 ${
                                  isMine
                                    ? "bg-blue-600/60 border-white/80 text-blue-100"
                                    : "bg-gray-100 dark:bg-gray-700/60 border-blue-500 text-gray-600 dark:text-gray-300"
                                }`}
                              >
                                <p className="font-semibold text-[11px] opacity-90">
                                  {msg.reply_to.sender_id === currentUser?.id
                                    ? "Sen"
                                    : activeChat.other_user.username}
                                </p>
                                <p className="truncate">{msg.reply_to.content}</p>
                              </div>
                            )}

                            <p className="whitespace-pre-wrap">{msg.content}</p>
                            <div
                              className={`flex items-center justify-end gap-1 text-[10px] mt-1 ${
                                isMine ? "text-blue-100" : "text-gray-400"
                              }`}
                            >
                              <span>{formatMessageTime(msg.created_at)}</span>
                              {isMine && (
                                <span>
                                  {optMsg.is_pending ? (
                                    <Loader2 size={11} className="animate-spin" />
                                  ) : msg.is_read ? (
                                    <CheckCheck size={13} className="text-white" />
                                  ) : (
                                    <Check size={13} />
                                  )}
                                </span>
                              )}
                            </div>
                          </div>

                          {!isMine && !isQuotaLocked && !isBlockedByOther && (
                            <button
                              onClick={() => setReplyingTo(msg)}
                              className="opacity-0 group-hover:opacity-100 p-1.5 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 transition flex-shrink-0"
                              title="Yanıtla"
                            >
                              <Reply size={14} />
                            </button>
                          )}
                        </div>
                      );
                    })
                  )}

                  {isTypingInActive && !isBlockedByMe && (
                    <div className="flex items-end gap-2 justify-start animate-fade-in">
                      <div className="w-7 h-7 rounded-full overflow-hidden bg-gradient-to-br from-purple-500 to-pink-500 flex-shrink-0 mb-1">
                        {activeChat.other_user.avatar_url ? (
                          <Image
                            src={resolveMediaUrl(activeChat.other_user.avatar_url)}
                            alt={activeChat.other_user.username}
                            width={28}
                            height={28}
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center text-white text-xs font-bold">
                            {activeChat.other_user.username[0]?.toUpperCase()}
                          </div>
                        )}
                      </div>
                      <div className="px-3.5 py-2 rounded-2xl rounded-bl-sm bg-white dark:bg-gray-800 border border-gray-100 dark:border-gray-700 text-xs text-gray-500 dark:text-gray-400 flex items-center gap-1.5 shadow-sm">
                        <span className="flex gap-1">
                          <span className="w-1.5 h-1.5 rounded-full bg-gray-400 animate-bounce [animation-delay:0ms]" />
                          <span className="w-1.5 h-1.5 rounded-full bg-gray-400 animate-bounce [animation-delay:150ms]" />
                          <span className="w-1.5 h-1.5 rounded-full bg-gray-400 animate-bounce [animation-delay:300ms]" />
                        </span>
                      </div>
                    </div>
                  )}

                  <div ref={messagesEndRef} />
                </div>

                {/* Fixed Composer Area */}
                <div className="px-4 py-3 bg-white dark:bg-gray-900 border-t border-gray-100 dark:border-gray-800 flex-shrink-0">
                  {replyingTo && (
                    <div className="mb-2 p-2 bg-blue-50 dark:bg-blue-950/40 border-l-4 border-blue-500 rounded-r-xl flex items-center justify-between text-xs animate-slide-up">
                      <div className="min-w-0 flex-1 pr-2">
                        <p className="font-semibold text-blue-600 dark:text-blue-400 flex items-center gap-1">
                          <Reply size={12} />
                          <span>
                            {replyingTo.sender_id === currentUser?.id
                              ? "Kendinize yanıt veriyorsunuz"
                              : `${activeChat.other_user.username} kullanıcısına yanıt`}
                          </span>
                        </p>
                        <p className="text-gray-600 dark:text-gray-300 truncate">
                          {replyingTo.content}
                        </p>
                      </div>
                      <button
                        onClick={() => setReplyingTo(null)}
                        className="p-1 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 rounded-md"
                      >
                        <X size={14} />
                      </button>
                    </div>
                  )}

                  {sendErrorMessage && (
                    <div className="mb-2 p-2.5 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 rounded-xl text-xs text-red-600 dark:text-red-400 flex items-center justify-between animate-fade-in">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <AlertCircle size={14} className="flex-shrink-0" />
                        <span className="truncate">{sendErrorMessage}</span>
                      </div>
                      <button
                        onClick={() => setSendErrorMessage(null)}
                        className="p-1 hover:text-red-800 text-red-400"
                      >
                        <X size={14} />
                      </button>
                    </div>
                  )}

                  {isBlockedByMe ? (
                    <div className="h-10 px-3 bg-red-50 dark:bg-red-950/30 rounded-xl text-center text-xs text-red-600 dark:text-red-400 font-medium flex items-center justify-center gap-2">
                      <Ban size={16} />
                      <span>
                        Bu kullanıcıyı engellediniz. Mesaj göndermek için engeli kaldırın.
                      </span>
                    </div>
                  ) : isBlockedByOther ? (
                    <div className="h-10 px-3 bg-gray-100 dark:bg-gray-800 rounded-xl text-center text-xs text-gray-500 dark:text-gray-400 font-medium flex items-center justify-center gap-2">
                      <ShieldAlert size={16} />
                      <span>Bu kullanıcı sizi engellediği için mesaj gönderemezsiniz.</span>
                    </div>
                  ) : isQuotaLocked ? (
                    <div className="min-h-[40px] py-2 px-3 bg-gray-100 dark:bg-gray-800/80 rounded-xl text-center text-xs text-gray-500 dark:text-gray-400 flex items-center justify-center gap-2">
                      <ShieldAlert size={16} className="text-red-500 flex-shrink-0" />
                      <span>
                        Mesaj sınırına ulaşıldı (3/3). Karşı taraf yanıt verdiğinde sohbet süresiz açılacaktır.
                      </span>
                    </div>
                  ) : (
                    <form onSubmit={handleSendMessage} className="flex items-center gap-2">
                      <input
                        type="text"
                        placeholder={
                          replyingTo
                            ? "Yanıtınızı yazın..."
                            : !isUnlimited && activeChat.messages_left !== null
                            ? `Mesaj yaz... (${activeChat.messages_left} mesaj hakkı)`
                            : "Mesaj yaz..."
                        }
                        value={inputText}
                        onChange={(e) => handleInputChange(e.target.value)}
                        onBlur={() => stopTypingNow(selectedUserId)}
                        disabled={sendMutation.isPending}
                        className="flex-1 h-10 px-4 bg-gray-100 dark:bg-gray-800 rounded-xl text-sm outline-none focus:ring-2 focus:ring-blue-500 dark:text-white transition disabled:opacity-50"
                      />
                      <button
                        type="submit"
                        disabled={!inputText.trim() || sendMutation.isPending}
                        className="h-10 w-10 bg-blue-500 hover:bg-blue-600 disabled:opacity-40 disabled:cursor-not-allowed text-white rounded-xl transition shadow-sm flex items-center justify-center flex-shrink-0"
                        title="Gönder"
                        aria-label="Gönder"
                      >
                        {sendMutation.isPending ? (
                          <Loader2 size={18} className="animate-spin" />
                        ) : (
                          <Send size={18} />
                        )}
                      </button>
                    </form>
                  )}
                </div>
              </>
            ) : null
          ) : (
            <div className="m-auto text-center p-8 select-none">
              <div className="w-20 h-20 rounded-full border-2 border-gray-300 dark:border-gray-700 flex items-center justify-center mx-auto mb-4 text-gray-400">
                <Send size={36} />
              </div>
              <h3 className="font-bold text-lg dark:text-white mb-1">Mesajlarınız</h3>
              <p className="text-xs text-gray-400 max-w-xs mx-auto mb-5">
                Arkadaşlarınıza ve takip ettiğiniz kişilere gerçek zamanlı özel mesajlar gönderin.
              </p>
              <button
                onClick={() => {
                  setShowNewChatModal(true);
                  setUserSearchQuery("");
                  setSendErrorMessage(null);
                }}
                className="px-5 py-2.5 bg-blue-500 hover:bg-blue-600 text-white font-semibold rounded-xl text-sm transition shadow-sm"
              >
                Mesaj Gönder
              </button>
            </div>
          )}
        </section>
      </div>

      {/* ── NEW CHAT SEARCH MODAL ── */}
      {showNewChatModal && (
        <ModalBackdrop onClose={() => setShowNewChatModal(false)}>
          <div className="bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-2xl max-w-sm w-full p-5 shadow-2xl animate-modal-in flex flex-col max-h-[80vh]">
            <div className="flex items-center justify-between pb-3 border-b border-gray-100 dark:border-gray-800 mb-3">
              <h3 className="font-bold text-base dark:text-white">Yeni Mesaj</h3>
              <button
                onClick={() => setShowNewChatModal(false)}
                className="p-1 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 rounded-lg"
              >
                <X size={18} />
              </button>
            </div>

            <div className="relative mb-3">
              <Search
                size={16}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400"
              />
              <input
                type="text"
                placeholder="Kullanıcı adı veya isim ara..."
                value={userSearchQuery}
                onChange={(e) => setUserSearchQuery(e.target.value)}
                autoFocus
                className="w-full pl-9 pr-3 py-2 bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-xl text-xs outline-none focus:ring-2 focus:ring-blue-500 dark:text-white"
              />
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-gray-100 dark:divide-gray-800 space-y-1">
              {loadingSearch ? (
                <div className="py-6 text-center text-xs text-gray-400 flex items-center justify-center gap-2">
                  <Loader2 size={16} className="animate-spin text-blue-500" />
                  <span>Yükleniyor...</span>
                </div>
              ) : debouncedSearch ? (
                searchResults.length > 0 ? (
                  searchResults
                    .filter((u) => u.id !== currentUser?.id)
                    .map((u) => (
                      <div
                        key={u.id}
                        onClick={() => {
                          handleSelectUser(u.id);
                          setShowNewChatModal(false);
                        }}
                        className="flex items-center gap-3 p-2.5 rounded-xl hover:bg-gray-50 dark:hover:bg-gray-800/60 cursor-pointer transition"
                      >
                        <div className="w-9 h-9 rounded-full overflow-hidden bg-gradient-to-br from-purple-500 to-pink-500 flex-shrink-0">
                          {u.avatar_url ? (
                            <Image
                              src={resolveMediaUrl(u.avatar_url)}
                              alt={u.username}
                              width={36}
                              height={36}
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center text-white text-xs font-bold">
                              {u.username[0]?.toUpperCase()}
                            </div>
                          )}
                        </div>
                        <div className="min-w-0">
                          <p className="font-semibold text-xs dark:text-white truncate inline-flex items-center gap-1">
                            <span>{u.username}</span>
                            <PremiumBadge isPremium={u.is_premium} size="xs" />
                          </p>
                          <p className="text-[10px] text-gray-400 truncate">
                            {u.full_name || "Instaclone kullanıcısı"}
                          </p>
                        </div>
                      </div>
                    ))
                ) : (
                  <div className="py-6 text-center text-xs text-gray-400">
                    Kullanıcı bulunamadı.
                  </div>
                )
              ) : suggestedFriends.length > 0 ? (
                <div>
                  <p className="text-[11px] font-semibold text-gray-400 px-2.5 py-1 mb-1">
                    Önerilen Arkadaşlar
                  </p>
                  {suggestedFriends
                    .filter((u) => u.id !== currentUser?.id)
                    .map((u) => (
                      <div
                        key={u.id}
                        onClick={() => {
                          handleSelectUser(u.id);
                          setShowNewChatModal(false);
                        }}
                        className="flex items-center gap-3 p-2.5 rounded-xl hover:bg-gray-50 dark:hover:bg-gray-800/60 cursor-pointer transition"
                      >
                        <div className="w-9 h-9 rounded-full overflow-hidden bg-gradient-to-br from-purple-500 to-pink-500 flex-shrink-0">
                          {u.avatar_url ? (
                            <Image
                              src={resolveMediaUrl(u.avatar_url)}
                              alt={u.username}
                              width={36}
                              height={36}
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center text-white text-xs font-bold">
                              {u.username[0]?.toUpperCase()}
                            </div>
                          )}
                        </div>
                        <div className="min-w-0">
                          <p className="font-semibold text-xs dark:text-white truncate inline-flex items-center gap-1">
                            <span>{u.username}</span>
                            <PremiumBadge isPremium={u.is_premium} size="xs" />
                          </p>
                          <p className="text-[10px] text-gray-400 truncate">
                            {u.full_name || "Instaclone kullanıcısı"}
                          </p>
                        </div>
                      </div>
                    ))}
                </div>
              ) : (
                <div className="py-6 text-center text-xs text-gray-400">
                  Mesaj göndermek için bir kullanıcı adı arayın.
                </div>
              )}
            </div>
          </div>
        </ModalBackdrop>
      )}
    </div>
  );
}

export default function DirectPage() {
  return (
    <Suspense
      fallback={
        <div className="max-w-5xl mx-auto py-12 text-center text-gray-400">
          Mesajlar yükleniyor...
        </div>
      }
    >
      <DirectContent />
    </Suspense>
  );
}
