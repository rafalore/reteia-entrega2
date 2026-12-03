import type { Draft } from '../db';

export const SUPPORTED_NETWORKS = [
  'blog',
  'linkedin_personal',
  'linkedin_page',
  'linkedin_community',
  'twitter',
  'facebook_page',
  'instagram',
  'bluesky',
  'tiktok',
  'pinterest',
  'google_business',
] as const;

export type SupportedNetwork = typeof SUPPORTED_NETWORKS[number];

export interface NetworkPerformanceSummary {
  channel: string;
  total_posts: number;
  avg_reactions: number;
  avg_comments: number;
  avg_shares: number;
  avg_impressions: number;
  avg_clicks: number;
  avg_saves: number;
  engagement_rate: number;
  growth_rate: number;
  top_performing_post_id: number | null;
}

export interface ContentInsight {
  type: 'trend' | 'recommendation' | 'prediction' | 'creative_rank' | 'weekly_summary';
  channel?: string;
  title: string;
  description: string;
  data_json?: string;
}

export interface CreativeScore {
  path: string;
  prompt?: string;
  network?: string;
  variant?: string;
  avgEngagement: number;
  impressions: number;
  reactions: number;
  score: number;
}

export interface TrendCluster {
  id: string;
  label: string;
  keywords: string[];
  count: number;
  avgEngagement: number;
  topPostId: number | null;
}

export interface BestTimeSlot {
  dayOfWeek: number;
  hour: number;
  label: string;
  avgEngagement: number;
  postCount: number;
}

export interface PredictedPerformance {
  score: number;
  justification: string;
  factors: {
    networkFactor: number;
    lengthFactor: number;
    timingFactor: number;
    mediaFactor: number;
    topicFactor: number;
    similarityFactor?: number;
    historicalFactor?: number;
    llmFactor?: number;
  };
  suggestions?: string[];
}

export interface Recommendation {
  type: 'topic' | 'format' | 'timing' | 'creative' | 'audience';
  channel?: string;
  title: string;
  description: string;
  action?: string;
  example?: string;
}

export type SocialIntelDraft = Pick<
  Draft,
  'id' | 'title' | 'content' | 'keywords' | 'target' | 'hero_image' | 'content_type' | 'tone' | 'network'
>;
