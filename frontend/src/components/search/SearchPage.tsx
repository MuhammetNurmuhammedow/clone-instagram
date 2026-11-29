"use client";

import { useState, useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import Image from "next/image";
import Link from "next/link";
import { Film, Heart, Image as ImageIcon, MessageCircle, Search, X } from "lucide-react";
import api, { resolveMediaUrl } from "@/lib/api";
import PremiumBadge from "@/components/ui/PremiumBadge";
import type { SearchResponse } from "@/types";

function useDebounce<T>(value: T, delay: number): T {
  const [debounced, setDebounced] = useState<T>(value);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebounced(value);
    }, delay);

    return () => clearTimeout(timer);
  }, [value, delay]);

  return debounced;
}

export default function SearchPage() {
  const [query, setQuery] = useState("");
  const debouncedQuery = useDebounce(query, 300);

  const { data, isLoading, isFetching } = useQuery({
    queryKey: ["search", debouncedQuery],
    queryFn: async () => {
      if (!debouncedQuery.trim()) return null;
      const { data } = await api.get<SearchResponse>(`/search/?q=${encodeURIComponent(debouncedQuery)}&limit=15`);
      return data;
    },
    enabled: debouncedQuery.trim().length > 0,
    staleTime: 60_000,
  });

  return (
    <div className="max-w-2xl mx-auto px-4 py-6">
      {/* Search input */}
      <div className="relative mb-6">
        <div className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400">
          <Search size={18} />
        </div>
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Kullanıcı, gönderi veya etiket ara..."
          className="w-full pl-10 pr-10 py-3 bg-gray-100 dark:bg-gray-800 rounded-xl text-sm outline-none focus:ring-2 focus:ring-blue-500 dark:text-white transition"
          autoFocus
        />
        {query && (
          <button
            onClick={() => setQuery("")}
            className="absolute right-3.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 transition"
          >
            <X size={18} />
          </button>
        )}
      </div>

      {/* Loading skeleton */}
      {(isLoading || isFetching) && debouncedQuery && (
        <div className="space-y-3">
          {[...Array(4)].map((_, i) => (
            <div key={i} className="flex items-center gap-3 p-3 animate-pulse">
              <div className="w-10 h-10 bg-gray-200 dark:bg-gray-700 rounded-full" />
              <div className="flex-1 space-y-1">
                <div className="h-3 bg-gray-200 dark:bg-gray-700 rounded w-1/3" />
                <div className="h-2 bg-gray-200 dark:bg-gray-700 rounded w-1/2" />
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Results */}
      {data && !isLoading && (
        <>
          {/* Users */}
          {data.users.length > 0 && (
            <section className="mb-6">
              <h3 className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-3">Kişiler</h3>
              <div className="space-y-1 bg-white dark:bg-gray-900 border border-gray-100 dark:border-gray-800 rounded-2xl p-2 shadow-sm">
                {data.users.map((user) => (
                  <Link
                    key={user.id}
                    href={`/profile/${user.username}`}
                    className="flex items-center gap-3 p-2.5 rounded-xl hover:bg-gray-50 dark:hover:bg-gray-800/60 transition"
                  >
                    <div className="w-10 h-10 rounded-full overflow-hidden bg-gradient-to-br from-purple-500 to-pink-500 flex-shrink-0">
                      {user.avatar_url ? (
                        <Image src={resolveMediaUrl(user.avatar_url) || ""} alt={user.username} width={40} height={40} className="w-full h-full object-cover" />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center text-white font-bold">
                          {user.username[0]?.toUpperCase()}
                        </div>
                      )}
                    </div>
                    <div className="min-w-0">
                      <p className="font-semibold text-sm dark:text-white truncate inline-flex items-center gap-1">
                        <span>{user.username}</span>
                        <PremiumBadge isPremium={user.is_premium} size="xs" />
                      </p>
                      <p className="text-xs text-gray-500 truncate">{user.full_name}</p>
                    </div>
                  </Link>
                ))}
              </div>
            </section>
          )}

          {/* Hashtags */}
          {data.hashtags.length > 0 && (
            <section className="mb-6">
              <h3 className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-3">Etiketler</h3>
              <div className="flex flex-wrap gap-2">
                {data.hashtags.map((tag) => (
                  <Link
                    key={tag}
                    href={`/explore?tag=${tag}`}
                    className="px-3.5 py-1.5 bg-blue-50 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400 rounded-full text-sm font-medium hover:bg-blue-100 dark:hover:bg-blue-900/50 transition"
                  >
                    #{tag}
                  </Link>
                ))}
              </div>
            </section>
          )}

          {/* Posts Grid */}
          {data.posts && data.posts.length > 0 && (
            <section className="mb-6">
              <h3 className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-3">Gönderiler</h3>
              <div className="grid grid-cols-3 gap-1.5 md:gap-2.5">
                {data.posts.map((post) => {
                  const media = post.media?.[0];
                  const hasVideo = post.post_type === "video";
                  const thumb = media?.thumbnail_path || media?.small_path || media?.medium_path || media?.original_path;

                  return (
                    <Link
                      key={post.id}
                      href={`/p/${post.id}`}
                      className="relative aspect-square rounded-xl overflow-hidden group bg-gray-100 dark:bg-gray-800"
                    >
                      {thumb ? (
                        <Image
                          src={resolveMediaUrl(thumb) || ""}
                          alt={post.caption || "Gönderi"}
                          fill
                          className="object-cover group-hover:scale-105 transition duration-300"
                          sizes="(max-width: 768px) 33vw, 220px"
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center text-gray-400">
                          {hasVideo ? <Film size={22} /> : <ImageIcon size={22} />}
                        </div>
                      )}

                      {hasVideo && (
                        <div className="absolute top-2 right-2 text-white drop-shadow-md">
                          <Film size={16} />
                        </div>
                      )}

                      <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition flex items-center justify-center text-white font-bold text-xs gap-3">
                        <span className="inline-flex items-center gap-1">
                          <Heart size={14} className="fill-white" />
                          {post.like_count}
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <MessageCircle size={14} className="fill-white" />
                          {post.comment_count}
                        </span>
                      </div>
                    </Link>
                  );
                })}
              </div>
            </section>
          )}

          {/* No results */}
          {data.users.length === 0 && data.hashtags.length === 0 && (!data.posts || data.posts.length === 0) && (
            <div className="text-center py-12">
              <p className="text-gray-500">&ldquo;{data.query}&rdquo; için sonuç bulunamadı.</p>
            </div>
          )}
        </>
      )}
    </div>
  );
}
