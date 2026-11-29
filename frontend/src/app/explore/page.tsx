"use client";

import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import Image from "next/image";
import Link from "next/link";
import { Film, Heart, Image as ImageIcon, MessageCircle } from "lucide-react";
import api, { resolveMediaUrl } from "@/lib/api";
import type { Post } from "@/types";

function ExploreContent() {
  const searchParams = useSearchParams();
  const tag = searchParams.get("tag");

  const { data: posts, isLoading } = useQuery<Post[]>({
    queryKey: ["explore", tag],
    queryFn: async () => {
      if (tag) {
        const { data } = await api.get(`/search/?q=${encodeURIComponent(tag)}&limit=30`);
        return data.posts || [];
      } else {
        const { data } = await api.get("/posts/feed?limit=30");
        return data.posts || [];
      }
    },
  });

  return (
    <div className="max-w-4xl mx-auto px-4 py-6">
      {tag ? (
        <div className="mb-6">
          <h1 className="text-2xl font-bold dark:text-white">#{tag}</h1>
          <p className="text-xs text-gray-400 mt-1">İlgili gönderiler</p>
        </div>
      ) : (
        <div className="mb-6">
          <h1 className="text-xl font-bold dark:text-white">Keşfet</h1>
        </div>
      )}

      {isLoading ? (
        <div className="grid grid-cols-3 gap-1 md:gap-3">
          {[...Array(12)].map((_, i) => (
            <div
              key={i}
              className="aspect-square bg-gray-200 dark:bg-gray-800 rounded-lg animate-pulse"
            />
          ))}
        </div>
      ) : posts && posts.length > 0 ? (
        <div className="grid grid-cols-3 gap-1 md:gap-3">
          {posts.map((post) => {
            const media = post.media?.[0];
            const hasVideo = post.post_type === "video";

            return (
              <Link
                key={post.id}
                href={`/p/${post.id}`}
                className="relative aspect-square rounded-lg overflow-hidden group bg-gray-100 dark:bg-gray-800"
              >
                {media?.thumbnail_path || media?.small_path || media?.medium_path || media?.original_path ? (
                  <Image
                    src={
                      resolveMediaUrl(
                        media.thumbnail_path ||
                        media.small_path ||
                        media.medium_path ||
                        media.original_path
                      ) || ""
                    }
                    alt={post.caption || "Explore post"}
                    fill
                    className="object-cover group-hover:scale-105 transition duration-300"
                    sizes="(max-width: 768px) 33vw, 300px"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-gray-400">
                    {hasVideo ? <Film size={24} /> : <ImageIcon size={24} />}
                  </div>
                )}

                {/* Video Badge */}
                {hasVideo && (
                  <div className="absolute top-2 right-2 text-white drop-shadow-md">
                    <Film size={18} />
                  </div>
                )}

                {/* Hover overlay */}
                <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition flex items-center justify-center text-white font-bold text-sm gap-4">
                  <span className="inline-flex items-center gap-1.5">
                    <Heart size={16} className="fill-white" />
                    {post.like_count}
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <MessageCircle size={16} className="fill-white" />
                    {post.comment_count}
                  </span>
                </div>
              </Link>
            );
          })}
        </div>
      ) : (
        <div className="text-center py-20 text-gray-500">
          Henüz gösterilecek gönderi yok.
        </div>
      )}
    </div>
  );
}

export default function ExplorePage() {
  return (
    <Suspense
      fallback={
        <div className="max-w-4xl mx-auto px-4 py-6">
          <div className="grid grid-cols-3 gap-1 md:gap-3">
            {[...Array(12)].map((_, i) => (
              <div
                key={i}
                className="aspect-square bg-gray-200 dark:bg-gray-800 rounded-lg animate-pulse"
              />
            ))}
          </div>
        </div>
      }
    >
      <ExploreContent />
    </Suspense>
  );
}
