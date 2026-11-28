// Shared TypeScript interfaces matching backend Pydantic schemas

export interface User {
  id: number;
  username: string;
  full_name: string;
  bio?: string | null;
  avatar_url?: string | null;
  is_private: boolean;
  is_premium?: boolean;
  is_admin?: boolean;
  created_at: string;
}

export interface UserProfile extends User {
  follower_count: number;
  following_count: number;
  post_count: number;
  is_following: boolean;
  is_followed_by: boolean;
  is_mutual: boolean;
  is_blocked_by_me: boolean;
  is_blocked_by_other: boolean;
  premium_since?: string | null;
  premium_expires_at?: string | null;
}

export interface PostMedia {
  id: number;
  original_path?: string | null;
  small_path?: string | null;
  medium_path?: string | null;
  large_path?: string | null;
  thumbnail_path?: string | null;
  width?: number | null;
  height?: number | null;
  mime_type: string;
}

export interface VideoVariant {
  resolution: "360p" | "720p" | "2k";
  hls_path: string;
  master_path: string;
  width: number;
  height: number;
  bitrate_kbps: number;
}

export interface Post {
  id: number;
  user_id: number;
  caption?: string | null;
  post_type: "photo" | "video";
  status: "processing" | "ready" | "failed";
  like_count: number;
  comment_count: number;
  created_at: string;
  author?: User | null;
  media: PostMedia[];
  video_variants: VideoVariant[];
  is_liked: boolean;
  is_saved?: boolean;
  hashtags: string[];
}

export interface FeedResponse {
  posts: Post[];
  next_cursor?: number | null;
  has_more: boolean;
}

export interface Comment {
  id: number;
  user_id: number;
  post_id: number;
  parent_id?: number | null;
  content: string;
  like_count: number;
  is_liked: boolean;
  reply_count: number;
  replies?: Comment[];
  created_at: string;
  author?: User | null;
}

export interface CommentLikeResponse {
  comment_id: number;
  is_liked: boolean;
  like_count: number;
}

export interface CommentsResponse {
  comments: Comment[];
  next_cursor?: number | null;
  has_more: boolean;
}

export interface LikeResponse {
  is_liked: boolean;
  like_count: number;
}

export interface FollowResponse {
  is_following: boolean;
  follower_count: number;
}

export interface SearchResponse {
  users: User[];
  posts: Post[];
  hashtags: string[];
  query: string;
}

export interface TokenResponse {
  access_token: string;
  refresh_token: string;
  token_type: string;
}

export interface AuthState {
  user: User | null;
  accessToken: string | null;
  refreshToken: string | null;
  isAuthenticated: boolean;
}

export interface Notification {
  id: number;
  recipient_id: number;
  sender: User;
  type:
    | "like"
    | "comment"
    | "comment_reply"
    | "comment_like"
    | "follow"
    | "message"
    | "premium_request"
    | "premium_approved"
    | "premium_rejected";
  post_id?: number;
  comment_text?: string;
  is_read: boolean;
  created_at: string;
}

export interface NotificationsResponse {
  notifications: Notification[];
  unread_count: number;
}

export interface Story {
  id: number;
  user_id: number;
  author?: User;
  media_url: string;
  media_type: "photo" | "video";
  created_at: string;
  expires_at: string;
}

export interface StoryUserGroup {
  user: User;
  has_unseen?: boolean;
  stories: Story[];
}

export interface MessageReplySnippet {
  id: number;
  sender_id: number;
  content: string;
}

export interface Message {
  id: number;
  conversation_id: number;
  sender_id: number;
  recipient_id: number;
  content: string;
  is_read: boolean;
  created_at: string;
  sender?: User;
  reply_to_id?: number | null;
  reply_to?: MessageReplySnippet | null;
}

export interface Conversation {
  id: number;
  other_user: User;
  last_message_text?: string;
  last_message_at: string;
  unread_count: number;
  is_mutual: boolean;
  has_replied?: boolean;
  is_unlimited?: boolean;
  messages_left?: number | null;
  is_blocked_by_me?: boolean;
  is_blocked_by_other?: boolean;
}

export interface ConversationDetail {
  conversation_id?: number | null;
  other_user: User;
  is_mutual: boolean;
  has_replied?: boolean;
  is_unlimited?: boolean;
  messages_left?: number | null;
  is_blocked_by_me?: boolean;
  is_blocked_by_other?: boolean;
  messages: Message[];
}

export interface SendMessageResponse {
  message: Message;
  is_mutual: boolean;
  has_replied?: boolean;
  is_unlimited?: boolean;
  messages_left?: number | null;
  is_blocked_by_me?: boolean;
  is_blocked_by_other?: boolean;
}

export interface BlockResponse {
  is_blocked: boolean;
  message: string;
}

export interface PremiumRequest {
  id: number;
  user_id: number;
  plan: "monthly" | "yearly";
  price_usd: number;
  payment_method: "card" | "bank_transfer" | "crypto" | string;
  note?: string | null;
  status: "pending" | "approved" | "rejected" | "canceled";
  admin_note?: string | null;
  reviewed_at?: string | null;
  created_at: string;
}

export interface PremiumStatus {
  is_premium: boolean;
  premium_since?: string | null;
  premium_expires_at?: string | null;
  benefits: string[];
  pending_request?: PremiumRequest | null;
}

export interface PremiumTopPost {
  id: number;
  caption?: string | null;
  post_type: string;
  like_count: number;
  comment_count: number;
  thumbnail_url?: string | null;
  created_at: string;
}

export interface PremiumStats {
  total_posts: number;
  total_likes_received: number;
  total_comments_received: number;
  total_saves_received: number;
  follower_count: number;
  following_count: number;
  top_posts: PremiumTopPost[];
}

export interface AdminStats {
  total_users: number;
  active_users: number;
  banned_users: number;
  premium_users: number;
  admin_users: number;
  pending_premium_requests: number;
  total_posts: number;
  ready_posts: number;
  processing_posts: number;
  failed_posts: number;
  total_comments: number;
  total_likes: number;
  total_stories: number;
  total_messages: number;
  new_users_24h: number;
  new_posts_24h: number;
}

export interface AdminPremiumRequest extends PremiumRequest {
  username: string;
  email: string;
  full_name: string;
  avatar_url?: string | null;
  is_premium: boolean;
}

export interface AdminPremiumRequestsResponse {
  requests: AdminPremiumRequest[];
  total: number;
  pending_count: number;
  page: number;
  pages: number;
}

export interface AdminUser {
  id: number;
  username: string;
  email: string;
  full_name: string;
  avatar_url?: string | null;
  is_active: boolean;
  is_admin: boolean;
  is_premium: boolean;
  premium_expires_at?: string | null;
  created_at: string;
  post_count: number;
  follower_count: number;
}

export interface AdminUsersResponse {
  users: AdminUser[];
  total: number;
  page: number;
  pages: number;
}

export interface AdminPost {
  id: number;
  user_id: number;
  author_username: string;
  caption?: string | null;
  post_type: string;
  status: string;
  thumbnail_url?: string | null;
  like_count: number;
  comment_count: number;
  created_at: string;
}

export interface AdminPostsResponse {
  posts: AdminPost[];
  total: number;
  page: number;
  pages: number;
}

export interface AdminComment {
  id: number;
  post_id: number;
  user_id: number;
  author_username: string;
  content: string;
  parent_id?: number | null;
  like_count: number;
  created_at: string;
}

export interface AdminCommentsResponse {
  comments: AdminComment[];
  total: number;
  page: number;
  pages: number;
}
