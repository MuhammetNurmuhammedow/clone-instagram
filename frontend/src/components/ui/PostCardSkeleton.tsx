"use client";

import { memo } from "react";

export default memo(function PostCardSkeleton() {
  return (
    <div className="bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-2xl overflow-hidden mb-6 shadow-sm animate-pulse">
      <div className="flex items-center gap-3 px-4 py-3">
        <div className="w-9 h-9 rounded-full bg-gray-200 dark:bg-gray-700" />
        <div className="flex-1 space-y-1">
          <div className="h-3 bg-gray-200 dark:bg-gray-700 rounded w-24" />
          <div className="h-2 bg-gray-200 dark:bg-gray-700 rounded w-16" />
        </div>
      </div>
      <div className="aspect-square bg-gray-200 dark:bg-gray-700" />
      <div className="px-4 py-3 space-y-2">
        <div className="flex gap-3">
          <div className="w-6 h-6 bg-gray-200 dark:bg-gray-700 rounded" />
          <div className="w-6 h-6 bg-gray-200 dark:bg-gray-700 rounded" />
        </div>
        <div className="h-3 bg-gray-200 dark:bg-gray-700 rounded w-20" />
        <div className="h-3 bg-gray-200 dark:bg-gray-700 rounded w-3/4" />
      </div>
    </div>
  );
});

