"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useState } from "react";
import Image from "next/image";
import {
  Home,
  Search,
  Compass,
  Users,
  PlusSquare,
  LogOut,
  Bell,
  Send,
  User as UserIcon,
  Crown,
  Shield,
} from "lucide-react";
import CreatePostModal from "@/components/post/CreatePostModal";
import NotificationsModal from "@/components/notifications/NotificationsModal";
import AuthPromptModal from "@/components/ui/AuthPromptModal";
import PremiumBadge from "@/components/ui/PremiumBadge";
import { useAuthStore } from "@/store/authStore";
import { useRealtime } from "@/lib/realtime";
import { useQuery } from "@tanstack/react-query";
import api, { resolveMediaUrl } from "@/lib/api";

export default function Navbar() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const isDirectChatActive = pathname.startsWith("/direct") && searchParams.get("userId");

  const [showCreate, setShowCreate] = useState(false);
  const [showNotifications, setShowNotifications] = useState(false);
  const [showAuthPrompt, setShowAuthPrompt] = useState(false);
  const { user, isAuthenticated, logout, refreshToken } = useAuthStore();
  const { status: wsStatus } = useRealtime();

  // Unread notification badge (WebSocket pushes invalidations; polling only as offline fallback)
  const { data: unreadData } = useQuery<{ unread_count: number }>({
    queryKey: ["unread-notifications-count"],
    queryFn: async () => {
      const { data } = await api.get("/notifications/unread-count");
      return data;
    },
    enabled: isAuthenticated,
    refetchInterval: wsStatus === "connected" ? false : 30_000,
  });

  // Unread messages badge (WebSocket updates live; polling only as offline fallback)
  const { data: unreadMessagesData } = useQuery<{ unread_count: number }>({
    queryKey: ["unread-messages-count"],
    queryFn: async () => {
      const { data } = await api.get("/messages/unread-count");
      return data;
    },
    enabled: isAuthenticated,
    refetchInterval: wsStatus === "connected" ? false : 30_000,
  });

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

  const profileHref = user?.username ? `/profile/${user.username}` : "/profile";

  // Desktop Left Sidebar Navigation items (Profil girişi tek yerde - alt kısımda)
  const sidebarNavItems = [
    {
      href: "/",
      icon: Home,
      label: "Ana Sayfa",
      active: pathname === "/",
    },
    {
      href: "/search",
      icon: Search,
      label: "Ara",
      active: pathname.startsWith("/search"),
    },
    {
      href: "/explore",
      icon: Compass,
      label: "Keşfet",
      active: pathname.startsWith("/explore"),
    },
    ...(isAuthenticated
      ? [
          {
            href: "/friends",
            icon: Users,
            label: "Arkadaşlar",
            active: pathname.startsWith("/friends"),
          },
          {
            href: "/direct",
            icon: Send,
            label: "Mesajlar",
            active: pathname.startsWith("/direct"),
            badge: unreadMessagesData?.unread_count || 0,
          },
          {
            action: () => setShowNotifications((prev) => !prev),
            icon: Bell,
            label: "Bildirimler",
            active: showNotifications,
            badge: unreadData?.unread_count || 0,
            isAction: true,
          },
          {
            action: () => setShowCreate(true),
            icon: PlusSquare,
            label: "Oluştur",
            isAction: true,
          },
          {
            href: "/premium",
            icon: Crown,
            label: "Premium",
            active: pathname.startsWith("/premium"),
          },
          ...(user?.is_admin
            ? [
                {
                  href: "/admin",
                  icon: Shield,
                  label: "Admin Panel",
                  active: pathname.startsWith("/admin"),
                },
              ]
            : []),
        ]
      : [
          {
            action: () => setShowAuthPrompt(true),
            icon: PlusSquare,
            label: "Oluştur",
            isAction: true,
          },
        ]),
  ];

  // Mobile bottom bar items: Mesajlaşma ortada, gönderi ekleme yukarıda
  const mobileBottomItems = [
    { href: "/", icon: Home, label: "Ana Sayfa", active: pathname === "/" },
    { href: "/explore", icon: Compass, label: "Keşfet", active: pathname.startsWith("/explore") },
    {
      href: isAuthenticated ? "/direct" : "/login",
      icon: Send,
      label: "Mesajlar",
      active: pathname.startsWith("/direct"),
      badge: unreadMessagesData?.unread_count || 0,
    },
    ...(isAuthenticated
      ? [
          {
            href: "/friends",
            icon: Users,
            label: "Arkadaşlar",
            active: pathname.startsWith("/friends"),
          },
        ]
      : [
          {
            href: "/search",
            icon: Search,
            label: "Ara",
            active: pathname.startsWith("/search"),
          },
        ]),
    ...(isAuthenticated
      ? [
          {
            href: profileHref,
            icon: UserIcon,
            label: "Profil",
            active: pathname.startsWith("/profile"),
            isAvatar: true,
          },
        ]
      : [
          {
            href: "/login",
            icon: UserIcon,
            label: "Giriş",
            active: pathname === "/login",
          },
        ]),
  ];

  return (
    <>
      {/* ══════════════════════════════════════════════════════════════════
          1. DESKTOP SOL SIDEBAR (Instagram Web Dikey Sol Navbar)
          ══════════════════════════════════════════════════════════════════ */}
      <aside
        aria-label="Sol Navigasyon"
        className="hidden md:flex flex-col justify-between fixed top-0 left-0 bottom-0 z-40 w-60 lg:w-64 bg-white dark:bg-gray-900 border-r border-gray-200 dark:border-gray-800 p-3 select-none"
      >
        {/* Top: Logo & Nav items */}
        <div className="space-y-6">
          {/* Logo */}
          <div className="px-3 pt-4 pb-2">
            <Link
              href="/"
              className="inline-block font-bold text-2xl lg:text-3xl bg-gradient-to-r from-purple-600 via-pink-500 to-red-500 bg-clip-text text-transparent hover:opacity-90 transition tracking-tight"
            >
              Instaclone
            </Link>
          </div>

          {/* Nav List */}
          <nav className="space-y-1">
            {sidebarNavItems.map((item, idx) => {
              const Icon = item.icon;
              const isActive = item.active;

              if ("isAction" in item && item.isAction) {
                return (
                  <button
                    key={idx}
                    onClick={item.action}
                    className={`w-full flex items-center gap-4 px-3.5 py-3 rounded-2xl text-sm transition-all group ${
                      isActive
                        ? "bg-gray-100 dark:bg-gray-800 font-bold text-black dark:text-white"
                        : "font-medium text-gray-700 dark:text-gray-300 hover:bg-gray-100/70 dark:hover:bg-gray-800/60 hover:text-black dark:hover:text-white"
                    }`}
                  >
                    <div className="relative flex items-center justify-center">
                      <Icon size={24} className="group-hover:scale-105 transition-transform" />
                      {"badge" in item && typeof item.badge === "number" && item.badge > 0 && (
                        <span className="absolute -top-1.5 -right-2 bg-red-500 text-white rounded-full text-[10px] font-bold px-1.5 min-w-[18px] h-[18px] flex items-center justify-center">
                          {item.badge > 9 ? "9+" : item.badge}
                        </span>
                      )}
                    </div>
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              }

              return (
                <Link
                  key={idx}
                  href={item.href!}
                  className={`flex items-center gap-4 px-3.5 py-3 rounded-2xl text-sm transition-all group ${
                    isActive
                      ? "bg-gray-100 dark:bg-gray-800 font-bold text-black dark:text-white"
                      : "font-medium text-gray-700 dark:text-gray-300 hover:bg-gray-100/70 dark:hover:bg-gray-800/60 hover:text-black dark:hover:text-white"
                  }`}
                >
                  <div className="relative flex items-center justify-center">
                    <Icon
                      size={24}
                      strokeWidth={isActive ? 2.5 : 2}
                      className="group-hover:scale-105 transition-transform"
                    />
                    {"badge" in item && typeof item.badge === "number" && item.badge > 0 && (
                      <span className="absolute -top-1.5 -right-2 bg-red-500 text-white rounded-full text-[10px] font-bold px-1.5 min-w-[18px] h-[18px] flex items-center justify-center">
                        {item.badge > 9 ? "9+" : item.badge}
                      </span>
                    )}
                  </div>
                  <span className="truncate">{item.label}</span>
                </Link>
              );
            })}
          </nav>
        </div>

        {/* Bottom: Tek ve Net Profil Girişi + Çıkış Yap */}
        <div className="pt-3 border-t border-gray-100 dark:border-gray-800">
          {isAuthenticated ? (
            <div className="space-y-1">
              <Link
                href={profileHref}
                className={`flex items-center gap-3 p-2.5 rounded-2xl transition group ${
                  pathname.startsWith("/profile")
                    ? "bg-gray-100 dark:bg-gray-800 font-bold"
                    : "hover:bg-gray-100/70 dark:hover:bg-gray-800/60"
                }`}
                title="Profilime Git"
              >
                <div className="w-10 h-10 rounded-full overflow-hidden bg-gradient-to-br from-purple-500 to-pink-500 flex items-center justify-center text-white text-xs font-bold flex-shrink-0 ring-2 ring-transparent group-hover:ring-purple-400 transition">
                  {user?.avatar_url ? (
                    <Image
                      src={resolveMediaUrl(user.avatar_url)}
                      alt={user.username}
                      width={40}
                      height={40}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <span className="text-sm">{user?.username?.[0]?.toUpperCase() || "P"}</span>
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-bold text-gray-900 dark:text-white truncate inline-flex items-center gap-1">
                    <span className="truncate">{user?.username}</span>
                    <PremiumBadge isPremium={user?.is_premium} size="xs" />
                  </p>
                  <p className="text-[11px] text-gray-500 truncate">
                    {user?.full_name || "Profili Gör"}
                  </p>
                </div>
              </Link>

              <button
                onClick={handleLogout}
                className="w-full flex items-center gap-3 px-3.5 py-2.5 rounded-2xl text-xs font-medium text-gray-600 dark:text-gray-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors"
              >
                <LogOut size={18} />
                <span>Çıkış Yap</span>
              </button>
            </div>
          ) : (
            <div className="space-y-2 p-1">
              <Link
                href="/login"
                className="block w-full py-2.5 px-3 bg-blue-500 hover:bg-blue-600 text-white text-center text-xs font-bold rounded-xl transition shadow-sm"
              >
                Giriş Yap
              </Link>
              <Link
                href="/register"
                className="block w-full py-2 px-3 border border-gray-200 dark:border-gray-700 text-center text-xs font-medium text-gray-700 dark:text-gray-300 rounded-xl hover:bg-gray-50 dark:hover:bg-gray-800 transition"
              >
                Kaydol
              </Link>
            </div>
          )}
        </div>
      </aside>

      {/* ══════════════════════════════════════════════════════════════════
          2. MOBİL ÜST BAR (Mobile Top Header)
          - SOLDA: Gönderi Ekleme (PlusSquare)
          - ORTADA: Uygulama İsmi (Instaclone)
          - SAĞDA: Bildirimler (Bell)
          ══════════════════════════════════════════════════════════════════ */}
      <header className="md:hidden fixed top-0 left-0 right-0 z-40 bg-white/95 dark:bg-gray-900/95 backdrop-blur-md border-b border-gray-200 dark:border-gray-800 h-14 flex items-center justify-between px-3 select-none">
        {/* SOL: Gönderi Ekleme / Paylaş Butonu */}
        <div className="flex items-center min-w-[44px]">
          <button
            onClick={() => {
              if (isAuthenticated) setShowCreate(true);
              else setShowAuthPrompt(true);
            }}
            className="p-2 text-gray-800 dark:text-gray-100 hover:text-blue-500 dark:hover:text-blue-400 transition rounded-full hover:bg-gray-100 dark:hover:bg-gray-800 active:scale-95"
            title="Gönderi Paylaş"
            aria-label="Gönderi Paylaş"
          >
            <PlusSquare size={24} />
          </button>
        </div>

        {/* ORTA: Uygulama İsmi */}
        <div className="flex-1 flex items-center justify-center">
          <Link
            href="/"
            className="font-bold text-xl bg-gradient-to-r from-purple-600 via-pink-500 to-red-500 bg-clip-text text-transparent tracking-tight"
          >
            Instaclone
          </Link>
        </div>

        {/* SAĞ: Bildirimler Butonu */}
        <div className="flex items-center justify-end min-w-[44px]">
          {isAuthenticated ? (
            <button
              onClick={() => setShowNotifications((prev) => !prev)}
              className="relative p-2 text-gray-800 dark:text-gray-100 hover:text-blue-500 dark:hover:text-blue-400 transition rounded-full hover:bg-gray-100 dark:hover:bg-gray-800 active:scale-95"
              title="Bildirimler"
              aria-label="Bildirimler"
            >
              <Bell size={24} />
              {unreadData && unreadData.unread_count > 0 && (
                <span className="absolute top-1 right-1 w-4 h-4 bg-red-500 text-white rounded-full text-[10px] font-bold flex items-center justify-center">
                  {unreadData.unread_count > 9 ? "9+" : unreadData.unread_count}
                </span>
              )}
            </button>
          ) : (
            <Link
              href="/login"
              className="text-xs font-semibold text-blue-500 hover:text-blue-600 px-2 py-1 transition"
            >
              Giriş
            </Link>
          )}
        </div>
      </header>

      {/* ══════════════════════════════════════════════════════════════════
          3. MOBİL ALT BAR (Mobile Bottom Navigation)
          - Mesajlaşma ortada, Bildirimler ve Gönderi ekleme yukarıda
          ══════════════════════════════════════════════════════════════════ */}
      {!isDirectChatActive && (
        <nav
          aria-label="Mobil Alt Menü"
          className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 dark:bg-gray-900/95 backdrop-blur-md border-t border-gray-200 dark:border-gray-800 h-14 flex items-center justify-around px-2 select-none shadow-[0_-2px_10px_rgba(0,0,0,0.05)]"
        >
          {mobileBottomItems.map((item, idx) => {
            const Icon = item.icon;
            const isActive = "active" in item ? item.active : false;

            return (
              <Link
                key={idx}
                href={item.href!}
                className={`relative flex flex-col items-center justify-center flex-1 h-full py-1 transition-colors active:scale-95 ${
                  isActive
                    ? "text-blue-500 font-bold"
                    : "text-gray-600 dark:text-gray-400 hover:text-black dark:hover:text-white"
                }`}
                title={item.label}
                aria-label={item.label}
              >
                {"isAvatar" in item && item.isAvatar ? (
                  <div
                    className={`w-6 h-6 rounded-full overflow-hidden bg-gradient-to-br from-purple-500 to-pink-500 flex items-center justify-center text-white text-[10px] font-bold ${
                      isActive ? "ring-2 ring-blue-500 ring-offset-2 ring-offset-white dark:ring-offset-gray-900" : ""
                    }`}
                  >
                    {user?.avatar_url ? (
                      <Image
                        src={resolveMediaUrl(user.avatar_url)}
                        alt={user.username}
                        width={24}
                        height={24}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <span>{user?.username?.[0]?.toUpperCase() || "P"}</span>
                    )}
                  </div>
                ) : (
                  <div className="relative">
                    <Icon size={22} strokeWidth={isActive ? 2.5 : 2} />
                    {"badge" in item && typeof item.badge === "number" && item.badge > 0 && (
                      <span className="absolute -top-1.5 -right-2 bg-red-500 text-white rounded-full text-[10px] font-bold px-1 min-w-[16px] h-[16px] flex items-center justify-center">
                        {item.badge > 9 ? "9+" : item.badge}
                      </span>
                    )}
                  </div>
                )}
              </Link>
            );
          })}
        </nav>
      )}

      {/* Modals */}
      {showCreate && <CreatePostModal onClose={() => setShowCreate(false)} />}
      {showNotifications && <NotificationsModal onClose={() => setShowNotifications(false)} />}
      <AuthPromptModal
        isOpen={showAuthPrompt}
        onClose={() => setShowAuthPrompt(false)}
        title="Gönderi Paylaşmak İçin Giriş Yapın"
        description="Fotoğraf veya video paylaşmak için lütfen hesabınıza giriş yapın veya yeni bir hesap oluşturun."
      />
    </>
  );
}
