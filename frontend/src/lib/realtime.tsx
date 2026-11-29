"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useQueryClient } from "@tanstack/react-query";
import { getWsBase, readStoredToken, refreshAccessToken } from "@/lib/api";
import { useAuthStore } from "@/store/authStore";
import type { Conversation, ConversationDetail, Message } from "@/types";

export type RealtimeStatus = "connected" | "connecting" | "disconnected";

export interface RealtimeEvent {
  type: string;
  [key: string]: any;
}

type EventHandler = (event: RealtimeEvent) => void;

interface RealtimeContextValue {
  status: RealtimeStatus;
  onlineUserIds: Set<number>;
  typingUsers: Record<number, boolean>;
  sendEvent: (payload: Record<string, unknown>) => boolean;
  subscribe: (handler: EventHandler) => () => void;
}

const RealtimeContext = createContext<RealtimeContextValue>({
  status: "disconnected",
  onlineUserIds: new Set(),
  typingUsers: {},
  sendEvent: () => false,
  subscribe: () => () => {},
});

export function useRealtime() {
  return useContext(RealtimeContext);
}

export function RealtimeProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const { hasHydrated, isAuthenticated, accessToken, user } = useAuthStore();

  const [status, setStatus] = useState<RealtimeStatus>("disconnected");
  const [onlineUserIds, setOnlineUserIds] = useState<Set<number>>(() => new Set());
  const [typingUsers, setTypingUsers] = useState<Record<number, boolean>>({});

  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pingTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const typingTimersRef = useRef<Record<number, ReturnType<typeof setTimeout>>>({});
  const subscribersRef = useRef<Set<EventHandler>>(new Set());
  const backoffAttemptRef = useRef(0);
  const currentUserIdRef = useRef<number | undefined>(user?.id);
  currentUserIdRef.current = user?.id;

  const subscribe = useCallback((handler: EventHandler) => {
    subscribersRef.current.add(handler);
    return () => {
      subscribersRef.current.delete(handler);
    };
  }, []);

  const sendEvent = useCallback((payload: Record<string, unknown>): boolean => {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) return false;
    try {
      ws.send(JSON.stringify(payload));
      return true;
    } catch {
      return false;
    }
  }, []);

  const clearTypingForUser = useCallback((uid: number) => {
    if (typingTimersRef.current[uid]) {
      clearTimeout(typingTimersRef.current[uid]);
      delete typingTimersRef.current[uid];
    }
    setTypingUsers((prev) => {
      if (!prev[uid]) return prev;
      const next = { ...prev };
      delete next[uid];
      return next;
    });
  }, []);

  const handleIncomingEvent = useCallback(
    (event: RealtimeEvent) => {
      const meId = currentUserIdRef.current;

      switch (event.type) {
        case "connected": {
          const ids = Array.isArray(event.online_user_ids)
            ? event.online_user_ids.map(Number)
            : [];
          setOnlineUserIds(new Set(ids));
          break;
        }

        case "presence": {
          const uid = Number(event.user_id);
          if (!Number.isNaN(uid)) {
            setOnlineUserIds((prev) => {
              const next = new Set(prev);
              if (event.is_online) next.add(uid);
              else next.delete(uid);
              return next;
            });
          }
          break;
        }

        case "presence:state": {
          const ids = Array.isArray(event.online_user_ids)
            ? event.online_user_ids.map(Number)
            : [];
          setOnlineUserIds((prev) => {
            const next = new Set(prev);
            for (const id of ids) next.add(id);
            return next;
          });
          break;
        }

        case "typing:start": {
          const uid = Number(event.user_id);
          if (!Number.isNaN(uid)) {
            setTypingUsers((prev) => ({ ...prev, [uid]: true }));
            if (typingTimersRef.current[uid]) {
              clearTimeout(typingTimersRef.current[uid]);
            }
            typingTimersRef.current[uid] = setTimeout(() => {
              clearTypingForUser(uid);
            }, 4000);
          }
          break;
        }

        case "typing:stop": {
          const uid = Number(event.user_id);
          if (!Number.isNaN(uid)) {
            clearTypingForUser(uid);
          }
          break;
        }

        case "message:new": {
          const msg = event.message as Message | undefined;
          const otherUserId = Number(event.other_user_id);
          if (!msg || Number.isNaN(otherUserId)) break;

          if (msg.sender_id && msg.sender_id !== meId) {
            clearTypingForUser(msg.sender_id);
          }

          const clientTempId = event.client_temp_id as string | undefined;

          queryClient.setQueryData<ConversationDetail>(
            ["chat", otherUserId],
            (old) => {
              if (!old) return old;
              if (old.is_blocked_by_me) return old;

              const existing = old.messages || [];
              let updatedMessages: Message[];

              if (clientTempId) {
                let replaced = false;
                updatedMessages = existing.map((m) => {
                  if ((m as any).client_temp_id === clientTempId) {
                    replaced = true;
                    return msg;
                  }
                  return m;
                });
                if (!replaced && !updatedMessages.some((m) => m.id === msg.id)) {
                  updatedMessages = [...updatedMessages, msg];
                }
              } else if (existing.some((m) => m.id === msg.id)) {
                updatedMessages = existing.map((m) => (m.id === msg.id ? msg : m));
              } else {
                updatedMessages = [...existing, msg];
              }

              const nextHasReplied =
                typeof event.has_replied === "boolean"
                  ? event.has_replied
                  : msg.sender_id === otherUserId
                  ? true
                  : old.has_replied;
              const nextIsMutual =
                typeof event.is_mutual === "boolean" ? event.is_mutual : old.is_mutual;
              const nextIsUnlimited =
                typeof event.is_unlimited === "boolean"
                  ? event.is_unlimited
                  : old.is_unlimited || nextHasReplied || nextIsMutual;
              const nextMessagesLeft =
                event.messages_left !== undefined
                  ? event.messages_left
                  : nextIsUnlimited
                  ? null
                  : old.messages_left;

              return {
                ...old,
                conversation_id: event.conversation_id ?? old.conversation_id ?? msg.conversation_id,
                is_mutual: nextIsMutual,
                has_replied: nextHasReplied,
                is_unlimited: nextIsUnlimited,
                messages_left: nextMessagesLeft,
                messages: updatedMessages,
              };
            }
          );

          let convFound = false;
          queryClient.setQueryData<Conversation[]>(["conversations"], (old) => {
            if (!old) return old;
            const updated = old.map((c) => {
              if (c.other_user.id !== otherUserId) return c;
              convFound = true;
              const isIncoming = msg.sender_id !== meId;
              const nextHasReplied =
                typeof event.has_replied === "boolean"
                  ? event.has_replied
                  : isIncoming
                  ? true
                  : c.has_replied;
              const nextIsUnlimited =
                typeof event.is_unlimited === "boolean"
                  ? event.is_unlimited
                  : c.is_unlimited || nextHasReplied || c.is_mutual;
              return {
                ...c,
                last_message_text: c.is_blocked_by_me ? "Engellenen kullanıcı" : msg.content.slice(0, 100),
                last_message_at: msg.created_at,
                unread_count:
                  isIncoming && !c.is_blocked_by_me
                    ? (c.unread_count || 0) + 1
                    : c.unread_count,
                has_replied: nextHasReplied,
                is_unlimited: nextIsUnlimited,
                messages_left:
                  event.messages_left !== undefined
                    ? event.messages_left
                    : nextIsUnlimited
                    ? null
                    : c.messages_left,
              };
            });
            if (!convFound) return old;
            return [...updated].sort(
              (a, b) =>
                new Date(b.last_message_at).getTime() - new Date(a.last_message_at).getTime()
            );
          });

          if (!convFound) {
            queryClient.invalidateQueries({ queryKey: ["conversations"] });
          }

          if (msg.sender_id !== meId) {
            queryClient.setQueryData<{ unread_count: number }>(
              ["unread-messages-count"],
              (old) => ({ unread_count: (old?.unread_count || 0) + 1 })
            );
          }
          queryClient.invalidateQueries({ queryKey: ["unread-messages-count"] });
          break;
        }

        case "message:read": {
          const readerId = Number(event.reader_id);
          const otherId = Number(event.other_user_id);
          const convId = Number(event.conversation_id);

          // If the other user read my messages, mark my sent messages in ["chat", readerId] as read
          if (!Number.isNaN(readerId) && readerId !== meId) {
            queryClient.setQueryData<ConversationDetail>(["chat", readerId], (old) => {
              if (!old) return old;
              return {
                ...old,
                messages: old.messages.map((m) =>
                  m.sender_id === meId ? { ...m, is_read: true } : m
                ),
              };
            });
          }

          // If I read the messages, clear unread badge on that conversation
          if (!Number.isNaN(readerId) && readerId === meId) {
            queryClient.setQueryData<Conversation[]>(["conversations"], (old) => {
              if (!old) return old;
              return old.map((c) =>
                c.id === convId || c.other_user.id === otherId
                  ? { ...c, unread_count: 0 }
                  : c
              );
            });
            queryClient.invalidateQueries({ queryKey: ["unread-messages-count"] });
          }
          break;
        }

        case "notification:new": {
          queryClient.invalidateQueries({ queryKey: ["unread-notifications-count"] });
          queryClient.invalidateQueries({ queryKey: ["notifications"] });
          break;
        }

        case "block:updated": {
          queryClient.invalidateQueries({ queryKey: ["conversations"] });
          queryClient.invalidateQueries({ queryKey: ["chat"] });
          queryClient.invalidateQueries({ queryKey: ["unread-messages-count"] });
          break;
        }

        default:
          break;
      }

      for (const handler of subscribersRef.current) {
        try {
          handler(event);
        } catch {}
      }
    },
    [clearTypingForUser, queryClient]
  );

  useEffect(() => {
    if (!hasHydrated || !isAuthenticated || !accessToken) {
      setStatus("disconnected");
      setOnlineUserIds(new Set());
      setTypingUsers({});
      return;
    }

    let disposed = false;

    const cleanupSocket = () => {
      if (pingTimerRef.current) {
        clearInterval(pingTimerRef.current);
        pingTimerRef.current = null;
      }
      if (wsRef.current) {
        const old = wsRef.current;
        wsRef.current = null;
        old.onopen = null;
        old.onmessage = null;
        old.onerror = null;
        old.onclose = null;
        try {
          old.close();
        } catch {}
      }
    };

    const connect = async (forceRefreshToken = false) => {
      if (disposed) return;
      cleanupSocket();
      setStatus("connecting");

      let token = readStoredToken("accessToken") || accessToken;
      if (forceRefreshToken && readStoredToken("refreshToken")) {
        try {
          token = await refreshAccessToken();
        } catch {
          setStatus("disconnected");
          return;
        }
      }
      if (!token || disposed) {
        setStatus("disconnected");
        return;
      }

      const wsUrl = `${getWsBase()}/api/v1/ws?token=${encodeURIComponent(token)}`;
      let ws: WebSocket;
      try {
        ws = new WebSocket(wsUrl);
      } catch {
        setStatus("disconnected");
        return;
      }
      wsRef.current = ws;

      ws.onopen = () => {
        if (disposed) {
          ws.close();
          return;
        }
        backoffAttemptRef.current = 0;
        setStatus("connected");
        pingTimerRef.current = setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            try {
              ws.send(JSON.stringify({ type: "ping" }));
            } catch {}
          }
        }, 25_000);
      };

      ws.onmessage = (msgEvent) => {
        try {
          const parsed = JSON.parse(msgEvent.data);
          if (parsed && typeof parsed.type === "string") {
            handleIncomingEvent(parsed);
          }
        } catch {}
      };

      ws.onerror = () => {
        // onclose will handle reconnect
      };

      ws.onclose = (closeEvent) => {
        if (pingTimerRef.current) {
          clearInterval(pingTimerRef.current);
          pingTimerRef.current = null;
        }
        if (wsRef.current === ws) {
          wsRef.current = null;
        }
        if (disposed) return;

        setStatus("disconnected");
        const needsRefresh = closeEvent.code === 4001;
        const attempt = backoffAttemptRef.current;
        const delayMs = needsRefresh
          ? 500
          : Math.min(15_000, 1000 * Math.pow(2, attempt));
        backoffAttemptRef.current = Math.min(attempt + 1, 4);

        if (reconnectTimerRef.current) {
          clearTimeout(reconnectTimerRef.current);
        }
        reconnectTimerRef.current = setTimeout(() => {
          connect(needsRefresh);
        }, delayMs);
      };
    };

    connect(false);

    return () => {
      disposed = true;
      if (reconnectTimerRef.current) {
        clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
      for (const timer of Object.values(typingTimersRef.current)) {
        clearTimeout(timer);
      }
      typingTimersRef.current = {};
      cleanupSocket();
    };
  }, [hasHydrated, isAuthenticated, accessToken, handleIncomingEvent]);

  const value = useMemo<RealtimeContextValue>(
    () => ({
      status,
      onlineUserIds,
      typingUsers,
      sendEvent,
      subscribe,
    }),
    [status, onlineUserIds, typingUsers, sendEvent, subscribe]
  );

  return <RealtimeContext.Provider value={value}>{children}</RealtimeContext.Provider>;
}
