"use client";

import { useInfiniteQuery } from "@tanstack/react-query";
import { useCallback, useRef } from "react";
import { Virtuoso } from "react-virtuoso";
import PostCard from "@/components/post/PostCard";
import PostCardSkeleton from "@/components/ui/PostCardSkeleton";
import StoryTray from "@/components/story/StoryTray";
import api from "@/lib/api";
import { useAuthStore } from "@/store/authStore";
import type { FeedResponse, Post } from "@/types";

async function fetchFeed({ pageParam }: { pageParam?: number }): Promise<FeedResponse> {
  const params = pageParam ? `?cursor=${pageParam}&limit=10` : "?limit=10";
  const { data } = await api.get<FeedResponse>(`/posts/feed${params}`);
  return data;
}

export default function FeedPage() {
  const { isAuthenticated } = useAuthStore();

  const { data, fetchNextPage, hasNextPage, isFetchingNextPage, isLoading } =
    useInfiniteQuery({
      queryKey: ["feed", isAuthenticated],
      queryFn: fetchFeed,
      initialPageParam: undefined as number | undefined,
      getNextPageParam: (lastPage) =>
        lastPage.has_more ? lastPage.next_cursor : undefined,
      staleTime: 30_000,
      gcTime: 5 * 60_000,
    });

  const allPosts: Post[] = data?.pages.flatMap((page) => page.posts) ?? [];

  const loadMore = useCallback(() => {
    if (hasNextPage && !isFetchingNextPage) {
      fetchNextPage();
    }
  }, [hasNextPage, isFetchingNextPage, fetchNextPage]);

  if (isLoading) {
    return (
      <div className="max-w-xl mx-auto px-4 py-6">
        {[...Array(3)].map((_, i) => <PostCardSkeleton key={i} />)}
      </div>
    );
  }

  if (allPosts.length === 0) {
    return (
      <div className="max-w-xl mx-auto px-4 py-6">
        <StoryTray />
        <div className="text-center py-16 bg-gray-50 dark:bg-gray-800/30 rounded-2xl border border-dashed border-gray-200 dark:border-gray-800">
          <p className="text-gray-500 dark:text-gray-400 font-semibold text-base mb-1">Henüz Paylaşım Yok</p>
          <p className="text-xs text-gray-400 max-w-xs mx-auto">
            Arkadaşlarını takip ederek veya yeni bir fotoğraf/video paylaşarak akışını hareketlendir!
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-xl mx-auto px-4 py-6">
      <StoryTray />
      <Virtuoso
        useWindowScroll
        data={allPosts}
        endReached={loadMore}
        overscan={400}
        itemContent={(_, post) => <PostCard key={post.id} post={post} />}
        components={{
          Footer: () =>
            isFetchingNextPage ? (
              <div className="py-4">
                <PostCardSkeleton />
              </div>
            ) : null,
        }}
      />
    </div>
  );
}

