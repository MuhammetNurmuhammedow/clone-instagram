"use client";

import { Suspense, useState, useEffect, useRef } from "react";
import { useSearchParams } from "next/navigation";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import Image from "next/image";
import Link from "next/link";
import {
  Send,
  Search,
  X,
  Edit,
  ArrowLeft,
  Check,
  CheckCheck,
  AlertCircle,
  ShieldAlert,
  MessageSquare,
  Sparkles,
  Loader2,
  RefreshCw,
  Reply,
  Ban,
  Unlock,
  MoreVertical,
} from "lucide-react";
import api, { resolveMediaUrl } from "@/lib/api";
import { useAuthStore } from "@/store/authStore";
import type {
  Conversation,
  ConversationDetail,
  Message,
  User,
  SendMessageResponse,
  BlockResponse,
} from "@/types";

function DirectContent() {
  const searchParams = useSearchParams();
  const rawUserId = searchParams.get("userId");
  const initialUserId =
    rawUserId && !isNaN(Number(rawUserId)) ? Number(rawUserId) : null;

  const queryClient = useQueryClient();
  const { user: currentUser, isAuthenticated } = useAuthStore();

  const [selectedUserId, setSelectedUserId] = useState<number | null>(initialUserId);
  const [inputText, setInputText] = useState("");
  const [replyingTo, setReplyingTo] = useState<Message | null>(null);
  const [sendErrorMessage, setSendErrorMessage] = useState<string | null>(null);
  const [showNewChatModal, setShowNewChatModal] = useState(false);
  const [showChatOptions, setShowChatOptions] = useState(false);
  const [userSearchQuery, setUserSearchQuery] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const messagesEndRef = useRef<HTMLDivElement>(null);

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
  }, [initialUserId]);

  // Update URL state when selected user changes
  const handleSelectUser = (userId: number | null) => {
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

  // 1. Fetch conversation list
  const {
    data: conversations = [],
    isLoading: loadingConversations,
    refetch: refetchConversations,
  } = useQuery<Conversation[]>({
    queryKey: ["conversations"],
    queryFn: async () => {
      const { data } = await api.get("/messages/conversations");
      return data;
    },
    enabled: isAuthenticated,
    refetchInterval: 5000,
  });

  // 2. Fetch active conversation details & messages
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
    refetchInterval: 3000,
  });

  // 3. Search users for new chat modal
  const { data: searchResults = [], isLoading: loadingSearch } = useQuery<User[]>({
    queryKey: ["search-users-dm", debouncedSearch],
    queryFn: async () => {
      if (!debouncedSearch) return [];
      const { data } = await api.get(`/follows/search?q=${encodeURIComponent(debouncedSearch)}&limit=15`);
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

  // Auto scroll to bottom when messages update
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [activeChat?.messages?.length]);

  // Send message mutation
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
      // Optimistically append message in activeChat cache
      queryClient.setQueryData(["chat", selectedUserId], (old: ConversationDetail | undefined) => {
        if (!old) {
          return {
            conversation_id: data.message.conversation_id,
            other_user: data.message.sender || activeChat?.other_user,
            is_mutual: data.is_mutual,
            has_replied: data.has_replied,
            is_unlimited: data.is_unlimited,
            messages_left: data.messages_left,
            is_blocked_by_me: false,
            is_blocked_by_other: false,
            messages: [data.message],
          };
        }
        return {
          ...old,
          is_mutual: data.is_mutual,
          has_replied: data.has_replied,
          is_unlimited: data.is_unlimited,
          messages_left: data.messages_left,
          messages: [...(old.messages || []), data.message],
        };
      });
      queryClient.invalidateQueries({ queryKey: ["conversations"] });
      queryClient.invalidateQueries({ queryKey: ["unread-messages-count"] });
    },
    onError: (err: any) => {
      const msg =
        err?.response?.data?.detail ||
        "Mesaj gönderilemedi. Lütfen tekrar deneyin.";
      setSendErrorMessage(msg);
    },
  });

  const handleSendMessage = (e: React.FormEvent) => {
    e.preventDefault();
    if (!inputText.trim() || sendMutation.isPending) return;
    if (activeChat?.messages_left === 0 && !activeChat?.is_unlimited) return;
    if (activeChat?.is_blocked_by_me || activeChat?.is_blocked_by_other) return;

    setSendErrorMessage(null);
    sendMutation.mutate({
      text: inputText.trim(),
      replyToId: replyingTo?.id || null,
    });
  };

  const timeAgo = (dateStr: string) => {
    const diff = Date.now() - new Date(dateStr).getTime();
    const mins = Math.floor(diff / 60000);
    if (mins < 1) return "şimdi";
    if (mins < 60) return `${mins}d`;
    const hrs = Math.floor(mins / 60);
    if (hrs < 24) return `${hrs}s`;
    return `${Math.floor(hrs / 24)}g`;
  };

  const formatMessageTime = (dateStr: string) => {
    const d = new Date(dateStr);
    return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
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

  const isUnlimited = activeChat?.is_unlimited || activeChat?.is_mutual || activeChat?.has_replied;
  const isQuotaLocked = !isUnlimited && activeChat?.messages_left === 0;
  const isBlockedByMe = activeChat?.is_blocked_by_me;
  const isBlockedByOther = activeChat?.is_blocked_by_other;

  return (
    <div
      className={`max-w-6xl mx-auto px-1 sm:px-4 py-1 sm:py-2 md:py-0 ${
        selectedUserId
          ? "h-[calc(100vh-4.25rem)] md:h-[calc(100vh-2rem)]"
          : "h-[calc(100vh-8.5rem)] md:h-[calc(100vh-2rem)]"
      }`}
    >
      <div className="bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-2xl shadow-sm overflow-hidden h-full flex">
        {/* ── LEFT COLUMN: Conversations List ── */}
        <aside
          className={`w-full md:w-80 lg:w-96 border-r border-gray-200 dark:border-gray-800 flex flex-col h-full ${
            selectedUserId ? "hidden md:flex" : "flex"
          }`}
        >
          {/* Header */}
          <div className="p-4 border-b border-gray-100 dark:border-gray-800 flex items-center justify-between">
            <h2 className="font-bold text-base dark:text-white truncate">
              {currentUser?.username || "Mesajlar"}
            </h2>
            <button
              onClick={() => {
                setShowNewChatModal(true);
                setUserSearchQuery("");
                setSendErrorMessage(null);
              }}
              className="p-2 text-gray-600 dark:text-gray-300 hover:text-black dark:hover:text-white hover:bg-gray-100 dark:hover:bg-gray-800 rounded-xl transition"
              title="Yeni Sohbet Başlat"
            >
              <Edit size={18} />
            </button>
          </div>

          {/* Conversations Scroll Area */}
          <div className="flex-1 overflow-y-auto divide-y divide-gray-100 dark:divide-gray-800/60">
            {loadingConversations ? (
              <div className="p-4 space-y-3">
                {[...Array(5)].map((_, i) => (
                  <div key={i} className="flex items-center gap-3 animate-pulse">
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
                const convUnlimited = conv.is_unlimited || conv.is_mutual || conv.has_replied;
                return (
                  <div
                    key={conv.id}
                    onClick={() => handleSelectUser(conv.other_user.id)}
                    className={`flex items-center gap-3 p-3.5 cursor-pointer transition select-none ${
                      isSelected
                        ? "bg-blue-50 dark:bg-blue-950/30"
                        : "hover:bg-gray-50 dark:hover:bg-gray-800/40"
                    }`}
                  >
                    <div className="relative w-12 h-12 rounded-full overflow-hidden bg-gradient-to-br from-purple-500 to-pink-500 flex-shrink-0">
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

                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between mb-0.5">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <p className="font-semibold text-sm dark:text-white truncate">
                            {conv.other_user.username}
                          </p>
                          {conv.is_mutual && (
                            <span className="text-[10px] bg-purple-100 dark:bg-purple-950/60 text-purple-600 dark:text-purple-300 px-1.5 py-0.2 rounded-full font-medium">
                              Arkadaşlar
                            </span>
                          )}
                          {conv.is_blocked_by_me && (
                            <span className="text-[10px] bg-red-100 dark:bg-red-950/60 text-red-600 dark:text-red-300 px-1.5 py-0.2 rounded-full font-medium">
                              Engellendi
                            </span>
                          )}
                        </div>
                        <span className="text-[10px] text-gray-400 flex-shrink-0">
                          {timeAgo(conv.last_message_at)}
                        </span>
                      </div>

                      <div className="flex items-center justify-between gap-1">
                        <p
                          className={`text-xs truncate ${
                            conv.unread_count > 0
                              ? "font-bold text-gray-900 dark:text-white"
                              : "text-gray-500 dark:text-gray-400"
                          }`}
                        >
                          {conv.last_message_text || "Sohbet başladı"}
                        </p>
                        {conv.unread_count > 0 && (
                          <span className="w-4 h-4 rounded-full bg-blue-500 text-white text-[10px] font-bold flex items-center justify-center flex-shrink-0">
                            {conv.unread_count}
                          </span>
                        )}
                        {!convUnlimited && conv.messages_left !== null && !conv.is_blocked_by_me && (
                          <span
                            className={`text-[9px] px-1.5 py-0.2 rounded-full flex-shrink-0 font-medium ${
                              conv.messages_left === 0
                                ? "bg-red-100 text-red-600 dark:bg-red-950/40 dark:text-red-400"
                                : "bg-amber-100 text-amber-700 dark:bg-amber-950/40 dark:text-amber-400"
                            }`}
                          >
                            {conv.messages_left === 0 ? "Kilitli" : `${conv.messages_left}/3 Hak`}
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
        <main
          className={`flex-1 flex flex-col h-full bg-gray-50/50 dark:bg-gray-950/40 relative ${
            !selectedUserId ? "hidden md:flex" : "flex"
          }`}
        >
          {selectedUserId ? (
            loadingActiveChat && !activeChat ? (
              <div className="flex-1 flex flex-col justify-between h-full">
                <div className="p-4 bg-white dark:bg-gray-900 border-b border-gray-100 dark:border-gray-800 flex items-center gap-3">
                  <div className="w-10 h-10 rounded-full bg-gray-200 dark:bg-gray-800 animate-pulse" />
                  <div className="space-y-1.5">
                    <div className="h-4 w-28 bg-gray-200 dark:bg-gray-800 rounded animate-pulse" />
                    <div className="h-3 w-16 bg-gray-200 dark:bg-gray-800 rounded animate-pulse" />
                  </div>
                </div>
                <div className="flex flex-col items-center justify-center p-8 text-gray-400">
                  <Loader2 size={32} className="animate-spin text-blue-500 mb-2" />
                  <p className="text-xs">Sohbet yükleniyor...</p>
                </div>
                <div className="p-3 bg-white dark:bg-gray-900 border-t border-gray-100 dark:border-gray-800">
                  <div className="h-10 bg-gray-100 dark:bg-gray-800 rounded-xl animate-pulse" />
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
                {/* Chat Header */}
                <div className="p-3.5 bg-white dark:bg-gray-900 border-b border-gray-100 dark:border-gray-800 flex items-center justify-between relative z-10">
                  <div className="flex items-center gap-3">
                    <button
                      onClick={() => handleSelectUser(null)}
                      className="md:hidden p-1.5 text-gray-500 hover:text-black dark:hover:text-white"
                    >
                      <ArrowLeft size={18} />
                    </button>

                    <Link
                      href={`/profile/${activeChat.other_user.username}`}
                      className="flex items-center gap-2.5 group"
                    >
                      <div className="w-10 h-10 rounded-full overflow-hidden bg-gradient-to-br from-purple-500 to-pink-500 flex-shrink-0 ring-1 ring-gray-200 dark:ring-gray-700">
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
                      <div>
                        <p className="font-bold text-sm dark:text-white group-hover:underline">
                          {activeChat.other_user.username}
                        </p>
                        <p className="text-[11px] text-gray-400">
                          {activeChat.other_user.full_name || "Instagram kullanıcısı"}
                        </p>
                      </div>
                    </Link>
                  </div>

                  {/* Header Actions & Status */}
                  <div className="flex items-center gap-2">
                    {/* Status Badge */}
                    {isBlockedByMe ? (
                      <div className="flex items-center gap-1.5 px-3 py-1 bg-red-50 dark:bg-red-950/40 text-red-600 dark:text-red-400 rounded-full text-xs font-semibold border border-red-200 dark:border-red-900/50">
                        <Ban size={13} />
                        <span>Engellediniz</span>
                      </div>
                    ) : isBlockedByOther ? (
                      <div className="flex items-center gap-1.5 px-3 py-1 bg-red-50 dark:bg-red-950/40 text-red-600 dark:text-red-400 rounded-full text-xs font-semibold border border-red-200 dark:border-red-900/50">
                        <ShieldAlert size={13} />
                        <span>Engellendiniz</span>
                      </div>
                    ) : isUnlimited ? (
                      <div className="flex items-center gap-1.5 px-3 py-1 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400 rounded-full text-xs font-semibold shadow-sm border border-emerald-100 dark:border-emerald-900/50">
                        <Sparkles size={13} />
                        <span className="hidden sm:inline">
                          {activeChat.is_mutual ? "Karşılıklı Takip" : "Yanıt Verildi"}
                        </span>
                        <span>• Süresiz Sohbet</span>
                      </div>
                    ) : (
                      <div
                        className={`flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold shadow-sm border ${
                          activeChat.messages_left === 0
                            ? "bg-red-50 dark:bg-red-950/40 text-red-600 dark:text-red-400 border-red-200 dark:border-red-900/50"
                            : "bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-400 border-amber-200 dark:border-amber-900/50"
                        }`}
                      >
                        <AlertCircle size={13} />
                        {activeChat.messages_left === 0 ? (
                          <span>3 Mesaj Limiti Doldu</span>
                        ) : (
                          <span>Kalan Mesaj: {activeChat.messages_left}/3</span>
                        )}
                      </div>
                    )}

                    {/* Options Menu Toggle */}
                    <div className="relative">
                      <button
                        onClick={() => setShowChatOptions(!showChatOptions)}
                        className="p-1.5 text-gray-500 hover:text-gray-700 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800 rounded-lg transition"
                      >
                        <MoreVertical size={18} />
                      </button>

                      {showChatOptions && (
                        <div className="absolute right-0 top-full mt-1 w-48 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-xl shadow-lg py-1 z-50 animate-in fade-in zoom-in-95">
                          <Link
                            href={`/profile/${activeChat.other_user.username}`}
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
                                if (confirm(`${activeChat.other_user.username} adlı kullanıcıyı engellemek istediğinize emin misiniz?`)) {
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
                <div className="flex-1 overflow-y-auto p-4 space-y-3">
                  {/* Blocked by ME banner */}
                  {isBlockedByMe && (
                    <div className="p-4 rounded-2xl border border-red-200 dark:border-red-900 bg-red-50/80 dark:bg-red-950/30 text-center space-y-2">
                      <div className="w-10 h-10 rounded-full bg-red-100 dark:bg-red-900/50 text-red-600 flex items-center justify-center mx-auto">
                        <Ban size={20} />
                      </div>
                      <h4 className="font-bold text-sm text-red-700 dark:text-red-300">
                        Bu kullanıcıyı engellediniz
                      </h4>
                      <p className="text-xs text-red-600/90 dark:text-red-400 max-w-sm mx-auto">
                        Engeli kaldırana kadar bu kullanıcının mesajlarını okuyamaz ve yeni mesaj gönderemezsiniz.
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

                  {/* Blocked by OTHER banner */}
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

                  {/* Non-mutual notice banner */}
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
                            : "Karşı taraf yanıt verene veya takipleşene kadar en fazla 3 mesaj gönderebilirsiniz. Yanıt geldiğinde süre/mesaj limiti kalkar."}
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
                        İlk mesajınızı yazarak iletişime geçin.
                      </p>
                    </div>
                  ) : !isBlockedByMe && (
                    activeChat.messages.map((msg) => {
                      const isMine = msg.sender_id === currentUser?.id;
                      return (
                        <div
                          key={msg.id}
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

                          {/* Reply trigger button (on hover) */}
                          {isMine && !isQuotaLocked && !isBlockedByOther && (
                            <button
                              onClick={() => setReplyingTo(msg)}
                              className="opacity-0 group-hover:opacity-100 p-1.5 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 transition"
                              title="Yanıtla"
                            >
                              <Reply size={14} />
                            </button>
                          )}

                          <div
                            className={`max-w-[75%] sm:max-w-[65%] px-4 py-2.5 rounded-2xl text-sm leading-relaxed shadow-sm ${
                              isMine
                                ? "bg-blue-500 text-white rounded-br-xs"
                                : "bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100 border border-gray-100 dark:border-gray-700 rounded-bl-xs"
                            }`}
                          >
                            {/* Replying snippet inside bubble */}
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
                                <p className="truncate line-clamp-1">{msg.reply_to.content}</p>
                              </div>
                            )}

                            <p className="whitespace-pre-wrap break-words">{msg.content}</p>
                            <div
                              className={`flex items-center justify-end gap-1 text-[10px] mt-1 ${
                                isMine ? "text-blue-100" : "text-gray-400"
                              }`}
                            >
                              <span>{formatMessageTime(msg.created_at)}</span>
                              {isMine && (
                                <span>
                                  {msg.is_read ? (
                                    <CheckCheck size={12} className="text-white" />
                                  ) : (
                                    <Check size={12} />
                                  )}
                                </span>
                              )}
                            </div>
                          </div>

                          {/* Reply trigger button for incoming message */}
                          {!isMine && !isQuotaLocked && !isBlockedByOther && (
                            <button
                              onClick={() => setReplyingTo(msg)}
                              className="opacity-0 group-hover:opacity-100 p-1.5 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 transition"
                              title="Yanıtla"
                            >
                              <Reply size={14} />
                            </button>
                          )}
                        </div>
                      );
                    })
                  )}
                  <div ref={messagesEndRef} />
                </div>

                {/* Input Area */}
                <div className="p-3 bg-white dark:bg-gray-900 border-t border-gray-100 dark:border-gray-800">
                  {/* Reply preview bar */}
                  {replyingTo && (
                    <div className="mb-2 p-2 bg-blue-50 dark:bg-blue-950/40 border-l-4 border-blue-500 rounded-r-xl flex items-center justify-between text-xs animate-in fade-in slide-in-from-bottom-2">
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

                  {/* Send Error Alert */}
                  {sendErrorMessage && (
                    <div className="mb-2 p-2.5 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 rounded-xl text-xs text-red-600 dark:text-red-400 flex items-center justify-between animate-in fade-in">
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
                    <div className="p-3 bg-red-50 dark:bg-red-950/30 rounded-xl text-center text-xs text-red-600 dark:text-red-400 font-medium flex items-center justify-center gap-2">
                      <Ban size={16} />
                      <span>Bu kullanıcıyı engellediniz. Mesaj göndermek için engeli kaldırın.</span>
                    </div>
                  ) : isBlockedByOther ? (
                    <div className="p-3 bg-gray-100 dark:bg-gray-800 rounded-xl text-center text-xs text-gray-500 dark:text-gray-400 font-medium flex items-center justify-center gap-2">
                      <ShieldAlert size={16} />
                      <span>Bu kullanıcı sizi engellediği için mesaj gönderemezsiniz.</span>
                    </div>
                  ) : isQuotaLocked ? (
                    <div className="p-3 bg-gray-100 dark:bg-gray-800/80 rounded-xl text-center text-xs text-gray-500 dark:text-gray-400 flex items-center justify-center gap-2">
                      <ShieldAlert size={16} className="text-red-500" />
                      <span>
                        Mesaj sınırına ulaşıldı (3/3). Karşı taraf yanıt verdiğinde veya takipleştiğinizde sohbet süresiz açılacaktır.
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
                        onChange={(e) => {
                          setInputText(e.target.value);
                          if (sendErrorMessage) setSendErrorMessage(null);
                        }}
                        disabled={sendMutation.isPending}
                        className="flex-1 px-4 py-2.5 bg-gray-100 dark:bg-gray-800 rounded-xl text-sm outline-none focus:ring-2 focus:ring-blue-500 dark:text-white transition disabled:opacity-50"
                      />
                      <button
                        type="submit"
                        disabled={!inputText.trim() || sendMutation.isPending}
                        className="p-2.5 bg-blue-500 hover:bg-blue-600 disabled:opacity-40 disabled:cursor-not-allowed text-white rounded-xl transition shadow-sm flex items-center justify-center"
                        title="Gönder"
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
                Arkadaşlarınıza ve takip ettiğiniz kişilere doğrudan özel mesajlar gönderin.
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
        </main>
      </div>

      {/* ── NEW CHAT SEARCH MODAL ── */}
      {showNewChatModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-2xl max-w-sm w-full p-5 shadow-2xl animate-in fade-in zoom-in-95 duration-100 flex flex-col max-h-[80vh]">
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
              <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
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
                          <p className="font-semibold text-xs dark:text-white truncate">
                            {u.username}
                          </p>
                          <p className="text-[10px] text-gray-400 truncate">
                            {u.full_name || "Instagram kullanıcısı"}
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
                          <p className="font-semibold text-xs dark:text-white truncate">
                            {u.username}
                          </p>
                          <p className="text-[10px] text-gray-400 truncate">
                            {u.full_name || "Instagram kullanıcısı"}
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
        </div>
      )}
    </div>
  );
}

export default function DirectPage() {
  return (
    <Suspense
      fallback={
        <div className="max-w-6xl mx-auto py-12 text-center text-gray-400">
          Mesajlar yükleniyor...
        </div>
      }
    >
      <DirectContent />
    </Suspense>
  );
}
