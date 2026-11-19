// API types matching backend schemas

export interface User {
  id: number;
  username: string;
  full_name: string;
  bio?: string;
  avatar_url?: string;
  is_private: boolean;
  created_at: string;
}

export interface UserProfile extends User {
  follower_count: number;
  following_count: number;
  post_count: number;
  is_following: boolean;
  is_followed_by: boolean;
  is_mutual: boolean;
  is_blocked_by_me?: boolean;
  is_blocked_by_other?: boolean;
}

export interface BlockResponse {
  is_blocked: boolean;
  message: string;
}

export interface PostMedia {
  id: number;
  original_path?: string;
  small_path?: string;
  medium_path?: string;
  large_path?: string;
  thumbnail_path?: string;
  width?: number;
  height?: number;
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

export type PostType = "photo" | "video";
export type PostStatus = "processing" | "ready" | "failed";

export interface Post {
  id: number;
  user_id: number;
  caption?: string;
  post_type: PostType;
  status: PostStatus;
  like_count: number;
  comment_count: number;
  created_at: string;
  author?: User;
  media: PostMedia[];
  video_variants: VideoVariant[];
  is_liked: boolean;
  is_saved?: boolean;
  hashtags: string[];
}

export interface FeedResponse {
  posts: Post[];
  next_cursor?: number;
  has_more: boolean;
}

export interface Comment {
  id: number;
  user_id: number;
  post_id: number;
  content: string;
  created_at: string;
  author?: User;
}

export interface CommentsResponse {
  comments: Comment[];
  next_cursor?: number;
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
  type: "like" | "comment" | "follow";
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
  messages_left: number | null;
  is_blocked_by_me?: boolean;
  is_blocked_by_other?: boolean;
}

export interface ConversationDetail {
  conversation_id: number | null;
  other_user: User;
  is_mutual: boolean;
  has_replied?: boolean;
  is_unlimited?: boolean;
  messages_left: number | null;
  is_blocked_by_me?: boolean;
  is_blocked_by_other?: boolean;
  messages: Message[];
}

export interface SendMessageResponse {
  message: Message;
  is_mutual: boolean;
  has_replied?: boolean;
  is_unlimited?: boolean;
  messages_left: number | null;
  is_blocked_by_me?: boolean;
  is_blocked_by_other?: boolean;
}


