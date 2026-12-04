/**
 * index.ts - Reteia panel Hono server bootstrap and route registry
 *
 * This file wires together the Reteia social-media panel: HTTP routes,
 * authentication, scheduling, metrics collection, and background jobs.
 * It is the process entry point and owns the Hono application instance
 * that is exported for testing and bootstrapped when run as main.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */
import { readFlash, idParam } from './http-helpers';
import { Hono } from 'hono';
import { serve } from '@hono/node-server';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import { resolve, dirname, basename } from 'path';
import { copyFileSync, mkdirSync, existsSync, statSync, readdirSync, unlinkSync, readFileSync, readlinkSync } from 'fs';
import { createHash, createHmac, timingSafeEqual } from 'crypto';
import { encryptSecret, decryptSecret, encryptSecretSafe } from './crypto';
import { installSafeErrorHandlers } from './error-sanitize';
import { config, reloadConfigFromDb } from './config';
import { getBrand, getEffectiveBrand, invalidateBrandCache } from './brand';
import {
  createAudioJob, getAudioJob, updateAudioJob, listAudioJobs, deleteAudioJob, getAudioJobsByDraft,
  createVideoProject, getVideoProject, listVideoProjects, updateVideoProject, deleteVideoProject, 
  type PromptType,
} from './db';
import { db, getAllLlmConfigs, getActiveLlmConfigs, getLlmConfigById, createLlmConfig, updateLlmConfig, updateLlmConfigSortOrder, deleteLlmConfig, getAllPrompts, getPromptById, getPromptByName, getDefaultPrompt, createPrompt, updatePrompt, deletePrompt, createGenerationJob, getGenerationJob, listGenerationJobs, updateGenerationJob, createResearchJob, getResearchJob, listResearchJobs, updateResearchJob, getDraftRevisions, createDraftRevision, getPublicationFeedback, createPublicationFeedback, getAverageFeedback, createLinkedInAnalytics, getAllLinkedInApiProducts, createLinkedInApiProduct, updateLinkedInApiProduct, deleteLinkedInApiProduct, createLinkedInAccount, createNotification, getAllNotifications, markNotificationRead, markAllNotificationsRead, deleteNotification, getDashboardMetrics, getEmailSettings, saveEmailSettings, getAllEmailSubscriptions, getEmailSubscriptionsForEvent, createEmailSubscription, updateEmailSubscription, deleteEmailSubscription, getEmailSubscriptionById, getAllScheduledReports, upsertScheduledReport, updateScheduledReportLastSent, EMAIL_EVENTS, createAgentTask, getAgentTask, listAgentTasks, updateAgentTask, deleteAgentTask, getAllImageConfigs, getImageConfigById, getDefaultImageConfig, createImageConfig, updateImageConfig, updateImageConfigSortOrder, deleteImageConfig, setBrandSetting, getImagePromptReferences, createImagePromptReference, getImagePromptReferenceById, deleteImagePromptReference, ensureImagePromptReferencesDir, getSocialAccountStatus, getAllVideoConfigs, getVideoConfigById, getDefaultVideoConfig, createVideoConfig, updateVideoConfig, updateVideoConfigSortOrder, deleteVideoConfig, getVideoJob, listVideoJobs, deleteVideoJob, getAllBackupConfigs, getBackupConfigById, createBackupConfig, updateBackupConfig, deleteBackupConfig, getAllTwitterAccounts, getTwitterAccountById, createTwitterAccount, updateTwitterAccount, deleteTwitterAccount, getAllFacebookAccounts, getFacebookAccountById, createFacebookAccount, updateFacebookAccount, deleteFacebookAccount, getAllInstagramAccounts, getInstagramAccountById, createInstagramAccount, updateInstagramAccount, deleteInstagramAccount, getAllBlueskyAccounts, getBlueskyAccountById, createBlueskyAccount, updateBlueskyAccount, deleteBlueskyAccount, getAllTiktokAccounts, getTiktokAccountById, createTiktokAccount, updateTiktokAccount, deleteTiktokAccount, getAllPinterestAccounts, getPinterestAccountById, createPinterestAccount, updatePinterestAccount, deletePinterestAccount, getAllMediaAssets, getMediaAssetById, createMediaAsset, updateMediaAsset, deleteMediaAsset, getMediaAssetFolders, getAllKpiGoals, getKpiGoalById, createKpiGoal, updateKpiGoal, deleteKpiGoal, getAllAnalyticsAlerts, createAnalyticsAlert, updateAnalyticsAlert, deleteAnalyticsAlert, markAnalyticsAlertRead, getSocialMetrics, createSocialMetric, createBlogView, countBlogViewsToday, getBlogViewsSummary, getBlogViewsDaily, getBlogPublicationBySlug, incrementPublicationViewCount, getHelpProgress, setHelpProgress, getAllAudioConfigs, getAudioConfigById, createAudioConfig, updateAudioConfig, deleteAudioConfig, getSocialInboxItems, markSocialInboxItemStatus, archiveSocialInboxItem, countUnreadSocialInboxItems, getAccountHealthLogs,  createCampaign, getCampaignById, getAllCampaigns, updateCampaign, deleteCampaign, getCampaignsWithStats, getDraftsByCampaign, countDraftsByCampaign,   incrementCampaignPostsCreated,
  createManualDraft, getDraftById, resolveMediaAssetUrl, updateUtmLinkDraft, createPublication, createImageGeneration, createEmailCampaign, getEmailConfigById,
  getDraftEditLock,
  acquireDraftEditLock,
  releaseDraftEditLock,
  refreshDraftEditLock,
  onDraftLockEvent,
  type DraftLockEvent,
  acquireLock, releaseLock, refreshLock, getActiveLocks, isLocked, refreshLocksBySession,
  type CollisionLock, onCollisionLockEvent, type CollisionLockEvent,
  getInfluencerById,
  createRssFeed, getRssFeedById, listRssFeeds, updateRssFeed, deleteRssFeed, listRssItems,
  type MediaAsset, type Campaign, type Draft, type Publication, type PublicationChannel,  type RssItemStatus,
  listReviews, countReviews, getReviewById, updateReviewStatus,  type ReviewStatus,
  createHashtag, listHashtags, searchHashtags,   deleteHashtag, toggleHashtagActive, getHashtagById,
  savePendingTwofaSecret, getPendingTwofaSecret, clearPendingTwofaSecret,
} from './db';
import {
  getAllEmailProviders, getEmailProviderById, createEmailProvider, updateEmailProvider, updateEmailProviderSortOrder, deleteEmailProvider,
} from './db';
import {
  createPhraseToAvoid, getAllPhrasesToAvoid, updatePhraseToAvoid, deletePhraseToAvoid,
} from './db';
import { createLeadResponsible } from './db';
import { isLeadArea } from './crm/canonical';
import { QUALITY_OPTION_DEFINITIONS } from './quality-guardrails';
import {
  getAllGoogleBusinessAccounts,
  getGoogleBusinessAccountById,
  createGoogleBusinessAccount,
  updateGoogleBusinessAccount,
  deleteGoogleBusinessAccount,
  createGoogleBusinessReview,
  getGoogleBusinessReviews,
  getGoogleBusinessReviewById,
  getGoogleBusinessReviewByExternalId,
  updateGoogleBusinessReviewReply,
  getAllYoutubeAccounts,
  getYoutubeAccountById,
  createYoutubeAccount,
  updateYoutubeAccount,
  deleteYoutubeAccount,
  getAllThreadsAccounts,
  getThreadsAccountById,
  createThreadsAccount,
  updateThreadsAccount,
  deleteThreadsAccount,
  getAllMastodonAccounts,
  getMastodonAccountById,
  createMastodonAccount,
  updateMastodonAccount,
  deleteMastodonAccount,
  getAllTelegramAccounts,
  getAllRedditAccounts,
  getRedditAccountById,
  getAllTwitchAccounts,
} from './db';
import { createAbTest, getAbTest, listAbTests, updateAbTest, deleteAbTest, getDraftsWithoutAbTest, assignDraftsToAbTest, setAbTestWinner, listSelectableDeployItems } from './db';
import {
  createBulkUploadJob,
  updateBulkUploadJob,
  listBulkUploadJobs,
  createBulkScheduledDraftAndPublication,
} from './db';
import { parseBulkScheduleCsv, BULK_SCHEDULE_TEMPLATE } from './bulk-schedule';
import { buildTenantContext, getTenantContext, dbAllTenant, dbGetTenant, dbRunTenant, belongsToOtherTenant, tenantIdForInsert, runWithTenantScope } from './tenant';
import { wasCrossTenantDenied } from './tenant-scope';
import { agentKillSwitchMiddleware, isAgentEnabled, assertAgentEnabled } from './agent-killswitch';
import { registerCoworkRoutes } from './cowork/routes';
import { traceLegacyWrite, mediateLegacyWrite } from './cowork/legacy-trace';
import { coworkStrict } from './cowork/strict';
import type { MiddlewareHandler } from 'hono';
import { consumeApproval, proposeLegacy, snapshot, APPROVAL_HEADER } from './cowork/legacy-gate';
import { classifyWrite } from './cowork/gate-paths';
import { diffSha256 } from './cowork/engine';
import { problem } from './problem';
import { checkAndConsumeQuota } from './quotas';
import {
  getEmbedding,
  lookupSemanticCache,
  storeSemanticCache,
  serializeCachedGeneration,
  parseCachedGeneration,
  SEMANTIC_CACHE_HEADER,
  type SemanticCacheEntry,
} from './llm-cache';
import { listTenants, getTenant, createTenant, updateTenant, setTenantStatus, countUsersByTenant, planByTenant } from './tenants';
import {
  createWebsite, getWebsite, getWebsiteBySlug, listWebsites, updateWebsite, deleteWebsite,  type Website,
} from './db';
import {
  createLinkInBioPage, getLinkInBioPage, getLinkInBioPageBySlug, listLinkInBioPages, updateLinkInBioPage, deleteLinkInBioPage,
  
} from './db';
import {
  generateLinkInBioHtml, validateSlug, deployLinkInBioPage,
  type LinkInBioLink, type SocialLink, type LinkInBioTheme,
} from './linkinbio';
import {
  
  createUtmLink,
  getUtmLinks,
  getUtmLink,
  deleteUtmLink,
  recordUtmMetrics,
  aggregateUtmMetrics,
  getCampaignRoi,
  
  getUtmLinkByDraftId,
  getUtmMetricsByLinkId,
  
} from './utm';
import {
  createAssetRelation,  getRelatedSources, registerGeneratedMediaAsset,
  getRelatedAssetDetails, getRelatedSourceDetails, deleteAssetRelation,
} from './db';
import {
  listImageCompositions, getImageComposition, createImageComposition, updateImageComposition, deleteImageComposition,
} from './db';
import {
    getImageVariantForNetwork,  
} from './db';
import {
  createSocialInsight, listSocialInsights, dismissSocialInsight,  
  createSocialContentScore,  
} from './db';
import {
  getNetworkPerformance,   generateWeeklySummary,
   getBestPostingTimes,  buildTrendInsights,
  getRecommendations, 
  predictPerformance,
  rankCreatives, rankCreativesByStyle, rankCreativesByRatio,
    
} from './social-intel';
import {
  listAllAccounts, getAccountHealth, checkAllAccountsHealth, scheduleHealthCheck,
   
} from './social-intel/accounts';
import { fetchAllInboxes } from './social-intel/inbox-fetcher';
import {
  getListeningQueries, getListeningQueryById, createListeningQuery, updateListeningQuery,
  deleteListeningQuery, getListeningMentions, updateListeningMentionSentiment,
  getListeningSentimentStats, getListeningMentionsTrend,
} from './db';
import { syncActiveListeningQueries, importListeningMentions, parseCsvMentions } from './listening-collector';
import { analyzeSentiment } from './sentiment';
import { renderComposition, normalizeLayer } from './image-composer';
import { verifyPassword, verifyTOTP, verifyAndConsumeTOTP, createSession, verifySession, getUserByUsername, getUserById, getAllUsers, createUser, updateUser, updateUserProfile, deleteUser, generateTOTPSecret, PENDING_TOTP } from './auth';
import * as twofa from './twofa';
import { generateContent, buildSystemPrompt, buildSystemPromptWithQuality, listOllamaModels, listOpenRouterModels, listOpenAiCompatibleModels, isOpenAiCompatible, testLlmConfig, precompressContextWithSlm } from './llm';
import { sendEmail, testEmailProvider, sendCampaign, scheduleCampaign, processDueEmailCampaigns, sendTestEmail } from './email-sender';
import { sendEmailSmtp, type SmtpConfig } from './smtp';
import { processRssFeeds, processRssFeedById, fetchRssFeed } from './rss';
import { generatePromptFromUrl } from './prompt-from-url';
import { improveDraft, type ImproveMode } from './draft-improver';
import { suggestHashtags, type SuggestedHashtag } from './hashtags';
import { hasPermission, hasAnyPermission, getAllRoles, getRoleById, createRole, updateRole, deleteRole, getRolePermissions, getAllPermissions, setRolePermissions, setUserRoles, getUserRoles, audit, getAuditLogs } from './rbac';
import { generateImage, buildImagePrompt, buildImagePromptFromUserPrompt, testImageConfig, getImageGenerationConfig, getDefaultMasterSize, type GenerateImageOptions, type GenerateImageResult } from './image-generation';
import {
  
  testVideoConfig,
  type VideoProvider,
  
  isFfmpegAvailable,
  applyVideoPostProduction,
  runVideoGenerationWorkflow,
  parseTextOverlaysFromBody,
  generateReferenceImage,
} from './video-generation';
import { generateAudio } from './audio-generation';
import { testAudioConfig } from './audio';
import { notifyFfmpegMissing } from './media-settings';
import * as backup from './backup';
import { notifyExternal, notifyGenerationCompleted, notifyGenerationFailed, notifyScheduledPublishSuccess, notifyScheduledPublishFailed } from './notifier';
import { notifySlackScheduledReportGenerated } from './slack-notify';
import { buildDailyReport, buildWeeklyReport, computeAbTestMetrics } from './reports';
import { logger } from './logger';

import { saveBlogPost, listBlogPosts, getBlogPost, updateBlogPost, deleteBlogPost } from './blog';
import { sanitizeHtml, htmlToPlainText } from './html-utils';
import { testConnection, publishBlogToWebsite } from './websites';
import {
  processUploadedImage,
  sanitizeFilename,
  sniffImageMime,
  listGeneratedImages,
  
} from './image';
import { NETWORK_SIZES } from './image-generation';
import {
  getLinkedInAuthUrl,
  exchangeCodeForToken,
  getLinkedInProfile,
  postToLinkedIn,
  postToLinkedInCommunity,
  fetchLinkedInPostAnalytics,
  
  fetchLinkedInPersonalPostMetrics,
  refreshLinkedInToken,
  fetchLinkedInOrganizations,
  buildLinkedInAuthorUrn,
  testLinkedInConnection,
  listLinkedInComments,
  replyToLinkedInComment,
  hideLinkedInComment,
  getLinkedInAppConfig,
  
} from './linkedin';
import { testLinkedInAccountById } from './account-test';
import { getTwitterAuthUrl, exchangeTwitterCode, postToTwitterWithMedia, getTwitterProfile, getTwitterMetrics } from './twitter';
import { getFacebookAuthUrl, exchangeFacebookCode, getLongLivedFacebookToken, listFacebookPages, postToFacebookPage, getFacebookPageMetrics, getFacebookPostMetrics, refreshFacebookAccount } from './facebook';
import { getInstagramAuthUrl, exchangeInstagramCode, postToInstagram, getInstagramProfile, getInstagramMediaMetrics, listInstagramBusinessAccounts, postInstagramVideoResumable, isInstagramAltTextEnabled, isInstagramResumableVideoEnabled, refreshInstagramAudienceInsights } from './instagram';
import { listInstagramMedia, listInstagramComments, replyToInstagramComment, hideInstagramComment } from './instagram-comments';
import { lintCaption, brandVoiceFromProfile } from './caption-lint';
import {
  isContentStudioEnabled,
  getContentStudioSkill,
  getContentStudioRun,
  listContentStudioRuns,
  linkContentStudioRunDraft,
  runContentStudioSkill,
  contentStudioRunToApi,
  ContentStudioInputError,
} from './content-studio';
import { listBrandVoiceProfiles } from './brand-voice';
import { exchangeBlueskyCredentials, postToBluesky, getBlueskyProfile, getBlueskyPostMetrics } from './bluesky';
import { getTiktokAuthUrl, exchangeTiktokCode, postToTiktok, getTiktokProfile, getTiktokVideoMetrics, refreshTiktokToken, queueTiktokDraftToInbox } from './tiktok';
import { getPinterestAuthUrl, exchangePinterestCode, postToPinterest, getPinterestProfile, getPinterestPinMetrics, refreshPinterestToken, listPinterestBoards, getTopTrendingPinterestKeywords, isPinterestTrendsApiEnabled } from './pinterest';
import {
  getGoogleBusinessAuthUrl,
  exchangeGoogleBusinessCode,
  listGoogleBusinessLocations,
  
  publishGoogleBusinessPost,
  fetchGoogleBusinessReviews,
  replyToGoogleBusinessReview,
  testGoogleBusinessConnection,
  refreshGoogleBusinessToken,
  type GoogleBusinessPostType,
} from './google-business';
import {
  fetchAndSyncGoogleBusinessReviews,
  suggestReviewReply,
  sendReviewReply,
  type SuggestReviewReplyOptions,
} from './reviews';
import {
  getYouTubeAuthUrl,
  exchangeYouTubeCode,
  getYouTubeChannel,
  uploadYouTubeVideo,
  fetchYouTubeAnalytics,
  fetchYouTubeBatchStats,
  getYouTubeQuotaStatus,
  testYouTubeConnection,
  refreshYouTubeToken,
} from './youtube';
import {
  getThreadsAuthUrl,
  exchangeThreadsCode,
  getThreadsUser,
  publishThreadsPost,
  publishThreadsCarousel,
  fetchThreadsInsights,
  testThreadsConnection,
} from './threads';
import {
  registerMastodonApp,
  getMastodonAuthUrl,
  exchangeMastodonCode,
  getMastodonAccount,
  publishMastodonStatus,
  fetchMastodonStatusMetrics,
  testMastodonConnection,
  scheduleMastodonStatus,
  isMastodonScheduledStatusesEnabled,
} from './mastodon';
// CW-202: publicación de Reddit desde el flujo de revisión (/admin/publish/:id).
import { publishRedditPost } from './reddit';

import { searchSiteContext, refreshSiteContext } from './rag';
import { runBuild, runDeploy } from './deploy';
import { scrapeSources } from './scraper';
import { executeAgentTask } from './agents';
import { remember, recall, refreshDevMemoryIfNeeded } from './memory';
import { generateNextCampaignPost, generateCampaignThread } from './campaigns';
import { findSimilarRecentTopics } from './social-intel/repetition-guard';
import { renderDoc, listDocCategories, searchDocs } from './docs';
import { getHelpTopic } from './help';
import { answerDocsQuestion, answerPublicDocsQuestion, rebuildChunkIndex, recordFeedback, sanitizeHistory } from './docs-chat';
import { recordPageFeedback } from './docs-feedback';
import * as views from './views';
import { escapeHtml } from './views';
import {
  loadDashboardSummary,
  buildDashboardAiContext,
  generateDashboardFallbackSummary,
  type DashboardSummaryData,
} from './dashboard';
import { computeSetupChecklist, WIZARD_CHECKLIST_ITEM, type SetupChecklist } from './setup-checklist';
import {
  renderWizardLayout,  renderStepBody, parseStepFields, infoBox, filterWizardSteps
} from './wizard-framework';
import { allWizards, wizardById, validateWizardConfig } from './wizards';
import { IA_SOTA_FEATURES } from './wizards/ia-sota';
import {
  applyEquipoSave,
  applyContenidoSave,
  applyAudienciaSave,
  applyMultimediaSave,
  applyAnaliticaSave,
  applyConocimientoSave,
  applyApiAccesoSave,
  applyMarcaBlancaSave,
  applyAgentesAutonomosSave,
  applyAjustesSistemaSave,
} from './wizards';
import { adsOnboardingWizard } from './wizards/ads-onboarding';
import { byokWizard } from './wizards/byok';
import { onboardingWizard, onboardingCss, firstRunPlan } from './wizards/onboarding';
import { renderActivationHubPage } from './activation-hub';
import {
  createOnboardingRun, getOnboardingRun, runOnboardingStep, confirmSgChatManual,
  ONBOARDING_STEPS, type OnboardingDeps, type OnboardingStep,
} from './onboarding';
import { listSgChatTools, callSgChatTool, getSgChatMcpConfig } from './mcp/sgchat';
import {
  getByokConfig, getByokPublicConfig, saveByokConfig, setByokEnabled,
  markByokVerification, clearByokConfig, recordByokEvent, listByokEvents,
  getLlmUsage, pingByokProvider, isByokProvider, BYOK_KEY_MASK,
} from './byok';
import { getAdsConnector } from './ads-connectors';
import {
  getWizardProgress, saveWizardProgress, getWizardStep, getWizardState, hasWizardProgress, createWebhookIntegration,
  getAllLinkedInAccounts,
  type WebhookIntegration, type EmailConfig,
} from './db';
import {
  getAllBillingAccounts, getBillingAccountById, createBillingAccount, updateBillingAccount, deleteBillingAccount,
  getAllBillingPricingTiers, getBillingPricingTierById, createBillingPricingTier, updateBillingPricingTier, deleteBillingPricingTier,
  getPayments,  createPayment, updatePaymentStatus, deletePayment,
      
   
  createUsageLog, 
} from './db';
import {
  calculateMonthlyPrice,
  listProviderCreditStatuses,
  
  refreshProviderCredit,
  setManualProviderCredit,
} from './billing';
import {
      
   
   getCompetitor,  updateCompetitor, 
   getCompetitorPostsByCompetitor,
     
       
  updateSocialInboxItem, createSocialInboxItem, getSocialInboxItemByExternalId,
  setAppSetting, getAppSetting, deleteAppSetting, isSgChatAutoReplyEnabled, setFeatureOverride,

  createAdAccount, getAdAccountById, getAdAccounts, updateAdAccount, deleteAdAccount, getAdComments, getAdCommentById, countAdCommentsByStatus, markAdCommentStatus,
  type AdAccount, type AdComment,
} from './db';
import {
  suggestEvergreenPosts,
  createRecyclingItem,
  approveRecyclingItem,
  pauseRecyclingItem,
  removeRecyclingItem,
  processDueRecyclingItems,
  
} from './recycling';
import * as advocacy from './advocacy';
import {
  addCompetitor,
  listCompetitors,
  deleteCompetitor as deleteCompetitorFn,
  fetchCompetitorPosts,
  analyzeCompetitor,
  generateBenchmarkReport,
  importManualPosts,
  fetchAllActiveCompetitors,
  
} from './competitor-benchmark';
import { generateReplySuggestion } from './social-intel/sentiment';
import { syncAdComments, replyToAdComment, importAdCommentsCsv, listAdCommentChannels } from './ad-comments';
import { generateNarrativeReport, sendNarrativeReportByEmail } from './reports/narrative';
import { triggerWebhook } from './webhooks';
import { triggerAutomationOutbound } from './automation-webhooks';
import { isDuplicateEvent, isTimestampFresh } from './webhook-dedupe';
import { getCalendarItems } from './social-intel/calendar';
import { createMcpServer } from './mcp';
import { registerFeatureRoutes } from './feature-routes';
import adsRoutes from './ads-routes';
import { enqueueSyncMetricsJobs, processAdsJobs } from './ads-job-queue';
import { syncAllAdMetrics, runAdsOptimization } from './ads-jobs';
import {
  getBestTimesToPost,
  getBestTimeHeatmap,

} from './best-time-to-post';
import {
  createInfluencer,
  
  getInfluencer,
  updateInfluencer,
  deleteInfluencer,
  addCollaboration,
  listCollaborations,
  updateCollaborationStatus,
  searchInfluencers,
  
  type Influencer,
  type InfluencerCollaboration,
} from './influencer-crm';
import { createCaseStudiesRoutes } from './case-studies-routes';
import { createKnowledgeRoutes } from './knowledge/routes';
import { renderKnowledgePage } from './knowledge/views';
import { createConnectorRoutes } from './knowledge/connectors-routes';
import { renderConnectorsPage } from './knowledge/connectors-views';
import { createGraphragRoutes } from './graphrag-routes';
import { createEvalsRoutes } from './evals-routes';
import { createObservabilityRoutes } from './observability-routes';
import { createLoraAdapterRoutes } from './lora-adapter-routes';
import { listKnowledgeConnectors } from './db';
import { registerEmbedRoutes } from './embed';
import { getCaseStudyById, listFeaturedCaseStudies, parseCaseStudyResults } from './case-studies';
import {
  createResearchRequest, getResearchRequest, listResearchRequests, updateResearchRequest,
  createEmailConfig, createWordPressSite,
  getAllEmailConfigs, getEmailCampaignsByDraft, getAllWordPressSites,
} from './db';
import {
  getSavedReplies, getSavedReplyById, createSavedReply, updateSavedReply, deleteSavedReply, incrementSavedReplyUsage,
  listRecyclingQueueItems,
} from './db';
import {
  getSocialInboxItemById, createSocialReply,   
} from './db';
import { conductResearch, approveAction } from './research-advisor';
import { queueItemForSgChat } from './inbox';
import {
  listCrosspostDestinations,
  generateCrosspostVariants,
  crosspostPreviewSchema,
  crosspostPublishSchema,
  launchConfirmSchema,
  type CrosspostNetwork,
} from './crosspost';
import {
  generateSocialcoreKitCampaign,
  isSocialcoreKitNetwork,
  SOCIALCORE_KIT_ASSET_TYPES,
  type SocialcoreKitAssetType,
} from './socialcore-kit';
import {
  securityHeadersMiddleware,
  adminRateLimitMiddleware,
  globalRateLimitMiddleware,
  adminIpAllowlistMiddleware,
  bodySizeLimitMiddleware,
  csrfMiddleware,
  setCsrfToken,
  deleteCsrfToken,
  sessionCookieOptions,
  getClientIp,
  parseFormBody,
  loginSchema,
  createUserSchema,
  updateUserSchema,
  changePasswordSchema,
  generateSchema,
  publishSchema,
  rssFeedSchema,
  llmConfigSchema,
  imageConfigSchema,
  videoConfigSchema,
  audioConfigSchema,
  appSettingsSchema,
  emailSettingsSchema,
  emailProviderSchema,
  isLoginBruteForced,
  isAccountBruteForced,
  bruteForceBlockMessage,
  recordLoginAttempt,
  cleanupOldLoginAttempts,
  isHoneypotFilled,
  HONEYPOT_FIELD_NAME,
  getAdminIpAllowlist,
  checkRateLimit,
  sendRateLimitResponse,
  BRUTE_FORCE_WINDOW_MINUTES,
  BRUTE_FORCE_MAX_FAILURES,
  BRUTE_FORCE_BLOCK_MINUTES,
} from './security';
import { securityMonitorMiddleware, getSecurityEvents, countSecurityEvents } from './security-monitor';
import { runDependencyAudit, loadLastAuditReport, type DependencyAuditReport } from './security-scan';
import {
  getGuardrailConfig,
  saveGuardrailConfig,
  checkPrompt,
  guardrailConfigSchema,
  warmUpOllamaGuards,
} from './guardrails';
import { scanImperativeContent } from './agentic/injection-scan';
import {
  downloadPromptGuardModel,
  getPromptGuardModelStatus,
  getSemanticGuardConfig,
  ollamaGuardModelStatus,
  ollamaPullGuardModel,
  saveSemanticGuardConfig,
  scanSemantic,
  type GuardMode,
  type SemanticGuardConfig,
} from './agentic/semantic-guard';
import { featureGateMiddleware, hasFeature, hasFeatureForRequest } from './features';
import { getPlanUsage, hasFeatureSync } from './license';
import { registerModuleRoutes } from './modules-routes';
import { applyPreset } from './modules';
import { registerUpdateRoutes } from './update-routes';
import { registerServerSettingsRoutes } from './server-settings-routes';
import { registerMediaSettingsRoutes } from './media-settings';
import { registerPlagiarismRoutes } from './plagiarism-routes';
import { registerAiWriterRoutes } from './ai-writers-routes';
import { AI_WRITER_IDS, setAiWriterSettings } from './ai-writers';
import { registerResearchRoutes } from './research-routes';
import { registerSeoRoutes } from './seo-routes';
import { registerUploadRoutes } from './upload-routes';
import { saveUploadedFile, UploadError, validateUpload, UPLOAD_POLICIES, type UploadKind } from './uploads';
import { registerEmailRoutes, parseAudienceText } from './email-routes';
import { registerSlackRoutes } from './slack-routes';
import { registerNotifierRoutes } from './notifier-routes';
import { registerEnvialoSimpleRoutes } from './envialosimple-routes';
import { registerMailingStudioRoutes } from './mailing-studio-routes';
import { registerOmniRoutes } from './omnichannel-routes';
import { testEnvialoSimpleConnection } from './envialosimple';
import { registerWordPressRoutes } from './wordpress-routes';
import { registerGrammarRoutes } from './grammar-routes';
import { registerBrandVoiceRoutes } from './brand-voice-routes';
import { registerTemplateRoutes } from './template-routes';
import { registerRepurposingRoutes } from './repurposing-routes';
import { registerExtensionApi } from './extension-api';
import { registerExtensionRoutes } from './extension-routes';
import { registerGeoRoutes } from './geo-routes';
import { registerSgChatMcpRoutes } from './sgchat-mcp-routes';
import { registerTestReportsRoutes } from './test-reports-routes';
import { registerJobsRoutes } from './jobs-routes';
import { registerAgenticRoutes } from './agentic-routes';
import { registerHomeRoutes } from './agents/home-routes';
import { processDueHomeBriefs } from './agents/home-brief';
import { registerAgenticTriggersRoutes } from './agentic-triggers-routes';
import { registerAguiMonitorRoutes } from './agents/agui-monitor-server';
import { registerTriggerEngine, processDueAgenticTriggers } from './agents/trigger-engine';
import { AgenticWebhookEnvelopeSchema } from './agents/triggers';
import { emitAgenticEvent } from './agents/event-bus';
import { maybeNotifyInboundItem } from './agents/inbound-notify';
import { isAgenticRuntimeEnabled } from './agents/runtime-feature';
import { recordAgentAudit } from './agents/odoo-tools';
import { registerGdprRoutes } from './gdpr-routes';
import { registerTestReportRoutes } from './testreport-routes';
import { registerLookerStudioRoutes } from './looker-studio-routes';
import { registerCrmConnectorRoutes } from './crm-connectors-routes';
import { registerCrmGenericRoutes, registerLeadResponsiblesRoutes } from './crm/routes';
import { isCrmGenericEnabled, processQueue } from './crm/service';
import type { TenantContext } from './tenant';
import { registerTelegramRoutes } from './telegram-routes';
import { registerRedditRoutes } from './reddit-routes';
import { registerTwitchRoutes } from './twitch-routes';
import { registerCoeditingRoutes } from './coediting-routes';
import { createTutorialRoutes } from './tutorials-routes';
import { createLookerStudioConnection } from './looker-studio';
import { parseTourSteps, getDefaultTourSteps, TOUR_STEPS_SETTING_KEY, type TourStep } from './tour';
import { buildManifest, buildInstanceInfo } from './pwa';
import { runWithWhiteLabel } from './white-label';
import { getPlagiarismSettings, setPlagiarismSettings } from './plagiarism';
import { getResearchSettings, setResearchSettings } from './research';
import { getGrammarSettings, setGrammarSettings } from './grammar-checker';
import { seedDefaultTemplates } from './templates';
import {
  createSearchVerification,
  getSearchVerifications,
  getSearchVerificationById,
  updateSearchVerification,
  deleteSearchVerification,
  verifyDnsRecord,
  verifyHtmlFile,
  renderSearchVerificationPage,
  renderSearchVerificationDetailPage,
  normalizeDomain,
} from './search-verification';

const app = new Hono();

// CW-156: global safe error handlers — unhandled route errors become a
// canonical text 500 (no stack paths/SQL leaked), unknown routes a text 404.
installSafeErrorHandlers(app);

const DRAFT_LOCK_TTL_SECONDS = 15 * 60;
const COLLISION_LOCK_TTL_SECONDS = 5 * 60;

function getNonce(c: any): string | undefined {
  const nonce = c.get('nonce');
  return typeof nonce === 'string' ? nonce : undefined;
}

function renderLayout(c: any, title: string, content: string, user?: { username: string; role: string }) {
  return views.layout(title, content, user, getNonce(c));
}

function renderPermissionDeniedPage(c: any, user: { username: string; role: string }) {
  return views.permissionDeniedPage(user, getNonce(c));
}

function injectNonce(html: string, nonce: string | undefined): string {
  if (!nonce) return html;
  return html.replace(/<script(?![^>]*\bnonce=)([^>]*)>/gi, `<script nonce="${escapeHtml(nonce)}"$1>`);
}

function renderHtml(c: any, html: string, status?: number) {
  return c.html(injectNonce(html, getNonce(c)), status);
}

function formatTestResult(success: boolean, message: string, error?: string): string {
  if (success) return message;
  const err = error || '';
  const lowerErr = err.toLowerCase();
  let solution = 'Revisá la configuración y la conectividad de red.';
  if (lowerErr.includes('api key') || lowerErr.includes('unauthorized') || lowerErr.includes('401')) {
    solution = 'Revisá que la API key sea correcta y esté activa en el proveedor.';
  } else if (lowerErr.includes('endpoint') || lowerErr.includes('connect') || lowerErr.includes('enotfound') || lowerErr.includes('econnrefused')) {
    solution = 'Verificá que el endpoint/URL sea accesible desde este servidor y que el servicio esté corriendo.';
  } else if (lowerErr.includes('model')) {
    solution = 'Revisá que el nombre del modelo exista en el proveedor seleccionado.';
  } else if (lowerErr.includes('rate limit') || lowerErr.includes('429') || lowerErr.includes('quota')) {
    solution = 'Esperá unos minutos o usá otra configuración con fallback.';
  } else if (lowerErr.includes('timeout')) {
    solution = 'Intentá de nuevo; si persiste, verificá la latencia de red.';
  } else if (lowerErr.includes('invalid credentials') || lowerErr.includes('token expired')) {
    solution = 'Reconectá la cuenta u obtené nuevas credenciales.';
  }
  return `${message}.${err ? ` Error técnico: ${err}.` : ''} Posible solución: ${solution}`;
}

import {
  generateClientPreviewToken,
  verifyClientPreviewToken,
  getClientPreviewStatus,
  getClientFeedbackHistory,
  getDraftScheduledAt,
  getSelectedNetworks,
  notifyClientApprovalDecision,
} from './client-approval';

// Reload editable settings from the database.
reloadConfigFromDb();

// Warm up Ollama guard models to avoid cold-load timeouts.
warmUpOllamaGuards().catch(() => {});

// Automatic database backup at startup (at most one per day).
function backupDatabase() {
  try {
    const dbPath = config.databasePath;
    if (!existsSync(dbPath)) return;
    const backupDir = resolve(dirname(dbPath), 'backups');
    mkdirSync(backupDir, { recursive: true });

    const date = new Date();
    const suffix = `${date.getFullYear()}${String(date.getMonth() + 1).padStart(2, '0')}${String(date.getDate()).padStart(2, '0')}`;
    const backupPath = resolve(backupDir, `${basename(dbPath, '.db')}-${suffix}.db`);

    if (existsSync(backupPath)) {
      const stats = statSync(backupPath);
      const ageHours = (Date.now() - stats.mtime.getTime()) / (1000 * 60 * 60);
      if (ageHours < 24) return;
    }

    copyFileSync(dbPath, backupPath);
    logger.info(`[Backup] Database backed up to ${backupPath}`);

    // Keep only the 10 most recent backups.
    const files = readdirSync(backupDir)
      .filter(f => f.endsWith('.db'))
      .map(f => ({ name: f, path: resolve(backupDir, f), mtime: statSync(resolve(backupDir, f)).mtime.getTime() }))
      .sort((a, b) => b.mtime - a.mtime);
    files.slice(10).forEach(f => {
      try { unlinkSync(f.path); } catch {}
    });
  } catch (err: any) {
    logger.error('[Backup error]', err.message);
  }
}
backupDatabase();

app.get('/', async (c) => {
  const token = getCookie(c, 'session');
  if (!token) return c.redirect('/admin/login');
  const payload = await verifySession(token);
  if (!payload) return c.redirect('/admin/login');
  return c.redirect('/admin');
});

app.use('*', securityHeadersMiddleware());
app.use('*', bodySizeLimitMiddleware());
app.use('*', securityMonitorMiddleware());
app.use('*', globalRateLimitMiddleware());
// GNORM CW1 Zero Blind Buttons: agent off (AGENT_ENABLED/MCP_ENABLED=false) -> every mutation 503.
app.use('*', agentKillSwitchMiddleware());
// A write blocked at the data layer (GET handlers or jobs that save) answers 503, never a 500.
app.onError((err, c) => {
  if ((err as { code?: string })?.code === 'agent_disabled') return problem(c, 503, 'Agent/MCP disabled: Zero Blind Buttons blocks every write while the agent is off.', { code: 'agent_disabled' });
  logger.error('[unhandled]', err);
  return c.text('Internal Server Error', 500);
});

// Extension API (browser extension quick-post). Must be registered before /admin middlewares
// so it is not subject to CSRF or the admin IP allowlist.

// Apply white-label context to all admin routes before protected middleware runs.
app.use('/admin', async (c, next) => {
  const whiteLabel = await hasFeature('white_label');
  return runWithWhiteLabel(whiteLabel, next);
});
app.use('/admin/*', async (c, next) => {
  const whiteLabel = await hasFeature('white_label');
  return runWithWhiteLabel(whiteLabel, next);
});

// Admin protection stack: IP allowlist, CSRF token validation, feature gating.
app.use('/admin', adminIpAllowlistMiddleware());
app.use('/admin/*', adminIpAllowlistMiddleware());
app.use('/admin/*', csrfMiddleware());
app.use('/admin/*', featureGateMiddleware());

// GNORM CW9: agent mediation of EVERY /admin write, whatever auth wrapper the route uses (requireAuth,
// requireOwner, requirePermission, sub-apps): intent + policy decision traced before the handler runs,
// result traced after, same trace_id. Sensitive routes were already stopped by the HITL gate above.
const agentMediation: MiddlewareHandler = async (c, next) => {
  // C19-e16082: mediation is unconditional (no config/test switch): it only runs for named low-risk classes and never blocks them.
  if (c.req.method === 'GET' || c.req.method === 'HEAD' || c.req.method === 'OPTIONS') return next();
  // Sensitive routes belong to the HITL gate (its own trace); approved replays are traced by the gate too.
  // The approval header alone never skips mediation: it is only verified (consumeApproval) on gated routes.
  // Only named low-risk write classes are mediated; 'hitl' (gated or UNMAPPED, fail-closed) goes to the gate below.
  if (classifyWrite(c.req.method, c.req.path).tier !== 'mediated') return next();
  const user = (await getUser(c)) ?? null;
  const tctx = user ? buildTenantContext(user) : null;
  const tid = tctx && !tctx.isOwner ? tctx.tenantId : null;
  // In-process dispatch of the MCP tool cowork.mediate_write: a refusal means the request does not run.
  const refused = await mediateLegacyWrite(c, user, tid);
  if (refused) return problem(c, 409, 'Esta acción necesita aprobación humana del cambio exacto: usá Co-Work.', { code: refused.code });
  await next();
  traceLegacyWrite(c, user, tid, c.res.status);
};
app.use('/admin/*', agentMediation);
app.use('/advocacy/*', agentMediation); // employee-advocacy pages: human buttons outside /admin
// C19-afc9ce: the browser-extension API is a button too: its writes go through the same MCP mediation (registered after it).
app.use('/api/extension/*', agentMediation);
registerExtensionApi(app);

/** Hono route pattern -> regex source: :p, :p{re}, :p? and * are all understood (never fails open). */
function routePatternToRegex(pattern: string): string {
  let out = '';
  for (const seg of pattern.split('/').filter(Boolean)) {
    const m = seg.match(/^:([A-Za-z0-9_]+)(\{(.+)\})?(\?)?$/);
    if (seg === '*') out += '(?:/.*)?';
    else if (m) out += m[4] ? `(?:/${m[3] ? `(?:${m[3]})` : '[^/]+'})?` : `/${m[3] ? `(?:${m[3]})` : '[^/]+'}`;
    else out += '/' + seg.replace(/[.+?^${}()|[\]\\*]/g, '\\$&');
  }
  return out || '/';
}
export { postRouteExists };

/** True when a POST route matching this concrete path is registered (Hono app.routes, lazily compiled). */
const routeMatchers = new Map<string, RegExp[]>();
function routeExists(method: string, path: string): boolean {
  let m = routeMatchers.get(method);
  if (!m) {
    m = app.routes
      .filter((r) => r.method === method) // app.use middleware shows up as ALL: never a handler
      .map((r) => new RegExp('^' + routePatternToRegex(r.path) + '$'));
    routeMatchers.set(method, m);
  }
  return m.some((re) => re.test(path));
}
const postRouteExists = (path: string) => routeExists('POST', path);

// GNORM CW9: generic HITL gate for sensitive legacy routes (delete/send/reply/publish/approve/reject/retry):
// propose with a record snapshot -> human approves -> the ORIGINAL handler runs once (single-use token).
const hitlGate: MiddlewareHandler = async (c, next) => {
  // Every write classified 'hitl' goes through the HITL gate: POST on a sensitive path, ANY HTTP
  // DELETE/PUT/PATCH, and any POST not in a named low-risk write class (fail-closed, gate-paths.ts).
  const gatedMethod = classifyWrite(c.req.method, c.req.path).tier === 'hitl';
  // coworkStrict() (src/cowork/strict.ts) is ALWAYS true outside the test runner: COWORK_STRICT=0 is honored only with
  // NODE_ENV=test (handler-logic tests); production/development cannot switch the gate off (hardening.test.ts C19-e16082).
  if (!gatedMethod || !coworkStrict()) return next();
  const user = await getUser(c);
  if (!user) return next(); // the route's requireAuth redirects to login
  if (consumeApproval(c.req.header(APPROVAL_HEADER), c.req.path, c.req.method, user.id)) return next();
  const tctx = buildTenantContext(user);
  if (!tctx) return next(); // fail-closed tenant check happens in requireAuth
  const tid = tctx.isOwner ? null : tctx.tenantId;
  // Only gate a POST route that really exists (an unknown path must 404 normally, never render a card).
  if (!routeExists(c.req.method, c.req.path)) return next();
  // JSON bodies are kept and replayed as JSON (the original handler may read c.req.json()).
  const isJson = (c.req.header('content-type') || '').includes('application/json');
  let raw: Record<string, unknown>;
  let json: unknown = undefined;
  try {
    if (isJson) { json = await c.req.json(); raw = {}; } else raw = await c.req.parseBody();
  } catch { return problem(c, 400, 'unreadable request body', { code: 'bad_body' }); }
  // Fail closed: a body the gate cannot show and replay exactly (files, x[] arrays) is refused, never let
  // through ungated (kimi r2). The request shape must not decide whether HITL applies.
  if (Object.values(raw).some((v) => typeof v !== 'string')) return problem(c, 409, 'Esta acción sensible no acepta archivos ni listas: usá la acción de Co-Work correspondiente.', { code: 'gated_body_unsupported' });
  const form = Object.fromEntries(Object.entries(raw).filter(([k]) => k !== '_csrf')) as Record<string, string>;
  const ref = c.req.header('referer') || '';
  const returnTo = ref.startsWith((config.panelUrl || '').replace(/\/$/, '')) || ref.startsWith('/') ? new URL(ref, 'http://x').pathname : null;
  // Missing or other tenant's record: same 404 as the data layer (N54), no proposal, no existence oracle.
  const snap = runWithTenantScope(tid, () => snapshot(c.req.path));
  if (snap.entity !== 'route' && snap.before === null) return c.notFound();
  const proposal = runWithTenantScope(tid, () => proposeLegacy({ method: c.req.method, path: c.req.path, query: new URL(c.req.url).search, form, json, return_to: returnTo }, tid, user.id));
  const sha = diffSha256(proposal.diffs);
  if (c.req.header('accept')?.includes('application/json')) return c.json({ ui_component: 'HITL_DIFF_CARD', proposal, diff_sha256: sha }, 202);
  return renderHtml(c, views.legacyApprovalPage(user, proposal, sha), 202);
};
app.use('/admin/*', hitlGate);
app.use('/advocacy/*', hitlGate);

// MCP server mount (configurable via app_settings)
if (config.mcp.enabled) {
  app.route('/mcp', createMcpServer({ apiKey: config.mcp.apiKey, allowedTools: config.mcp.allowedTools, tenantId: config.mcp.tenantId || undefined }));
  logger.info('[MCP] Servidor MCP montado en /mcp');
}

// Reteia / SgChat inbound social webhook
app.post('/webhooks/reteia/inbound', async (c) => {
  try {
    const encryptedSecret = getAppSetting('reteia_webhook_secret');
    const secret = encryptedSecret ? (decryptSecret(encryptedSecret) || '') : (process.env.RETEIA_WEBHOOK_SECRET || '');
    if (!secret) {
      return c.json({ ok: false, error: 'Webhook not configured' }, 501);
    }
    // Verify the HMAC-SHA256 signature before processing the webhook payload.
    // Comparacion timing-safe (fail-closed ante lengths distintas) y tolerance
    // de 5 minutos sobre el timestamp opcional anti-replay de firma capturada.
    const signature = c.req.header('X-Reteia-Signature') || '';
    const rawBody = await c.req.text();
    const expected = createHmac('sha256', secret).update(rawBody).digest('hex');
    const given = signature.trim().replace(/^sha256=/i, '').toLowerCase();
    const signatureOk =
      given.length === expected.length && timingSafeEqual(Buffer.from(given), Buffer.from(expected));
    if (!given || !signatureOk) {
      return c.json({ ok: false, error: 'Invalid signature' }, 401);
    }
    const tsHeader = c.req.header('X-Reteia-Timestamp') || '';
    if (!isTimestampFresh(tsHeader)) {
      return c.json({ ok: false, error: 'Stale timestamp' }, 401);
    }
    let payload: unknown;
    try {
      payload = JSON.parse(rawBody);
    } catch {
      return c.json({ ok: false, error: 'Invalid JSON body' }, 400);
    }
    // Idempotencia anti-replay: un event_id ya visto en 24h se confirma pero
    // no se reprocesa (los providers retiran y reenvian; sin esto un replay
    // duplicaria items de inbox y disparos de auto-reply).
    const topLevel = payload as { event_id?: unknown; id?: unknown };
    const eventId =
      typeof topLevel?.event_id === 'string' && topLevel.event_id
        ? topLevel.event_id
        : typeof topLevel?.id === 'string' && topLevel.id
          ? topLevel.id
          : null;
    if (eventId && isDuplicateEvent('reteia-inbound', eventId)) {
      return c.json({ ok: true, duplicated: true });
    }
    const items = (payload as any)?.items;
    if (!Array.isArray(items)) {
      return c.json({ ok: false, error: 'Missing items array' }, 400);
    }
    let processed = 0;
    const createdItems: { id: number; message_id: string; external_id: string; content: string | null; channel: string }[] = [];
    for (const item of items) {
      if (!item || typeof item !== 'object') continue;
      const channel = String(item.channel || '');
      const accountId = Number(item.account_id) || 0;
      const externalItemId = String(item.external_item_id || '');
      if (!channel || !externalItemId) continue;
      const itemType = ['comment', 'mention', 'dm', 'review'].includes(String(item.item_type))
        ? (String(item.item_type) as 'comment' | 'mention' | 'dm' | 'review')
        : 'comment';
      // Enable auto-reply only when the channel, MCP server, and social bridge are all on.
      const mcpEnabled = getAppSetting('mcp_server_enabled') === 'true';
      const bridgeEnabled = getAppSetting('social_bridge_enabled') === 'true';
      const autoEnabled = isSgChatAutoReplyEnabled(channel) && mcpEnabled && bridgeEnabled;
      const initialStatus = autoEnabled ? 'auto' : 'pending';
      // CW-140: detectar first-seen ANTES del upsert (la UNIQUE no distingue
      // insert de update); solo el primer aviso del item dispara notificación.
      const alreadySeenInbound = !!getSocialInboxItemByExternalId(channel, accountId, externalItemId);
      const created = createSocialInboxItem({
        channel,
        account_id: accountId,
        external_item_id: externalItemId,
        item_type: itemType,
        author_name: item.author_name != null ? String(item.author_name) : null,
        author_handle: item.author_handle != null ? String(item.author_handle) : null,
        content: item.content != null ? String(item.content) : null,
        url: item.url != null ? String(item.url) : null,
        status: initialStatus,
        replied_with_publication_id: null,
        raw_json: item.raw_json != null ? String(item.raw_json) : JSON.stringify(item),
        sentiment: null,
        priority: null,
        suggested_reply: null,
      });
      const messageId = item.message_id != null ? String(item.message_id) : `${channel}:${accountId}:${externalItemId}`;
      createdItems.push({
        id: created.id,
        message_id: messageId,
        external_id: externalItemId,
        content: created.content,
        channel,
      });
      if (autoEnabled) {
        queueItemForSgChat(created.id);
      }
      // CW-140: aviso de inbound (SgChat si está integrado, sino email).
      // Fire-and-forget, fail-open, idempotente (solo first-seen, ver arriba).
      // Tenant 'default': el inbox social es global.
      if (!alreadySeenInbound) {
        try {
          maybeNotifyInboundItem({
            channel,
            accountId,
            externalItemId,
            itemType,
            authorName: created.author_name,
            authorHandle: created.author_handle,
            content: created.content,
            url: created.url,
            itemDbId: created.id,
          });
        } catch {}
      }
      processed += 1;
    }

    // Analyze sentiment for created items in parallel; failures are logged but not blocking.
    await Promise.all(
      createdItems
        .filter(item => item.content)
        .map(async item => {
          try {
            const sentiment = await analyzeSentiment(item.content!);
            updateSocialInboxItem(item.id, { sentiment: sentiment.label, sentiment_score: sentiment.score });
          } catch (err: any) {
            logger.warn('[webhook/reteia/inbound] Error analizando sentimiento:', err.message);
          }
        })
    );
    audit(c, 'receive', 'social_inbox_webhook', undefined, `Reteia inbound webhook processed ${processed} items`);
    // CW-93: alimenta los triggers inbox de los agentes (fire-and-forget, el
    // bus nunca tira el request). Tenant 'default': el inbox social es global.
    for (const item of createdItems) {
      try {
        emitAgenticEvent('inbox.message', 'default', {
          event: 'reteia.inbound',
          text: item.content ?? '',
          channel: item.channel,
          external_id: item.external_id,
        });
      } catch {}
    }
    return c.json({ ok: true, processed, items: createdItems.map(i => ({ id: i.id, message_id: i.message_id, external_id: i.external_id, channel: i.channel })) });
  } catch (err: any) {
    logger.error('[webhooks/reteia/inbound]', err?.message || String(err));
    return c.json({ ok: false, error: 'Internal error' }, 500);
  }
});

// CW-93: webhook entrante de triggers agenticos. Vive antes de auth/CSRF: la
// autenticacion es el token de la URL, con comparacion timing-safe. Fail-closed
// total: sin token configurado o con token distinto responde 404 identico (el
// endpoint no es un oraculo de que el servicio existe).
app.post('/webhooks/agentic/:token', async (c) => {
  try {
    const expected = process.env.AGENTIC_WEBHOOK_TOKEN || '';
    const given = c.req.param('token') || '';
    const tokenOk =
      expected.length > 0 &&
      given.length === expected.length &&
      timingSafeEqual(Buffer.from(given), Buffer.from(expected));
    if (!tokenOk) {
      return c.json({ ok: false, error: 'Not found' }, 404);
    }
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return c.json({ ok: false, error: 'Invalid JSON body' }, 400);
    }
    const parsed = AgenticWebhookEnvelopeSchema.safeParse(body);
    if (!parsed.success) {
      return c.json({ ok: false, error: 'Invalid payload' }, 400);
    }
    emitAgenticEvent(parsed.data.type ?? 'webhook.received', 'default', {
      event: parsed.data.event,
      ...(parsed.data.payload ?? {}),
    });
    return c.json({ ok: true });
  } catch (err: any) {
    logger.error('[webhooks/agentic]', err?.message || String(err));
    return c.json({ ok: false, error: 'Internal error' }, 500);
  }
});

app.post('/admin/health-cooldown', async (c) => {
  const token = c.req.header('X-Watchdog-Token');
  if (!config.watchdogToken || token !== config.watchdogToken) {
    return c.json({ error: 'No autorizado.' }, 401);
  }
  try {
    const body = await c.req.json();
    const message = String(body.message || 'Rate limit / quota detectado por watchdog');
    createNotification('warning', 'Watchdog cooldown', message, '/admin/app-settings');
    const { notifySlackWatchdogCooldown } = await import('./slack-notify');
    await notifySlackWatchdogCooldown(message);
  } catch {}
  return c.json({ ok: true });
});

app.get('/health', (c) => {
  // Extended health check: DB connectivity, configured providers, and recent provider errors.
  let dbOk = false;
  let llm = false;
  let image = false;
  let rateLimited = false;
  let quotaError = false;

  try {
    db.prepare('SELECT 1').get();
    dbOk = true;
  } catch (e: any) {
    logger.error('[health] DB check failed:', e.message);
  }

  const llmCfg = getActiveLlmConfigs()[0];
  llm = !!llmCfg;

  const imageCfg = getDefaultImageConfig();
  image = !!imageCfg;

  // Detect whether the panel has recently seen provider rate-limit or quota errors.
  const recentErrors = dbOk
    ? (db.prepare("SELECT error_message FROM video_jobs WHERE status = 'error' AND updated_at > datetime('now', '-5 minutes') UNION ALL SELECT error_message FROM generation_jobs WHERE status = 'error' AND updated_at > datetime('now', '-5 minutes') LIMIT 5").all() as any[])
    : [];
  const errorText = recentErrors.map(e => (e.error_message || '').toLowerCase()).join(' ');
  rateLimited = errorText.includes('rate limit') || errorText.includes('too many requests') || errorText.includes('429');
  quotaError = errorText.includes('quota') || errorText.includes('billing') || errorText.includes('402');

  const healthy = dbOk && llm && image && !rateLimited && !quotaError;
  return c.json({
    status: healthy ? 'ok' : 'degraded',
    time: new Date().toISOString(),
    pid: process.pid,
    db: dbOk,
    llm,
    image,
    rateLimited,
    quotaError,
  }, healthy ? 200 : 503);
});

app.get('/api/v1/usage', async (c) => {
  const accept = c.req.header('accept') || '';
  try {
    const usage = await getPlanUsage();
    return c.json({ usage });
  } catch (err: any) {
    logger.error('[usage] Error reading plan usage:', err.message);
    const error = 'No se pudo leer el uso del plan.';
    if (accept.includes('application/json')) {
      return c.json({ error }, 500);
    }
    return c.text(error, 500);
  }
});

app.get('/static/*', async (c) => {
  const relativePath = c.req.path.replace(/^\/static\//, '');
  // Panel static assets are stored under panel/public during development and
  // bundled into dist/public for production. Some assets live directly under
  // public/ (brand, icons referenced by publicPathToStatic), others under
  // public/static/ (LLM logos). Try the nested static dir first, then fall
  // back to the panel public root.
  const staticDir = resolve(pwaPublicDir, 'static');
  const rootDir = pwaPublicDir;
  const nestedPath = resolve(staticDir, relativePath);
  const rootPath = resolve(rootDir, relativePath);
  // Reject paths that escape the panel public directory.
  if (!nestedPath.startsWith(staticDir) || !rootPath.startsWith(rootDir)) return c.notFound();
  let filePath = nestedPath;
  let file = Bun.file(filePath);
  if (!(await file.exists())) {
    filePath = rootPath;
    file = Bun.file(filePath);
    if (!(await file.exists())) return c.notFound();
  }
  return fileResponse(file, filePath);
});

app.get('/blog/*', async (c) => {
  const relativePath = c.req.path.replace(/^\/blog\//, '');
  const publicDir = resolve(config.siteRoot, 'public');
  const filePath = resolve(publicDir, 'blog', relativePath);
  // Reject paths that escape the blog directory.
  if (!filePath.startsWith(resolve(publicDir, 'blog'))) return c.notFound();
  const file = Bun.file(filePath);
  if (!(await file.exists())) return c.notFound();
  return fileResponse(file, filePath);
});

app.get('/generated/*', async (c) => {
  const relativePath = c.req.path.replace(/^\/generated\//, '');
  const publicDir = resolve(config.siteRoot, 'public');
  const filePath = resolve(publicDir, 'generated', relativePath);
  // Reject paths that escape the generated directory.
  if (!filePath.startsWith(resolve(publicDir, 'generated'))) return c.notFound();
  const file = Bun.file(filePath);
  if (!(await file.exists())) return c.notFound();
  return fileResponse(file, filePath);
});

const STATIC_MIME_TYPES: Record<string, string> = {
  '.js': 'application/javascript',
  '.mjs': 'application/javascript',
  '.css': 'text/css',
  '.html': 'text/html',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.pdf': 'application/pdf',
  '.csv': 'text/csv',
  '.txt': 'text/plain',
  '.xml': 'application/xml',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
};

function resolveContentType(filePath: string, fallbackType?: string): string {
  const extIndex = filePath.lastIndexOf('.');
  const ext = extIndex > -1 ? filePath.slice(extIndex).toLowerCase() : '';
  return STATIC_MIME_TYPES[ext] || fallbackType || 'application/octet-stream';
}

function fileResponse(file: Bun.BunFile, filePath: string): Response {
  const contentType = resolveContentType(filePath, file.type || undefined);
  return new Response(file, { headers: { 'Content-Type': contentType } });
}

async function servePublicFile(c: any, relativePath: string) {
  const publicDir = resolve(config.siteRoot, 'public');
  const filePath = resolve(publicDir, relativePath);
  // Reject paths that escape the public directory.
  if (!filePath.startsWith(publicDir)) return c.notFound();
  const file = Bun.file(filePath);
  if (!(await file.exists())) return c.notFound();
  return fileResponse(file, filePath);
}

// PWA files: prefer panel/public during development, otherwise use siteRoot/public
// when the app is packaged in dist/.
const panelPublicDir = resolve(import.meta.dir, '../public');
const pwaPublicDir = existsSync(resolve(panelPublicDir, 'manifest.json'))
  ? panelPublicDir
  : resolve(config.siteRoot, 'public');

async function servePwaFile(c: any, relativePath: string) {
  const filePath = resolve(pwaPublicDir, relativePath);
  // Reject paths that escape the PWA public directory.
  if (!filePath.startsWith(pwaPublicDir)) return c.notFound();
  const file = Bun.file(filePath);
  if (!(await file.exists())) return c.notFound();
  return fileResponse(file, filePath);
}

app.get('/manifest.json', (c) => {
  const manifest = buildManifest();
  return c.json(manifest);
});
app.get('/api/v1/instance-info', async (c) => {
  const info = await buildInstanceInfo();
  const user = await getUser(c);
  if (user) return c.json(info);
  // Sin sesión: solo identidad pública de marca (la usa el service worker PWA
  // para branding offline). Nunca exponer panelUrl, licencia, uso agregado ni
  // identidad de email a clientes no autenticados.
  const b = info.brand;
  return c.json({
    brand: {
      company_name: b.company_name,
      slogan: b.slogan,
      logo_path: b.logo_path,
      favicon_path: b.favicon_path,
      primary_color: b.primary_color,
      secondary_color: b.secondary_color,
      accent_color: b.accent_color,
      text_color: b.text_color,
      muted_color: b.muted_color,
      panel_title: b.panel_title,
      pwa_theme_color: b.pwa_theme_color,
      pwa_background_color: b.pwa_background_color,
    },
  });
});
app.get('/sw.js', (c) => servePwaFile(c, 'sw.js'));
app.get('/tour.js', (c) => servePwaFile(c, 'tour.js'));
app.get('/confirm-dialog.js', (c) => servePwaFile(c, 'confirm-dialog.js'));
// public/js/*.js page scripts (review.js, image-composer.js, llm-settings.js, cowork.js). Strict CSP
// allows 'self' scripts; they were referenced by views but had no route (404). Flat names only.
app.get('/js/:file', (c) => {
  const file = c.req.param('file');
  return /^[a-z0-9-]+\.js$/.test(file) ? servePwaFile(c, `js/${file}`) : c.notFound();
});
app.get('/agui-monitor.js', (c) => servePwaFile(c, 'agui-monitor.js'));
app.get('/css/accessibility.css', (c) => servePwaFile(c, 'css/accessibility.css'));
app.get('/css/design-tokens.css', (c) => servePwaFile(c, 'css/design-tokens.css'));
app.get('/icons/*', async (c) => {
  const relativePath = c.req.path.replace(/^\/icons\//, '');
  return servePwaFile(c, `icons/${relativePath}`);
});

async function getUser(c: any) {
  const token = getCookie(c, 'session');
  if (!token) return null;
  const payload = await verifySession(token);
  if (!payload) return null;
  return getUserById(payload.id);
}

function requireAuth(handler: (c: any, user: any) => Promise<Response> | Response, ...permissions: string[]) {
  return async (c: any) => {
    const user = await getUser(c);
    if (!user) return c.redirect('/admin/login');
    c.set('user', user);
    // S1 multi-tenant: sin tenant asignado (y sin ser el dueno) = deny (fail-closed).
    const tenantContext = buildTenantContext(user);
    if (!tenantContext) {
      if (c.req.header('accept')?.includes('application/json')) {
        return c.json({ error: 'Tu usuario no tiene un tenant asignado. Contactá al administrador.' }, 403);
      }
      return renderHtml(c, renderPermissionDeniedPage(c, user), 403);
    }
    c.set('tenantContext', tenantContext);
    const path = c.req.path;
    if (user.totp_secret === PENDING_TOTP && path !== '/admin/setup-2fa' && path !== '/admin/logout') {
      return c.redirect('/admin/setup-2fa');
    }
    if (permissions.length && !hasAnyPermission(user.id, permissions)) {
      if (c.req.header('accept')?.includes('application/json')) {
        return c.json({ error: 'No tenés permiso para realizar esta acción.' }, 403);
      }
      return renderHtml(c, renderPermissionDeniedPage(c, user), 403);
    }
    // Propaga el tenant a todo lo que corre dentro del handler (resolver LLM
    // BYOK, metricas por tenant) via AsyncLocalStorage. El dueno = null.
    // GNORM N54: a by-id write on another tenant's row answers 404 instead of a silent redirect
    return runWithTenantScope(tenantContext.isOwner ? null : tenantContext.tenantId, async () => {
      const res = await handler(c, user);
      const out = wasCrossTenantDenied() ? c.notFound() : res;
      return out;
    });
  };
}

/**
 * A1 hardening (IDOR cross-tenant): filtro de tenant para lookups de recursos
 * por id (drafts, campaigns). El dueno recibe undefined (ve todo); un usuario
 * de tenant recibe su tenantId, asi las filas de otros tenants no se encuentran.
 */
function tenantScope(c: any): string | undefined {
  const ctx = getTenantContext(c);
  return ctx.isOwner ? undefined : ctx.tenantId ?? undefined;
}

/**
 * S1 hardening: owner-only variant of requireAuth for global-write actions.
 *
 * Global resources (master prompts, LLM configs, app settings) are shared by
 * every tenant, so any tenant-scoped user with an edit permission must not be
 * able to mutate them. requireAuth has already set tenantContext on `c` before
 * the handler runs, so this fails closed on any non-owner tenant user.
 */
function requireOwner(handler: (c: any, user: any) => Promise<Response> | Response, ...permissions: string[]) {
  return requireAuth(async (c: any, user: any) => {
    if (!getTenantContext(c).isOwner) {
      if (c.req.header('accept')?.includes('application/json')) {
        return c.json({ error: 'Solo el dueño de la instalación puede realizar esta acción.' }, 403);
      }
      return renderHtml(c, renderPermissionDeniedPage(c, user), 403);
    }
    return handler(c, user);
  }, ...permissions);
}

/**
 * S9: envuelve un handler de acción sensible exigiendo step-up 2FA.
 *
 * Si la policy está aplicada y la sesión no tiene marca de step-up válida para
 * la acción, se renderiza el challenge en lugar de ejecutar el handler. Con
 * la policy apagada es un passthrough transparente (kill switch).
 */
function withStepUp(action: twofa.StepUpAction, handler: (c: any, user: any) => Promise<Response> | Response) {
  return (c: any, user: any) => {
    if (!twofa.requiresStepUp(user.id, action, getCookie(c, 'session') || '')) {
      return handler(c, user);
    }
    // GET: se vuelve a la misma página tras verificar. POST: el body no se
    // puede reenviar, así que se vuelve a la página del formulario (referer)
    // para que el usuario reintente la acción (desviación documentada S9).
    let next = c.req.path;
    if (c.req.method !== 'GET') {
      const refPath = (c.req.header('referer') || '').replace(/^https?:\/\/[^/]+/, '');
      next = refPath.startsWith('/admin') ? refPath : '/admin';
    }
    return renderHtml(c, views.stepUpChallengePage(user, action, safeNext(next)));
  };
}

app.get('/admin/login', (c) => renderHtml(c, views.loginPage(undefined, getNonce(c))));

app.post('/admin/login', async (c) => {
  const ip = getClientIp(c);
  const body = await c.req.parseBody();

  // Anti-bot honeypot: reject if the hidden field was filled.
  if (isHoneypotFilled(body as Record<string, unknown>)) {
    audit(c, 'login_failed', 'auth', undefined, `Honeypot triggered from IP ${ip}`);
    return renderHtml(c, views.loginPage('Usuario o contraseña incorrectos', getNonce(c)));
  }

  // Brute-force protection: temporary block after too many failures. The
  // message carries the exact unblock instant so users know what is
  // happening (the page renders it in the viewer's local time).
  const brute = isLoginBruteForced(ip);
  if (brute.blocked) {
    audit(c, 'login_failed', 'auth', undefined, `IP ${ip} bloqueada por fuerza bruta`);
    return renderHtml(c, views.loginPage(bruteForceBlockMessage(brute), getNonce(c), brute.unblockAtMs));
  }

  const parsed = parseFormBody(body as Record<string, unknown>, loginSchema);
  if (!parsed.success) {
    audit(c, 'login_failed', 'auth', undefined, `Usuario ${String((body as any).username || '')}`);
    return renderHtml(c, views.loginPage('Usuario o contraseña incorrectos', getNonce(c)));
  }

  const { username, password, token } = parsed.data;
  // G-idx: los códigos TOTP se copian/pegan con espacios de más; se normalizan.
  const code = (token || '').trim();

  // Per-account brute-force lockout: failures accumulate per username within
  // the window, so rotating the client IP does not bypass the block.
  const accountBrute = isAccountBruteForced(username);
  if (accountBrute.blocked) {
    audit(c, 'login_failed', 'auth', undefined, `Cuenta ${username} bloqueada por fuerza bruta`);
    return renderHtml(c, views.loginPage(bruteForceBlockMessage(accountBrute), getNonce(c), accountBrute.unblockAtMs));
  }

  const user = getUserByUsername(username);
  if (!user) {
    recordLoginAttempt(ip, username, false);
    audit(c, 'login_failed', 'auth', undefined, `Usuario ${username}`);
    cleanupOldLoginAttempts();
    return renderHtml(c, views.loginPage('Usuario o contraseña incorrectos', getNonce(c)));
  }

  const validPassword = await verifyPassword(password, user.password_hash);
  if (!validPassword) {
    recordLoginAttempt(ip, username, false);
    audit(c, 'login_failed', 'auth', undefined, `Usuario ${username}`);
    cleanupOldLoginAttempts();
    return renderHtml(c, views.loginPage('Usuario o contraseña incorrectos', getNonce(c)));
  }

  // S9 (2FA all-levels): con AUTH_2FA_ENFORCE=on el segundo factor se
  // verifica contra el factor cifrado del módulo twofa (backup codes,
  // lockout por intentos, audit trail). Con enforce=off (default) este
  // bloque no corre y el flujo es exactamente el de antes.
  if (twofa.isTwofaEnforced()) {
    if (user.totp_secret === PENDING_TOTP) {
      // Usuario sin enrolar: entra por grace con warning, NUNCA bloqueado
      // (invariante never-lockout-unenrolled del contrato). El redirect a
      // /admin/setup-2fa lo fuerza el requireAuth existente.
      const grace = twofa.evaluateGraceOnLogin(user);
      twofa.auditTwofa('2fa.verify_ok', {
        actorId: user.id, actorUsername: user.username, tenantId: user.tenant_id, role: grace.role,
        result: 'ok', details: `login dentro del período de grace (${grace.phase})`, ip,
      });
      recordLoginAttempt(ip, username, true);
      cleanupOldLoginAttempts();
      const { session, csrf } = await createSession(user);
      setCookie(c, 'session', session, sessionCookieOptions);
      setCsrfToken(c, csrf);
      return c.redirect('/admin/setup-2fa');
    }

    const verified = twofa.verifyUserCode(user, code, 'login', ip);
    if (!verified.ok) {
      recordLoginAttempt(ip, username, false);
      cleanupOldLoginAttempts();
      return renderHtml(c, views.loginPage(verified.error, getNonce(c)));
    }

    recordLoginAttempt(ip, username, true);
    cleanupOldLoginAttempts();
    const { session, csrf } = await createSession(user);
    setCookie(c, 'session', session, sessionCookieOptions);
    setCsrfToken(c, csrf);
    return c.redirect('/admin');
  }

  // First login: the user must enter code 100104 and set up 2FA.
  if (user.totp_secret === PENDING_TOTP) {
    if (code !== '100104') {
      recordLoginAttempt(ip, username, false);
      audit(c, 'login_failed', 'auth', undefined, `Usuario ${username}`);
      cleanupOldLoginAttempts();
      return renderHtml(c, views.loginPage('Usuario o contraseña incorrectos', getNonce(c)));
    }
    recordLoginAttempt(ip, username, true);
    cleanupOldLoginAttempts();
    const { session, csrf } = await createSession(user);
    setCookie(c, 'session', session, sessionCookieOptions);
    setCsrfToken(c, csrf);
    return c.redirect('/admin/setup-2fa');
  }

  const validTOTP = verifyAndConsumeTOTP(user.id, code, user.totp_secret);
  if (!validTOTP) {
    recordLoginAttempt(ip, username, false);
    audit(c, 'login_failed', 'auth', undefined, `Usuario ${username}`);
    cleanupOldLoginAttempts();
    return renderHtml(c, views.loginPage('Usuario o contraseña incorrectos', getNonce(c)));
  }

  recordLoginAttempt(ip, username, true);
  cleanupOldLoginAttempts();
  const { session, csrf } = await createSession(user);
  setCookie(c, 'session', session, sessionCookieOptions);
  setCsrfToken(c, csrf);
  return c.redirect('/admin');
});

app.post('/admin/logout', (c) => {
  deleteCookie(c, 'session', { path: '/' });
  deleteCsrfToken(c);
  return c.redirect('/admin/login');
});

app.get('/admin/setup-2fa', requireAuth(async (c, user) => {
  // G-idx: si ya hay un secreto pendiente (enrolamiento empezado), se reutiliza
  // para que el QR no cambie entre visitas; si no, se genera y guarda uno nuevo.
  const pending = getPendingTwofaSecret(user.id);
  const totp = pending
    ? { base32: pending, otpauth_url: `otpauth://totp/${encodeURIComponent(`${getBrand().panel_title} (${user.username})`)}?secret=${pending}` }
    : generateTOTPSecret(user.username);
  if (!pending) savePendingTwofaSecret(user.id, totp.base32);
  // S9: con la policy aplicada, el usuario que aún no enroló su factor ve un
  // aviso de plazo de gracia (no se evalúa el grace acá para no consumir
  // entradas: eso ocurre en el login).
  const graceWarning = twofa.isTwofaEnforced() && !twofa.hasFactor(user.id) && user.totp_secret === PENDING_TOTP
    ? 'Configurá tu segundo factor dentro de tu plazo de gracia para seguir usando el panel.'
    : undefined;
  return renderHtml(c, await views.setup2FAPage(user, totp.base32, totp.otpauth_url, '', false, undefined, graceWarning));
}));

app.post('/admin/setup-2fa', requireAuth(async (c, user) => {
  const body = await c.req.parseBody();
  const secret = String(body.secret || '');
  const token = String(body.token || '').trim();

  if (!secret || !token) {
    return renderHtml(c, await views.setup2FAPage(user, secret, '', 'Ingresá el código de tu app autenticadora.', true));
  }

  if (!verifyTOTP(token, secret)) {
    return renderHtml(c, await views.setup2FAPage(user, secret, '', 'Código incorrecto. Probá de nuevo.', true));
  }

  // G-idx: enrolamiento confirmado, el secreto pendiente deja de tener sentido.
  clearPendingTwofaSecret(user.id);

  // S9: con la policy aplicada se guarda el secreto CIFRADO en reposo junto con
  // los códigos backup (se muestran una sola vez, por eso no se redirige acá).
  if (twofa.isTwofaEnforced()) {
    let backupCodes: string[];
    try {
      backupCodes = twofa.enrollFactor(user.id, secret);
    } catch (err: any) {
      return renderHtml(c, await views.setup2FAPage(user, secret, '', err?.message || 'No se pudo guardar tu segundo factor.', true));
    }
    await updateUser(user.id, { totpSecret: secret });
    twofa.auditTwofa('2fa.enroll', {
      actorId: user.id, actorUsername: user.username, tenantId: user.tenant_id,
      role: twofa.mapContractRole(user), result: 'ok', details: 'enrolamiento inicial en setup-2fa',
      ip: getClientIp(c),
    });
    return renderHtml(c, await views.setup2FAPage(user, secret, '', '2FA activado correctamente. Guardá tus códigos de respaldo en un lugar seguro.', false, backupCodes));
  }

  await updateUser(user.id, { totpSecret: secret });
  return c.redirect('/admin');
}));

// S9: challenge de step-up para acciones sensibles (ver contrato 2fa_all_levels_v1.md).
app.get('/admin/2fa/stepup', requireAuth(async (c, user) => {
  const action = String(c.req.query('action') || '');
  const next = String(c.req.query('next') || '/admin');
  if (!twofa.isTwofaEnforced() || !(twofa.STEP_UP_ACTIONS as readonly string[]).includes(action)) {
    return c.redirect(safeNext(next));
  }
  return renderHtml(c, views.stepUpChallengePage(user, action as twofa.StepUpAction, safeNext(next)));
}));

app.post('/admin/2fa/stepup', requireAuth(async (c, user) => {
  const body = await c.req.parseBody();
  const action = String(body.action || '');
  const next = safeNext(String(body.next || '/admin'));
  const token = String(body.token || '').trim();
  if (!twofa.isTwofaEnforced()) return c.redirect(next);
  if (!(twofa.STEP_UP_ACTIONS as readonly string[]).includes(action)) {
    return renderHtml(c, views.stepUpChallengePage(user, 'publish', next, 'Acción no válida.', true));
  }
  const verified = twofa.verifyUserCode(user, token, 'stepup', getClientIp(c));
  if (!verified.ok) {
    return renderHtml(c, views.stepUpChallengePage(user, action as twofa.StepUpAction, next, verified.error, true));
  }
  twofa.grantStepUp(user.id, action as twofa.StepUpAction, getCookie(c, 'session') || '');
  return c.redirect(next);
}));

function safeNext(next: string): string {
  return next.startsWith('/admin') ? next : '/admin';
}

app.get('/admin', requireAuth(async (c, user) => {
  const summary = loadDashboardSummary();
  const metrics = summary.metrics;

  // Generate AI daily summary with a short timeout; fallback to rule-based summary on failure.
  let aiSummary: { text: string; provider?: string; error?: string } | undefined;
  try {
    const context = buildDashboardAiContext(metrics, summary.alerts, summary.accountHealth, summary.upcoming);
    const prompt = `Sos el asistente ejecutivo del panel de ${getBrand().company_name}. Resumí en 2 o 3 frases cortas el estado actual del panel para un usuario de marketing. Sé directo, sin metatexto ni emojis. Destacá solo lo que requiere atención (alertas altas, cuentas desconectadas, KPIs fuera de meta, publicaciones próximas) y cerrá con una acción recomendada.\n\nContexto actual:\n${context}`;
    const result = await Promise.race([
      generateContent({ prompt, system: buildSystemPrompt(), maxTokens: 400, temperature: 0.5 }),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('Timeout generando resumen')), 6000)),
    ]);
    if ((result as any).success && (result as any).text?.trim()) {
      aiSummary = { text: (result as any).text.trim(), provider: `${(result as any).provider || 'ia'} / ${(result as any).model || ''}`.replace(/\/$/, '') };
    } else {
      throw new Error((result as any).error || 'Respuesta vacía del LLM');
    }
  } catch (err: any) {
    aiSummary = {
      text: generateDashboardFallbackSummary(metrics, summary.alerts, summary.accountHealth, summary.upcoming),
      error: err?.message || 'IA no disponible',
    };
  }

  const enrichedSummary: DashboardSummaryData & { aiSummary?: typeof aiSummary } = { ...summary, aiSummary };
  let usage: Awaited<ReturnType<typeof getPlanUsage>> | undefined;
  try {
    usage = await getPlanUsage();
  } catch (err: any) {
    logger.warn('[dashboard] No se pudo cargar el uso del plan:', err.message);
  }
  // Checklist de configuración inicial: cada consulta ya corre en try/catch
  // dentro de computeSetupChecklist (tabla ausente = ítem no hecho).
  let setup: SetupChecklist | undefined;
  try {
    setup = computeSetupChecklist(user.tenant_id ?? 'default');
  } catch (err: any) {
    logger.warn('[dashboard] No se pudo calcular el checklist de setup:', err.message);
  }
  return renderHtml(c, views.dashboardPage(user, metrics, enrichedSummary, usage, setup));
}));

app.get('/admin/search', requireAuth((c, _user) => {
  const q = String(c.req.query('q') || '').trim().toLowerCase();
  if (!q) return c.json({ results: [] });

  const drafts = db.prepare(`
    SELECT id, title, status, 'draft' as type, '/admin/review/' || id as url
    FROM drafts
    WHERE lower(title) LIKE ? OR lower(content) LIKE ?
    ORDER BY updated_at DESC
    LIMIT 10
  `).all(`%${q}%`, `%${q}%`) as any[];

  const publications = db.prepare(`
    SELECT p.id, d.title, p.status, 'publication' as type, '/admin/publications' as url
    FROM publications p
    LEFT JOIN drafts d ON d.id = p.draft_id
    WHERE lower(d.title) LIKE ? OR lower(p.channel) LIKE ?
    ORDER BY p.created_at DESC
    LIMIT 10
  `).all(`%${q}%`, `%${q}%`) as any[];

  const accounts = db.prepare(`
    SELECT id, name, account_type as status, 'account' as type, '/admin/accounts/' || id as url
    FROM linkedin_accounts
    WHERE lower(name) LIKE ? OR lower(account_type) LIKE ?
    ORDER BY updated_at DESC
    LIMIT 10
  `).all(`%${q}%`, `%${q}%`) as any[];

  const posts = listBlogPosts()
    .filter((p: any) => (p.title || '').toLowerCase().includes(q) || (p.slug || '').toLowerCase().includes(q))
    .slice(0, 10)
    .map((p: any) => ({ title: p.title, slug: p.slug, type: 'blog', url: `/admin/blog/${encodeURIComponent(p.slug)}`, label: `Blog: ${p.title}`, category: 'Blog' }));

  const results = [
    ...drafts.map(d => ({ ...d, label: `Borrador: ${d.title || `#${d.id}`}`, category: 'Borradores' })),
    ...publications.map(p => ({ ...p, label: `Publicación: ${p.title || `#${p.id}`}`, category: 'Publicaciones' })),
    ...posts,
    ...accounts.map(a => ({ ...a, label: `LinkedIn: ${a.name}`, category: 'Cuentas' })),
  ].slice(0, 20);

  return c.json({ results });
}));

// GET /admin/generate redirige al centro omnicanal (/admin/omni). El composer
// legacy (POST, jobs SSE, save) sigue disponible para endpoints/programación.
app.get('/admin/generate', requireAuth(async (c) => c.redirect('/admin/omni')));

app.post('/admin/upload-image', requireAuth(async (c, _user) => {
  const body = await c.req.parseBody();
  const file = body.image as File | undefined;
  const slug = String(body.slug || 'draft');

  if (!file || !(file instanceof File)) {
    return c.json({ success: false, error: 'No se envió imagen' }, 400);
  }

  // Return the real HTTP status on validation failures: 413 over the image
  // size cap, 400 for any other rejection. This endpoint used to answer 200
  // with success:false, which broke the E2E upload boundary/error cases.
  const checked = validateUpload({ size: file.size, mime: file.type, name: file.name }, 'image');
  if (!checked.ok) {
    const status = file.size > UPLOAD_POLICIES.image.maxBytes ? 413 : 400;
    return c.json({ success: false, error: checked.error }, status);
  }

  const buffer = Buffer.from(await file.arrayBuffer());
  const result = processUploadedImage(buffer, file.type, file.name, slug);
  return c.json(result);
}));

app.post('/admin/upload-reference-image', requireAuth(async (c, _user) => {
  const body = await c.req.parseBody();
  const file = body.image as File | undefined;
  const slug = String(body.slug || 'reference');

  if (!file || !(file instanceof File)) {
    return c.json({ success: false, error: 'No se envió imagen' }, 400);
  }

  // Same status contract as /admin/upload-image: 413 over the size cap, 400
  // for any other validation rejection (was always 200 with success:false).
  const checked = validateUpload({ size: file.size, mime: file.type, name: file.name }, 'image');
  if (!checked.ok) {
    const status = file.size > UPLOAD_POLICIES.image.maxBytes ? 413 : 400;
    return c.json({ success: false, error: checked.error }, status);
  }

  const refsDir = resolve(config.siteRoot, 'public', 'generated', 'references');
  mkdirSync(refsDir, { recursive: true });

  const buffer = Buffer.from(await file.arrayBuffer());
  const safeSlug = sanitizeFilename(slug);
  const timestamp = Date.now();
  const random = Math.floor(Math.random() * 1_000_000);
  const filename = `references/${safeSlug}-${timestamp}-${random}.webp`;
  const result = processUploadedImage(buffer, file.type, file.name, slug, {
    targetDir: 'generated',
    filename,
    resize: false,
    quality: 85,
  });
  if (result.success) {
    registerGeneratedMediaAsset(result.url || result.filename || '', 'image', file.name, 'references');
  }
  return c.json(result);
}));

function buildLinkedInPrompt(topic: string, tone: string, keywords: string, target: string, length: string, sourcesBlock: string, siteContext: string, memoryBlock: string): string {
  const brand = getBrand();
  const companyName = brand.company_name || 'la empresa';
  return `Escribí un post de LinkedIn en español neutro, profesional y educado para ${companyName}.

Tema: ${topic}
Tono: ${tone}
Keywords: ${keywords}
Público objetivo: ${target}
${siteContext ? `\nContexto de la marca ${companyName} (usalo para mantener coherencia, no copies textualmente):\n${siteContext}\n` : ''}
${memoryBlock ? `\nMemoria relevante del sistema (usala para coherencia, no copies textualmente):\n${memoryBlock}\n` : ''}
${sourcesBlock ? `\nFuentes web consultadas:\n${sourcesBlock}\n` : ''}
Reglas de estilo: usá español neutro sin lunfardo ni jerga regional; sé cortés y claro. Los posts de LinkedIn NO llevan título; empezá directamente con el gancho o idea principal. Extensión: ${length}. Incluí 3-5 hashtags relevantes al final. Que sea directo, con gancho inicial y un solo párrafo corto o varios muy breves.

IMPORTANTE: devolvé ÚNICAMENTE el texto del post listo para publicar. NO incluyas título, introducciones como "Aquí tienes una propuesta", separadores "***", explicaciones ni metatexto. Solo el contenido del post.`;
}

function buildBlogPrompt(topic: string, tone: string, keywords: string, target: string, length: string, sourcesBlock: string, siteContext: string, memoryBlock: string): string {
  const brand = getBrand();
  const companyName = brand.company_name || 'la empresa';
  return `Escribí un artículo de blog en español neutro, profesional y educado para el sitio de ${companyName}.

Tema: ${topic}
Tono: ${tone}
Keywords: ${keywords}
Público objetivo: ${target}
${siteContext ? `\nContexto de la marca ${companyName} (usalo para mantener coherencia, no copies textualmente):\n${siteContext}\n` : ''}
${memoryBlock ? `\nMemoria relevante del sistema (usala para coherencia, no copies textualmente):\n${memoryBlock}\n` : ''}
${sourcesBlock ? `\nFuentes web consultadas:\n${sourcesBlock}\n` : ''}
Reglas de estilo: usá español neutro sin lunfardo ni jerga regional; sé cortés y claro. Incluí título con "# " al principio, subtítulos claros y una conclusión. Extensión: ${length}. Estructura SEO-friendly con párrafos escaneables.

IMPORTANTE: devolvé ÚNICAMENTE el artículo listo para publicar. NO incluyas introducciones, explicaciones ni metatexto.`;
}

function buildMasterPostPrompt(topic: string, tone: string, keywords: string, target: string, sourcesBlock: string, siteContext: string, memoryBlock: string): string {
  const brand = getBrand();
  const companyName = brand.company_name || 'la empresa';
  return `Escribí un post largo y completo (300-400 palabras) en español neutro, profesional y educado para ${companyName}. Este post maestro será la base para adaptar a cada red social.

Tema: ${topic}
Tono: ${tone}
Keywords: ${keywords}
Público objetivo: ${target}
${siteContext ? `\nContexto de la marca ${companyName} (usalo para coherencia, no copies textualmente):\n${siteContext}\n` : ''}
${memoryBlock ? `\nMemoria relevante del sistema (usala para coherencia, no copies textualmente):\n${memoryBlock}\n` : ''}
${sourcesBlock ? `\nFuentes web consultadas:\n${sourcesBlock}\n` : ''}
Reglas de estilo: usá español neutro sin lunfardo ni jerga regional; sé cortés y claro. Empezá directamente con el gancho o idea principal. Incluí 3-5 hashtags relevantes al final. Que sea directo, con gancho inicial y párrafos breves.

IMPORTANTE: devolvé ÚNICAMENTE el texto del post maestro listo para luego adaptar. NO incluyas título, introducciones como "Aquí tienes una propuesta", separadores "***", explicaciones ni metatexto. Solo el contenido del post.`;
}

function buildNetworkPrompt(network: string, topic: string, tone: string, keywords: string, target: string, sourcesBlock: string, siteContext: string, memoryBlock: string, master: string, masterContent?: string): string {
  const brand = getBrand();
  const companyName = brand.company_name || 'la empresa';
  const websiteUrl = brand.website_url || '';
  return `${master || `Sos el Community Manager de ${companyName}. Adaptá el contenido al tono de la red social indicada.`}
${masterContent ? `\n--- POST MAESTRO ---\n${masterContent}\n--- FIN POST MAESTRO ---\n\nAdaptá y resumí el post maestro anterior para la red objetivo. Mantené la idea central, el tono y las keywords, pero ajustá la extensión y formato al estilo de ${network}.` : ''}

Red objetivo: ${network}
Tema: ${topic}
Tono: ${tone}
Keywords: ${keywords}
Público objetivo: ${target}
${siteContext ? `\nContexto de la marca ${companyName} (usalo para coherencia, no copies textualmente):\n${siteContext}\n` : ''}
${memoryBlock ? `\nMemoria relevante del sistema:\n${memoryBlock}\n` : ''}
${sourcesBlock ? `\nFuentes web consultadas:\n${sourcesBlock}\n` : ''}
Reglas:
- LinkedIn: profesional, sin título, 150-250 palabras, español neutro, 3-5 hashtags.
- X / Twitter: conciso, gancho inicial, hashtags, máximo 280 caracteres.
- Facebook Page: conversacional, ligeramente más largo, emojis opcionales, cercano.
- Instagram: caption visual, emojis, hashtags, líneas cortas.
- Bluesky: similar a X pero permite más extensión, tono conversacional.
- TikTok: script/caption para video corto, frases directas y CTA.
- Pinterest: título llamativo + descripción${websiteUrl ? ` + link a ${websiteUrl}` : ''}.

IMPORTANTE: devolvé ÚNICAMENTE el texto listo para publicar en ${network}. NO incluyas título, introducciones ni metatexto salvo que la red lo requiera (Pinterest: primero el título, luego la descripción).`;
}

async function resolveCampaignFromBody(body: Record<string, unknown>): Promise<{ campaignId: number | null; error?: string }> {
  const createName = String(body.create_campaign_name || '').trim();
  if (createName) {
    try {
      const campaign = createCampaign({
        name: createName,
        description: String(body.create_campaign_description || '').trim() || undefined,
        objective: String(body.create_campaign_objective || '').trim() || undefined,
        targetAudience: String(body.create_campaign_target || '').trim() || undefined,
        keywords: String(body.create_campaign_keywords || '').trim() || undefined,
        desiredPosts: Math.max(2, Math.min(20, parseInt(String(body.create_campaign_posts || '5'), 10) || 5)),
        status: 'active',
      });
      return { campaignId: campaign.id };
    } catch (err: any) {
      return { campaignId: null, error: err.message || 'Error creando campaña' };
    }
  }
  const existingId = parseInt(String(body.campaign_id || ''), 10);
  if (!isNaN(existingId) && existingId > 0) {
    const campaign = getCampaignById(existingId);
    return { campaignId: campaign ? campaign.id : null };
  }
  return { campaignId: null };
}

function linkDraftToCampaign(draftId: number, campaignId: number | null, order: number) {
  if (!campaignId) return;
  db.prepare(`
    UPDATE drafts SET campaign_id = ?, campaign_order = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?
  `).run(campaignId, order, draftId);
}

app.post('/admin/generate', requireAuth(async (c, user) => {
  const body = await c.req.parseBody();
  const parsed = parseFormBody(body as Record<string, unknown>, generateSchema);
  if (!parsed.success) {
    return renderHtml(c, views.generatePage(user, { error: parsed.errors.join('; ') }, listGenerationJobs(user.id), getAllLlmConfigs(), getSocialAccountStatus(), [], null, null, getAllCampaigns('active')));
  }

  const topic = parsed.data.topic;
  const format = parsed.data.format;
  const tone = parsed.data.tone;
  const keywords = parsed.data.keywords;
  const target = parsed.data.target;
  const linkedinLength = String(body.linkedin_length || 'standard') as 'short' | 'standard' | 'long';
  const blogLength = String(body.blog_length || 'standard') as 'short' | 'standard' | 'long';
  const sources = String(body.sources || '');
  const category = String(body.category || 'ia');
  const country = String(body.country || 'both') as 'ar' | 'py' | 'both';
  const llmConfigId = parseInt(String(body.llm_config || ''), 10);
  const useConfigId = !isNaN(llmConfigId) && llmConfigId > 0 ? llmConfigId : undefined;
  const networksInput = Array.isArray(body.networks) ? body.networks.map(String) : body.networks ? [String(body.networks)] : [];
  const networks = networksInput.filter((n: string) => ['linkedin','twitter','facebook','instagram','bluesky','tiktok','pinterest','google_business'].includes(n));
  const generateImageFlag = String(body.generate_image || '') === 'on';
  const brandingFlag = String(body.branding || '') === 'on';
  const imageNetwork = String(body.image_network || networks[0] || 'linkedin');
  const referenceImage = String(body.reference_image || '');
  const editInstruction = String(body.edit_instruction || '');
  const imageConfig = getImageGenerationConfig();
  const masterSize = generateImageFlag ? getDefaultMasterSize(imageConfig) : undefined;
  const isThread = String(body.is_thread || '') === 'on';
  const threadCount = Math.max(3, Math.min(10, parseInt(String(body.thread_count || '5'), 10) || 5));
  const confirmRepetition = String(body.confirm_repetition || '') === 'on';
  // Optional creativity override from the composer segments (Preciso/Balanceado/Creativo).
  // Absent or invalid values keep the previous hardcoded defaults untouched.
  const temperatureRaw = String(body.temperature || '').trim();
  const temperatureNum = parseFloat(temperatureRaw);
  const requestTemperature = temperatureRaw !== '' && !isNaN(temperatureNum) && temperatureNum >= 0 && temperatureNum <= 2 ? temperatureNum : undefined;

  if (!topic) {
    return renderHtml(c, views.generatePage(user, { error: 'El tema principal es obligatorio.' }, listGenerationJobs(user.id), getAllLlmConfigs(), getSocialAccountStatus(), [], null, null, getAllCampaigns('active')));
  }

  const campaignResolution = await resolveCampaignFromBody(body as Record<string, unknown>);
  console.error('[CW95DBG] A campaign ok');
  if (campaignResolution.error) {
    return renderHtml(c, views.generatePage(user, { error: campaignResolution.error }, listGenerationJobs(user.id), getAllLlmConfigs(), getSocialAccountStatus(), [], null, null, getAllCampaigns('active')));
  }
  const campaignId = campaignResolution.campaignId;

  // Anti-repetition guard: check for similar recent topics before generating.
  if (!confirmRepetition) {
    const repetition = await findSimilarRecentTopics(topic, keywords, 30, 0.85);
    if (repetition.hasRepetition && repetition.similar.length) {
      return renderHtml(c, views.generatePage(
        user,
        {
          error: `Atención: se detectaron ${repetition.similar.length} tema(s) similar(es) reciente(s). Podés generar igual marcando "Generar de todos modos" o elegí uno de los ángulos sugeridos.`,
          topic,
          keywords,
          target,
          format,
          linkedinLength,
          blogLength,
        },
        listGenerationJobs(user.id),
        getAllLlmConfigs(),
        getSocialAccountStatus(),
        [],
        null,
        null,
        getAllCampaigns('active'),
        {
          showRepetitionWarning: true,
          suggestedAngles: repetition.suggestedAngles || [],
        }
      ));
    }
  }

  // S8c: cache semantica de respuestas LLM (SOLO por tenant, NUNCA cross-tenant:
  // ley de seguridad fail-closed, desviacion deliberada del brainstorm §2.5).
  // Solo aplica al flujo de job en background (sin redes); el flujo multi-red
  // sigue sin cache. Prompt de cache = parametros normalizados del request.
  // Fail-open: sin embedding o con error de lookup se genera normal por el LLM.
  const tenantIdGen = tenantIdForInsert(getTenantContext(c));
  let llmCachePrompt = '';
  let llmCacheEmbedding: number[] | null = null;
  let llmCacheHit: SemanticCacheEntry | null = null;
  if (networks.length === 0) {
    llmCachePrompt = JSON.stringify({ topic, format, tone, keywords, target, linkedinLength, blogLength, country, category });
    try {
      llmCacheEmbedding = await getEmbedding(llmCachePrompt);
      console.error('[CW95DBG] B embedding ok');
      if (llmCacheEmbedding) {
        llmCacheHit = lookupSemanticCache(db, tenantIdGen, llmCacheEmbedding);
      }
    } catch (err: any) {
      logger.warn('[llm-cache] Fallo el lookup de la cache; se genera sin cache.', err?.message || err);
    }
  }

  // S8a: cuota mensual de generaciones con IA. Una unidad por request de
  // generacion (no por variante de red). Fail-open: solo bloquea con tope conocido.
  // S8c: un HIT de la cache semantica sirve la respuesta cacheada y NO consume
  // cuota 'llm_calls' (ese es el ahorro); el 429 en MISS queda intacto.
  if (!llmCacheHit) {
    const llmQuota = await checkAndConsumeQuota(db, tenantIdGen, 'llm_calls');
    console.error('[CW95DBG] C quota ok');
    if (!llmQuota.allowed) {
      return c.text('Llegaste al límite de generaciones de tu plan este mes. Upgradeá tu plan o esperá al mes que viene.', 429);
    }
  }

  // When networks are selected, generate adapted variants and persist drafts immediately.
  if (networks.length > 0) {
    // Thread mode: generate N connected posts instead of per-network variants.
    if (isThread) {
      const result = await generateCampaignThread(
        { id: campaignId ?? -1, name: topic, description: null, objective: null, target_audience: target, keywords, status: 'active', desired_posts: threadCount, posts_created: 0, created_at: '', updated_at: '' } as any,
        threadCount,
        useConfigId
      );
      if (!result.success) {
        return renderHtml(c, views.generatePage(user, { error: 'No se pudo generar el hilo. Probá de nuevo en unos minutos; si vuelve a fallar, revisá la configuración de IA en Ajustes.' }, listGenerationJobs(user.id), getAllLlmConfigs(), getSocialAccountStatus(), [], null, null, getAllCampaigns('active')));
      }
      // Without a campaign the drafts remain an unlinked thread.
      if (campaignId && campaignId > 0) {
        for (let i = 0; i < (result.draftIds || []).length; i++) {
          linkDraftToCampaign(result.draftIds![i], campaignId, i + 1);
        }
      }
      return c.redirect('/admin/review?message=' + encodeURIComponent(`Se creó un hilo de ${result.draftIds?.length || 0} posts.`));
    }

    // Pre-compresión con SLM local (flag slm_precompress): con el flag ON, el
    // contexto RAG se resume con Ollama antes de armar los prompts y el modelo
    // principal recibe solo la síntesis. OFF o cualquier falla local devuelven
    // el contexto original (fail-open silencioso).
    const siteContext = await precompressContextWithSlm(await searchSiteContext(topic));
  console.error('[CW95DBG] D siteContext ok');
    let sourcesBlock = '';
    if (sources.trim()) sourcesBlock = await scrapeSources(sources);
    let memoryBlock = '';
    try {
      const memory = await recall(topic, campaignId ? `campaign_${campaignId}` : undefined, 3, { forContext: true });
      if (memory.success && memory.results.length) memoryBlock = memory.results.map(r => `- ${r.content}`).join('\n');
    } catch {}

    const masterPrompt = getPromptByName('community_master');
    const master = masterPrompt?.content || '';
    const system = buildSystemPrompt(master);

    const errors: string[] = [];
    const imageErrors: string[] = [];
    let masterImagePath: string | null = null;
    let masterImageAlt: string | null = null;
    if (generateImageFlag) {
      try {
        const imagePrompt = buildImagePrompt(topic, networks.length ? undefined : imageNetwork, undefined, editInstruction || undefined);
        const imageResult = await generateImage({
          prompt: imagePrompt,
          slug: topic,
          network: networks.length ? undefined : imageNetwork,
          branding: brandingFlag,
          referenceImagePath: referenceImage || undefined,
          editInstruction: editInstruction || undefined,
          generateVariants: networks.length ? networks : undefined,
          masterSize,
        });
        if (imageResult.success) {
          masterImagePath = imageResult.path || null;
          masterImageAlt = `Imagen hero generada por IA: ${topic}`;
        } else {
          imageErrors.push('imagen principal');
        }
      } catch (err: any) {
        imageErrors.push('imagen principal');
      }
    }

    let order = 1;
    let masterAssetId: number | undefined;
    if (masterImagePath) {
      const asset = registerGeneratedMediaAsset(masterImagePath, 'image', `Imagen generada: ${topic}`, 'generated');
      masterAssetId = asset?.id;
    }

    // Generate a long master post, then adapt/summarize it for each social network.
    const masterPostResult = await generateContent({
      prompt: buildMasterPostPrompt(topic, tone, keywords, target, sourcesBlock, siteContext, memoryBlock),
      system,
      configId: useConfigId,
      maxTokens: 1200,
      temperature: requestTemperature ?? 0.8,
    });
    if (!masterPostResult.success) {
      return renderHtml(c, views.generatePage(user, { error: 'No se pudo redactar el contenido. Probá de nuevo en unos minutos; si vuelve a fallar, revisá la configuración de IA en Ajustes.' }, listGenerationJobs(user.id), getAllLlmConfigs(), getSocialAccountStatus(), [], null, null, getAllCampaigns('active')));
    }
    const masterContent = masterPostResult.text;

    for (const network of networks) {
      const prompt = buildNetworkPrompt(network, topic, tone, keywords, target, sourcesBlock, siteContext, memoryBlock, master, masterContent);
      const result = await generateContent({ prompt, system, configId: useConfigId, maxTokens: 600, temperature: requestTemperature ?? 0.7 });
      if (!result.success) {
        errors.push(`${network}: ${result.error}`);
        continue;
      }
      const title = result.text.split('\n')[0].slice(0, 120);
      const variantPath = masterImagePath ? (getImageVariantForNetwork(masterImagePath, network)?.variant_path || masterImagePath) : null;
      const insertResult = db.prepare(`
        INSERT INTO drafts (title, content, content_type, hero_image, hero_alt, category, country, status, network, ab_variant, reference_image, edit_instruction)
        VALUES (?, ?, 'post', ?, ?, ?, ?, 'pending', ?, 1, ?, ?)
      `).run(`[${network}] ${title}`, result.text, variantPath, masterImageAlt, category, country, network, referenceImage || null, editInstruction || null);
      const draftId = Number(insertResult.lastInsertRowid);
      linkDraftToCampaign(draftId, campaignId, order++);

      // Relate the draft to the generated master image asset.
      if (masterAssetId) {
        createAssetRelation('draft', draftId, 'media_asset', masterAssetId, 'generated_from');
      }

      // Persist the variant in campaign memory.
      if (campaignId) {
        remember(`campaign_${campaignId}`, result.text, { campaign_id: campaignId, order: order - 1, draft_id: draftId, network }).catch(() => {});
        incrementCampaignPostsCreated(campaignId);
      }

      if (generateImageFlag && !masterImagePath) {
        // Fallback: if the master image failed, generate an individual image for this network.
        const imagePrompt = buildImagePrompt(topic, network, undefined, editInstruction || undefined);
        const imageResult = await generateImage({ prompt: imagePrompt, slug: topic, network, branding: brandingFlag, referenceImagePath: referenceImage || undefined, editInstruction: editInstruction || undefined });
        if (imageResult.success) {
          db.prepare(`
            UPDATE drafts SET hero_image = ?, hero_alt = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?
          `).run(imageResult.path || null, `Imagen hero generada por IA para ${network}: ${topic}`, draftId);
          const fallbackAsset = registerGeneratedMediaAsset(imageResult.path!, 'image', `Imagen generada para ${network}: ${topic}`, 'generated');
          if (fallbackAsset) {
            createAssetRelation('draft', draftId, 'media_asset', fallbackAsset.id, 'generated_from');
          }
        } else {
          imageErrors.push(`${network}`);
        }
      }
    }

    if (errors.length) {
      const redesFallidas = errors.map(e => e.split(':')[0]).join(', ');
      return renderHtml(c, views.generatePage(user, { error: `No pudimos generar el contenido para: ${redesFallidas}. Probá de nuevo en unos minutos; si vuelve a fallar, revisá la configuración de IA en Ajustes.` }, listGenerationJobs(user.id), getAllLlmConfigs(), getSocialAccountStatus(), [], null, null, getAllCampaigns('active')));
    }
    const redesSinImagen = imageErrors.map(e => e.split(':')[0]).join(', ');
    const okMessage = `Se crearon ${networks.length} borradores adaptados por red.` + (imageErrors.length ? ` Algunas imágenes no se pudieron generar (${redesSinImagen}); podés crearlas después desde cada borrador.` : '') + (campaignId ? ` Vinculados a campaña #${campaignId}.` : '');

    // Suggest smart hashtags for the topic once, based on the first generated post.
    const firstNetwork = networks[0];
    const hashtagSuggestions = await suggestHashtags({
      content: `${topic}\n${keywords}`,
      keywords,
      network: firstNetwork,
      country,
      count: 8,
      audience: target,
      useLlm: true,
      tenantId: tenantIdForInsert(getTenantContext(c)),
    }).catch(() => [] as SuggestedHashtag[]);
    const hashtagsQs = hashtagSuggestions.length
      ? '&hashtags=' + encodeURIComponent(hashtagSuggestions.map(h => '#' + h.tag).join(' '))
      : '';
    audit(c, 'generate', 'hashtags', 0, `Hashtags sugeridos para ${firstNetwork}: ${hashtagSuggestions.map(h => '#' + h.tag).join(' ')}`);
    return c.redirect('/admin/review?message=' + encodeURIComponent(okMessage) + '&error=0' + hashtagsQs);
  }

  const linkedinLengthText = {
    short: '100-150 palabras',
    standard: '150-250 palabras',
    long: '250-400 palabras',
  }[linkedinLength] || '150-250 palabras';

  const blogLengthText = {
    short: '500-700 palabras',
    standard: '800-1200 palabras',
    long: '1500-2000 palabras',
  }[blogLength] || '800-1200 palabras';

  const defaultPrompt = getDefaultPrompt();
  // CW-95 H2: el system siempre se arma con buildSystemPrompt (master +
  // brand-voice) y el prompt por defecto queda como dominio, no como system
  // crudo. Con quality: las quality_options del prompt por defecto pasan al
  // LLM (antes quedaban solo en pantalla).
  const system = buildSystemPromptWithQuality(defaultPrompt?.name || 'system_master', defaultPrompt?.content);

  // RAG context from the company website. Con el flag slm_precompress ON pasa
  // primero por la síntesis del SLM local (fail-open al contexto original).
  const siteContext = await precompressContextWithSlm(await searchSiteContext(topic));

  // S8c: HIT de la cache semantica — se sirve la respuesta cacheada del MISMO
  // tenant como un job ya completado, sin llamar al LLM y sin consumir cuota
  // (la cuota ya se salteo arriba). Se marca con el header X-Semantic-Cache
  // (lo menos invasivo: la ruta devuelve HTML/redirect, no JSON).
  if (llmCacheHit) {
    const cachedGeneration = parseCachedGeneration(llmCacheHit.responseText);
    if (cachedGeneration) {
      const cachedJob = createGenerationJob(user.id, topic, format, {
        linkedinLength, linkedinLengthText, blogLength, blogLengthText, tone, keywords, target, sources,
        category, country, system, configId: useConfigId, generateImage: generateImageFlag,
        branding: brandingFlag, imageNetwork, networks, referenceImage, editInstruction, masterSize,
        campaignId, temperature: requestTemperature, semanticCacheHit: true,
      });
      updateGenerationJob(cachedJob.id, {
        status: 'completed',
        postResult: cachedGeneration.post || undefined,
        articleResult: cachedGeneration.article || undefined,
        errorMessage: '',
      });
      notifyGenerationCompleted(cachedJob.id, format);
      c.header(SEMANTIC_CACHE_HEADER, 'hit');
      return c.redirect(`/admin/generate/job/${cachedJob.id}`);
    }
    // Payload corrupto: se trata como MISS y sigue el flujo normal.
    llmCacheHit = null;
  }

  const job = createGenerationJob(user.id, topic, format, {
    linkedinLength,
    linkedinLengthText,
    blogLength,
    blogLengthText,
    tone,
    keywords,
    target,
    sources,
    category,
    country,
    system,
    configId: useConfigId,
    generateImage: generateImageFlag,
    branding: brandingFlag,
    imageNetwork,
    networks,
    referenceImage,
    editInstruction,
    masterSize,
    campaignId,
    temperature: requestTemperature,
  });

  // Run generation in the background so closing the browser tab does not cancel it.
  Promise.resolve().then(async () => {
    const params = JSON.parse(job.params || '{}');
    const jobTemperature = typeof params.temperature === 'number' && params.temperature >= 0 && params.temperature <= 2 ? params.temperature : undefined;
    try {
      let sourcesBlock = '';
      let sourcesError = '';
      if (sources.trim()) {
        sourcesBlock = await scrapeSources(sources);
        if (!sourcesBlock) sourcesError = 'No se pudieron leer las fuentes web (verificá que sean URLs válidas).';
      }

      let errorMessage = sourcesError;
      let postResultText = '';
      let articleResultText = '';
      let llmModel = '';

      // Relevant vector memory for context.
      let memoryBlock = '';
      try {
        const memory = await recall(topic, undefined, 3, { forContext: true });
        if (memory.success && memory.results.length) {
          memoryBlock = memory.results.map(r => `- ${r.content}`).join('\n');
        }
      } catch (e) {
        // If memory fails, continue without it.
      }

      if (format === 'post') {
        const prompt = buildLinkedInPrompt(topic, tone, keywords, target, linkedinLengthText, sourcesBlock, siteContext, memoryBlock);
        const result = await generateContent({ prompt, system, configId: useConfigId, temperature: jobTemperature });
        if (!result.success) errorMessage = result.error || errorMessage;
        else { postResultText = result.text; llmModel = result.model || llmModel; }
      } else if (format === 'article') {
        const prompt = buildBlogPrompt(topic, tone, keywords, target, blogLengthText, sourcesBlock, siteContext, memoryBlock);
        const result = await generateContent({ prompt, system, configId: useConfigId, temperature: jobTemperature });
        if (!result.success) errorMessage = result.error || errorMessage;
        else { articleResultText = result.text; llmModel = result.model || llmModel; }
      } else {
        const [postResult, articleResult] = await Promise.all([
          generateContent({ prompt: buildLinkedInPrompt(topic, tone, keywords, target, linkedinLengthText, sourcesBlock, siteContext, memoryBlock), system, configId: useConfigId, temperature: jobTemperature }),
          generateContent({ prompt: buildBlogPrompt(topic, tone, keywords, target, blogLengthText, sourcesBlock, siteContext, memoryBlock), system, configId: useConfigId, temperature: jobTemperature }),
        ]);
        if (!postResult.success || !articleResult.success) {
          errorMessage = [postResult.error, articleResult.error, errorMessage].filter(Boolean).join(' | ') || 'Error desconocido';
        }
        postResultText = postResult.text;
        articleResultText = articleResult.text;
        llmModel = postResult.model || articleResult.model || llmModel;
      }

      // Hero image generation (non-blocking for text generation).
      let imageResultPath: string | null = null;
      let imageError = '';
      if (generateImageFlag) {
        try {
          const jobNetworks = Array.isArray(params.networks) ? params.networks.filter((n: string) => Object.keys(NETWORK_SIZES).includes(n)) : [];
          const imagePrompt = buildImagePrompt(topic, jobNetworks.length ? undefined : imageNetwork, undefined, editInstruction || undefined);
          const imageResult = await generateImage({
            prompt: imagePrompt,
            slug: topic,
            network: jobNetworks.length ? undefined : imageNetwork,
            branding: brandingFlag,
            referenceImagePath: referenceImage || undefined,
            editInstruction: editInstruction || undefined,
            generateVariants: jobNetworks.length ? jobNetworks : undefined,
            masterSize: params.masterSize,
          });
          if (imageResult.success) {
            imageResultPath = imageResult.path || null;
            if (imageResult.variants?.length) {
              const updatedParams = JSON.stringify({ ...params, imageVariants: imageResult.variants });
              db.prepare('UPDATE generation_jobs SET params = ? WHERE id = ?').run(updatedParams, job.id);
            }
          } else {
            imageError = imageResult.error || 'Error desconocido generando imagen';
          }
        } catch (err: any) {
          imageError = err.message || 'Error generando imagen';
        }
      }

      // Suggest smart hashtags from the generated content.
      let suggestedHashtags: SuggestedHashtag[] = [];
      try {
        const textForHashtags = postResultText || articleResultText || topic;
        suggestedHashtags = await suggestHashtags({
          content: textForHashtags,
          keywords,
          network: 'linkedin',
          country,
          count: 8,
          audience: target,
          useLlm: true,
          tenantId: tenantIdForInsert(getTenantContext(c)),
        });
        if (suggestedHashtags.length) {
          const updatedParams = JSON.stringify({ ...params, suggestedHashtags });
          db.prepare('UPDATE generation_jobs SET params = ? WHERE id = ?').run(updatedParams, job.id);
        }
      } catch {}

      // Store the topic in memory for future generations.
      try {
        await remember('generation_topic', `Tema generado: ${topic}. Keywords: ${keywords}. Target: ${target}.`, { category });
      } catch {}

      const hasTextError = !!errorMessage;
      const finalError = [errorMessage, imageError].filter(Boolean).join(' | ') || undefined;

      if (hasTextError) {
        updateGenerationJob(job.id, { status: 'error', errorMessage: finalError, postResult: postResultText || undefined, articleResult: articleResultText || undefined, imageResult: imageResultPath ?? undefined });
        notifyGenerationFailed(job.id, format, finalError || 'Error desconocido');
      } else {
        updateGenerationJob(job.id, { status: 'completed', errorMessage: finalError || '', postResult: postResultText || undefined, articleResult: articleResultText || undefined, imageResult: imageResultPath ?? undefined });
        notifyGenerationCompleted(job.id, format);
        // S8c: MISS servido por el LLM — se guarda en la cache del tenant para
        // el proximo request equivalente. Fail-open: un error de store no
        // afecta la respuesta (ya fue entregada por el job).
        if (llmCacheEmbedding) {
          try {
            storeSemanticCache(db, tenantIdGen, {
              promptText: llmCachePrompt,
              embedding: llmCacheEmbedding,
              responseText: serializeCachedGeneration(postResultText, articleResultText),
              model: llmModel || undefined,
            });
          } catch (err: any) {
            logger.warn('[llm-cache] Fallo el store de la cache; se ignora.', err?.message || err);
          }
        }
      }
    } catch (err: any) {
      logger.error('[Generation job error]', err);
      const msg = err.message || 'Error inesperado durante la generación.';
      updateGenerationJob(job.id, { status: 'error', errorMessage: msg });
      notifyGenerationFailed(job.id, format, msg);
    }
  });

  // S8c: el MISS se marca en el header (el HIT lo marca en su propia rama).
  if (llmCacheEmbedding) c.header(SEMANTIC_CACHE_HEADER, 'miss');
  return c.redirect(`/admin/generate/job/${job.id}`);
}));

app.post('/admin/generate/save', requireAuth(async (c, user) => {
  const body = await c.req.parseBody();
  const heroImage = String(body.hero_image || '');
  const heroAlt = String(body.hero_alt || '');
  const referenceImage = String(body.reference_image || '');
  const editInstruction = String(body.edit_instruction || '');
  const category = String(body.category || 'ia');
  const country = String(body.country || 'both');
  const campaignIdRaw = parseInt(String(body.campaign_id || ''), 10);
  const campaignId = !isNaN(campaignIdRaw) && campaignIdRaw > 0 ? campaignIdRaw : null;

  const abVariants = Math.min(3, Math.max(1, parseInt(String(body.ab_variants || '1'), 10) || 1));
  let abTestId: string | null = abVariants > 1 ? crypto.randomUUID() : null;

  const insertDraft = db.prepare(`
    INSERT INTO drafts (title, content, content_type, hero_image, hero_alt, category, country, status, ab_test_id, ab_variant, reference_image, edit_instruction)
    VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?, ?)
  `);

  function saveWithCampaign(draftId: number, order: number) {
    if (campaignId) {
      linkDraftToCampaign(draftId, campaignId, order);
      remember(`campaign_${campaignId}`, `${String(body.title || 'Sin título')}\n\n${String(body.content || '').slice(0, 1500)}`, { campaign_id: campaignId, order, draft_id: draftId }).catch(() => {});
      incrementCampaignPostsCreated(campaignId);
    }
  }

  // Register hero_image as a media_asset once so it can be linked to every created draft.
  const heroAsset = heroImage ? registerGeneratedMediaAsset(heroImage, 'image', heroAlt || undefined, 'generated') : undefined;

  // Pack format: persist both post and article together, sharing the same hero image and alt text.
  if (body.format === 'pack') {
    const postTitle = String(body.post_title || 'Sin título');
    const postContent = String(body.post_content || '');
    const articleTitle = String(body.article_title || 'Sin título');
    const articleContent = String(body.article_content || '');

    if (!postContent || !articleContent) {
      return renderHtml(c, views.generatePage(user, {
        post: postContent || undefined,
        article: articleContent || undefined,
        error: 'Faltan contenidos para guardar el pack.',
        format: 'pack',
      }, [], [], getSocialAccountStatus(), [], null, null, getAllCampaigns('active')));
    }

    if (abTestId) {
      createAbTest({ id: abTestId, name: `Test A/B · Pack · ${postTitle.slice(0, 80)}`, status: 'draft', metric: 'engagement' });
    }

    for (let v = 1; v <= abVariants; v++) {
      const suffix = abVariants > 1 ? ` (variante ${String.fromCharCode(64 + v)})` : '';
      const postDraftId = Number(insertDraft.run(postTitle + suffix, postContent, 'post', heroImage || null, heroAlt || null, category, country, abTestId, v, referenceImage || null, editInstruction || null).lastInsertRowid);
      const articleDraftId = Number(insertDraft.run(articleTitle + suffix, articleContent, 'article', heroImage || null, heroAlt || null, category, country, abTestId, v, referenceImage || null, editInstruction || null).lastInsertRowid);
      if (heroAsset) {
        createAssetRelation('draft', postDraftId, 'media_asset', heroAsset.id, 'generated_from');
        createAssetRelation('draft', articleDraftId, 'media_asset', heroAsset.id, 'generated_from');
      }
      if (campaignId) {
        saveWithCampaign(postDraftId, v * 2 - 1);
        saveWithCampaign(articleDraftId, v * 2);
      }
    }
    return c.redirect('/admin/review');
  }

  // Single-content save.
  const title = String(body.title || 'Sin título');
  const content = String(body.content || '');
  const contentType = String(body.content_type || 'post');

  if (abTestId) {
    createAbTest({ id: abTestId, name: `Test A/B · ${title.slice(0, 80)}`, status: 'draft', metric: 'engagement' });
  }

  for (let v = 1; v <= abVariants; v++) {
    const suffix = abVariants > 1 ? ` (variante ${String.fromCharCode(64 + v)})` : '';
    const draftId = Number(insertDraft.run(title + suffix, content, contentType, heroImage || null, heroAlt || null, category, country, abTestId, v, referenceImage || null, editInstruction || null).lastInsertRowid);
    if (heroAsset) {
      createAssetRelation('draft', draftId, 'media_asset', heroAsset.id, 'generated_from');
    }
    saveWithCampaign(draftId, v);
  }

  return c.redirect('/admin/review');
}));

app.get('/admin/generate/job/:id', requireAuth(async (c, user) => {
  const id = idParam(c);
  const job = getGenerationJob(id);
  if (!job || job.user_id !== user.id) return c.notFound();
  return renderHtml(c, views.generateStatusPage(user, job));
}));

app.get('/admin/generate/job/:id/status', requireAuth(async (c, user) => {
  const id = idParam(c);
  const job = getGenerationJob(id);
  if (!job || job.user_id !== user.id) return c.notFound();
  return c.json({ status: job.status, error_message: job.error_message });
}));

app.get('/admin/generate/job/:id/sse', requireAuth(async (c, user) => {
  const id = idParam(c);
  const job = getGenerationJob(id);
  if (!job || job.user_id !== user.id) return c.notFound();

  const stream = new ReadableStream({
    async start(controller) {
      const encoder = new TextEncoder();
      while (true) {
        const current = getGenerationJob(id);
        if (!current) break;
        const data = JSON.stringify({ status: current.status, error_message: current.error_message });
        controller.enqueue(encoder.encode(`data: ${data}\n\n`));
        if (current.status !== 'running') break;
        await new Promise(r => setTimeout(r, 2000));
      }
      controller.close();
    }
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive',
    }
  });
}));

app.get('/admin/research', requireAuth((c, user) => renderHtml(c, views.researchPage(user, listResearchJobs(user.id)))));

app.post('/admin/research', requireAuth(async (c, user) => {
  const body = await c.req.parseBody();
  const topic = String(body.topic || '').trim();
  const objective = String(body.objective || '').trim();

  if (!topic) {
    return renderHtml(c, views.researchPage(user, listResearchJobs(user.id), 'El tema es obligatorio.'));
  }

  const job = createResearchJob(user.id, topic, objective || undefined);

  setTimeout(async () => {
    try {
      const system = buildSystemPrompt();

      const researchPrompt = `Investigá el siguiente tema desde el estado del arte (SOTA): "${topic}".
${objective ? `Objetivo/alcance: ${objective}` : ''}

Contexto: estamos desarrollando un panel de administración en Bun + Hono + SQLite + server-side HTML para ${getBrand().company_name || 'una empresa'}. El panel sirve para generar contenido con IA, revisar borradores y publicar en blog y redes sociales.

Generá una respuesta en Markdown con DOS secciones claras:

## Informe SOTA
1. Resumen ejecutivo del tema.
2. Opciones/metodologías/actuales (SOTA) con pros y contras.
3. Herramientas, librerías o APIs recomendadas para el stack Bun/TS/SQLite.
4. Mejores prácticas y consideraciones de seguridad/escalabilidad.
5. Criterios para medir éxito.

## Plan de implementación
1. Archivos a crear o modificar (con rutas relativas a panel/src/). Sé específico.
2. Funciones/rutas/claves a implementar.
3. Migraciones de base de datos necesarias.
4. Dependencias a instalar (si aplica), con comandos exactos.
5. Pasos de prueba.

El plan debe ser lo suficientemente detallado como para que un asistente de IA lo ejecute. En español neutro, profesional y educado; sin lunfardo ni jerga regional. Sé conciso pero completo.`;

      // Try the local Ollama provider first, then fall back to OpenRouter.
      let result = await generateContent({ prompt: researchPrompt, system, provider: 'ollama', maxTokens: 3000 });
      if (!result.success) {
        logger.info('[Research] Ollama falló, intentando fallback a OpenRouter:', result.error);
        result = await generateContent({ prompt: researchPrompt, system, provider: 'openrouter', maxTokens: 3000 });
      }
      if (!result.success) {
        updateResearchJob(job.id, { status: 'error', errorMessage: result.error });
        return;
      }

      // Split report and plan by Markdown sections.
      const reportMatch = result.text.match(/## Informe SOTA([\s\S]*?)(?=## Plan de implementación|$)/i);
      const planMatch = result.text.match(/## Plan de implementación([\s\S]*)/i);
      const report = reportMatch ? reportMatch[1].trim() : result.text;
      const plan = planMatch ? planMatch[1].trim() : '';

      // Save to a markdown file for easy access.
      const fs = await import('fs');
      const { resolve } = await import('path');
      const researchDir = resolve(process.cwd(), 'research');
      fs.mkdirSync(researchDir, { recursive: true });
      const safeTopic = topic.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 60);
      const filePath = resolve(researchDir, `research-${job.id}-${safeTopic}.md`);
      const fileContent = `# Investigación #${job.id}: ${topic}\n\n**Objetivo:** ${objective || 'No especificado'}\n\n---\n\n## Informe SOTA\n\n${report}\n\n---\n\n## Plan de implementación\n\n${plan}\n`;
      fs.writeFileSync(filePath, fileContent, 'utf-8');

      updateResearchJob(job.id, {
        status: 'completed',
        report,
        plan,
        filePath: filePath,
        errorMessage: null,
      });
    } catch (err: any) {
      logger.error('[Research job error]', err);
      updateResearchJob(job.id, { status: 'error', errorMessage: err.message || 'Error inesperado durante la investigación.' });
    }
  }, 0);

  return c.redirect(`/admin/research/${job.id}`);
}));

// Research feature routes must be registered before parameterized
// /admin/research/:id so that /admin/research/agent-reach is not captured
// by the :id handler (same pattern as the agents routes below).
registerResearchRoutes(app, requireAuth, renderHtml);
// GNORM CW5: Co-Work (intent -> skill -> proposal -> HITL confirm -> JSON Patch).
registerCoworkRoutes(app, requireAuth, renderHtml);

app.get('/admin/research/:id', requireAuth(async (c, user) => {
  const id = idParam(c);
  const job = getResearchJob(id);
  if (!job || job.user_id !== user.id) return c.notFound();
  return renderHtml(c, views.researchDetailPage(user, job));
}));

app.post('/admin/research/:id/approve', requireAuth(async (c, user) => {
  const id = idParam(c);
  const job = getResearchJob(id);
  if (!job || job.user_id !== user.id) return c.notFound();
  updateResearchJob(id, { approved: true });
  return c.redirect(`/admin/research/${id}`);
}));

app.get('/admin/research/:id/sse', requireAuth(async (c, user) => {
  const id = idParam(c);
  const job = getResearchJob(id);
  if (!job || job.user_id !== user.id) return c.notFound();

  const stream = new ReadableStream({
    async start(controller) {
      const encoder = new TextEncoder();
      while (true) {
        const current = getResearchJob(id);
        if (!current) break;
        const data = JSON.stringify({ status: current.status, error_message: current.error_message });
        controller.enqueue(encoder.encode(`data: ${data}\n\n`));
        if (current.status !== 'running') break;
        await new Promise(r => setTimeout(r, 2000));
      }
      controller.close();
    }
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive',
    }
  });
}));

// === AI Research Advisor routes ===

app.get('/admin/research-advisor', requireAuth((c, user) => renderHtml(c, views.researchAdvisorListPage(user, listResearchRequests(user.id))), 'research.view'));

app.get('/admin/research-advisor/new', requireAuth((c, user) => renderHtml(c, views.researchAdvisorFormPage(user)), 'research.view'));

app.post('/admin/research-advisor', requireAuth(async (c, user) => {
  const body = await c.req.parseBody();
  const topic = String(body.topic || '').trim();
  const scope = String(body.scope || '').trim();
  if (!topic) {
    return renderHtml(c, views.researchAdvisorFormPage(user, 'El tema es obligatorio.'));
  }
  const request = createResearchRequest(topic, scope || undefined, user.id);
  return c.redirect(`/admin/research-advisor/${request.id}`);
}, 'research.manage'));

app.get('/admin/research-advisor/:id', requireAuth(async (c, user) => {
  const id = idParam(c);
  const request = getResearchRequest(id);
  if (!request || request.created_by !== user.id) return c.notFound();
  return renderHtml(c, views.researchAdvisorDetailPage(user, request));
}, 'research.view'));

app.post('/admin/api/research-advisor/:id/run', requireAuth(async (c, user) => {
  const id = idParam(c);
  const request = getResearchRequest(id);
  if (!request || request.created_by !== user.id) return c.json({ error: 'No encontrado' }, 404);
  if (request.status === 'researching') return c.json({ error: 'Investigación en curso' }, 409);
  setTimeout(() => conductResearch(id).catch(err => logger.error('[ResearchAdvisor] run error', err)), 0);
  return c.json({ success: true, message: 'Investigación iniciada' });
}, 'research.manage'));

app.post('/admin/api/research-advisor/:id/approve/:idx', requireAuth(async (c, user) => {
  const id = idParam(c);
  const idx = parseInt(c.req.param('idx'));
  const request = getResearchRequest(id);
  if (!request || request.created_by !== user.id) return c.json({ error: 'No encontrado' }, 404);
  try {
    approveAction(id, idx);
    return c.json({ success: true });
  } catch (err: any) {
    return c.json({ error: err.message || 'Error al aprobar' }, 400);
  }
}, 'research.manage'));

app.post('/admin/api/research-advisor/:id/reject', requireAuth(async (c, user) => {
  const id = idParam(c);
  const request = getResearchRequest(id);
  if (!request || request.created_by !== user.id) return c.json({ error: 'No encontrado' }, 404);
  updateResearchRequest(id, { status: 'rejected' });
  return c.json({ success: true });
}, 'research.manage'));

// === Campaign routes ===

app.get('/admin/campaigns', requireAuth(async (c, user) => {
  const campaigns = getCampaignsWithStats(tenantScope(c));
  const { message, isError } = readFlash(c);
  return renderHtml(c, views.campaignsListPage(user, campaigns, message, isError));
}, 'posts.create'));

app.get('/admin/campaigns/new', requireAuth(async (c, user) => {
  return renderHtml(c, views.campaignFormPage(user));
}, 'posts.create'));

app.post('/admin/campaigns', requireAuth(async (c, user) => {
  const body = await c.req.parseBody();
  const name = String(body.name || '').trim();
  if (!name) {
    return renderHtml(c, views.campaignFormPage(user, 'El nombre de la campaña es obligatorio.'));
  }
  try {
    const campaign = createCampaign({
      name,
      description: String(body.description || '').trim() || undefined,
      objective: String(body.objective || '').trim() || undefined,
      targetAudience: String(body.target_audience || '').trim() || undefined,
      keywords: String(body.keywords || '').trim() || undefined,
      desiredPosts: Math.max(2, Math.min(20, parseInt(String(body.desired_posts || '5'), 10) || 5)),
      status: 'active',
      tenantId: tenantIdForInsert(getTenantContext(c)),
    });
    return c.redirect(`/admin/campaigns/${campaign.id}?message=${encodeURIComponent('Campaña creada')}&error=0`);
  } catch (err: any) {
    return renderHtml(c, views.campaignFormPage(user, err.message || 'Error creando campaña'));
  }
}, 'posts.create'));

app.get('/admin/campaigns/:id', requireAuth(async (c, user) => {
  const id = idParam(c);
  const campaign = getCampaignById(id, tenantScope(c));
  if (!campaign) return c.notFound();
  const posts = getDraftsByCampaign(id);
  const roiSummary = getCampaignRoi(id);
  const { message, isError } = readFlash(c);
  const sessionId = getCookie(c, 'session') || '';
  acquireLock('campaign', String(id), user.id, sessionId, COLLISION_LOCK_TTL_SECONDS);
  const collisionLock = isLocked('campaign', String(id));
  const editLock = collisionLock && collisionLock.locked_by !== user.id
    ? { username: collisionLock.username || 'otro usuario', user_id: collisionLock.locked_by, expires_at: collisionLock.expires_at }
    : null;
  return renderHtml(c, views.campaignDetailPage(user, campaign, posts, getAllLlmConfigs(), message, isError, roiSummary, editLock));
}, 'posts.create'));

app.post('/admin/campaigns/:id/generate', requireAuth(async (c, user) => {
  const id = idParam(c);
  const campaign = getCampaignById(id, tenantScope(c));
  if (!campaign) return c.notFound();
  const body = await c.req.parseBody();
  const llmConfigId = parseInt(String(body.llm_config || ''), 10);
  const useConfigId = !isNaN(llmConfigId) && llmConfigId > 0 ? llmConfigId : undefined;

  const nextOrder = countDraftsByCampaign(id) + 1;
  if (nextOrder > campaign.desired_posts) {
    return c.redirect(`/admin/campaigns/${id}?message=${encodeURIComponent('La campaña ya alcanzó la cantidad de posts deseada.')}&error=1`);
  }

  const result = await generateNextCampaignPost(campaign, nextOrder, useConfigId);
  if (!result.success) {
    return c.redirect(`/admin/campaigns/${id}?message=${encodeURIComponent('No se pudo generar el post. Probá de nuevo en unos minutos; si vuelve a fallar, revisá la configuración de IA en Ajustes.')}&error=1`);
  }
  return c.redirect(`/admin/review/${result.draftId}?message=${encodeURIComponent('Post de campaña generado')}&error=0`);
}, 'posts.create'));

app.post('/admin/campaigns/:id/status', requireAuth(async (c, user) => {
  // GNORM CW9: migrated to Co-Work (intent -> HITL). Blind direct write refused unless COWORK_STRICT=0.
  if (coworkStrict()) return problem(c, 409, 'Esta acción ahora pasa por Co-Work: usá Pausar/Eliminar en la lista o la barra del agente.', { code: 'use_cowork' });
  const id = idParam(c);
  const scope = tenantScope(c);
  const campaign = getCampaignById(id, scope);
  if (!campaign) return c.notFound();
  const body = await c.req.parseBody();
  const status = String(body.status || '');
  if (!['active', 'paused', 'completed', 'archived'].includes(status)) {
    return c.redirect(`/admin/campaigns/${id}?message=${encodeURIComponent('Estado inválido')}&error=1`);
  }
  updateCampaign(id, { status: status as Campaign['status'] }, scope);
  if (status === 'completed') {
    void triggerWebhook('campaign.completed', { campaign_id: id });
  }
  return c.redirect(`/admin/campaigns/${id}?message=${encodeURIComponent('Estado actualizado')}&error=0`);
}, 'posts.create'));

app.post('/admin/campaigns/:id/delete', requireAuth(async (c, user) => {
  // GNORM CW9: migrated to Co-Work (intent -> HITL). Blind direct write refused unless COWORK_STRICT=0.
  if (coworkStrict()) return problem(c, 409, 'Esta acción ahora pasa por Co-Work: usá Pausar/Eliminar en la lista o la barra del agente.', { code: 'use_cowork' });
  const id = idParam(c);
  const scope = tenantScope(c);
  // A1: solo se elimina si la campaña existe dentro del tenant del usuario.
  if (getCampaignById(id, scope)) {
    deleteCampaign(id, scope);
  }
  return c.redirect('/admin/campaigns?message=' + encodeURIComponent('Campaña eliminada') + '&error=0');
}, 'posts.create'));

app.get('/admin/api/campaigns/:id/posts', requireAuth(async (c, _user) => {
  const id = idParam(c);
  const campaign = getCampaignById(id, tenantScope(c));
  if (!campaign) return c.json({ error: 'Campaña no encontrada' }, 404);
  const posts = getDraftsByCampaign(id);
  return c.json({ campaign, posts });
}, 'posts.create'));

// --------------------------------------------------------------------------
// Influencer CRM routes
// --------------------------------------------------------------------------

function parseSocialHandlesFromBody(body: Record<string, unknown>): Record<string, string> {
  const handles: Record<string, string> = {};
  const networks = ['instagram', 'tiktok', 'twitter', 'youtube', 'linkedin', 'facebook', 'bluesky', 'threads', 'mastodon'];
  for (const network of networks) {
    const key = `social_${network}`;
    const value = String(body[key] || '').trim();
    if (value) handles[network] = value;
  }
  return handles;
}

function parseTagsFromBody(body: Record<string, unknown>): string[] {
  const raw = String(body.tags || '');
  return raw
    .split(/[,\n]+/)
    .map(t => t.trim())
    .filter(Boolean);
}

app.get('/admin/influencers', requireAuth(async (c, user) => {
  const query = c.req.query();
  const filters = {
    status: query.status as Influencer['status'] | undefined,
    niche: query.niche || undefined,
    tag: query.tag || undefined,
    search: query.search || undefined,
    minFollowers: query.min_followers ? parseInt(query.min_followers) : undefined,
    maxFollowers: query.max_followers ? parseInt(query.max_followers) : undefined,
    limit: 200,
  };
  const result = searchInfluencers(filters);
  const message = query.message;
  const isError = query.error === '1';
  return renderHtml(c, views.influencersListPage(user, result, message, isError));
}, 'influencers.view'));

app.get('/admin/influencers/new', requireAuth(async (c, user) => {
  return renderHtml(c, views.influencerFormPage(user, { campaigns: getAllCampaigns() }));
}, 'influencers.manage'));

app.post('/admin/influencers', requireAuth(async (c, user) => {
  const body = await c.req.parseBody() as Record<string, unknown>;
  const name = String(body.name || '').trim();
  if (!name) {
    return renderHtml(c, views.influencerFormPage(user, {
      error: 'El nombre del influencer es obligatorio.',
      campaigns: getAllCampaigns(),
    }));
  }
  try {
    const influencer = createInfluencer({
      name,
      email: String(body.email || '').trim() || null,
      phone: String(body.phone || '').trim() || null,
      niche: String(body.niche || '').trim() || null,
      location: String(body.location || '').trim() || null,
      followersEstimate: parseInt(String(body.followers_estimate || '0'), 10) || 0,
      engagementEstimate: parseFloat(String(body.engagement_estimate || '0')) || 0,
      notes: String(body.notes || '').trim() || null,
      tags: parseTagsFromBody(body),
      status: (String(body.status || 'prospect') as Influencer['status']) || 'prospect',
      socialHandles: parseSocialHandlesFromBody(body),
      rateCurrency: String(body.rate_currency || '').trim() || null,
      rateAmount: parseFloat(String(body.rate_amount || '')) || null,
    }, user.id);
    audit(c, 'create', 'influencer', influencer.id, `Creado influencer ${influencer.name}`);
    return c.redirect(`/admin/influencers/${influencer.id}?message=${encodeURIComponent('Influencer creado')}&error=0`);
  } catch (err: any) {
    return renderHtml(c, views.influencerFormPage(user, {
      error: err.message || 'Error creando influencer',
      campaigns: getAllCampaigns(),
    }));
  }
}, 'influencers.manage'));

app.get('/admin/influencers/:id', requireAuth(async (c, user) => {
  const id = idParam(c);
  const influencer = getInfluencer(id, tenantScope(c));
  if (!influencer) return c.notFound();
  const { message, isError } = readFlash(c);
  return renderHtml(c, views.influencerDetailPage(user, influencer, message, isError));
}, 'influencers.view'));

app.get('/admin/influencers/:id/edit', requireAuth(async (c, user) => {
  const id = idParam(c);
  const influencer = getInfluencerById(id, tenantScope(c));
  if (!influencer) return c.notFound();
  return renderHtml(c, views.influencerFormPage(user, { influencer, campaigns: getAllCampaigns() }));
}, 'influencers.manage'));

app.post('/admin/influencers/:id', requireAuth(async (c, user) => {
  const id = idParam(c);
  const existing = getInfluencerById(id, tenantScope(c));
  if (!existing) return c.notFound();
  const body = await c.req.parseBody() as Record<string, unknown>;
  try {
    updateInfluencer(id, {
      name: String(body.name || '').trim() || undefined,
      email: String(body.email || '').trim() || null,
      phone: String(body.phone || '').trim() || null,
      niche: String(body.niche || '').trim() || null,
      location: String(body.location || '').trim() || null,
      followersEstimate: parseInt(String(body.followers_estimate || '0'), 10) || 0,
      engagementEstimate: parseFloat(String(body.engagement_estimate || '0')) || 0,
      notes: String(body.notes || '').trim() || null,
      tags: parseTagsFromBody(body),
      status: (String(body.status || existing.status) as Influencer['status']) || undefined,
      socialHandles: parseSocialHandlesFromBody(body),
      rateCurrency: String(body.rate_currency || '').trim() || null,
      rateAmount: parseFloat(String(body.rate_amount || '')) || null,
    });
    audit(c, 'update', 'influencer', id, `Actualizado influencer ${existing.name}`);
    return c.redirect(`/admin/influencers/${id}?message=${encodeURIComponent('Influencer actualizado')}&error=0`);
  } catch (err: any) {
    return renderHtml(c, views.influencerFormPage(user, {
      error: err.message || 'Error actualizando influencer',
      influencer: existing,
      campaigns: getAllCampaigns(),
    }));
  }
}, 'influencers.manage'));

app.post('/admin/influencers/:id/delete', requireAuth(async (c, user) => {
  const id = idParam(c);
  const existing = getInfluencerById(id, tenantScope(c));
  if (!existing) return c.notFound();
  deleteInfluencer(id);
  audit(c, 'delete', 'influencer', id, `Eliminado influencer ${existing.name}`);
  return c.redirect('/admin/influencers?message=' + encodeURIComponent('Influencer eliminado') + '&error=0');
}, 'influencers.manage'));

app.get('/admin/influencers/:id/collaborations', requireAuth(async (c, user) => {
  const id = idParam(c);
  const influencer = getInfluencer(id, tenantScope(c));
  if (!influencer) return c.notFound();
  const { message, isError } = readFlash(c);
  return renderHtml(c, views.influencerCollaborationsPage(user, influencer, getAllCampaigns(), message, isError));
}, 'influencers.view'));

app.post('/admin/influencers/:id/collaborations', requireAuth(async (c, user) => {
  const id = idParam(c);
  const influencer = getInfluencerById(id, tenantScope(c));
  if (!influencer) return c.notFound();
  const body = await c.req.parseBody() as Record<string, unknown>;
  try {
    const campaignName = String(body.campaign_name || '').trim() || null;
    const draftIdRaw = String(body.draft_id || '').trim();
    const draftId = draftIdRaw ? parseInt(draftIdRaw, 10) : null;
    const collaboration = addCollaboration({
      influencerId: id,
      campaignName,
      draftId: draftId && !isNaN(draftId) ? draftId : null,
      status: (String(body.status || 'planned') as InfluencerCollaboration['status']) || 'planned',
      deliverables: String(body.deliverables || '').trim() || null,
      dueDate: String(body.due_date || '').trim() || null,
      cost: parseFloat(String(body.cost || '')) || null,
      notes: String(body.notes || '').trim() || null,
    });
    audit(c, 'create', 'influencer_collaboration', collaboration.id, `Colaboración creada para influencer ${influencer.name}`);
    return c.redirect(`/admin/influencers/${id}/collaborations?message=${encodeURIComponent('Colaboración creada')}&error=0`);
  } catch (err: any) {
    return renderHtml(c, views.influencerCollaborationsPage(user, getInfluencer(id, tenantScope(c))!, getAllCampaigns(), err.message || 'Error creando colaboración', true));
  }
}, 'influencers.manage'));

app.post('/admin/influencers/collaborations/:id/status', requireAuth(async (c, user) => {
  const id = idParam(c);
  const body = await c.req.parseBody() as Record<string, unknown>;
  const status = String(body.status || '');
  const validStatuses: InfluencerCollaboration['status'][] = ['planned', 'in_progress', 'completed', 'cancelled', 'paused'];
  if (!validStatuses.includes(status as any)) {
    return c.json({ error: 'Estado inválido' }, 400);
  }
  const existing = listCollaborations().find(collab => collab.id === id);
  if (!existing) return c.notFound();
  updateCollaborationStatus(id, status as InfluencerCollaboration['status']);
  audit(c, 'update_status', 'influencer_collaboration', id, `Estado colaboración cambiado a ${status}`);
  const redirectTo = c.req.query('redirect') || `/admin/influencers/${existing.influencer_id}/collaborations`;
  return c.redirect(`${redirectTo}?message=${encodeURIComponent('Estado actualizado')}&error=0`);
}, 'influencers.manage'));

// --------------------------------------------------------------------------
// Case studies (Reteia landing social proof routes)
// --------------------------------------------------------------------------

app.route('/admin/marketing/case-studies', createCaseStudiesRoutes(requireAuth, renderHtml));

app.get('/api/case-studies', async (c) => {
  const countryParam = c.req.query('country');
  const country = ['ar', 'py'].includes(countryParam || '') ? (countryParam as 'ar' | 'py') : undefined;
  const limitParam = c.req.query('limit');
  const limit = limitParam ? parseInt(limitParam, 10) : 6;
  const caseStudies = listFeaturedCaseStudies(country, Number.isNaN(limit) ? 6 : limit);
  return c.json({
    caseStudies: caseStudies.map(cs => ({
      id: cs.id,
      title: cs.title,
      clientName: cs.client_name,
      industry: cs.industry,
      challenge: cs.challenge,
      solution: cs.solution,
      results: parseCaseStudyResults(cs),
      quote: cs.quote,
      author: cs.author,
      role: cs.role,
      logoUrl: cs.logo_url,
      country: cs.country,
    })),
  });
});

app.get('/api/case-studies/:id', async (c) => {
  const idParam = c.req.param('id');
  const id = parseInt(idParam || '', 10);
  if (Number.isNaN(id) || id <= 0) {
    return c.json({ ok: false, error: 'ID inválido' }, 400);
  }
  const cs = getCaseStudyById(id);
  if (!cs) {
    return c.json({ ok: false, error: 'Caso de éxito no encontrado' }, 404);
  }
  return c.json({
    ok: true,
    caseStudy: {
      id: cs.id,
      title: cs.title,
      clientName: cs.client_name,
      industry: cs.industry,
      challenge: cs.challenge,
      solution: cs.solution,
      results: parseCaseStudyResults(cs),
      quote: cs.quote,
      author: cs.author,
      role: cs.role,
      logoUrl: cs.logo_url,
      country: cs.country,
    },
  });
});

// --------------------------------------------------------------------------
// UTM builder + ROI tracking routes
// --------------------------------------------------------------------------

app.get('/admin/utm', requireAuth(async (c, user) => {
  const query = c.req.query();
  const filters: any = {};
  if (query.campaign_id) filters.campaignId = parseInt(query.campaign_id);
  if (query.draft_id) filters.draftId = parseInt(query.draft_id);
  if (query.channel) filters.channel = query.channel;
  if (query.search) filters.search = query.search;
  const links = getUtmLinks(filters);
  const campaigns = getAllCampaigns();
  const drafts = db.prepare('SELECT id, title FROM drafts ORDER BY updated_at DESC LIMIT 200').all();
  const message = query.message;
  const isError = query.error === '1';
  return renderHtml(c, views.utmListPage(user, links, campaigns, drafts, message, isError));
}, 'utm.view'));

app.post('/admin/utm/create', requireAuth(async (c, user) => {
  const body = await c.req.parseBody();
  const baseUrl = String(body.base_url || '').trim();
  const source = String(body.utm_source || '').trim();
  const medium = String(body.utm_medium || '').trim();
  const campaign = String(body.utm_campaign || '').trim();
  const term = String(body.utm_term || '').trim();
  const content = String(body.utm_content || '').trim();
  const channel = String(body.channel || '').trim();
  const campaignIdRaw = body.campaign_id ? parseInt(String(body.campaign_id), 10) : NaN;
  const draftIdRaw = body.draft_id ? parseInt(String(body.draft_id), 10) : NaN;

  if (!baseUrl || !source || !medium || !campaign) {
    return c.redirect('/admin/utm?message=' + encodeURIComponent('URL base, source, medium y campaign son obligatorios.') + '&error=1');
  }

  try {
    const link = createUtmLink({
      baseUrl,
      source,
      medium,
      campaign,
      term,
      content,
      channel,
      campaignId: !isNaN(campaignIdRaw) && campaignIdRaw > 0 ? campaignIdRaw : null,
      draftId: !isNaN(draftIdRaw) && draftIdRaw > 0 ? draftIdRaw : null,
      createdBy: user.id,
    });
    audit(c, 'create', 'utm_links', link.id, `UTM link creado: ${link.full_url}`);
    return c.redirect('/admin/utm?message=' + encodeURIComponent('Link UTM creado') + '&error=0');
  } catch (err: any) {
    return c.redirect('/admin/utm?message=' + encodeURIComponent('No se pudo crear el link UTM. Revisá los datos e intentá de nuevo.') + '&error=1');
  }
}, 'utm.edit'));

app.post('/admin/utm/:id/delete', requireAuth(async (c, user) => {
  const id = idParam(c);
  const link = getUtmLink(id, tenantScope(c));
  if (!link) return c.notFound();
  deleteUtmLink(id);
  audit(c, 'delete', 'utm_links', id, `UTM link eliminado: ${link.full_url}`);
  return c.redirect('/admin/utm?message=' + encodeURIComponent('Link UTM eliminado') + '&error=0');
}, 'utm.edit'));

app.get('/admin/utm/:id/metrics', requireAuth(async (c, user) => {
  const id = idParam(c);
  const link = getUtmLink(id, tenantScope(c));
  if (!link) return c.notFound();
  const metrics = getUtmMetricsByLinkId(id);
  const aggregate = aggregateUtmMetrics(id);
  const query = c.req.query();
  const message = query.message;
  const isError = query.error === '1';
  return renderHtml(c, views.utmMetricsPage(user, link, metrics, aggregate, message, isError));
}, 'utm.view'));

app.post('/admin/utm/:id/metrics/add', requireAuth(async (c, user) => {
  const id = idParam(c);
  const link = getUtmLink(id, tenantScope(c));
  if (!link) return c.notFound();
  const body = await c.req.parseBody();
  const date = String(body.date || '').trim() || new Date().toISOString().slice(0, 10);
  const clicks = parseInt(String(body.clicks || '0'), 10) || 0;
  const impressions = parseInt(String(body.impressions || '0'), 10) || 0;
  const conversions = parseInt(String(body.conversions || '0'), 10) || 0;
  const cost = parseFloat(String(body.cost || '0')) || 0;
  const revenue = parseFloat(String(body.revenue || '0')) || 0;

  try {
    recordUtmMetrics(id, { date, clicks, impressions, conversions, cost, revenue });
    audit(c, 'create', 'utm_metrics', id, `Métricas UTM registradas para ${date}`);
    return c.redirect(`/admin/utm/${id}/metrics?message=` + encodeURIComponent('Métricas registradas') + '&error=0');
  } catch (err: any) {
    return c.redirect(`/admin/utm/${id}/metrics?message=` + encodeURIComponent('No se pudieron registrar las métricas. Probá de nuevo.') + '&error=1');
  }
}, 'utm.edit'));

app.post('/admin/api/generate/check-repetition', requireAuth(async (c, _user) => {
  const body = await c.req.json().catch(() => ({}));
  const topic = String(body.topic || '');
  const keywords = String(body.keywords || '');
  const days = Math.max(1, Math.min(365, parseInt(String(body.days || '30'), 10) || 30));
  const threshold = Math.max(0, Math.min(1, parseFloat(String(body.threshold || '0.85'))));
  if (!topic) return c.json({ error: 'El tema es obligatorio' }, 400);
  const result = await findSimilarRecentTopics(topic, keywords, days, threshold);
  return c.json(result);
}, 'posts.create'));

app.get('/admin/api/drafts/lock-stream', requireAuth((c) => {
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    start(controller) {
      let closed = false;
      const send = (event: DraftLockEvent) => {
        if (closed) return;
        try {
          const payload = JSON.stringify(event);
          controller.enqueue(encoder.encode(`data: ${payload}\n\n`));
        } catch (_) {
          closed = true;
        }
      };
      const unsubscribe = onDraftLockEvent(send);
      controller.enqueue(encoder.encode(':ok\n\n'));
      const close = () => {
        if (closed) return;
        closed = true;
        unsubscribe();
        try { controller.close(); } catch (_) {}
      };
      if ((c.req.raw as any).signal) {
        (c.req.raw as any).signal.addEventListener('abort', close, { once: true });
      }
    },
  });
  return c.body(stream, 200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    'Connection': 'keep-alive',
  });
}));

const LOCK_HEARTBEAT_TTL_SECONDS = 120;
const LOCK_DEFAULT_TTL_SECONDS = 120;

app.post('/admin/api/lock/heartbeat', requireAuth(async (c, user) => {
  const sessionId = getCookie(c, 'session') || '';
  const refreshed = refreshLocksBySession(sessionId, LOCK_HEARTBEAT_TTL_SECONDS);
  return c.json({ ok: true, refreshed, user_id: user.id });
}));

app.post('/admin/api/locks/acquire', requireAuth(async (c, user) => {
  const body = await c.req.json().catch(() => ({}));
  const resourceType = String(body.resource_type || '').trim();
  const resourceId = String(body.resource_id || '').trim();
  const ttlSeconds = Number(body.ttl_seconds) || LOCK_DEFAULT_TTL_SECONDS;
  if (!resourceType || !resourceId) {
    return c.json({ error: 'resource_type y resource_id son obligatorios.' }, 400);
  }
  const sessionId = getCookie(c, 'session') || '';
  const result = acquireLock(resourceType, resourceId, user.id, sessionId, ttlSeconds);
  if (!result.success) {
    return c.json({ ok: false, error: result.error, locked_by: result.lock?.locked_by, username: result.lock?.username }, 409);
  }
  return c.json({ ok: true, lock: result.lock });
}));

app.post('/admin/api/locks/release', requireAuth(async (c, user) => {
  const body = await c.req.json().catch(() => ({}));
  const resourceType = String(body.resource_type || '').trim();
  const resourceId = String(body.resource_id || '').trim();
  if (!resourceType || !resourceId) {
    return c.json({ error: 'resource_type y resource_id son obligatorios.' }, 400);
  }
  const result = releaseLock(resourceType, resourceId, user.id);
  if (!result.success) {
    return c.json({ ok: false, error: result.error }, 403);
  }
  return c.json({ ok: true });
}));

app.get('/admin/api/locks/:resource_type/:resource_id', requireAuth(async (c, _user) => {
  const resourceType = String(c.req.param('resource_type') || '').trim();
  const resourceId = String(c.req.param('resource_id') || '').trim();
  const lock = isLocked(resourceType, resourceId);
  return c.json({ locked: !!lock, lock: lock || null });
}));

app.post('/admin/api/collision/lock', requireAuth(async (c, user) => {
  try {
    const body = await c.req.json();
    const resourceType = String(body.resourceType || '').trim();
    const resourceId = String(body.resourceId || '').trim();
    const ttlSeconds = Number(body.ttlSeconds) || COLLISION_LOCK_TTL_SECONDS;
    if (!resourceType || !resourceId) {
      return c.json({ success: false, error: 'El tipo e id de recurso son obligatorios.' }, 400);
    }
    const sessionId = getCookie(c, 'session') || '';
    const result = acquireLock(resourceType, resourceId, user.id, sessionId, ttlSeconds);
    return c.json(result, result.success ? 200 : 409);
  } catch {
    return c.json({ success: false, error: 'Cuerpo JSON inválido.' }, 400);
  }
}));

app.post('/admin/api/collision/unlock', requireAuth(async (c, user) => {
  try {
    const body = await c.req.json();
    const resourceType = String(body.resourceType || '').trim();
    const resourceId = String(body.resourceId || '').trim();
    if (!resourceType || !resourceId) {
      return c.json({ success: false, error: 'El tipo e id de recurso son obligatorios.' }, 400);
    }
    const result = releaseLock(resourceType, resourceId, user.id);
    return c.json(result, result.success ? 200 : 403);
  } catch {
    return c.json({ success: false, error: 'Cuerpo JSON inválido.' }, 400);
  }
}));

app.post('/admin/api/collision/heartbeat', requireAuth(async (c, user) => {
  try {
    const body = await c.req.json();
    const resourceType = String(body.resourceType || '').trim();
    const resourceId = String(body.resourceId || '').trim();
    const ttlSeconds = Number(body.ttlSeconds) || COLLISION_LOCK_TTL_SECONDS;
    if (!resourceType || !resourceId) {
      return c.json({ success: false, error: 'El tipo e id de recurso son obligatorios.' }, 400);
    }
    const result = refreshLock(resourceType, resourceId, user.id, ttlSeconds);
    return c.json(result, result.success ? 200 : 409);
  } catch {
    return c.json({ success: false, error: 'Cuerpo JSON inválido.' }, 400);
  }
}));

app.get('/admin/api/collision/stream', requireAuth((c, _user) => {
  const resourceType = String(c.req.query('resource_type') || '').trim();
  const resourceId = String(c.req.query('resource_id') || '').trim();
  const encoder = new TextEncoder();
  let unsubscribe: (() => void) | undefined;

  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(encoder.encode(`data: ${JSON.stringify({ type: 'connected', resourceType, resourceId })}\n\n`));

      const listener = (event: CollisionLockEvent) => {
        if (event.resourceType === resourceType && String(event.resourceId) === resourceId) {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
        }
      };
      unsubscribe = onCollisionLockEvent(listener);
    },
    cancel() {
      if (typeof unsubscribe === 'function') {
        unsubscribe();
      }
    }
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive',
    }
  });
}));

app.get('/admin/api/collision/active', requireAuth((c, _user) => {
  const typesParam = c.req.query('resourceTypes');
  const resourceTypes = typesParam
    ? String(typesParam)
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean)
    : undefined;
  const locks = getActiveLocks(resourceTypes);
  return c.json({ locks });
}));

app.post('/admin/api/drafts/:id/lock', requireAuth(async (c, user) => {
  const draftId = parseInt(c.req.param('id') || '', 10);
  if (isNaN(draftId)) return c.json({ success: false, error: 'ID inválido' }, 400);
  if (!getDraftById(draftId, tenantScope(c))) return c.json({ success: false, error: 'Borrador no encontrado' }, 404);
  const sessionId = getCookie(c, 'session') || '';
  const draftResult = acquireDraftEditLock(draftId, user.id, user.username);
  if (!draftResult.success) {
    return c.json({ success: false, error: draftResult.error }, 409);
  }
  acquireLock('draft', String(draftId), user.id, sessionId, DRAFT_LOCK_TTL_SECONDS);
  return c.json({ success: true, lock: draftResult.lock });
}));

app.post('/admin/api/drafts/:id/lock/refresh', requireAuth(async (c, user) => {
  const draftId = parseInt(c.req.param('id') || '', 10);
  if (isNaN(draftId)) return c.json({ success: false, error: 'ID inválido' }, 400);
  if (!getDraftById(draftId, tenantScope(c))) return c.json({ success: false, error: 'Borrador no encontrado' }, 404);
  const refreshed = refreshDraftEditLock(draftId, user.id);
  if (refreshed.success) {
    refreshLock('draft', String(draftId), user.id, DRAFT_LOCK_TTL_SECONDS);
  }
  return c.json(refreshed);
}));

app.delete('/admin/api/drafts/:id/lock', requireAuth(async (c, user) => {
  const draftId = parseInt(c.req.param('id') || '', 10);
  if (isNaN(draftId)) return c.json({ success: false, error: 'ID inválido' }, 400);
  if (!getDraftById(draftId, tenantScope(c))) return c.json({ success: false, error: 'Borrador no encontrado' }, 404);
  releaseDraftEditLock(draftId, user.id);
  releaseLock('draft', String(draftId), user.id);
  return c.json({ success: true });
}));

app.get('/admin/review', requireAuth(async (c, user) => {
  // A1: el listado respeta el tenant del usuario (IDOR cross-tenant).
  const tenantCtx = getTenantContext(c);
  const drafts = tenantCtx.isOwner
    ? db.prepare('SELECT * FROM drafts ORDER BY created_at DESC').all()
    : db.prepare('SELECT * FROM drafts WHERE tenant_id = ? ORDER BY created_at DESC').all(tenantCtx.tenantId);
  const suggestedHashtags = String(c.req.query('hashtags') || '');
  const locks = new Map<number, { username: string; expires_at: string }>();
  for (const d of drafts as { id: number }[]) {
    const lock = getDraftEditLock(d.id);
    if (lock && lock.user_id !== user.id) {
      locks.set(d.id, { username: lock.username, expires_at: lock.expires_at });
    }
  }
  const clientFeedbackRows = db.prepare("SELECT DISTINCT draft_id FROM publication_feedback WHERE created_by = 'client'").all() as { draft_id: number }[];
  const clientFeedbackDraftIds = new Set(clientFeedbackRows.map(r => r.draft_id));
  return renderHtml(c, views.reviewListPage(user, drafts, suggestedHashtags || undefined, locks, clientFeedbackDraftIds));
}));

app.get('/admin/review/:id', requireAuth(async (c, user) => {
  const id = idParam(c);
  const draft = getDraftById(id, tenantScope(c));
  if (!draft) return c.notFound();

  const accounts = db.prepare("SELECT * FROM linkedin_accounts ORDER BY name").all();
  const socialAccounts = {
    linkedin: accounts,
    twitter: getAllTwitterAccounts(),
    facebook: getAllFacebookAccounts(),
    instagram: getAllInstagramAccounts(),
    bluesky: getAllBlueskyAccounts(),
    tiktok: getAllTiktokAccounts(),
    pinterest: getAllPinterestAccounts(),
    google_business: getAllGoogleBusinessAccounts(),
    youtube: getAllYoutubeAccounts(),
    threads: getAllThreadsAccounts(),
    mastodon: getAllMastodonAccounts(),
    reddit: getAllRedditAccounts(),
  };
  const revisions = getDraftRevisions(id);
  const feedback = getPublicationFeedback(id);
  const avgRating = getAverageFeedback(id);
  const videoProjects = listVideoProjects(100);
  const audioJobs = getAudioJobsByDraft(id);
  const relatedAssets = getRelatedAssetDetails('draft', id);
  const { message, isError } = readFlash(c);
  const bestTimeSlots = getBestTimesToPost({ count: 5 });
  const utmLink = getUtmLinkByDraftId(id);
  const availableUtmLinks = getUtmLinks({ limit: 200 }).filter(l => l.draft_id !== id);
  const sessionId = getCookie(c, 'session') || '';
  const collisionLockResult = acquireLock('draft', String(id), user.id, sessionId, COLLISION_LOCK_TTL_SECONDS);
  const collisionLock = isLocked('draft', String(id));
  const editLock = collisionLock && collisionLock.locked_by !== user.id
    ? { username: collisionLock.username || 'otro usuario', user_id: collisionLock.locked_by, expires_at: collisionLock.expires_at }
    : null;
  const suggestedHashtags = await suggestHashtags({
    content: `${draft.title}\n${draft.content}`,
    keywords: draft.keywords || '',
    network: draft.network || 'linkedin',
    country: draft.country || 'both',
    count: 8,
    useLlm: true,
    tenantId: tenantIdForInsert(getTenantContext(c)),
  }).catch(() => [] as SuggestedHashtag[]);
  audit(c, 'view', 'hashtags', id, `Sugerencias de hashtags para borrador #${id}`);
  return renderHtml(c, views.reviewDetailPage(user, draft, socialAccounts, revisions, feedback, avgRating, videoProjects, audioJobs, listWebsites(true), message, isError, relatedAssets, bestTimeSlots, getAllMediaAssets('image'), getAllMediaAssets('video'), utmLink, availableUtmLinks, suggestedHashtags, editLock, getAllEmailConfigs(), getAllWordPressSites(), getEmailCampaignsByDraft(id), undefined, listCrosspostDestinations()));
}));

app.post('/admin/review/:id', requireAuth(async (c, user) => {
  const id = idParam(c);
  // A1: el borrador debe existir dentro del tenant del usuario (IDOR cross-tenant).
  if (!getDraftById(id, tenantScope(c))) return c.notFound();
  const body = await c.req.parseBody();
  const action = String(body.action || 'save');
  const title = String(body.title || '');
  const rawContentHtml = String(body.content_html || '');
  const contentHtml = rawContentHtml ? sanitizeHtml(rawContentHtml) : null;
  const content = contentHtml ? htmlToPlainText(contentHtml) : String(body.content || '');
  const heroImage = String(body.hero_image || '');
  const heroAlt = String(body.hero_alt || '');
  const category = String(body.category || 'ia');
  const country = String(body.country || 'both');

  let status = 'pending';
  if (action === 'approve') status = 'approved';
  if (action === 'reject') status = 'rejected';

  // Save a snapshot revision before applying updates.
  const previous = db.prepare('SELECT * FROM drafts WHERE id = ?').get(id) as any;
  if (previous) {
    createDraftRevision(id, previous.title, previous.content, user.username, previous.hero_image, previous.hero_alt, previous.category, previous.country, previous.content_html);
  }

  db.prepare(`
    UPDATE drafts SET title = ?, content = ?, content_html = ?, hero_image = ?, hero_alt = ?, category = ?, country = ?, status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?
  `).run(title, content, contentHtml, heroImage || null, heroAlt || null, category, country, status, id);

  // Associate, create, or remove the UTM link bound to this draft.
  const utmAction = String(body.utm_action || '');
  if (utmAction === 'remove') {
    const current = getUtmLinkByDraftId(id);
    if (current) {
      updateUtmLinkDraft(current.id, null);
      audit(c, 'update', 'utm_links', current.id, `Desvinculado del borrador #${id}`);
    }
  } else if (utmAction === 'create') {
    const baseUrl = String(body.utm_base_url || '').trim();
    const source = String(body.utm_source || '').trim();
    const medium = String(body.utm_medium || '').trim();
    const campaignName = String(body.utm_campaign || '').trim();
    const term = String(body.utm_term || '').trim();
    const content = String(body.utm_content || '').trim();
    const channel = String(body.utm_channel || '').trim();
    if (baseUrl && source && medium && campaignName) {
      try {
        const current = getUtmLinkByDraftId(id);
        if (current) updateUtmLinkDraft(current.id, null);
        const campaignIdRaw = body.utm_campaign_id ? parseInt(String(body.utm_campaign_id), 10) : NaN;
        const link = createUtmLink({
          baseUrl,
          source,
          medium,
          campaign: campaignName,
          term,
          content,
          channel,
          campaignId: !isNaN(campaignIdRaw) && campaignIdRaw > 0 ? campaignIdRaw : null,
          draftId: id,
          createdBy: user.id,
        });
        audit(c, 'create', 'utm_links', link.id, `UTM link creado desde review #${id}: ${link.full_url}`);
      } catch (err: any) {
        return c.redirect(`/admin/review/${id}?message=${encodeURIComponent('No se pudo crear el link UTM. Revisá los datos e intentá de nuevo.')}&error=1`);
      }
    }
  } else {
    const utmLinkIdRaw = body.utm_link_id ? parseInt(String(body.utm_link_id), 10) : NaN;
    if (!isNaN(utmLinkIdRaw) && utmLinkIdRaw > 0) {
      const current = getUtmLinkByDraftId(id);
      if (current && current.id !== utmLinkIdRaw) updateUtmLinkDraft(current.id, null);
      updateUtmLinkDraft(utmLinkIdRaw, id);
      audit(c, 'update', 'utm_links', utmLinkIdRaw, `Vinculado al borrador #${id}`);
    }
  }

  releaseDraftEditLock(id, user.id);
  releaseLock('draft', String(id), user.id);
  return c.redirect(`/admin/review/${id}`);
}));

app.post('/admin/review/:id/regenerate-image', requireAuth(async (c, _user) => {
  const id = idParam(c);
  const draft = db.prepare('SELECT * FROM drafts WHERE id = ?').get(id) as any;
  if (!draft) return c.notFound();

  const body = await c.req.parseBody();
  const topic = String(body.topic || draft.title || '').replace(/^\[[^\]]+\]\s*/, '').trim();
  const network = draft.network || 'linkedin';
  const brandingFlag = String(body.branding || '') === 'on';
  const referenceImage = String(body.reference_image || '');
  const editInstruction = String(body.edit_instruction || '');

  const imagePrompt = buildImagePrompt(topic, network, undefined, editInstruction || undefined);
  const result = await generateImage({ prompt: imagePrompt, slug: topic, network, branding: brandingFlag, referenceImagePath: referenceImage || undefined, editInstruction: editInstruction || undefined });

  if (result.success) {
    db.prepare(`
      UPDATE drafts SET hero_image = ?, hero_alt = ?, reference_image = ?, edit_instruction = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?
    `).run(result.path || null, `Imagen hero regenerada por IA: ${topic}`, referenceImage || null, editInstruction || null, id);
    if (result.path) {
      const asset = registerGeneratedMediaAsset(result.path, 'image', `Imagen hero regenerada: ${topic}`, 'generated');
      if (asset) {
        createAssetRelation('draft', id, 'media_asset', asset.id, 'generated_from');
      }
    }
    return c.redirect(`/admin/review/${id}?message=${encodeURIComponent('Imagen hero regenerada')}&error=0`);
  }

  return c.redirect(`/admin/review/${id}?message=${encodeURIComponent('Error al regenerar imagen: ' + result.error)}&error=1`);
}));

app.post('/admin/api/drafts/:id/improve', requireAuth(async (c) => {
  const id = idParam(c);
  const draft = getDraftById(id, tenantScope(c));
  if (!draft) return c.json({ success: false, error: 'Borrador no encontrado' }, 404);

  let body: any;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ success: false, error: 'Cuerpo inválido' }, 400);
  }

  const mode = String(body.mode || 'engagement').trim() as ImproveMode;
  const extraInstruction = String(body.extra_instruction || '').trim();

  const result = await improveDraft(draft.title, draft.content, { mode, extraInstruction });
  if (!result.success) {
    return c.json({ success: false, error: result.error }, 500);
  }

  audit(c, 'draft_improved', 'posts', id, `Modo de mejora: ${mode}`);
  return c.json({ success: true, title: result.title, content: result.content });
}, 'posts.edit'));

app.post('/admin/review/:id/feedback', requireAuth(async (c, user) => {
  const id = idParam(c);
  const body = await c.req.parseBody();
  const rating = parseInt(String(body.rating || '0'), 10);
  const comment = String(body.comment || '');

  if (rating < 1 || rating > 5) {
    return c.redirect(`/admin/review/${id}?message=${encodeURIComponent('La calificación debe estar entre 1 y 5')}&error=1`);
  }

  createPublicationFeedback(id, rating, comment, user.username);
  return c.redirect(`/admin/review/${id}?message=${encodeURIComponent('Calificación guardada')}&error=0`);
}));

app.post('/admin/review/:id/approve', requireAuth(async (c, user) => {
  // GNORM CW9: migrated to Co-Work (intent -> HITL). Blind direct write refused unless COWORK_STRICT=0.
  if (coworkStrict()) return problem(c, 409, 'Esta acción ahora pasa por Co-Work: usá los botones de la lista o la barra del agente.', { code: 'use_cowork' });
  const id = idParam(c);
  const draft = db.prepare('SELECT * FROM drafts WHERE id = ?').get(id) as any;

  // Multi-level approval: editors mark pending drafts as editor-reviewed (status stays pending).
  // The approved_by column records who reviewed it; only admins can move status to 'approved'.
  if (user.role !== 'admin') {
    if (draft && draft.status === 'pending') {
      db.prepare("UPDATE drafts SET approved_by = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?").run(user.username, id);
      return c.redirect(`/admin/review/${id}?message=${encodeURIComponent('Borrador marcado como revisado por editor. Requiere aprobación de un administrador para publicar.')}&error=0`);
    }
    return c.redirect(`/admin/review/${id}?message=${encodeURIComponent('Solo un administrador puede aprobar y publicar.')}&error=1`);
  }

  db.prepare("UPDATE drafts SET status = 'approved', approved_by = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?").run(user.username, id);
  void triggerAutomationOutbound('draft.approved', { draft_id: id, title: draft?.title, approved_by: user.username });
  if (draft) {
    remember('approved_draft', `${draft.title}\n\n${draft.content.slice(0, 2000)}`, {
      draftId: id,
      contentType: draft.content_type,
      category: draft.category,
    }).catch(() => {});
  }
  return c.redirect('/admin/review');
}));

app.post('/admin/review/:id/approve-admin', requireAuth(async (c, user) => {
  // GNORM CW9: migrated to Co-Work (intent -> HITL). Blind direct write refused unless COWORK_STRICT=0.
  if (coworkStrict()) return problem(c, 409, 'Esta acción ahora pasa por Co-Work: usá los botones de la lista o la barra del agente.', { code: 'use_cowork' });
  const id = idParam(c);
  if (user.role !== 'admin') {
    return c.redirect(`/admin/review/${id}?message=${encodeURIComponent('Solo un administrador puede aprobar definitivamente.')}&error=1`);
  }
  const draft = db.prepare('SELECT * FROM drafts WHERE id = ?').get(id) as any;
  db.prepare("UPDATE drafts SET status = 'approved', approved_by = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?").run(user.username, id);
  void triggerAutomationOutbound('draft.approved', { draft_id: id, title: draft?.title, approved_by: user.username });
  if (draft) {
    remember('approved_draft', `${draft.title}\n\n${draft.content.slice(0, 2000)}`, {
      draftId: id,
      contentType: draft.content_type,
      category: draft.category,
    }).catch(() => {});
  }
  return c.redirect('/admin/review');
}));

app.post('/admin/review/:id/reject', requireAuth(async (c, _user) => {
  // GNORM CW9: migrated to Co-Work (intent -> HITL). Blind direct write refused unless COWORK_STRICT=0.
  if (coworkStrict()) return problem(c, 409, 'Esta acción ahora pasa por Co-Work: usá los botones de la lista o la barra del agente.', { code: 'use_cowork' });
  const id = idParam(c);
  db.prepare("UPDATE drafts SET status = 'rejected', updated_at = CURRENT_TIMESTAMP WHERE id = ?").run(id);
  return c.redirect('/admin/review');
}));

app.post('/admin/review/:id/delete', requireAuth(async (c, _user) => {
  // GNORM CW9: migrated to Co-Work (intent -> HITL). Blind direct write refused unless COWORK_STRICT=0.
  if (coworkStrict()) return problem(c, 409, 'Esta acción ahora pasa por Co-Work: usá los botones de la lista o la barra del agente.', { code: 'use_cowork' });
  const id = idParam(c);
  db.prepare('DELETE FROM drafts WHERE id = ?').run(id);
  return c.redirect('/admin/review');
}));

// --------------------------------------------------------------------------
// Repurpose draft into network-specific variants routes
// --------------------------------------------------------------------------
registerRepurposingRoutes(app, requireAuth, renderHtml);

// --------------------------------------------------------------------------
// Client approval preview (public signed link) routes
// --------------------------------------------------------------------------
app.get('/admin/review/:id/client-preview', async (c) => {
  const id = idParam(c);
  // Bearer token lives in the URL: never leak it via Referer (1013 LOW-MED).
  c.header('Referrer-Policy', 'no-referrer');
  const token = String(c.req.query('token') || '');
  const draft = db.prepare('SELECT * FROM drafts WHERE id = ?').get(id) as Draft | undefined;
  if (!draft || !verifyClientPreviewToken(id, draft.updated_at, token)) {
    return c.notFound();
  }
  const message = c.req.query('message') || undefined;
  const isError = c.req.query('error') === '1';
  const feedback = getClientFeedbackHistory(id);
  const scheduledAt = getDraftScheduledAt(id);
  const networks = getSelectedNetworks(draft);
  const whiteLabel = await hasFeature('white_label');
  return renderHtml(c, views.clientPreviewPage(draft, token, message, isError, { feedback, scheduledAt, networks, whiteLabel }));
});

app.post('/admin/review/:id/client-preview', async (c) => {
  const id = idParam(c);
  // Bearer token lives in the URL: never leak it via Referer (1013 LOW-MED).
  c.header('Referrer-Policy', 'no-referrer');
  const token = String(c.req.query('token') || '');
  const draft = db.prepare('SELECT * FROM drafts WHERE id = ?').get(id) as Draft | undefined;
  if (!draft || !verifyClientPreviewToken(id, draft.updated_at, token)) {
    return c.notFound();
  }
  // Per-draft POST rate limit (1013 MED): bounds feedback replay with a captured link.
  const rl = checkRateLimit(`client-preview:${id}`, 10, 60 * 60 * 1000);
  if (rl.limited) return sendRateLimitResponse(c, rl);
  const body = await c.req.parseBody();
  const action = String(body.action || '');
  if (action === 'approve') {
    // Approve must always change the token binding (1013): CURRENT_TIMESTAMP has
    // 1s resolution, so an approve in the same second kept the old link alive.
    // Use a ms timestamp, bumped if it collides with the current value.
    let ts = new Date().toISOString().replace('T', ' ').slice(0, 23);
    if (ts === draft.updated_at) ts = new Date(Date.parse(ts.replace(' ', 'T') + 'Z') + 1).toISOString().replace('T', ' ').slice(0, 23);
    db.prepare("UPDATE drafts SET status = 'approved', approved_by = 'client', updated_at = ? WHERE id = ?").run(ts, id);
    void triggerAutomationOutbound('draft.approved', { draft_id: id, title: draft.title, approved_by: 'client' });
    await notifyClientApprovalDecision(draft, 'approved', { origin: new URL(c.req.url).origin });
    // The submitted token is now dead; the confirmation is shown with a fresh one.
    const fresh = generateClientPreviewToken(id, ts).token;
    return c.redirect(`/admin/review/${id}/client-preview?token=${encodeURIComponent(fresh)}&message=${encodeURIComponent('Borrador aprobado. Gracias por tu revisión.')}`);
  }
  if (action === 'feedback') {
    const comment = String(body.comment || '').trim();
    if (!comment) {
      return c.redirect(`/admin/review/${id}/client-preview?token=${encodeURIComponent(token)}&message=${encodeURIComponent('El comentario no puede estar vacío.')}&error=1`);
    }
    // Client feedback is stored in publication_feedback using a neutral rating (3) as a placeholder
    // because the table requires a rating. The created_by='client' value distinguishes it.
    createPublicationFeedback(id, 3, comment, 'client');
    await notifyClientApprovalDecision(draft, 'feedback', { comment, origin: new URL(c.req.url).origin });
    return c.redirect(`/admin/review/${id}/client-preview?token=${encodeURIComponent(token)}&message=${encodeURIComponent('Solicitud de cambios enviada. Revisaremos tu feedback.')}`);
  }
  return c.redirect(`/admin/review/${id}/client-preview?token=${encodeURIComponent(token)}`);
});

app.post('/admin/api/review/:id/client-preview-token', requireAuth(async (c, user) => {
  const id = idParam(c);
  if (user.role !== 'admin' && user.role !== 'editor') {
    return c.json({ error: 'No tenés permiso para generar links de cliente.' }, 403);
  }
  const draft = db.prepare('SELECT * FROM drafts WHERE id = ?').get(id) as Draft | undefined;
  if (!draft) return c.notFound();
  if (draft.status !== 'pending' && draft.status !== 'approved') {
    return c.json({ error: 'Solo se puede generar un link para borradores pendientes o aprobados.' }, 400);
  }
  const { token, expiresAt } = generateClientPreviewToken(id, draft.updated_at);
  const origin = new URL(c.req.url).origin;
  const url = `${origin}/admin/review/${id}/client-preview?token=${encodeURIComponent(token)}`;
  audit(c, 'create', 'client_preview_token', id, `Link de cliente generado para borrador #${id}`);
  return c.json({ url, token, expiresAt });
}));

app.get('/admin/api/review/:id/client-preview-token/status', requireAuth(async (c, user) => {
  const id = idParam(c);
  if (user.role !== 'admin' && user.role !== 'editor') {
    return c.json({ error: 'No tenés permiso para ver el estado del link de cliente.' }, 403);
  }
  const draft = db.prepare('SELECT * FROM drafts WHERE id = ?').get(id) as Draft | undefined;
  if (!draft) return c.notFound();
  const status = getClientPreviewStatus(id, draft.updated_at);
  return c.json(status);
}));

// === A/B testing routes ===

app.get('/admin/ab-tests', requireAuth(async (c, user) => {
  const tests = listAbTests();
  const { message, isError } = readFlash(c);
  return renderHtml(c, views.abTestsPage(user, tests, message, isError));
}));

app.get('/admin/ab-tests/new', requireAuth(async (c, user) => {
  const drafts = getDraftsWithoutAbTest(200);
  return renderHtml(c, views.abTestNewPage(user, drafts));
}));

app.post('/admin/ab-tests/create', requireAuth(async (c, user) => {
  const body = await c.req.parseBody();
  const name = String(body.name || '').trim();
  const hypothesis = String(body.hypothesis || '').trim();
  const metric = String(body.metric || 'engagement') as 'clicks' | 'engagement' | 'reach' | 'conversions';
  const draftIdsInput = Array.isArray(body.draft_ids) ? body.draft_ids : (body.draft_ids ? [body.draft_ids] : []);
  const draftIds = draftIdsInput.map((id: any) => parseInt(String(id), 10)).filter((id: number) => !isNaN(id));

  if (!name) {
    return renderHtml(c, views.abTestNewPage(user, getDraftsWithoutAbTest(200), 'El nombre del test es obligatorio.'));
  }
  if (draftIds.length < 2) {
    return renderHtml(c, views.abTestNewPage(user, getDraftsWithoutAbTest(200), 'Seleccioná al menos 2 borradores para el test.'));
  }

  const test = createAbTest({ name, hypothesis, metric });
  assignDraftsToAbTest(test.id, draftIds);
  audit(c, 'create', 'ab_tests', test.id, `Test A/B creado: ${name}`);
  return c.redirect(`/admin/ab-tests/${test.id}?message=${encodeURIComponent('Test creado')}&error=0`);
}));

app.get('/admin/ab-tests/:id', requireAuth(async (c, user) => {
  const id = c.req.param('id');
  const test = getAbTest(id, tenantScope(c));
  if (!test) return c.notFound();
  const metrics = computeAbTestMetrics(id, test.metric);
  const { message, isError } = readFlash(c);
  return renderHtml(c, views.abTestDetailPage(user, test, metrics, message, isError));
}));

app.post('/admin/ab-tests/:id/start', requireAuth(async (c, user) => {
  const id = c.req.param('id');
  const test = getAbTest(id, tenantScope(c));
  if (!test) return c.notFound();
  updateAbTest(id, { status: 'active', startedAt: new Date().toISOString() });
  audit(c, 'update', 'ab_tests', id, 'Test iniciado');
  return c.redirect(`/admin/ab-tests/${id}?message=${encodeURIComponent('Test iniciado')}&error=0`);
}));

app.post('/admin/ab-tests/:id/pause', requireAuth(async (c, user) => {
  const id = c.req.param('id');
  const test = getAbTest(id, tenantScope(c));
  if (!test) return c.notFound();
  updateAbTest(id, { status: 'paused' });
  audit(c, 'update', 'ab_tests', id, 'Test pausado');
  return c.redirect(`/admin/ab-tests/${id}?message=${encodeURIComponent('Test pausado')}&error=0`);
}));

app.post('/admin/ab-tests/:id/complete', requireAuth(async (c, user) => {
  const id = c.req.param('id');
  const test = getAbTest(id, tenantScope(c));
  if (!test) return c.notFound();
  const metrics = computeAbTestMetrics(id, test.metric);
  if (metrics.winner) {
    setAbTestWinner(id, metrics.winner.draftId);
  } else {
    updateAbTest(id, { status: 'completed', endedAt: new Date().toISOString() });
  }
  audit(c, 'update', 'ab_tests', id, `Test completado. Ganador: ${metrics.winner ? `#${metrics.winner.draftId}` : 'sin datos'}`);
  return c.redirect(`/admin/ab-tests/${id}?message=${encodeURIComponent('Test completado')}&error=0`);
}));

app.post('/admin/ab-tests/:id/delete', requireAuth(async (c, user) => {
  const id = c.req.param('id');
  const test = getAbTest(id, tenantScope(c));
  if (!test) return c.notFound();
  deleteAbTest(id);
  audit(c, 'delete', 'ab_tests', id, 'Test eliminado');
  return c.redirect('/admin/ab-tests?message=Test+eliminado&error=0');
}));

app.get('/admin/publications', requireAuth(async (c, user) => {
  const publications = db.prepare(`
    SELECT
      p.id,
      p.draft_id,
      d.title AS draft_title,
      p.channel,
      p.account_id,
      COALESCE(la.name, ta.name, ta.username, fa.name, ia.name, ba.handle, tka.name, pa.name, '') AS account_name,
      p.status,
      p.scheduled_at,
      p.published_at,
      p.url,
      p.error_message,
      p.external_id,
      lan.likes,
      lan.comments,
      lan.shares,
      lan.impressions,
      lan.clicks,
      lan.fetched_at
    FROM publications p
    LEFT JOIN drafts d ON d.id = p.draft_id
    LEFT JOIN linkedin_accounts la ON la.id = p.account_id
    LEFT JOIN twitter_accounts ta ON ta.id = p.account_id
    LEFT JOIN facebook_accounts fa ON fa.id = p.account_id
    LEFT JOIN instagram_accounts ia ON ia.id = p.account_id
    LEFT JOIN bluesky_accounts ba ON ba.id = p.account_id
    LEFT JOIN tiktok_accounts tka ON tka.id = p.account_id
    LEFT JOIN pinterest_accounts pa ON pa.id = p.account_id
    LEFT JOIN (
      SELECT publication_id, likes, comments, shares, impressions, clicks, fetched_at
      FROM linkedin_analytics
      WHERE id IN (SELECT MAX(id) FROM linkedin_analytics GROUP BY publication_id)
    ) lan ON lan.publication_id = p.id
    ORDER BY p.created_at DESC
  `).all();
  const { message, isError } = readFlash(c);
  return renderHtml(c, views.publicationsPage(user, publications, message, isError));
}));

app.get('/admin/publications/:id', requireAuth(async (c, user) => {
  const id = idParam(c);
  const publicationScope = tenantScope(c);
  const publication = (publicationScope
    ? db.prepare('SELECT * FROM publications WHERE id = ? AND tenant_id = ?').get(id, publicationScope)
    : db.prepare('SELECT * FROM publications WHERE id = ?').get(id)) as Publication | undefined;
  if (!publication) return c.notFound();
  const draft = publication.draft_id
    ? (db.prepare('SELECT * FROM drafts WHERE id = ?').get(publication.draft_id) as Draft | undefined)
    : undefined;
  const analytic = publication.draft_id
    ? (db.prepare('SELECT * FROM linkedin_analytics WHERE publication_id = ? ORDER BY id DESC LIMIT 1').get(publication.id) as any)
    : undefined;
  const organicMetrics = {
    likes: analytic?.likes || 0,
    comments: analytic?.comments || 0,
    shares: analytic?.shares || 0,
    impressions: analytic?.impressions ?? null,
    clicks: analytic?.clicks ?? null,
    fetchedAt: analytic?.fetched_at ?? null,
  };
  return renderHtml(c, views.publicationDetailPage(user, publication, draft, organicMetrics));
}));

app.post('/admin/publications/publish-scheduled', requireAuth(async (c, user) => {
  if (user.role !== 'admin') {
    return c.redirect('/admin/publications?message=Solo+administradores&error=1');
  }
  await publishScheduledPosts();
  return c.redirect('/admin/publications?message=Revisión+de+agendadas+ejecutada&error=0');
}));

app.post('/admin/publications/:id/retry', requireAuth(async (c, _user) => {
  const id = idParam(c);
  const pubScope = tenantScope(c);
  const pub = (pubScope
    ? db.prepare('SELECT * FROM publications WHERE id = ? AND tenant_id = ?').get(id, pubScope)
    : db.prepare('SELECT * FROM publications WHERE id = ?').get(id)) as any;
  if (!pub) return c.notFound();

  const draft = db.prepare('SELECT * FROM drafts WHERE id = ?').get(pub.draft_id) as any;
  if (!draft) return c.redirect('/admin/publications?message=Borrador no encontrado&error=1');

  try {
    let result: { success: boolean; id?: string; url?: string; error?: string } = { success: false, error: 'Canal desconocido' };
    if (pub.channel === 'blog') {
      const blogResult = await publishToBlog(draft);
      if (!blogResult.success) throw new Error(blogResult.error);
      db.prepare(`UPDATE publications SET status = 'success', published_at = CURRENT_TIMESTAMP, url = ?, error_message = NULL WHERE id = ?`).run(blogResult.path || '', id);
      return c.redirect('/admin/publications?message=Publicación reintentada con éxito&error=0');
    } else if (pub.channel === 'twitter') {
      const account = getTwitterAccountById(pub.account_id);
      if (!account) throw new Error('Cuenta de X no encontrada');
      result = await publishToTwitter(draft, account, true);
    } else if (pub.channel === 'facebook_page') {
      const account = getFacebookAccountById(pub.account_id);
      if (!account) throw new Error('Cuenta de Facebook no encontrada');
      result = await publishToFacebook(draft, account);
    } else if (pub.channel === 'instagram') {
      const account = getInstagramAccountById(pub.account_id);
      if (!account) throw new Error('Cuenta de Instagram no encontrada');
      result = await publishToInstagram(draft, account);
    } else if (pub.channel === 'bluesky') {
      const account = getBlueskyAccountById(pub.account_id);
      if (!account) throw new Error('Cuenta de Bluesky no encontrada');
      result = await publishToBluesky(draft, account, true);
    } else if (pub.channel === 'tiktok') {
      const account = getTiktokAccountById(pub.account_id);
      if (!account) throw new Error('Cuenta de TikTok no encontrada');
      result = await publishToTiktok(draft, account);
    } else if (pub.channel === 'pinterest') {
      const account = getPinterestAccountById(pub.account_id);
      if (!account) throw new Error('Cuenta de Pinterest no encontrada');
      result = await publishToPinterest(draft, account);
    } else if (pub.channel === 'google_business') {
      const account = getGoogleBusinessAccountById(pub.account_id);
      if (!account) throw new Error('Cuenta de Google Business no encontrada');
      result = await publishToGoogleBusiness(draft, account, true);
    } else if (pub.channel === 'youtube') {
      const account = getYoutubeAccountById(pub.account_id);
      if (!account) throw new Error('Cuenta de YouTube no encontrada');
      const videoProject = pub.video_project_id ? getVideoProject(pub.video_project_id) : undefined;
      const videoPath = videoProject?.status === 'completed' && videoProject?.output_path ? videoProject.output_path : undefined;
      result = await publishToYouTube(draft, account, videoPath);
    } else if (pub.channel === 'mastodon') {
      const account = getMastodonAccountById(pub.account_id);
      if (!account) throw new Error('Cuenta de Mastodon no encontrada');
      result = await publishToMastodon(draft, account, true);
    } else {
      const account = db.prepare('SELECT * FROM linkedin_accounts WHERE id = ?').get(pub.account_id) as any;
      const liResult = await publishToLinkedIn(draft, account, true);
      if (!liResult.success) throw new Error(liResult.error);
      result = { success: true, id: liResult.postId };
    }

    if (!result.success) throw new Error(result.error);
    db.prepare(`UPDATE publications SET status = 'success', published_at = CURRENT_TIMESTAMP, external_id = ?, url = COALESCE(?, url), error_message = NULL WHERE id = ?`).run(result.id || null, result.url || null, id);
    if (result.id) {
      let account: any;
      if (pub.channel === 'twitter') account = getTwitterAccountById(pub.account_id);
      else if (pub.channel === 'facebook_page') account = getFacebookAccountById(pub.account_id);
      else if (pub.channel === 'instagram') account = getInstagramAccountById(pub.account_id);
      else if (pub.channel === 'bluesky') account = getBlueskyAccountById(pub.account_id);
      else if (pub.channel === 'tiktok') account = getTiktokAccountById(pub.account_id);
      else if (pub.channel === 'pinterest') account = getPinterestAccountById(pub.account_id);
      else if (pub.channel === 'google_business') account = getGoogleBusinessAccountById(pub.account_id);
      else if (pub.channel === 'youtube') account = getYoutubeAccountById(pub.account_id);
      else if (pub.channel === 'mastodon') account = getMastodonAccountById(pub.account_id);
      else account = db.prepare('SELECT * FROM linkedin_accounts WHERE id = ?').get(pub.account_id) as any;
      await collectAndSaveMetrics(id, pub.channel, result.id, account);
    }
    return c.redirect('/admin/publications?message=Publicación reintentada con éxito&error=0');
  } catch (err: any) {
    db.prepare(`UPDATE publications SET status = 'error', error_message = ? WHERE id = ?`).run(err.message, id);
    return c.redirect(`/admin/publications?message=${encodeURIComponent('Error al reintentar: ' + err.message)}&error=1`);
  }
}));

app.post('/admin/publications/:id/delete', requireAuth(async (c, _user) => {
  const id = idParam(c);
  // GNORM N54: plain by-id form so the tenant data layer scopes it (request tenant) AND flags a
  // cross-tenant/missing id -> requireAuth answers 404 instead of a silent redirect.
  db.prepare('DELETE FROM publications WHERE id = ?').run(id);
  return c.redirect('/admin/publications');
}));

app.post('/admin/publications/:id/analytics', requireAuth(async (c, _user) => {
  const id = idParam(c);
  const pubScope = tenantScope(c);
  const pub = (pubScope
    ? db.prepare('SELECT * FROM publications WHERE id = ? AND tenant_id = ?').get(id, pubScope)
    : db.prepare('SELECT * FROM publications WHERE id = ?').get(id)) as any;
  if (!pub) return c.notFound();

  if (!pub.external_id || pub.channel === 'blog') {
    return c.redirect('/admin/publications?message=Solo+aplica+a+publicaciones+en+redes+sociales&error=1');
  }

  // LinkedIn: keep dedicated logic using linkedin_analytics + social_metrics tables.
  if (pub.channel === 'linkedin_personal' || pub.channel === 'linkedin_page' || pub.channel === 'linkedin_community') {
    let account = db.prepare('SELECT * FROM linkedin_accounts WHERE id = ?').get(pub.account_id) as any;
    if (!account || account.status !== 'active') {
      return c.redirect('/admin/publications?message=Cuenta+de+LinkedIn+no+activa&error=1');
    }

    const refresh = await refreshLinkedInAccountIfNeeded(account);
    if (refresh.error) {
      return c.redirect(`/admin/publications?message=${encodeURIComponent('LinkedIn: ' + refresh.error)}&error=1`);
    }

    let result = await fetchLinkedInPostAnalytics(refresh.accessToken, pub.external_id);
    if (result.error && result.needsReadScope) {
      const communityAccount = db.prepare("SELECT * FROM linkedin_accounts WHERE account_type = 'community' AND status = 'active' ORDER BY updated_at DESC LIMIT 1").get() as any;
      if (communityAccount) {
        const communityRefresh = await refreshLinkedInAccountIfNeeded(communityAccount);
        result = await fetchLinkedInPostAnalytics(communityRefresh.accessToken, pub.external_id);
        account = communityAccount;
      }
    }

    if (result.error) {
      const detail = result.needsReadScope
        ? ' La cuenta no tiene permisos de lectura. Conectá una cuenta con Community Management API.'
        : '';
      return c.redirect(`/admin/publications?message=${encodeURIComponent('LinkedIn: ' + result.error + detail)}&error=1`);
    }

    createLinkedInAnalytics(id, {
      likes: result.likes,
      comments: result.comments,
      shares: result.shares,
      impressions: result.impressions,
      clicks: result.clicks,
      rawJson: result.raw ? JSON.stringify(result.raw) : undefined,
    });

    await collectAndSaveMetrics(id, pub.channel, pub.external_id, account);
    return c.redirect('/admin/publications?message=Métricas+actualizadas&error=0');
  }

  // All other social networks.
  let account: any;
  if (pub.channel === 'twitter') account = getTwitterAccountById(pub.account_id);
  else if (pub.channel === 'facebook_page') account = getFacebookAccountById(pub.account_id);
  else if (pub.channel === 'instagram') account = getInstagramAccountById(pub.account_id);
  else if (pub.channel === 'bluesky') account = getBlueskyAccountById(pub.account_id);
  else if (pub.channel === 'tiktok') account = getTiktokAccountById(pub.account_id);
  else if (pub.channel === 'pinterest') account = getPinterestAccountById(pub.account_id);
  else if (pub.channel === 'google_business') account = getGoogleBusinessAccountById(pub.account_id);
  else if (pub.channel === 'youtube') account = getYoutubeAccountById(pub.account_id);
  else if (pub.channel === 'threads') account = getThreadsAccountById(pub.account_id);
  else if (pub.channel === 'mastodon') account = getMastodonAccountById(pub.account_id);

  if (!account || account.status !== 'active') {
    return c.redirect('/admin/publications?message=Cuenta+no+activa&error=1');
  }

  await collectAndSaveMetrics(id, pub.channel, pub.external_id, account);
  return c.redirect('/admin/publications?message=Métricas+actualizadas&error=0');
}));

// --------------------------------------------------------------------------
// Bulk scheduling via CSV
// --------------------------------------------------------------------------

app.get('/admin/bulk-schedule', requireAuth(async (c, user) => {
  const jobs = listBulkUploadJobs(50);
  const { message, isError } = readFlash(c);
  return renderHtml(c, views.bulkSchedulePage(user, jobs, message, isError));
}));

app.get('/admin/bulk-schedule/template.csv', requireAuth((c) => {
  return c.text(BULK_SCHEDULE_TEMPLATE, 200, {
    'Content-Type': 'text/csv; charset=utf-8',
    'Content-Disposition': 'attachment; filename="bulk-schedule-template.csv"',
  });
}));

app.post('/admin/bulk-schedule/preview', requireAuth(async (c, user) => {
  const body = await c.req.parseBody();
  const file = body.csv as File | undefined;
  if (!file || !(file instanceof File)) {
    return c.redirect('/admin/bulk-schedule?message=Debe+subir+un+archivo+CSV&error=1');
  }
  const text = await file.text();
  const result = parseBulkScheduleCsv(text);
  const jobs = listBulkUploadJobs(50);
  return renderHtml(c, views.bulkSchedulePage(user, jobs, undefined, false, result, file.name));
}));

app.post('/admin/bulk-schedule/confirm', requireAuth(async (c, user) => {
  const body = await c.req.parseBody();
  const csvText = String(body.csv_text || '');
  const filename = String(body.filename || 'import.csv');
  if (!csvText) {
    return c.redirect('/admin/bulk-schedule?message=No+hay+datos+para+importar&error=1');
  }

  const result = parseBulkScheduleCsv(csvText);
  if (result.rows.length === 0) {
    return c.redirect('/admin/bulk-schedule?message=No+hay+filas+válidas+para+importar&error=1');
  }

  const job = createBulkUploadJob({
    filename,
    totalRows: result.rows.length + result.errors.length,
    status: 'processing',
    createdBy: user.id,
  });

  let success = 0;
  const rowErrors: { row: number; message: string }[] = [];

  for (let i = 0; i < result.rows.length; i++) {
    try {
      createBulkScheduledDraftAndPublication(result.rows[i]);
      success++;
    } catch (err: any) {
      rowErrors.push({ row: i + 2, message: err.message || 'Error al guardar' });
    }
  }

  const totalErrors = result.errors.length + rowErrors.length;
  updateBulkUploadJob(job.id, {
    success_rows: success,
    error_rows: totalErrors,
    errors_json: JSON.stringify([...result.errors, ...rowErrors]),
    status: totalErrors > 0 && success === 0 ? 'error' : 'completed',
  });

  audit(c, 'bulk_schedule', 'posts', job.id, `Usuario ${user.username}: ${success} publicaciones agendadas por CSV (${totalErrors} errores)`);

  return c.redirect(`/admin/bulk-schedule?message=${encodeURIComponent(`Importación completada: ${success} exitosas, ${totalErrors} errores`)}&error=${totalErrors > 0 ? '1' : '0'}`);
}));

function buildScheduledAt(date: string, time: string): string | null {
  if (!date || !time) return null;
  const d = new Date(`${date}T${time}`);
  if (isNaN(d.getTime())) return null;
  return d.toISOString();
}

/**
 * toSqliteUtc - Convierte un Date al formato naive UTC que compara SQLite
 * (`YYYY-MM-DD HH:MM:SS`, mismo criterio que `datetime('now')`).
 *
 * CW-172: guardar ISO con `T`/`Z` en campos comparados con `datetime('now')`
 * rompe la comparación lexicográfica (`T` > ` ` desplaza ~9.5h el momento en
 * que el tick toma la fila). Todas las agendas nuevas usan este formato.
 */
function toSqliteUtc(d: Date): string {
  return d.toISOString().slice(0, 19).replace('T', ' ');
}

/**
 * Resuelve la imagen a usar para un borrador en un canal dado.
 * Si existe una variante generada para el master del borrador y la red/canal,
 * devuelve el path de la variante; de lo contrario, el hero_image original.
 */
function resolveDraftImageForChannel(draft: any, channel: string): string | null {
  if (!draft.hero_image) return null;
  const network = channel === 'linkedin_personal' || channel === 'linkedin_page' || channel === 'linkedin_community'
    ? 'linkedin'
    : channel === 'facebook_page'
    ? 'facebook'
    : channel;
  const variant = getImageVariantForNetwork(draft.hero_image, network);
  return variant?.variant_path || draft.hero_image;
}

const HTML_CHANNELS = new Set(['blog']);

function draftContentForChannel(draft: any, channel: string): string {
  if (draft.content_html && draft.content_html.trim()) {
    return HTML_CHANNELS.has(channel) ? draft.content_html : htmlToPlainText(draft.content_html);
  }
  return draft.content ?? '';
}

function draftWithChannelImage(draft: any, channel: string): any {
  const variantPath = resolveDraftImageForChannel(draft, channel);
  const content = draftContentForChannel(draft, channel);
  if (!variantPath) return { ...draft, content };
  return { ...draft, content, hero_image: variantPath };
}

async function publishToBlog(draft: any): Promise<{ success: boolean; path?: string; error?: string }> {
  assertAgentEnabled(); // GNORM CW1: no external send/publish while the agent is off (jobs included)
  const result = saveBlogPost({
    title: draft.title,
    content: draft.content,
    description: draft.content.slice(0, 160),
    keywords: draft.keywords,
    heroImage: draft.hero_image,
    heroAlt: draft.hero_alt,
    category: draft.category,
    country: draft.country,
  });
  if (!result.success) return { success: false, error: result.error };
  return { success: true, path: result.path };
}

async function refreshLinkedInAccountIfNeeded(account: any): Promise<{ accessToken: string; error?: string }> {
  let accessToken = account.access_token;
  const expiresAt = account.expires_at ? new Date(account.expires_at) : null;
  const needsRefresh = !expiresAt || (expiresAt.getTime() - Date.now()) < 5 * 60 * 1000;

  if (needsRefresh && account.refresh_token) {
    try {
      const tokens = await refreshLinkedInToken(account.account_type, account.refresh_token);
      if (tokens) {
        accessToken = tokens.access_token;
        const expiresIn = tokens.expires_in || 3600;
        db.prepare(`
          UPDATE linkedin_accounts SET access_token = ?, refresh_token = COALESCE(?, refresh_token), expires_at = datetime('now', '+${expiresIn} seconds'), updated_at = CURRENT_TIMESTAMP WHERE id = ?
        `).run(accessToken, tokens.refresh_token || null, account.id);
      }
    } catch (err: any) {
      return { accessToken, error: 'No se pudo refrescar el token de LinkedIn: ' + err.message };
    }
  }

  return { accessToken };
}

async function publishToLinkedIn(draft: any, account: any, includeImage: boolean, videoPath?: string): Promise<{ success: boolean; postId?: string; url?: string; error?: string }> {
  if (!account) return { success: false, error: 'Cuenta no encontrada' };
  if (account.status !== 'active') return { success: false, error: 'Cuenta no activa' };
  if (account.mock || process.env.MOCK_SOCIAL_PUBLISH === '1') {
    return { success: true, postId: 'mock-linkedin-' + account.id, url: 'https://www.linkedin.com/feed/update/mock-' + account.id };
  }

  const refresh = await refreshLinkedInAccountIfNeeded(account);
  if (refresh.error) return { success: false, error: refresh.error };

  const imagePath = includeImage && draft.hero_image && !videoPath
    ? resolve(config.siteRoot, 'public', draft.hero_image.replace(/^\//, ''))
    : undefined;
  const resolvedVideoPath = videoPath
    ? resolve(config.siteRoot, 'public', videoPath.replace(/^\//, ''))
    : undefined;

  try {
    // Community API accounts with an organization_urn publish via the modern REST API.
    if (account.account_type === 'community') {
      if (!account.organization_urn) {
        return { success: false, error: 'Cuenta Community API sin URN de organización. Agregala en /admin/accounts para publicar.' };
      }
      const post = await postToLinkedInCommunity(refresh.accessToken, account.organization_urn, draft.content, imagePath);
      return { success: true, postId: post.id, url: post.url };
    }

    const authorUrn = buildLinkedInAuthorUrn(account);
    // Atribución del video (CW-110): el draft puede declarar la plantilla o
    // generador de origen y un enlace de referencia; el conector las incluye
    // en el media del post solo cuando el módulo linkedin_video_attribution
    // está activo.
    const videoAttribution = {
      templateName: typeof draft.attribution_template === 'string' && draft.attribution_template.trim() ? draft.attribution_template.trim() : undefined,
      linkbackContext: typeof draft.attribution_url === 'string' && draft.attribution_url.trim() ? draft.attribution_url.trim() : undefined,
    };
    const post = await postToLinkedIn(refresh.accessToken, authorUrn, draft.content, 'PUBLIC', imagePath, resolvedVideoPath, videoAttribution);
    return { success: true, postId: post.id, url: post.url };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

function encodeLinkedInPageBundle(tokens: { access_token: string; refresh_token?: string | null; expires_in?: number }, profile: { id: string; name: string; profileUrl?: string }): string {
  const payload = JSON.stringify({
    access_token: tokens.access_token,
    refresh_token: tokens.refresh_token || null,
    expires_in: tokens.expires_in || 3600,
    profile,
    created_at: Date.now(),
  });
  return encodeURIComponent(encryptSecret(payload)!);
}

function decodeLinkedInPageBundle(bundle: string): { access_token: string; refresh_token: string | null; expires_in: number; profile: { id: string; name: string; profileUrl?: string } } | null {
  try {
    const decrypted = decryptSecret(decodeURIComponent(bundle));
    if (!decrypted) return null;
    const parsed = JSON.parse(decrypted);
    if (!parsed.access_token || !parsed.profile?.id) return null;
    // Bundle is valid for 10 minutes.
    if (!parsed.created_at || Date.now() - parsed.created_at > 10 * 60 * 1000) return null;
    return parsed;
  } catch {
    return null;
  }
}

function draftImagePath(draft: any): string | undefined {
  if (!draft.hero_image) return undefined;
  try {
    const p = resolve(config.siteRoot, 'public', draft.hero_image.replace(/^\//, ''));
    if (existsSync(p)) return p;
  } catch {}
  return undefined;
}

function publicImageUrl(draft: any): string | undefined {
  if (!draft.hero_image) return undefined;
  const base = config.panelUrl.replace(/\/$/, '');
  return `${base}${draft.hero_image.startsWith('/') ? '' : '/'}${draft.hero_image}`;
}

async function publishToTwitter(draft: any, account: any, includeImage: boolean, videoPath?: string): Promise<{ success: boolean; id?: string; url?: string; error?: string }> {
  if (!account || account.status !== 'active') return { success: false, error: 'Cuenta de X no activa' };
  if (account.mock || process.env.MOCK_SOCIAL_PUBLISH === '1') {
    return { success: true, id: 'mock-twitter-' + account.id, url: 'https://x.com/i/web/status/mock-twitter-' + account.id };
  }
  const imagePath = includeImage && !videoPath ? draftImagePath(draft) : undefined;
  const resolvedVideoPath = videoPath ? resolve(config.siteRoot, 'public', videoPath.replace(/^\//, '')) : undefined;
  const result = await postToTwitterWithMedia(account.access_token, draft.content, imagePath, resolvedVideoPath);
  if (!result.success) return result;
  return { success: true, id: result.id, url: result.id ? `https://x.com/i/web/status/${result.id}` : undefined };
}

async function publishToFacebook(draft: any, account: any, videoPath?: string): Promise<{ success: boolean; id?: string; url?: string; error?: string }> {
  if (!account || account.status !== 'active') return { success: false, error: 'Cuenta de Facebook no activa' };
  if (account.mock || process.env.MOCK_SOCIAL_PUBLISH === '1') {
    return { success: true, id: 'mock-facebook-' + account.id, url: 'https://www.facebook.com/mock-' + account.id };
  }
  const imagePath = !videoPath ? draftImagePath(draft) : undefined;
  const resolvedVideoPath = videoPath ? resolve(config.siteRoot, 'public', videoPath.replace(/^\//, '')) : undefined;
  const brand = getBrand();
  const link = draft.network === 'facebook_page' ? (brand.website_url || undefined) : undefined;
  return postToFacebookPage(account, draft.content, link, imagePath, resolvedVideoPath);
}

async function publishToInstagram(draft: any, account: any, videoPath?: string): Promise<{ success: boolean; id?: string; url?: string; error?: string }> {
  if (!account || account.status !== 'active') return { success: false, error: 'Cuenta de Instagram no activa' };
  if (account.mock || process.env.MOCK_SOCIAL_PUBLISH === '1') {
    return { success: true, id: 'mock-instagram-' + account.id, url: 'https://www.instagram.com/p/mock-' + account.id };
  }
  const videoUrl = videoPath ? `${config.panelUrl.replace(/\/$/, '')}${videoPath.startsWith('/') ? '' : '/'}${videoPath}` : undefined;
  // CW-113: alt_text de accesibilidad solo si el toggle está activo.
  const altText = isInstagramAltTextEnabled() ? (draft.alt_text || draft.image_alt || undefined) : undefined;
  // CW-113: con el toggle de video resumible, si el video existe como archivo
  // local se sube por Resumable Upload API (REELS); si no, cae al flujo por URL pública.
  const resolvedVideoPath = videoPath ? resolve(config.siteRoot, 'public', videoPath.replace(/^\//, '')) : undefined;
  if (videoPath && isInstagramResumableVideoEnabled()) {
    if (resolvedVideoPath && existsSync(resolvedVideoPath)) {
      return postInstagramVideoResumable(account, draft.content, resolvedVideoPath, altText);
    }
  }
  // T8: el 7º parámetro de postToInstagram dispara la subida resumible cuando el
  // toggle está activo; se pasa solo si el archivo existe (S1: un video nunca
  // se omite en silencio; sin toggle devuelve error explícito).
  return postToInstagram(account, draft.content, !videoUrl ? publicImageUrl(draft) : undefined, undefined, videoUrl, altText,
    resolvedVideoPath && existsSync(resolvedVideoPath) ? resolvedVideoPath : undefined);
}

async function publishToBluesky(draft: any, account: any, includeImage: boolean, videoPath?: string): Promise<{ success: boolean; id?: string; url?: string; error?: string }> {
  if (!account || account.status !== 'active') return { success: false, error: 'Cuenta de Bluesky no activa' };
  if (account.mock || process.env.MOCK_SOCIAL_PUBLISH === '1') {
    return { success: true, id: 'mock-bluesky-' + account.id, url: 'https://bsky.app/profile/' + (account.handle || 'mock') + '/post/mock-' + account.id };
  }
  const imagePath = includeImage && !videoPath ? draftImagePath(draft) : undefined;
  const resolvedVideoPath = videoPath ? resolve(config.siteRoot, 'public', videoPath.replace(/^\//, '')) : undefined;
  const result = await postToBluesky(account, draft.content, imagePath, resolvedVideoPath);
  if (!result.success) return result;
  return { success: true, id: result.id, url: result.url ? `https://bsky.app/profile/${account.handle}/post/${result.url.split('/').pop()}` : undefined };
}

async function publishToTiktok(draft: any, account: any, videoPath?: string): Promise<{ success: boolean; id?: string; url?: string; error?: string }> {
  if (!account || account.status !== 'active') return { success: false, error: 'Cuenta de TikTok no activa' };
  if (account.mock || process.env.MOCK_SOCIAL_PUBLISH === '1') {
    return { success: true, id: 'mock-tiktok-' + account.id, url: 'https://www.tiktok.com/@mock/video/mock-' + account.id };
  }
  const resolvedVideoPath = videoPath ? resolve(config.siteRoot, 'public', videoPath.replace(/^\//, '')) : undefined;
  // CW-111: carrusel de fotos (PHOTO_MODE) si el borrador trae URLs públicas;
  // tiktok_photos es un array de URLs públicas en el borrador.
  const photoUrls = Array.isArray(draft.tiktok_photos) && draft.tiktok_photos.length
    ? draft.tiktok_photos
    : publicImageUrl(draft) ? [publicImageUrl(draft)] : undefined;
  const result = await postToTiktok(account, draft.content, resolvedVideoPath, undefined, photoUrls);
  if (!result.success) {
    // CW-111: con el toggle tiktok_draft_inbox, el borrador cae en la bandeja
    // de revisión para publicarlo a mano.
    const inboxId = queueTiktokDraftToInbox(account, draft, result.error || 'Error desconocido');
    if (inboxId) {
      return { success: false, id: result.id, url: result.url, error: `${result.error} → El borrador quedó en la bandeja de revisión (item #${inboxId})` };
    }
  }
  return result;
}

async function publishToPinterest(draft: any, account: any, videoPath?: string): Promise<{ success: boolean; id?: string; url?: string; error?: string }> {
  if (!account || account.status !== 'active') return { success: false, error: 'Cuenta de Pinterest no activa' };
  if (account.mock || process.env.MOCK_SOCIAL_PUBLISH === '1') {
    return { success: true, id: 'mock-pinterest-' + account.id, url: 'https://www.pinterest.com/pin/mock-' + account.id };
  }
  const title = draft.title || draft.content.slice(0, 100);
  const description = draft.content.slice(0, 500);
  const brand = getBrand();
  const imagePath = !videoPath ? draftImagePath(draft) : undefined;
  const videoUrl = videoPath ? `${config.panelUrl.replace(/\/$/, '')}${videoPath.startsWith('/') ? '' : '/'}${videoPath}` : undefined;
  return postToPinterest(account, title, description, brand.website_url || '', !videoUrl ? publicImageUrl(draft) : undefined, imagePath, videoUrl);
}

async function publishToGoogleBusiness(draft: any, account: any, includeImage: boolean): Promise<{ success: boolean; id?: string; url?: string; error?: string }> {
  if (!account || account.status !== 'active') return { success: false, error: 'Cuenta de Google Business no activa' };
  if (!account.location_id) return { success: false, error: 'La cuenta no tiene una ubicación vinculada' };
  if (account.mock || process.env.MOCK_SOCIAL_PUBLISH === '1') {
    return { success: true, id: 'mock-google-business-' + account.id, url: `https://business.google.com/posts/l/${account.location_id}` };
  }

  let accessToken = account.access_token;
  const expiresAt = account.expires_at ? new Date(account.expires_at) : null;
  const needsRefresh = !expiresAt || (expiresAt.getTime() - Date.now()) < 5 * 60 * 1000;
  if (needsRefresh && account.refresh_token) {
    const refresh = await refreshGoogleBusinessToken(account.refresh_token);
    if (refresh.success && refresh.accessToken) {
      accessToken = refresh.accessToken;
      updateGoogleBusinessAccount(account.id, {
        access_token: refresh.accessToken,
        refresh_token: refresh.refreshToken || account.refresh_token,
        expires_at: refresh.expiresIn ? new Date(Date.now() + refresh.expiresIn * 1000).toISOString() : null,
      });
    }
  }

  const imagePath = includeImage ? draftImagePath(draft) : undefined;
  const result = await publishGoogleBusinessPost(accessToken, account.location_id, 'UPDATE', draft.content, { summary: draft.content, imagePath });
  if (!result.success) return { success: false, error: result.error };
  return { success: true, id: result.id, url: result.url };
}

async function publishToYouTube(draft: any, account: any, videoPath?: string): Promise<{ success: boolean; id?: string; url?: string; error?: string }> {
  if (!account || account.status !== 'active') return { success: false, error: 'Cuenta de YouTube no activa' };
  if (!videoPath) return { success: false, error: 'YouTube requiere un archivo de video' };
  if (account.mock || process.env.MOCK_SOCIAL_PUBLISH === '1') {
    return { success: true, id: 'mock-youtube-' + account.id, url: `https://www.youtube.com/watch?v=mock-${account.id}` };
  }

  let accessToken = account.access_token;
  const expiresAt = account.expires_at ? new Date(account.expires_at) : null;
  const needsRefresh = !expiresAt || (expiresAt.getTime() - Date.now()) < 5 * 60 * 1000;
  if (needsRefresh && account.refresh_token) {
    const refresh = await refreshYouTubeToken(account.refresh_token);
    if (refresh.success && refresh.accessToken) {
      accessToken = refresh.accessToken;
      updateYoutubeAccount(account.id, {
        access_token: refresh.accessToken,
        refresh_token: refresh.refreshToken || account.refresh_token,
        expires_at: refresh.expiresIn ? new Date(Date.now() + refresh.expiresIn * 1000).toISOString() : null,
      });
    }
  }

  const resolvedVideoPath = resolve(config.siteRoot, 'public', videoPath.replace(/^\//, ''));
  const result = await uploadYouTubeVideo(accessToken, resolvedVideoPath, {
    title: draft.title || draft.content.slice(0, 100),
    description: draft.content,
    tags: draft.tags,
    privacyStatus: 'public',
    // Los videos que se publican desde el panel salen del generador de videos
    // con IA; el flag containsSyntheticMedia lo envia el connector solo si el
    // modulo youtube_synthetic_media esta activo (Módulos, OFF por defecto).
    generatedByAi: true,
  });
  if (!result.success) return { success: false, error: result.error };
  return { success: true, id: result.videoId, url: result.url };
}

async function publishToThreads(draft: any, account: any): Promise<{ success: boolean; id?: string; url?: string; error?: string }> {
  if (!account || account.status !== 'active') return { success: false, error: 'Cuenta de Threads no activa' };
  if (account.mock || process.env.MOCK_SOCIAL_PUBLISH === '1') {
    return { success: true, id: 'mock-threads-' + account.id, url: `https://www.threads.net/@mock-${account.id}` };
  }

  const options: { imageUrl?: string; videoUrl?: string; crosspostToInstagram?: boolean; pollOptions?: string[] } = {};
  if (draft.hero_image) {
    const imagePath = draft.hero_image.startsWith('http')
      ? draft.hero_image
      : `${config.panelUrl}${draft.hero_image.startsWith('/') ? '' : '/'}${draft.hero_image}`;
    options.imageUrl = imagePath;
  }
  if (draft.hero_video) {
    const videoPath = draft.hero_video.startsWith('http')
      ? draft.hero_video
      : `${config.panelUrl}${draft.hero_video.startsWith('/') ? '' : '/'}${draft.hero_video}`;
    options.videoUrl = videoPath;
  }
  if (Array.isArray(draft.threads_poll_options) && draft.threads_poll_options.length > 0) {
    options.pollOptions = draft.threads_poll_options;
  }
  if (draft.crosspost_instagram) options.crosspostToInstagram = true;

  if (Array.isArray(draft.threads_carousel) && draft.threads_carousel.length >= 2) {
    const carouselResult = await publishThreadsCarousel(
      account.access_token,
      account.threads_id,
      draft.threads_carousel,
      draft.content,
      { crosspostToInstagram: !!draft.crosspost_instagram },
    );
    if (!carouselResult.success) return { success: false, error: carouselResult.error };
    return { success: true, id: carouselResult.id, url: carouselResult.url };
  }

  const result = await publishThreadsPost(account.access_token, account.threads_id, draft.content, options);
  if (!result.success) return { success: false, error: result.error };
  return { success: true, id: result.id, url: result.url };
}

async function publishToMastodon(draft: any, account: any, includeImage = false): Promise<{ success: boolean; id?: string; url?: string; error?: string }> {
  if (!account || account.status !== 'active') return { success: false, error: 'Cuenta de Mastodon no activa' };
  if (account.mock || process.env.MOCK_SOCIAL_PUBLISH === '1') {
    return { success: true, id: 'mock-mastodon-' + account.id, url: `${account.instance_url}/@mock-${account.id}/mock` };
  }

  let filePath: string | undefined;
  if (includeImage && draft.hero_image) {
    const imagePath = draft.hero_image.startsWith('http')
      ? draft.hero_image
      : `${config.siteRoot}${draft.hero_image.startsWith('/') ? '' : '/'}${draft.hero_image}`;
    filePath = imagePath;
  }

  const result = await publishMastodonStatus(account.access_token, account.instance_url, draft.content, {
    visibility: 'public',
    filePath,
  });
  if (!result.success) return { success: false, error: result.error };
  return { success: true, id: result.id, url: result.url };
}

function parseAccountMetadata(metadata: string | Record<string, any>): Record<string, any> {
  if (!metadata) return {};
  if (typeof metadata === 'string') {
    try {
      return JSON.parse(metadata);
    } catch {
      return {};
    }
  }
  return metadata;
}

function getActiveAccountForCrosspost(channel: CrosspostNetwork, accountId?: number): { account?: any; error?: string } {
  if (channel === 'blog') return {};

  if (channel === 'linkedin_personal' || channel === 'linkedin_page' || channel === 'linkedin_community') {
    const account = accountId ? db.prepare('SELECT * FROM linkedin_accounts WHERE id = ?').get(accountId) as any : undefined;
    if (!account || account.status !== 'active') return { error: 'Cuenta de LinkedIn no encontrada o inactiva' };
    return { account };
  }

  if (channel === 'twitter') {
    const account = accountId ? getTwitterAccountById(accountId) : undefined;
    if (!account || account.status !== 'active') return { error: 'Cuenta de X no encontrada o inactiva' };
    return { account };
  }

  if (channel === 'facebook_page') {
    const account = accountId ? getFacebookAccountById(accountId) : undefined;
    if (!account || account.status !== 'active') return { error: 'Cuenta de Facebook no encontrada o inactiva' };
    return { account };
  }

  if (channel === 'instagram') {
    const account = accountId ? getInstagramAccountById(accountId) : undefined;
    if (!account || account.status !== 'active') return { error: 'Cuenta de Instagram no encontrada o inactiva' };
    return { account };
  }

  if (channel === 'bluesky') {
    const account = accountId ? getBlueskyAccountById(accountId) : undefined;
    if (!account || account.status !== 'active') return { error: 'Cuenta de Bluesky no encontrada o inactiva' };
    return { account };
  }

  if (channel === 'tiktok') {
    const account = accountId ? getTiktokAccountById(accountId) : undefined;
    if (!account || account.status !== 'active') return { error: 'Cuenta de TikTok no encontrada o inactiva' };
    return { account };
  }

  if (channel === 'pinterest') {
    const account = accountId ? getPinterestAccountById(accountId) : undefined;
    if (!account || account.status !== 'active') return { error: 'Cuenta de Pinterest no encontrada o inactiva' };
    return { account };
  }

  if (channel === 'google_business') {
    const account = accountId ? getGoogleBusinessAccountById(accountId) : undefined;
    if (!account || account.status !== 'active') return { error: 'Cuenta de Google Business no encontrada o inactiva' };
    return { account };
  }

  if (channel === 'youtube') {
    const account = accountId ? getYoutubeAccountById(accountId) : undefined;
    if (!account || account.status !== 'active') return { error: 'Cuenta de YouTube no encontrada o inactiva' };
    return { account };
  }

  if (channel === 'threads') {
    const account = accountId ? getThreadsAccountById(accountId) : undefined;
    if (!account || account.status !== 'active') return { error: 'Cuenta de Threads no encontrada o inactiva' };
    return { account };
  }

  if (channel === 'mastodon') {
    const account = accountId ? getMastodonAccountById(accountId) : undefined;
    if (!account || account.status !== 'active') return { error: 'Cuenta de Mastodon no encontrada o inactiva' };
    return { account };
  }

  return { error: 'Canal desconocido' };
}

async function publishCrosspostVariant(
  draft: any,
  variant: { network: CrosspostNetwork; content: string; title?: string; tags?: string[]; account_id?: number; website_id?: number; image_path?: string | null }
): Promise<{ success: boolean; destination: string; id?: string; url?: string; error?: string }> {
  const channel = variant.network;
  const accountLookup = getActiveAccountForCrosspost(channel, variant.account_id);
  if (accountLookup.error) {
    return { success: false, destination: channel, error: accountLookup.error };
  }
  const account = accountLookup.account;

  const variantDraft = { ...draft, content: variant.content };
  if (variant.title) {
    variantDraft.title = variant.title;
  }
  if (variant.tags && variant.tags.length) {
    variantDraft.tags = variant.tags;
  }
  // CW-172: la imagen elegida por variante (wizard de lanzamiento) pisa la
  // heredada del borrador padre en la publicación inmediata.
  if (variant.image_path) {
    variantDraft.hero_image = variant.image_path;
  }

  let result: { success: boolean; id?: string; url?: string; error?: string } = { success: false, error: 'Canal no soportado' };
  let destinationLabel: string = channel;

  if (channel === 'blog') {
    const website = variant.website_id ? getWebsite(variant.website_id) : undefined;
    if (!website) return { success: false, destination: channel, error: 'Sitio web no encontrado o inactivo' };
    destinationLabel = `Blog: ${website.name}`;
    const blogResult = await publishBlogToWebsite(website.id, draftWithChannelImage(variantDraft, 'blog'));
    result = blogResult.success ? { success: true, url: blogResult.path } : { success: false, error: blogResult.error };
  } else if (channel === 'linkedin_personal' || channel === 'linkedin_page' || channel === 'linkedin_community') {
    destinationLabel = `LinkedIn ${account.account_type === 'page' ? 'página' : account.account_type === 'community' ? 'Community' : 'personal'}: ${account.name}`;
    const liResult = await publishToLinkedIn(draftWithChannelImage(variantDraft, channel), account, true);
    result = liResult.success ? { success: true, id: liResult.postId, url: liResult.url } : { success: false, error: liResult.error };
  } else if (channel === 'twitter') {
    destinationLabel = `X / Twitter: @${account.username || account.name}`;
    result = await publishToTwitter(draftWithChannelImage(variantDraft, 'twitter'), account, true);
  } else if (channel === 'facebook_page') {
    destinationLabel = `Facebook: ${account.name}`;
    result = await publishToFacebook(draftWithChannelImage(variantDraft, 'facebook_page'), account);
  } else if (channel === 'instagram') {
    destinationLabel = `Instagram: ${account.name}`;
    result = await publishToInstagram(draftWithChannelImage(variantDraft, 'instagram'), account);
  } else if (channel === 'bluesky') {
    destinationLabel = `Bluesky: ${account.handle}`;
    result = await publishToBluesky(draftWithChannelImage(variantDraft, 'bluesky'), account, true);
  } else if (channel === 'tiktok') {
    destinationLabel = `TikTok: ${account.name}`;
    result = await publishToTiktok(draftWithChannelImage(variantDraft, 'tiktok'), account);
  } else if (channel === 'pinterest') {
    destinationLabel = `Pinterest: ${account.name}`;
    result = await publishToPinterest(draftWithChannelImage(variantDraft, 'pinterest'), account);
  } else if (channel === 'google_business') {
    destinationLabel = `Google Business: ${account.name}`;
    result = await publishToGoogleBusiness(draftWithChannelImage(variantDraft, 'google_business'), account, true);
  } else if (channel === 'youtube') {
    destinationLabel = `YouTube: ${account.name}`;
    const videoPath = variantDraft.video_path || variantDraft.hero_video;
    if (!videoPath) {
      return { success: false, destination: destinationLabel, error: 'YouTube requiere un archivo de video' };
    }
    result = await publishToYouTube(variantDraft, account, videoPath);
  } else if (channel === 'threads') {
    destinationLabel = `Threads: ${account.name}`;
    result = await publishToThreads(variantDraft, account);
  } else if (channel === 'mastodon') {
    destinationLabel = `Mastodon: ${account.name}`;
    result = await publishToMastodon(variantDraft, account, true);
  }

  return { ...result, destination: destinationLabel };
}

async function collectAndSaveMetrics(publicationId: number, channel: string, externalId: string | null, account: any) {
  if (!externalId) return;
  try {
    let metric: { impressions?: number | null; reach?: number | null; reactions?: number | null; comments?: number | null; shares?: number | null; clicks?: number | null; saves?: number | null; raw?: any } | null = null;

    if (channel === 'twitter') {
      const r = await getTwitterMetrics(externalId, account.access_token);
      if (!r.success) return;
      metric = { impressions: r.impressions ?? null, reactions: r.likes ?? null, comments: r.replies ?? null, shares: r.retweets ?? null, raw: r };
    } else if (channel === 'facebook_page') {
      const token = account.page_access_token || account.user_access_token;
      if (!token) return;
      const r = await getFacebookPostMetrics(externalId, token);
      if (!r.success) return;
      metric = { impressions: r.impressions ?? null, reactions: r.reactions ?? null, comments: r.comments ?? null, shares: r.shares ?? null, raw: r };
    } else if (channel === 'instagram') {
      if (!account.access_token) return;
      const r = await getInstagramMediaMetrics(externalId, account.access_token);
      if (!r.success) return;
      metric = { impressions: r.impressions ?? null, reach: r.reach ?? null, reactions: r.likes ?? null, comments: r.comments ?? null, raw: r };
    } else if (channel === 'bluesky') {
      if (!account.access_token) return;
      const r = await getBlueskyPostMetrics(externalId, account.access_token, account.service);
      if (!r.success) return;
      metric = { reactions: r.likes ?? null, comments: r.replies ?? null, shares: r.reposts ?? null, raw: r };
    } else if (channel === 'tiktok') {
      if (!account.access_token) return;
      const r = await getTiktokVideoMetrics(externalId, account.access_token);
      if (!r.success) return;
      metric = { impressions: r.views ?? null, reactions: r.likes ?? null, comments: r.comments ?? null, shares: r.shares ?? null, raw: r };
    } else if (channel === 'pinterest') {
      if (!account.access_token) return;
      const r = await getPinterestPinMetrics(externalId, account.access_token);
      if (!r.success) return;
      metric = { impressions: r.impressions ?? null, saves: r.saves ?? null, clicks: r.clicks ?? null, raw: r };
    } else if (channel === 'linkedin_personal' || channel === 'linkedin_page' || channel === 'linkedin_community') {
      const r = await fetchLinkedInPostAnalytics(account.access_token, externalId);
      if (r.error) return;
      metric = { impressions: r.impressions ?? null, reactions: r.likes ?? null, comments: r.comments ?? null, shares: r.shares ?? null, clicks: r.clicks ?? null, raw: r.raw };
    } else if (channel === 'youtube') {
      if (!account.access_token) return;
      const startDate = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
      const endDate = new Date().toISOString().slice(0, 10);
      const r = await fetchYouTubeAnalytics(account.access_token, externalId, startDate, endDate);
      if (!r.success) return;
      metric = { impressions: r.views ?? null, reactions: r.likes ?? null, comments: r.comments ?? null, shares: r.shares ?? null, raw: r.raw };
    } else if (channel === 'threads') {
      if (!account.access_token) return;
      const r = await fetchThreadsInsights(account.access_token, externalId);
      if (!r.success) return;
      metric = { reactions: r.likes ?? null, comments: r.replies ?? null, shares: (r.quotes ?? 0) + (r.reposts ?? 0), impressions: r.views ?? null, raw: r.raw };
    } else if (channel === 'mastodon') {
      if (!account.access_token) return;
      const r = await fetchMastodonStatusMetrics(account.access_token, account.instance_url, externalId);
      if (!r.success) return;
      metric = { reactions: r.favourites ?? null, comments: r.replies ?? null, shares: r.reblogs ?? null, raw: r.raw };
    }

    if (metric) {
      createSocialMetric({
        publication_id: publicationId,
        channel,
        metric_date: new Date().toISOString(),
        impressions: metric.impressions ?? null,
        reach: metric.reach ?? null,
        reactions: metric.reactions ?? null,
        comments: metric.comments ?? null,
        shares: metric.shares ?? null,
        clicks: metric.clicks ?? null,
        saves: metric.saves ?? null,
        followers: null,
        raw_json: metric.raw ? JSON.stringify(metric.raw) : null,
      });
    }
  } catch (err: any) {
    logger.warn(`[Metrics] Error recolectando métricas para ${channel}/${publicationId}:`, err.message);
  }
}

interface DeployPublishPayloadItem {
  type: 'draft' | 'publication';
  id: number;
}

interface DeployPublishPayloadDestinations {
  linkedin?: number[];
  twitter?: number[];
  facebook?: number[];
  instagram?: number[];
  bluesky?: number[];
  tiktok?: number[];
  pinterest?: number[];
  google_business?: number[];
  youtube?: number[];
  threads?: number[];
  mastodon?: number[];
  blog_websites?: number[];
}

interface DeployPublishPayload {
  item_ids: DeployPublishPayloadItem[];
  destinations: DeployPublishPayloadDestinations;
  include_image?: boolean;
  composition_id?: number;
  video_project_id?: number;
  deploy_website_ids?: number[];
}

async function runDeployPublishFromPayload(
  _user: any,
  payload: DeployPublishPayload,
  doBuildDeploy: boolean
): Promise<{ results: any[]; output: string; message: string; isError: boolean }> {
  const includeImage = !!payload.include_image;
  const deployWebsiteIds = (payload.deploy_website_ids || [])
    .map((id: any) => Number(id))
    .filter((id: number) => !isNaN(id) && id > 0);
  const destinations = payload.destinations || {};

  const draftIds: number[] = [];
  for (const item of payload.item_ids || []) {
    if (!item || !item.id) continue;
    if (item.type === 'draft') {
      draftIds.push(item.id);
    } else if (item.type === 'publication') {
      const publication = db.prepare('SELECT * FROM publications WHERE id = ?').get(item.id) as any;
      if (publication?.draft_id) {
        draftIds.push(publication.draft_id);
      }
    }
  }

  const compositionId = payload.composition_id ? Number(payload.composition_id) : NaN;
  const composition = !isNaN(compositionId) && compositionId > 0 ? getImageComposition(compositionId) : undefined;
  const compositionPath = composition?.output_path || undefined;

  const videoProjectId = payload.video_project_id ? Number(payload.video_project_id) : NaN;
  const videoProject = !isNaN(videoProjectId) && videoProjectId > 0 ? getVideoProject(videoProjectId) : undefined;
  const videoPath = videoProject?.status === 'completed' && videoProject?.output_path ? videoProject.output_path : undefined;

  if (!draftIds.length) {
    return { results: [], output: '', message: 'No seleccionaste ningún borrador.', isError: true };
  }

  const accounts = db.prepare("SELECT * FROM linkedin_accounts WHERE status = 'active' AND (account_type != 'community' OR (organization_urn IS NOT NULL AND organization_urn != ''))").all() as any[];
  const twitterAccounts = getAllTwitterAccounts().filter(a => a.status === 'active');
  const facebookAccounts = getAllFacebookAccounts().filter(a => a.status === 'active');
  const instagramAccounts = getAllInstagramAccounts().filter(a => a.status === 'active');
  const blueskyAccounts = getAllBlueskyAccounts().filter(a => a.status === 'active');
  const tiktokAccounts = getAllTiktokAccounts().filter(a => a.status === 'active');
  const pinterestAccounts = getAllPinterestAccounts().filter(a => a.status === 'active');
  const googleBusinessAccounts = getAllGoogleBusinessAccounts().filter(a => a.status === 'active');
  const youtubeAccounts = getAllYoutubeAccounts().filter(a => a.status === 'active');
  const threadsAccounts = getAllThreadsAccounts().filter(a => a.status === 'active');
  const mastodonAccounts = getAllMastodonAccounts().filter(a => a.status === 'active');
  const results: any[] = [];

  const publish = async (
    draftId: number,
    draft: any,
    channel: string,
    accountId: number | null,
    destinationLabel: string,
    fn: () => Promise<{ success: boolean; id?: string; url?: string; error?: string }>,
    account?: any
  ) => {
    try {
      const result = await fn();
      if (result.success) {
        const insert = db.prepare(`
          INSERT INTO publications (draft_id, channel, account_id, video_project_id, external_id, published_at, status, url, error_message)
          VALUES (?, ?, ?, ?, ?, CURRENT_TIMESTAMP, 'success', ?, NULL)
        `).run(draftId, channel, accountId || null, videoProjectId || null, result.id || null, result.url || null);
        const publicationId = Number(insert.lastInsertRowid);
        results.push({ draftId, draftTitle: draft.title, destination: destinationLabel, success: true, detail: result.id || result.url || 'Publicado' });
        if (account && result.id) {
          await collectAndSaveMetrics(publicationId, channel, result.id, account);
        }
      } else {
        const errorMessage = result.error || 'Error desconocido al publicar';
        db.prepare(`
          INSERT INTO publications (draft_id, channel, account_id, video_project_id, external_id, published_at, status, url, error_message)
          VALUES (?, ?, ?, ?, NULL, NULL, 'error', NULL, ?)
        `).run(draftId, channel, accountId || null, videoProjectId || null, errorMessage);
        results.push({ draftId, draftTitle: draft.title, destination: destinationLabel, success: false, detail: result.error });
      }
    } catch (err: any) {
      const errorMessage = err.message || 'Error desconocido al publicar';
      db.prepare(`
        INSERT INTO publications (draft_id, channel, account_id, video_project_id, external_id, published_at, status, url, error_message)
        VALUES (?, ?, ?, ?, NULL, NULL, 'error', NULL, ?)
      `).run(draftId, channel, accountId || null, videoProjectId || null, errorMessage);
      results.push({ draftId, draftTitle: draft.title, destination: destinationLabel, success: false, detail: err.message });
    }
  };

  // Detect threads in the batch so we can add delays between sequential posts.
  const threadParentsInBatch = new Set<number>();
  for (const draftId of draftIds) {
    const d = db.prepare('SELECT thread_parent_id, is_thread_post FROM drafts WHERE id = ?').get(draftId) as any;
    if (d?.is_thread_post && d?.thread_parent_id) threadParentsInBatch.add(Number(d.thread_parent_id));
  }

  for (const draftId of draftIds) {
    const draft = db.prepare('SELECT * FROM drafts WHERE id = ?').get(draftId) as any;
    if (!draft) {
      results.push({ draftId, draftTitle: `#${draftId}`, destination: '-', success: false, detail: 'Borrador no encontrado' });
      continue;
    }
    if (compositionPath) {
      draft.hero_image = compositionPath;
    }

    for (const websiteId of destinations.blog_websites || []) {
      const website = getWebsite(websiteId);
      if (!website) continue;
      await publish(draftId, draft, 'blog', null, `Blog: ${website.name}`, async () => {
        const r = await publishBlogToWebsite(websiteId, draftWithChannelImage(draft, 'blog'));
        return r.success ? { success: true, url: r.path } : { success: false, error: r.error };
      });
    }

    for (const accountId of destinations.linkedin || []) {
      const account = accounts.find(a => a.id === accountId);
      if (!account) continue;
      const channel = account.account_type === 'page'
        ? 'linkedin_page'
        : account.account_type === 'community'
        ? 'linkedin_community'
        : 'linkedin_personal';
      await publish(draftId, draft, channel, account.id, `LinkedIn ${account.account_type === 'page' ? 'página' : account.account_type === 'community' ? 'Community' : 'personal'}: ${account.name}`, async () => {
        const r = await publishToLinkedIn(draftWithChannelImage(draft, channel), account, includeImage, videoPath);
        return r.success ? { success: true, id: r.postId, url: r.url } : { success: false, error: r.error };
      }, account);
    }

    for (const accountId of destinations.twitter || []) {
      const account = twitterAccounts.find(a => a.id === accountId);
      if (!account) continue;
      await publish(draftId, draft, 'twitter', account.id, `X / Twitter: @${account.username || account.name}`, async () => publishToTwitter(draftWithChannelImage(draft, 'twitter'), account, includeImage, videoPath), account);
    }

    for (const accountId of destinations.facebook || []) {
      const account = facebookAccounts.find(a => a.id === accountId);
      if (!account) continue;
      await publish(draftId, draft, 'facebook_page', account.id, `Facebook: ${account.name}`, async () => publishToFacebook(draftWithChannelImage(draft, 'facebook_page'), account, videoPath), account);
    }

    for (const accountId of destinations.instagram || []) {
      const account = instagramAccounts.find(a => a.id === accountId);
      if (!account) continue;
      await publish(draftId, draft, 'instagram', account.id, `Instagram: ${account.name}`, async () => publishToInstagram(draftWithChannelImage(draft, 'instagram'), account, videoPath), account);
    }

    for (const accountId of destinations.bluesky || []) {
      const account = blueskyAccounts.find(a => a.id === accountId);
      if (!account) continue;
      await publish(draftId, draft, 'bluesky', account.id, `Bluesky: ${account.handle}`, async () => publishToBluesky(draftWithChannelImage(draft, 'bluesky'), account, includeImage, videoPath), account);
    }

    for (const accountId of destinations.tiktok || []) {
      const account = tiktokAccounts.find(a => a.id === accountId);
      if (!account) continue;
      await publish(draftId, draft, 'tiktok', account.id, `TikTok: ${account.name}`, async () => publishToTiktok(draftWithChannelImage(draft, 'tiktok'), account, videoPath), account);
    }

    for (const accountId of destinations.pinterest || []) {
      const account = pinterestAccounts.find(a => a.id === accountId);
      if (!account) continue;
      await publish(draftId, draft, 'pinterest', account.id, `Pinterest: ${account.name}`, async () => publishToPinterest(draftWithChannelImage(draft, 'pinterest'), account, videoPath), account);
    }

    for (const accountId of destinations.google_business || []) {
      const account = googleBusinessAccounts.find(a => a.id === accountId);
      if (!account) continue;
      await publish(draftId, draft, 'google_business', account.id, `Google Business: ${account.name}`, async () => publishToGoogleBusiness(draftWithChannelImage(draft, 'google_business'), account, includeImage), account);
    }

    for (const accountId of destinations.youtube || []) {
      const account = youtubeAccounts.find(a => a.id === accountId);
      if (!account) continue;
      await publish(draftId, draft, 'youtube', account.id, `YouTube: ${account.name}`, async () => publishToYouTube(draftWithChannelImage(draft, 'youtube'), account, videoPath), account);
    }

    for (const accountId of destinations.threads || []) {
      const account = threadsAccounts.find(a => a.id === accountId);
      if (!account) continue;
      await publish(draftId, draft, 'threads', account.id, `Threads: ${account.name}`, async () => publishToThreads(draftWithChannelImage(draft, 'threads'), account), account);
    }

    for (const accountId of destinations.mastodon || []) {
      const account = mastodonAccounts.find(a => a.id === accountId);
      if (!account) continue;
      await publish(draftId, draft, 'mastodon', account.id, `Mastodon: ${account.name}`, async () => publishToMastodon(draftWithChannelImage(draft, 'mastodon'), account, includeImage), account);
    }

    // Add a small delay between posts of the same thread to respect API rate limits.
    if (draft.is_thread_post && draft.thread_parent_id && threadParentsInBatch.has(Number(draft.thread_parent_id))) {
      await new Promise(r => setTimeout(r, 2000));
    }
  }

  let output = '';
  let buildDeployMessage = '';
  let buildDeployError = false;

  if (doBuildDeploy) {
    const buildResult = runBuild();
    if (!buildResult.success) {
      buildDeployError = true;
      buildDeployMessage = `Build falló: ${buildResult.error}`;
      output = buildResult.output || '';
    } else {
      output = buildResult.output || '';
      const deployResult = await runDeploy(deployWebsiteIds.map(id => String(id)));
      output += '\n\n' + (deployResult.output || '');
      if (!deployResult.success) {
        buildDeployError = true;
        buildDeployMessage = `Deploy falló: ${deployResult.error}`;
      } else {
        buildDeployMessage = 'Build y deploy completados.';
      }
    }
  }

  const anyError = results.some(r => !r.success) || buildDeployError;
  const publishSummary = `Publicaciones: ${results.filter(r => r.success).length} OK, ${results.filter(r => !r.success).length} error.`;
  const message = doBuildDeploy ? `${publishSummary} ${buildDeployMessage}` : publishSummary;

  return { results, output, message, isError: anyError };
}

async function runDeployPublish(c: any, user: any, doBuildDeploy: boolean): Promise<{ results: any[]; output: string; message: string; isError: boolean }> {
  const body = await c.req.parseBody();
  const includeImage = String(body.include_image || '') === 'on' || String(body.include_image || '') === 'true';
  const rawDeployWebsiteIds = Array.isArray(body.deploy_website_ids) ? body.deploy_website_ids : [body.deploy_website_ids];
  const deployWebsiteIds = rawDeployWebsiteIds
    .filter(Boolean)
    .map((id: any) => parseInt(String(id), 10))
    .filter((id: number) => !isNaN(id) && id > 0);

  const rawDraftIds = Array.isArray(body.draft_ids) ? body.draft_ids : [body.draft_ids];
  const itemIds: DeployPublishPayloadItem[] = rawDraftIds
    .filter(Boolean)
    .map((id: any) => parseInt(String(id), 10))
    .filter((id: number) => !isNaN(id))
    .map((id: number) => ({ type: 'draft' as const, id }));

  const compositionId = parseInt(String(body.composition_id || ''), 10);
  const videoProjectId = parseInt(String(body.video_project_id || ''), 10);

  const destinations: DeployPublishPayloadDestinations = {
    blog_websites: [],
  };

  const accounts = db.prepare("SELECT * FROM linkedin_accounts WHERE status = 'active' AND (account_type != 'community' OR (organization_urn IS NOT NULL AND organization_urn != ''))").all() as any[];
  const twitterAccounts = getAllTwitterAccounts().filter(a => a.status === 'active');
  const facebookAccounts = getAllFacebookAccounts().filter(a => a.status === 'active');
  const instagramAccounts = getAllInstagramAccounts().filter(a => a.status === 'active');
  const blueskyAccounts = getAllBlueskyAccounts().filter(a => a.status === 'active');
  const tiktokAccounts = getAllTiktokAccounts().filter(a => a.status === 'active');
  const pinterestAccounts = getAllPinterestAccounts().filter(a => a.status === 'active');
  const googleBusinessAccounts = getAllGoogleBusinessAccounts().filter(a => a.status === 'active');
  const threadsAccounts = getAllThreadsAccounts().filter(a => a.status === 'active');
  const mastodonAccounts = getAllMastodonAccounts().filter(a => a.status === 'active');

  const addAccountId = (key: keyof DeployPublishPayloadDestinations, id: number) => {
    const arr = (destinations[key] as number[] | undefined) || [];
    if (!arr.includes(id)) arr.push(id);
    (destinations as any)[key] = arr;
  };

  const rawBlogWebsiteIds = Array.isArray(body.website_ids) ? body.website_ids : [body.website_ids];
  destinations.blog_websites = rawBlogWebsiteIds
    .filter(Boolean)
    .map((id: any) => parseInt(String(id), 10))
    .filter((id: number) => !isNaN(id) && id > 0);

  for (const item of itemIds) {
    const draftId = item.id;
    for (const account of accounts) {
      if (String(body[`linkedin_${draftId}_${account.id}`] || '') === 'on') addAccountId('linkedin', account.id);
    }
    for (const account of twitterAccounts) {
      if (String(body[`twitter_${draftId}_${account.id}`] || '') === 'on') addAccountId('twitter', account.id);
    }
    for (const account of facebookAccounts) {
      if (String(body[`facebook_${draftId}_${account.id}`] || '') === 'on') addAccountId('facebook', account.id);
    }
    for (const account of instagramAccounts) {
      if (String(body[`instagram_${draftId}_${account.id}`] || '') === 'on') addAccountId('instagram', account.id);
    }
    for (const account of blueskyAccounts) {
      if (String(body[`bluesky_${draftId}_${account.id}`] || '') === 'on') addAccountId('bluesky', account.id);
    }
    for (const account of tiktokAccounts) {
      if (String(body[`tiktok_${draftId}_${account.id}`] || '') === 'on') addAccountId('tiktok', account.id);
    }
    for (const account of pinterestAccounts) {
      if (String(body[`pinterest_${draftId}_${account.id}`] || '') === 'on') addAccountId('pinterest', account.id);
    }
    for (const account of googleBusinessAccounts) {
      if (String(body[`google_business_${draftId}_${account.id}`] || '') === 'on') addAccountId('google_business', account.id);
    }
    for (const account of threadsAccounts) {
      if (String(body[`threads_${draftId}_${account.id}`] || '') === 'on') addAccountId('threads', account.id);
    }
    for (const account of mastodonAccounts) {
      if (String(body[`mastodon_${draftId}_${account.id}`] || '') === 'on') addAccountId('mastodon', account.id);
    }
  }

  const payload: DeployPublishPayload = {
    item_ids: itemIds,
    destinations,
    include_image: includeImage,
    composition_id: !isNaN(compositionId) && compositionId > 0 ? compositionId : undefined,
    video_project_id: !isNaN(videoProjectId) && videoProjectId > 0 ? videoProjectId : undefined,
    deploy_website_ids: deployWebsiteIds,
  };

  return runDeployPublishFromPayload(user, payload, doBuildDeploy);
}

let isPublishingScheduled = false;

/**
 * publishScheduledPosts - Publish drafts scheduled for the current time or earlier.
 *
 * Iterates over pending publications whose scheduled_at timestamp has passed,
 * dispatches each one to the correct social network publisher, updates the
 * publication status, and marks drafts as published when all their destinations
 * are successful. Execution is guarded by a local lock to prevent overlapping runs.
 *
 * @returns Resolves when the batch is processed.
 */
export async function publishScheduledPosts() {
  if (isPublishingScheduled) return;
  isPublishingScheduled = true;
  try {
  const pending = db.prepare(`
    SELECT * FROM publications
    WHERE status = 'pending' AND scheduled_at IS NOT NULL AND scheduled_at <= datetime('now')
  `).all() as any[];

  for (const pub of pending) {
    const draft = db.prepare('SELECT * FROM drafts WHERE id = ?').get(pub.draft_id) as any;
    if (!draft) continue;
    // CW-172: si la publicación trae image_path (imagen elegida por variante en
    // el wizard de lanzamiento), esa imagen pisa la hero_image del borrador.
    const draftForChannel = pub.image_path
      ? { ...draftWithChannelImage(draft, pub.channel), hero_image: pub.image_path }
      : draftWithChannelImage(draft, pub.channel);

    try {
      let result: { success: boolean; id?: string; url?: string; error?: string } = { success: false, error: 'Canal desconocido' };

      if (pub.channel === 'blog') {
        // CW-172: cuando la publicación blog lleva account_id, ese campo
        // guarda el id del website destino (la tabla publications no tiene
        // website_id); sin account_id se mantiene el blog local histórico.
        const website = pub.account_id ? getWebsite(pub.account_id) : undefined;
        const blogResult = website
          ? await publishBlogToWebsite(website.id, draftForChannel)
          : await publishToBlog(draftForChannel);
        if (!blogResult.success) throw new Error(blogResult.error);
        db.prepare(`
          UPDATE publications SET status = 'success', published_at = CURRENT_TIMESTAMP, url = ?
          WHERE id = ?
        `).run(blogResult.path, pub.id);
        notifyScheduledPublishSuccess(pub.draft_id, pub.channel, blogResult.path);
        void triggerWebhook('post.published', { draft_id: pub.draft_id, channel: pub.channel, publication_id: pub.id, url: blogResult.path });
        void triggerAutomationOutbound('post.published', { draft_id: pub.draft_id, channel: pub.channel, publication_id: pub.id, url: blogResult.path });
        continue;
      } else if (pub.channel === 'twitter') {
        const account = getTwitterAccountById(pub.account_id);
        if (!account) throw new Error('Cuenta de X no encontrada');
        result = await publishToTwitter(draftForChannel, account, true);
      } else if (pub.channel === 'facebook_page') {
        const account = getFacebookAccountById(pub.account_id);
        if (!account) throw new Error('Cuenta de Facebook no encontrada');
        result = await publishToFacebook(draftForChannel, account);
      } else if (pub.channel === 'instagram') {
        const account = getInstagramAccountById(pub.account_id);
        if (!account) throw new Error('Cuenta de Instagram no encontrada');
        result = await publishToInstagram(draftForChannel, account);
      } else if (pub.channel === 'bluesky') {
        const account = getBlueskyAccountById(pub.account_id);
        if (!account) throw new Error('Cuenta de Bluesky no encontrada');
        result = await publishToBluesky(draftForChannel, account, true);
      } else if (pub.channel === 'tiktok') {
        const account = getTiktokAccountById(pub.account_id);
        if (!account) throw new Error('Cuenta de TikTok no encontrada');
        result = await publishToTiktok(draftForChannel, account);
      } else if (pub.channel === 'pinterest') {
        const account = getPinterestAccountById(pub.account_id);
        if (!account) throw new Error('Cuenta de Pinterest no encontrada');
        result = await publishToPinterest(draftForChannel, account);
      } else if (pub.channel === 'google_business') {
        const account = getGoogleBusinessAccountById(pub.account_id);
        if (!account) throw new Error('Cuenta de Google Business no encontrada');
        result = await publishToGoogleBusiness(draftForChannel, account, true);
      } else if (pub.channel === 'youtube') {
        const account = getYoutubeAccountById(pub.account_id);
        if (!account) throw new Error('Cuenta de YouTube no encontrada');
        const videoProject = pub.video_project_id ? getVideoProject(pub.video_project_id) : undefined;
        const videoPath = videoProject?.status === 'completed' && videoProject?.output_path ? videoProject.output_path : undefined;
        result = await publishToYouTube(draftForChannel, account, videoPath);
      } else if (pub.channel === 'threads') {
        const account = getThreadsAccountById(pub.account_id);
        if (!account) throw new Error('Cuenta de Threads no encontrada');
        result = await publishToThreads(draftForChannel, account);
      } else if (pub.channel === 'mastodon') {
        const account = getMastodonAccountById(pub.account_id);
        if (!account) throw new Error('Cuenta de Mastodon no encontrada');
        result = await publishToMastodon(draftForChannel, account, true);
      } else if (pub.channel === 'reddit') {
        // CW-202: la agenda no conserva el subreddit; se publica en el perfil propio.
        const account = getRedditAccountById(pub.account_id);
        if (!account) throw new Error('Cuenta de Reddit no encontrada');
        result = await publishToReddit(draftForChannel, account, '');
      } else {
        const account = db.prepare('SELECT * FROM linkedin_accounts WHERE id = ?').get(pub.account_id) as any;
        const liResult = await publishToLinkedIn(draftForChannel, account, true);
        if (!liResult.success) throw new Error(liResult.error);
        result = { success: true, id: liResult.postId };
      }

      if (!result.success) throw new Error(result.error);
      db.prepare(`
        UPDATE publications SET status = 'success', published_at = CURRENT_TIMESTAMP, external_id = ?, url = COALESCE(?, url)
        WHERE id = ?
      `).run(result.id || null, result.url || null, pub.id);
      if (result.id) {
        let account: any;
        if (pub.channel === 'twitter') account = getTwitterAccountById(pub.account_id);
        else if (pub.channel === 'facebook_page') account = getFacebookAccountById(pub.account_id);
        else if (pub.channel === 'instagram') account = getInstagramAccountById(pub.account_id);
        else if (pub.channel === 'bluesky') account = getBlueskyAccountById(pub.account_id);
        else if (pub.channel === 'tiktok') account = getTiktokAccountById(pub.account_id);
        else if (pub.channel === 'pinterest') account = getPinterestAccountById(pub.account_id);
        else if (pub.channel === 'google_business') account = getGoogleBusinessAccountById(pub.account_id);
        else if (pub.channel === 'youtube') account = getYoutubeAccountById(pub.account_id);
        else if (pub.channel === 'threads') account = getThreadsAccountById(pub.account_id);
        else if (pub.channel === 'mastodon') account = getMastodonAccountById(pub.account_id);
        else if (pub.channel === 'reddit') account = getRedditAccountById(pub.account_id);
        else account = db.prepare('SELECT * FROM linkedin_accounts WHERE id = ?').get(pub.account_id) as any;
        await collectAndSaveMetrics(pub.id, pub.channel, result.id, account);
      }
      notifyScheduledPublishSuccess(pub.draft_id, pub.channel);
      void triggerWebhook('post.published', { draft_id: pub.draft_id, channel: pub.channel, publication_id: pub.id, url: result.url });
      void triggerAutomationOutbound('post.published', { draft_id: pub.draft_id, channel: pub.channel, publication_id: pub.id, url: result.url });
    } catch (err: any) {
      db.prepare(`
        UPDATE publications SET status = 'error', error_message = ?
        WHERE id = ?
      `).run(err.message, pub.id);
      createNotification('error', 'Publicación agendada fallida', `El borrador #${pub.draft_id} no se pudo publicar en ${pub.channel}: ${err.message}`, `/admin/publications`);
      notifyScheduledPublishFailed(pub.draft_id, pub.channel, err.message);
      void triggerWebhook('post.failed', { draft_id: pub.draft_id, channel: pub.channel, publication_id: pub.id, error: err.message });
      void triggerAutomationOutbound('post.failed', { draft_id: pub.draft_id, channel: pub.channel, publication_id: pub.id, error: err.message });
    }
  }

  // Mark drafts as published once none of their publications remain pending or errored.
  const readyDrafts = db.prepare(`
    SELECT DISTINCT draft_id FROM publications
    WHERE status = 'success'
      AND draft_id NOT IN (
        SELECT DISTINCT draft_id FROM publications WHERE status IN ('pending', 'error')
      )
  `).all() as any[];
  for (const d of readyDrafts) {
    db.prepare("UPDATE drafts SET status = 'published', updated_at = CURRENT_TIMESTAMP WHERE id = ?").run(d.draft_id);
  }
  } finally {
    isPublishingScheduled = false;
  }
}

let isSendingReports = false;

/**
 * sendScheduledReports - Deliver daily, weekly, and narrative email reports.
 *
 * Checks each scheduled report against the current hour/day, builds the report
 * content, renders a branded email template, and sends it to subscribed
 * recipients. Narrative reports are generated and dispatched separately.
 *
 * @returns Resolves when all due reports are attempted.
 */
export async function sendScheduledReports() {
  if (isSendingReports) return;
  isSendingReports = true;
  try {
    const settings = getEmailSettings();
    if (!settings || !settings.enabled) return;

    const now = new Date();
    const currentHour = now.getHours();
    const currentDay = now.getDay();

    const reports = getAllScheduledReports();
    for (const report of reports) {
      if (!report.enabled || report.hour !== currentHour) continue;
      if (report.report_type === 'weekly' && report.day_of_week !== currentDay) continue;

      const lastSent = report.last_sent_at ? new Date(report.last_sent_at) : null;
      if (lastSent) {
        const sameDay = lastSent.toDateString() === now.toDateString();
        if (sameDay) continue;
      }

      if (report.report_type === 'narrative') {
        try {
          const narrativeReport = await generateNarrativeReport('weekly');
          const result = await sendNarrativeReportByEmail(narrativeReport.id);
          logger.info(`[Reports] narrative enviado a ${result.sent} suscriptores`);
          if (result.errors.length) {
            logger.error('[Reports] Errores enviando narrative:', result.errors.join('; '));
          }
          await notifySlackScheduledReportGenerated('narrative', report.subject);
        } catch (err: any) {
          logger.error('[Reports] Error enviando narrative:', err.message);
        }
        updateScheduledReportLastSent(report.id);
        continue;
      }

      const data = report.report_type === 'daily' ? buildDailyReport() : buildWeeklyReport();
      const subs = getEmailSubscriptionsForEvent(report.report_type === 'daily' ? 'daily_digest' : 'weekly_report');
      if (!subs.length) continue;

      const { buildEmailTemplate } = await import('./email-templates');
      const brand = getEffectiveBrand();
      const { html: htmlBody, text: textBody } = buildEmailTemplate({
        brand,
        subject: data.title,
        previewText: data.text.slice(0, 160),
        bodyHtml: data.html,
      });

      for (const sub of subs) {
        try {
          const result = await sendEmail({
            to: sub.email,
            subject: data.title,
            textBody,
            htmlBody,
          });
          if (result.success) {
            logger.info(`[Reports] ${report.report_type} enviado a ${sub.email} vía ${result.provider}`);
          } else {
            logger.error(`[Reports] Error enviando ${report.report_type} a ${sub.email}:`, result.error);
          }
        } catch (err: any) {
          logger.error(`[Reports] Error enviando ${report.report_type} a ${sub.email}:`, err.message);
        }
      }

      await notifySlackScheduledReportGenerated(report.report_type, data.title);
      updateScheduledReportLastSent(report.id);
    }
  } finally {
    isSendingReports = false;
  }
}

// CW-202: publica un borrador como self post de Reddit. El subreddit es
// opcional: si viene vacío se publica en el perfil propio (u_<username>).
// Compartido por el publish inmediato (/admin/publish/:id) y la agenda
// (publishScheduledPosts).
async function publishToReddit(draft: any, account: any, subreddit: string) {
  const title = String(draft.title || '').trim().slice(0, 300) || 'Post';
  const sr = String(subreddit || '').trim().replace(/^r\//, '') || `u_${account.username || account.name}`;
  const r = await publishRedditPost(account.access_token || '', {
    sr,
    title,
    kind: 'self',
    text: String(draft.content || ''),
  });
  return r.success ? { success: true, id: r.id, url: r.url } : { success: false, error: r.error };
}

app.post('/admin/publish/:id', requireAuth(withStepUp('publish', async (c, _user) => {
  const id = idParam(c);
  const body = await c.req.parseBody();
  const parsed = parseFormBody(body as Record<string, unknown>, publishSchema);
  if (!parsed.success) {
    return c.redirect(`/admin/review/${id}?message=${encodeURIComponent('Datos inválidos: ' + parsed.errors.join('; '))}&error=1`);
  }

  const includeImage = parsed.data.include_image;
  const publishWhen = parsed.data.publish_when;

  const draft = db.prepare('SELECT * FROM drafts WHERE id = ?').get(id) as any;
  if (!draft) return c.notFound();

  // S8a: cuota mensual de publicaciones. Una unidad por accion de publicar
  // (no por red destino). Fail-open: solo bloquea con tope conocido.
  const postsQuota = await checkAndConsumeQuota(db, tenantIdForInsert(getTenantContext(c)), 'posts');
  if (!postsQuota.allowed) {
    return c.text('Llegaste al límite de publicaciones de tu plan este mes. Upgradeá tu plan o esperá al mes que viene.', 429);
  }

  const utmLink = getUtmLinkByDraftId(id);
  let draftWithUtm = draft;
  if (utmLink) {
    const textHasUrl = String(draft.content || '').includes(utmLink.full_url);
    const htmlHasUrl = String(draft.content_html || '').includes(utmLink.full_url);
    if (!textHasUrl || !htmlHasUrl) {
      const url = utmLink.full_url;
      draftWithUtm = {
        ...draft,
        content: textHasUrl ? draft.content : `${String(draft.content || '').trim()}\n\n${url}`,
        content_html: htmlHasUrl
          ? draft.content_html
          : `${String(draft.content_html || '').trim()}\n\n<p><a href="${url}" target="_blank">${url}</a></p>`,
      };
    }
  }

  const linkedinAccounts = db.prepare('SELECT * FROM linkedin_accounts ORDER BY name').all() as any[];
  const twitterAccounts = getAllTwitterAccounts();
  const facebookAccounts = getAllFacebookAccounts();
  const instagramAccounts = getAllInstagramAccounts();
  const blueskyAccounts = getAllBlueskyAccounts();
  const tiktokAccounts = getAllTiktokAccounts();
  const pinterestAccounts = getAllPinterestAccounts();
  const googleBusinessAccounts = getAllGoogleBusinessAccounts();
  const youtubeAccounts = getAllYoutubeAccounts();
  const threadsAccounts = getAllThreadsAccounts();
  const mastodonAccounts = getAllMastodonAccounts();
  const redditAccounts = getAllRedditAccounts();

  const rawVideoProjectId = body.video_project_id ? parseInt(String(body.video_project_id), 10) : NaN;
  const videoProject = !isNaN(rawVideoProjectId) && rawVideoProjectId > 0 ? getVideoProject(rawVideoProjectId) : undefined;
  const videoPath = videoProject?.status === 'completed' && videoProject?.output_path ? videoProject.output_path : undefined;

  type Destination = { channel: string; accountId?: number; accountName?: string; account?: any; fn: () => Promise<{ success: boolean; id?: string; url?: string; error?: string }> };
  const destinations: Destination[] = [];

  const add = (channel: string, accountId: number | undefined, accountName: string, fn: () => Promise<{ success: boolean; id?: string; url?: string; error?: string }>, account?: any) => {
    destinations.push({ channel, accountId, accountName, fn, account });
  };

  const rawWebsiteIds = Array.isArray(body.website_ids) ? body.website_ids : [body.website_ids];
  const websiteIds = rawWebsiteIds
    .filter(Boolean)
    .map((id: any) => parseInt(String(id), 10))
    .filter((id: number) => !isNaN(id) && id > 0);
  for (const websiteId of websiteIds) {
    const website = getWebsite(websiteId);
    if (!website) continue;
    add('blog', undefined, `Blog: ${website.name}`, async () => {
      const r = await publishBlogToWebsite(websiteId, draftWithChannelImage(draftWithUtm, 'blog'));
      return r.success ? { success: true, url: r.path } : { success: false, error: r.error };
    });
  }

  for (const account of linkedinAccounts) {
    const key = `linkedin_account_${account.id}`;
    if (String(body[key] || '') === 'on' || String(body[key] || '') === 'true') {
      const channel = account.account_type === 'page'
        ? 'linkedin_page'
        : account.account_type === 'community'
        ? 'linkedin_community'
        : 'linkedin_personal';
      add(channel, account.id, `LinkedIn: ${account.name}`, async () => {
        const r = await publishToLinkedIn(draftWithChannelImage(draftWithUtm, channel), account, includeImage);
        return r.success ? { success: true, id: r.postId, url: r.url } : { success: false, error: r.error };
      }, account);
    }
  }

  for (const account of twitterAccounts) {
    const key = `twitter_account_${account.id}`;
    if (String(body[key] || '') === 'on' || String(body[key] || '') === 'true') {
      add('twitter', account.id, `X / Twitter: @${account.username || account.name}`, async () => publishToTwitter(draftWithChannelImage(draftWithUtm, 'twitter'), account, includeImage), account);
    }
  }

  for (const account of facebookAccounts) {
    const key = `facebook_account_${account.id}`;
    if (String(body[key] || '') === 'on' || String(body[key] || '') === 'true') {
      add('facebook_page', account.id, `Facebook: ${account.name}`, async () => publishToFacebook(draftWithChannelImage(draftWithUtm, 'facebook_page'), account), account);
    }
  }

  for (const account of instagramAccounts) {
    const key = `instagram_account_${account.id}`;
    if (String(body[key] || '') === 'on' || String(body[key] || '') === 'true') {
      add('instagram', account.id, `Instagram: ${account.name}`, async () => publishToInstagram(draftWithChannelImage(draftWithUtm, 'instagram'), account), account);
    }
  }

  for (const account of blueskyAccounts) {
    const key = `bluesky_account_${account.id}`;
    if (String(body[key] || '') === 'on' || String(body[key] || '') === 'true') {
      add('bluesky', account.id, `Bluesky: ${account.handle}`, async () => publishToBluesky(draftWithChannelImage(draftWithUtm, 'bluesky'), account, includeImage), account);
    }
  }

  for (const account of tiktokAccounts) {
    const key = `tiktok_account_${account.id}`;
    if (String(body[key] || '') === 'on' || String(body[key] || '') === 'true') {
      add('tiktok', account.id, `TikTok: ${account.name}`, async () => publishToTiktok(draftWithChannelImage(draftWithUtm, 'tiktok'), account), account);
    }
  }

  for (const account of pinterestAccounts) {
    const key = `pinterest_account_${account.id}`;
    if (String(body[key] || '') === 'on' || String(body[key] || '') === 'true') {
      add('pinterest', account.id, `Pinterest: ${account.name}`, async () => publishToPinterest(draftWithChannelImage(draftWithUtm, 'pinterest'), account), account);
    }
  }

  for (const account of googleBusinessAccounts) {
    const key = `google_business_account_${account.id}`;
    if (String(body[key] || '') === 'on' || String(body[key] || '') === 'true') {
      add('google_business', account.id, `Google Business: ${account.name}`, async () => publishToGoogleBusiness(draftWithChannelImage(draftWithUtm, 'google_business'), account, includeImage), account);
    }
  }

  for (const account of youtubeAccounts) {
    const key = `youtube_account_${account.id}`;
    if (String(body[key] || '') === 'on' || String(body[key] || '') === 'true') {
      add('youtube', account.id, `YouTube: ${account.name}`, async () => publishToYouTube(draftWithChannelImage(draftWithUtm, 'youtube'), account, videoPath), account);
    }
  }

  for (const account of threadsAccounts) {
    const key = `threads_account_${account.id}`;
    if (String(body[key] || '') === 'on' || String(body[key] || '') === 'true') {
      add('threads', account.id, `Threads: ${account.name}`, async () => publishToThreads(draftWithChannelImage(draftWithUtm, 'threads'), account), account);
    }
  }

  for (const account of mastodonAccounts) {
    const key = `mastodon_account_${account.id}`;
    if (String(body[key] || '') === 'on' || String(body[key] || '') === 'true') {
      add('mastodon', account.id, `Mastodon: ${account.name}`, async () => publishToMastodon(draftWithChannelImage(draftWithUtm, 'mastodon'), account, includeImage), account);
    }
  }

  // CW-202: Reddit publica como self post; el subreddit es optativo por cuenta
  // (reddit_subreddit_<id>) y si falta se publica en el perfil propio.
  for (const account of redditAccounts) {
    const key = `reddit_account_${account.id}`;
    if (String(body[key] || '') === 'on' || String(body[key] || '') === 'true') {
      if (account.status !== 'active' || !account.access_token) continue;
      const subreddit = String(body[`reddit_subreddit_${account.id}`] || '');
      add('reddit', account.id, `Reddit: u/${account.username || account.name}`, async () => publishToReddit(draftWithUtm, account, subreddit), account);
    }
  }

  if (destinations.length === 0) {
    return c.redirect(`/admin/review/${id}?message=${encodeURIComponent('Seleccioná al menos un destino')}&error=1`);
  }

  // Schedule publications.
  if (publishWhen === 'schedule') {
    const scheduledAt = buildScheduledAt(String(body.scheduled_date || ''), String(body.scheduled_time || ''));
    if (!scheduledAt) {
      return c.redirect(`/admin/review/${id}?message=${encodeURIComponent('Fecha u hora inválida')}&error=1`);
    }
    try {
      const { enforceLimitSync, countPostsThisMonth } = await import('./license');
      const check = enforceLimitSync('posts_per_month', countPostsThisMonth() + destinations.length - 1);
      if (!check.allowed) throw new Error(check.message || 'Límite de publicaciones mensuales alcanzado.');
      for (const dest of destinations) {
        // CW-114: con el toggle mastodon_scheduled_statuses, la agenda de Mastodon
        // vive en el servidor (scheduled_at); si la instancia no lo soporta o falla,
        // se recae en la cola propia del panel (publication pending).
        if (dest.channel === 'mastodon' && isMastodonScheduledStatusesEnabled()) {
          const account = dest.accountId ? getMastodonAccountById(dest.accountId) : undefined;
          const draftRow = getDraftById(id);
          if (account && account.status === 'active' && !(account as any).mock && account.access_token && account.instance_url && draftRow) {
            const scheduled = await scheduleMastodonStatus(account.access_token, account.instance_url, draftRow.content || '', { scheduledAt, visibility: 'public' });
            if (scheduled.success) {
              createPublication({ draftId: id, channel: 'mastodon', accountId: dest.accountId, scheduledAt, status: 'success', externalId: `scheduled:${scheduled.id}` }, true);
              continue;
            }
            logger.warn(`[Mastodon] scheduled_statuses falló (${scheduled.error}); se usa la cola propia del panel.`);
          }
        }
        createPublication({ draftId: id, channel: dest.channel, accountId: dest.accountId, scheduledAt, status: 'pending' }, true);
      }
      return c.redirect(`/admin/review/${id}?message=${encodeURIComponent('Publicaciones agendadas correctamente')}&error=0`);
    } catch (err: any) {
      return c.redirect(`/admin/review/${id}?message=${encodeURIComponent('No se pudo agendar la publicación. Revisá la fecha y la hora e intentá de nuevo.')}&error=1`);
    }
  }

  // Publish immediately.
  const results: { destination: string; success: boolean; error?: string }[] = [];

  // Verify the monthly posts limit can accommodate every destination before attempting to publish.
  try {
    const { enforceLimitSync, countPostsThisMonth } = await import('./license');
    const check = enforceLimitSync('posts_per_month', countPostsThisMonth() + destinations.length - 1);
    if (!check.allowed) throw new Error(check.message || 'Límite de publicaciones mensuales alcanzado.');
  } catch (err: any) {
    return c.redirect(`/admin/review/${id}?message=${encodeURIComponent(err.message)}&error=1`);
  }

  for (const dest of destinations) {
    try {
      const result = await dest.fn();
      if (!result.success) throw new Error(result.error);

      const publication = createPublication({
        draftId: id,
        channel: dest.channel,
        accountId: dest.accountId,
        externalId: result.id || null,
        publishedAt: new Date().toISOString(),
        status: 'success',
        url: result.url || null,
      }, true);

      if (dest.account && result.id) {
        await collectAndSaveMetrics(publication.id, dest.channel, result.id, dest.account);
      }

      results.push({ destination: dest.accountName || dest.channel, success: true });
      void triggerWebhook('post.published', { draft_id: id, channel: dest.channel, publication_id: publication.id, url: result.url });
      void triggerAutomationOutbound('post.published', { draft_id: id, channel: dest.channel, publication_id: publication.id, url: result.url });
    } catch (err: any) {
      const errorPublication = createPublication({
        draftId: id,
        channel: dest.channel,
        accountId: dest.accountId,
        publishedAt: new Date().toISOString(),
        status: 'error',
        errorMessage: err.message,
      }, true);

      results.push({ destination: dest.accountName || dest.channel, success: false, error: err.message });
      void triggerWebhook('post.failed', { draft_id: id, channel: dest.channel, publication_id: errorPublication.id, error: err.message });
      void triggerAutomationOutbound('post.failed', { draft_id: id, channel: dest.channel, publication_id: errorPublication.id, error: err.message });
    }
  }

  const successCount = results.filter(r => r.success).length;
  const errorCount = results.filter(r => !r.success).length;

  if (successCount > 0) {
    db.prepare("UPDATE drafts SET status = 'published', updated_at = CURRENT_TIMESTAMP WHERE id = ?").run(id);
  }

  const summary = results.map(r => `${r.success ? '✓' : '✗'} ${r.destination}${r.error ? ` (${r.error})` : ''}`).join('\n');
  const message = `${successCount} exitosa(s), ${errorCount} error(es).\n${summary}`;
  const isError = successCount === 0;

  const destinationList = destinations.map(d => d.accountName || d.channel).join(', ');
  audit(c, 'publish', 'posts', id, `Publicación a ${destinationList}. ${successCount} OK, ${errorCount} error.`);

  return c.redirect(`/admin/review/${id}?message=${encodeURIComponent(message)}&error=${isError ? '1' : '0'}`);
})));

// --------------------------------------------------------------------------
// Unified cross-posting routes
// --------------------------------------------------------------------------

app.get('/admin/crosspost', requireAuth(async (c, user) => {
  const message = c.req.query('message') || undefined;
  const isError = c.req.query('error') === '1';
  const approvedDrafts = db.prepare("SELECT * FROM drafts WHERE status = 'approved' ORDER BY updated_at DESC").all() as any[];
  const destinations = listCrosspostDestinations();
  return renderHtml(c, views.crosspostPage(user, approvedDrafts, destinations, message, isError));
}, 'posts.publish'));

app.post('/admin/api/crosspost/preview', requireAuth(async (c, user) => {
  let body: any;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: 'Cuerpo de solicitud inválido' }, 400);
  }

  const parsed = crosspostPreviewSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: 'Datos inválidos', issues: parsed.error.issues }, 400);
  }

  const { draft_id, networks, website_ids } = parsed.data;
  const draft = db.prepare('SELECT * FROM drafts WHERE id = ?').get(draft_id) as any;
  if (!draft) return c.json({ error: 'Borrador no encontrado' }, 404);
  if (draft.status !== 'approved') return c.json({ error: 'El borrador debe estar aprobado' }, 400);

  if (!networks.length && !website_ids.length) {
    return c.json({ error: 'Seleccioná al menos un destino' }, 400);
  }

  try {
    const variants = await generateCrosspostVariants(draft, networks as CrosspostNetwork[], website_ids);
    audit(c, 'crosspost_preview', 'posts', draft_id, `Preview crosspost para ${networks.length} redes y ${website_ids.length} webs.`);
    return c.json({ variants });
  } catch (err: any) {
    logger.error('[crosspost preview]', err.message);
    return c.json({ error: err.message || 'Error generando variantes' }, 500);
  }
}, 'posts.publish'));

app.post('/admin/api/crosspost/publish', requireAuth(async (c, user) => {
  let body: any;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: 'Cuerpo de solicitud inválido' }, 400);
  }

  const parsed = crosspostPublishSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: 'Datos inválidos', issues: parsed.error.issues }, 400);
  }

  const { draft_id, variants } = parsed.data;
  const draft = db.prepare('SELECT * FROM drafts WHERE id = ?').get(draft_id) as any;
  if (!draft) return c.json({ error: 'Borrador no encontrado' }, 404);
  if (draft.status !== 'approved') return c.json({ error: 'El borrador debe estar aprobado' }, 400);

  const results: { destination: string; success: boolean; id?: string; url?: string; error?: string }[] = [];

  for (const variant of variants) {
    try {
      const result = await publishCrosspostVariant(draft, variant as any);
      const accountId = variant.account_id || null;
      const websiteId = variant.website_id || null;

      if (result.success) {
        const insert = db.prepare(`
          INSERT INTO publications (draft_id, channel, account_id, external_id, published_at, status, url, error_message)
          VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP, ?, ?, ?)
        `).run(draft_id, variant.network, accountId, result.id || null, 'success', result.url || null, null);
        const publicationId = Number(insert.lastInsertRowid);

        if (variant.network !== 'blog' && result.id) {
          const accountLookup = getActiveAccountForCrosspost(variant.network as CrosspostNetwork, accountId || undefined);
          if (accountLookup.account) {
            await collectAndSaveMetrics(publicationId, variant.network, result.id, accountLookup.account);
          }
        }

        results.push({ destination: result.destination, success: true, id: result.id, url: result.url });
        void triggerWebhook('post.published', { draft_id: draft_id, channel: variant.network, publication_id: publicationId, url: result.url });
        void triggerAutomationOutbound('post.published', { draft_id: draft_id, channel: variant.network, publication_id: publicationId, url: result.url });
      } else {
        db.prepare(`
          INSERT INTO publications (draft_id, channel, account_id, external_id, published_at, status, url, error_message)
          VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP, ?, ?, ?)
        `).run(draft_id, variant.network, accountId, null, 'error', null, result.error || 'Error desconocido');
        results.push({ destination: result.destination, success: false, error: result.error });
        void triggerWebhook('post.failed', { draft_id: draft_id, channel: variant.network, error: result.error });
        void triggerAutomationOutbound('post.failed', { draft_id: draft_id, channel: variant.network, error: result.error });
      }
    } catch (err: any) {
      db.prepare(`
        INSERT INTO publications (draft_id, channel, account_id, external_id, published_at, status, url, error_message)
        VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP, ?, ?, ?)
      `).run(draft_id, variant.network, variant.account_id || null, null, 'error', null, err.message);
      results.push({ destination: variant.network, success: false, error: err.message });
      void triggerWebhook('post.failed', { draft_id: draft_id, channel: variant.network, error: err.message });
      void triggerAutomationOutbound('post.failed', { draft_id: draft_id, channel: variant.network, error: err.message });
    }
  }

  const successCount = results.filter(r => r.success).length;
  if (successCount > 0) {
    db.prepare("UPDATE drafts SET status = 'published', updated_at = CURRENT_TIMESTAMP WHERE id = ?").run(draft_id);
  }

  audit(c, 'crosspost_publish', 'posts', draft_id, `Crosspost publicado: ${successCount} OK, ${results.length - successCount} error.`);

  return c.json({ results });
}, 'posts.publish'));

// --------------------------------------------------------------------------
// Lanzamiento unificado (CW-172): una sola ventana para crear el contenido,
// elegir TODOS los canales (redes + blog + email) y disparar ahora o agendar.
// Redes/blog: reutiliza la vista previa del crosspost y encola publications
// (mismo patrón que recycling: borrador hijo por variante + publication
// pending). Email: crea la campaña con la misma agenda; el tick de
// processDueEmailCampaigns la envía a su hora.
// --------------------------------------------------------------------------

app.get('/admin/launch', requireAuth(async (c, user) => {
  const message = c.req.query('message') || undefined;
  const isError = c.req.query('error') === '1';
  const drafts = dbAllTenant(db, getTenantContext(c), "SELECT id, title, hero_image FROM drafts WHERE status = 'approved' ORDER BY updated_at DESC LIMIT 200") as { id: number; title: string; hero_image?: string }[];
  return renderHtml(c, views.launchPage(user, drafts, listCrosspostDestinations(), getAllEmailConfigs(), message, isError));
}, 'posts.publish'));

app.post('/admin/api/launch/confirm', requireAuth(async (c, user) => {
  let body: any;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: 'Cuerpo de solicitud inválido' }, 400);
  }

  const parsed = launchConfirmSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: 'Datos inválidos', issues: parsed.error.issues }, 400);
  }

  const { draft_id, when, variants, email } = parsed.data;
  // S3: el draft ajeno es indistinguible de inexistente (404, no 403).
  const draft = dbGetTenant<any>(db, getTenantContext(c), 'SELECT * FROM drafts WHERE id = ?', [draft_id]);
  if (!draft) return c.json({ error: 'Borrador no encontrado' }, 404);
  if (draft.status !== 'approved') return c.json({ error: 'El borrador debe estar aprobado' }, 400);

  const whenNow = when === 'now';
  let scheduledIso: string | null = null;
  if (!whenNow) {
    const d = new Date(when);
    if (isNaN(d.getTime())) return c.json({ error: 'Fecha de agenda inválida' }, 400);
    scheduledIso = d.toISOString();
  }

  if (variants.length === 0 && (!email || !email.enabled)) {
    return c.json({ error: 'Seleccioná al menos un destino (redes o email)' }, 400);
  }

  // Límite mensual de publicaciones: solo las variantes de redes cuentan como posts.
  try {
    const { enforceLimitSync, countPostsThisMonth } = await import('./license');
    const check = enforceLimitSync('posts_per_month', countPostsThisMonth() + variants.length - 1);
    if (!check.allowed) throw new Error(check.message || 'Límite de publicaciones mensuales alcanzado.');
  } catch (err: any) {
    return c.json({ error: err.message }, 400);
  }

  const results: { destination: string; success: boolean; scheduled?: boolean; publicationId?: number; error?: string }[] = [];
  // CW-172: scheduled_at se guarda en formato naive UTC (criterio de
  // datetime('now')) para que publishScheduledPosts tome la fila a tiempo.
  const scheduledAtSql = whenNow ? toSqliteUtc(new Date()) : toSqliteUtc(new Date(scheduledIso!));

  for (const variant of variants) {
    try {
      // Borrador hijo por variante (mismo patrón que recycling): conserva la
      // metadata del padre y guarda el contenido adaptado a la red.
      const child = createManualDraft({
        title: variant.title || draft.title,
        content: variant.content,
        content_type: draft.content_type,
        category: draft.category,
        country: draft.country,
        tone: draft.tone || undefined,
        keywords: variant.tags && variant.tags.length ? variant.tags.join(', ') : (draft.keywords || undefined),
        target: draft.target || undefined,
        // CW-172: la imagen elegida en el wizard por variante pisa la heredada.
        hero_image: variant.image_path || draft.hero_image,
        hero_alt: draft.hero_alt,
        network: variant.network,
        status: 'approved',
        tenantId: user.tenant_id || undefined,
      });
      const accountId = variant.network === 'blog' ? null : (variant.account_id || null);
      // En blog, account_id guarda el website destino (publications no tiene website_id).
      const websiteId = variant.network === 'blog' ? (variant.website_id || null) : null;
      // S1: la variante puede traer video propio (contrato crosspost launchConfirmSchema).
      const publication = createPublication({
        draftId: child.id,
        channel: variant.network,
        accountId: websiteId ?? accountId,
        scheduledAt: scheduledAtSql,
        status: 'pending',
        imagePath: variant.image_path || null,
        videoPath: variant.video_path || null,
      }, true);
      results.push({ destination: variant.network, success: true, scheduled: !whenNow, publicationId: publication.id });
    } catch (err: any) {
      results.push({ destination: variant.network, success: false, error: err?.message || 'Error encolando publicación' });
    }
  }

  if (whenNow) {
    // Disparo inmediato: el scheduler procesa las pendientes ya vencidas.
    await publishScheduledPosts();
  }

  let emailResult: { success: boolean; campaignId?: number; scheduled?: boolean; recipients?: number; error?: string } | null = null;
  if (email && email.enabled) {
    const config = getEmailConfigById(email.config_id) || getAllEmailConfigs().find(x => x.enabled);
    if (!config) {
      emailResult = { success: false, error: 'No hay configuración de email activa' };
    } else {
      const audience = parseAudienceText(email.audience);
      if (audience.length === 0) {
        emailResult = { success: false, error: 'La audiencia está vacía o no contiene emails válidos' };
      } else {
        const subjectVariants = email.subject_variants.split('\n').map(v => v.trim()).filter(Boolean);
        const campaign = createEmailCampaign({
          draftId: draft_id,
          subject: email.subject,
          subjectVariants,
          audience,
          providerId: config.id,
          status: whenNow ? 'draft' : 'scheduled',
          scheduledAt: whenNow ? null : scheduledAtSql,
          headerImage: email.header_image || null,
        });
        if (whenNow) {
          const sendResult = await sendCampaign(campaign);
          emailResult = { success: sendResult.success, campaignId: campaign.id, recipients: audience.length, error: sendResult.error };
        } else {
          await scheduleCampaign(campaign, scheduledAtSql);
          emailResult = { success: true, campaignId: campaign.id, scheduled: true, recipients: audience.length };
        }
      }
    }
  }

  const socialOk = results.filter(r => r.success).length;
  if (whenNow && socialOk > 0) {
    dbRunTenant(db, getTenantContext(c), "UPDATE drafts SET status = 'published', updated_at = CURRENT_TIMESTAMP WHERE id = ?", [draft_id]);
  }

  audit(c, 'launch', 'posts', draft_id, `Lanzamiento unificado: ${socialOk}/${results.length} redes, email ${emailResult ? (emailResult.success ? 'OK' : 'error') : 'no'}, modo ${whenNow ? 'ahora' : 'agendado'}.`);

  return c.json({ results, email: emailResult, when: whenNow ? 'now' : scheduledIso });
}, 'posts.publish'));
// --------------------------------------------------------------------------

app.get('/admin/recycling', requireAuth(async (c, user) => {
  const message = c.req.query('message') || undefined;
  const isError = c.req.query('error') === '1';
  const items = listRecyclingQueueItems({ limit: 200 });
  const suggestions = suggestEvergreenPosts();
  const approvedDrafts = db.prepare("SELECT id, title FROM drafts WHERE status = 'approved' ORDER BY updated_at DESC LIMIT 200").all() as { id: number; title: string }[];
  const destinations = listCrosspostDestinations();
  return renderHtml(c, views.recyclingPage(user, items, suggestions, approvedDrafts, destinations, message, isError));
}));

app.get('/admin/recycling/suggest', requireAuth(async (c, _user) => {
  const minEngagement = parseInt(c.req.query('min_engagement') || '10', 10);
  const suggestions = suggestEvergreenPosts(isNaN(minEngagement) ? 10 : minEngagement);
  return c.json({ suggestions });
}));

app.post('/admin/recycling/create', requireAuth(async (c, user) => {
  const body = await c.req.parseBody();
  const draftId = Number(body.draft_id);
  const originalPublicationId = body.original_publication_id ? Number(body.original_publication_id) : null;
  const channel = String(body.channel || '');
  const accountId = body.account_id ? Number(body.account_id) : null;
  const intervalDays = Number(body.interval_days || 30);
  const variationPrompt = body.variation_prompt ? String(body.variation_prompt) : null;
  const maxRepeats = Number(body.max_repeats || 5);

  if (!draftId || !channel) {
    return c.redirect('/admin/recycling?message=' + encodeURIComponent('Borrador y canal son obligatorios') + '&error=1');
  }

  try {
    const item = createRecyclingItem({
      draftId,
      originalPublicationId,
      channel: channel as PublicationChannel,
      accountId,
      intervalDays,
      variationPrompt,
      maxRepeats,
      createdBy: user.id,
    });
    audit(c, 'recycling_create', 'recycling', item.id, `Item de recycling creado para borrador #${draftId} en ${channel}.`);
    return c.redirect('/admin/recycling?message=' + encodeURIComponent('Item de recycling creado. Requiere aprobación.') + '&error=0');
  } catch (err: any) {
    return c.redirect('/admin/recycling?message=' + encodeURIComponent('Error: ' + err.message) + '&error=1');
  }
}, 'posts.publish'));

app.post('/admin/recycling/:id/approve', requireAuth(async (c, user) => {
  const id = Number(c.req.param('id'));
  const item = approveRecyclingItem(id);
  if (!item) {
    return c.redirect('/admin/recycling?message=' + encodeURIComponent('Item no encontrado') + '&error=1');
  }
  audit(c, 'recycling_approve', 'recycling', id, `Item de recycling aprobado. Próxima ejecución: ${item.next_run_at}.`);
  return c.redirect('/admin/recycling?message=' + encodeURIComponent('Item aprobado y programado.') + '&error=0');
}, 'posts.publish'));

app.post('/admin/recycling/:id/pause', requireAuth(async (c, user) => {
  const id = Number(c.req.param('id'));
  const item = pauseRecyclingItem(id);
  if (!item) {
    return c.redirect('/admin/recycling?message=' + encodeURIComponent('Item no encontrado') + '&error=1');
  }
  audit(c, 'recycling_pause', 'recycling', id, 'Item de recycling pausado.');
  return c.redirect('/admin/recycling?message=' + encodeURIComponent('Item pausado.') + '&error=0');
}, 'posts.publish'));

app.post('/admin/recycling/:id/delete', requireAuth(async (c, user) => {
  const id = Number(c.req.param('id'));
  const removed = removeRecyclingItem(id);
  if (!removed) {
    return c.redirect('/admin/recycling?message=' + encodeURIComponent('Item no encontrado') + '&error=1');
  }
  audit(c, 'recycling_delete', 'recycling', id, 'Item de recycling eliminado.');
  return c.redirect('/admin/recycling?message=' + encodeURIComponent('Item eliminado.') + '&error=0');
}, 'posts.publish'));

// --------------------------------------------------------------------------
// Reteia launch kit routes
// --------------------------------------------------------------------------

// CW-191 tanda 2: el kit vive como tab del centro omnicanal. Conservamos
// campaign_id/message/error en el redirect para no perder el contexto.
app.get('/admin/socialcore-kit', requireAuth(async (c) => {
  const params = new URLSearchParams();
  params.set('tab', 'kit');
  const campaignId = c.req.query('campaign_id');
  if (campaignId) params.set('campaign_id', campaignId);
  const message = c.req.query('message');
  if (message) params.set('message', message);
  const error = c.req.query('error');
  if (error) params.set('error', error);
  return c.redirect('/admin/omni?' + params.toString());
}, 'posts.create'));

app.post('/admin/socialcore-kit', requireAuth(async (c, user) => {
  const body = await c.req.parseBody();
  const theme = String(body.theme || '').trim();
  const networksInput = Array.isArray(body.networks) ? body.networks.map(String) : body.networks ? [String(body.networks)] : [];
  const networks = networksInput.filter(isSocialcoreKitNetwork);
  const assetTypesInput = Array.isArray(body.asset_types) ? body.asset_types.map(String) : body.asset_types ? [String(body.asset_types)] : [];
  const assetTypes = assetTypesInput.filter((t: string): t is SocialcoreKitAssetType =>
    SOCIALCORE_KIT_ASSET_TYPES.includes(t as SocialcoreKitAssetType)
  );

  if (!theme) {
    return c.redirect('/admin/omni?tab=kit&message=' + encodeURIComponent('El tema de lanzamiento es obligatorio.') + '&error=1');
  }
  if (!networks.length) {
    return c.redirect('/admin/omni?tab=kit&message=' + encodeURIComponent('Seleccioná al menos una red social.') + '&error=1');
  }
  if (!assetTypes.length) {
    return c.redirect('/admin/omni?tab=kit&message=' + encodeURIComponent('Seleccioná al menos un tipo de asset.') + '&error=1');
  }

  try {
    const result = await generateSocialcoreKitCampaign({ theme, networks, assetTypes, userId: user.id });
    if (!result.success || !result.campaign) {
      return c.redirect('/admin/omni?tab=kit&message=' + encodeURIComponent('No se pudo generar el kit de contenido. Probá de nuevo en unos minutos.') + '&error=1');
    }
    audit(c, 'create', 'socialcore_kit_campaigns', result.campaign.id, `Kit Reteia generado: ${theme.slice(0, 80)}`);
    return c.redirect(`/admin/omni?tab=kit&campaign_id=${result.campaign.id}&message=${encodeURIComponent('Kit generado correctamente.')}`);
  } catch (err: any) {
    logger.error('[socialcore-kit route]', err.message);
    return c.redirect('/admin/omni?tab=kit&message=' + encodeURIComponent('Error inesperado generando el kit.') + '&error=1');
  }
}, 'posts.create'));

// --------------------------------------------------------------------------
// Employee Advocacy admin routes
// --------------------------------------------------------------------------

app.get('/admin/advocacy', requireAuth(async (c, user) => {
  const campaigns = advocacy.listAdvocacyCampaigns(true);
  const leaderboard = advocacy.getAdvocacyLeaderboard(10);
  const recentShares = db.prepare(`
    SELECT s.*, u.username, c.name as campaign_name
    FROM advocacy_shares s
    JOIN users u ON u.id = s.user_id
    JOIN advocacy_campaigns c ON c.id = s.campaign_id
    ORDER BY s.created_at DESC
    LIMIT 50
  `).all() as any[];
  const message = c.req.query('message') || undefined;
  const isError = c.req.query('error') === '1';
  return renderHtml(c, views.advocacyDashboardPage(user, campaigns, leaderboard, recentShares, message, isError));
}, 'advocacy.manage'));

app.get('/admin/advocacy/create', requireAuth(async (c, user) => {
  const approvedDrafts = db.prepare("SELECT id, title FROM drafts WHERE status = 'approved' ORDER BY updated_at DESC LIMIT 200").all() as { id: number; title: string }[];
  return renderHtml(c, views.advocacyCampaignFormPage(user, approvedDrafts));
}, 'advocacy.manage'));

app.post('/admin/advocacy/create', requireAuth(async (c, user) => {
  const body = await c.req.parseBody();
  const name = String(body.name || '').trim();
  const draftId = Number(body.draft_id) || null;
  const instructions = String(body.instructions || '').trim() || undefined;
  const scheduledWindowStart = String(body.scheduled_window_start || '').trim() || null;
  const scheduledWindowEnd = String(body.scheduled_window_end || '').trim() || null;
  const rewards = String(body.rewards || '').trim() || undefined;

  if (!name) {
    return c.redirect('/admin/advocacy/create?message=' + encodeURIComponent('El nombre es obligatorio') + '&error=1');
  }

  try {
    const campaign = advocacy.createAdvocacyCampaign({
      name,
      draftId,
      instructions,
      scheduledWindowStart,
      scheduledWindowEnd,
      rewards,
      createdBy: user.id,
    });
    audit(c, 'create', 'advocacy_campaigns', campaign.id, `Campaña de advocacy creada: ${name}`);
    return c.redirect('/admin/advocacy?message=' + encodeURIComponent('Campaña creada correctamente.') + '&error=0');
  } catch (err: any) {
    logger.error('[advocacy create]', err.message);
    return c.redirect('/admin/advocacy/create?message=' + encodeURIComponent('Error: ' + err.message) + '&error=1');
  }
}, 'advocacy.manage'));

app.get('/admin/advocacy/:id', requireAuth(async (c, user) => {
  const id = Number(c.req.param('id'));
  const campaign = advocacy.getAdvocacyCampaign(id, tenantScope(c));
  if (!campaign) return c.notFound();
  const shares = advocacy.listAdvocacyShares({ campaignId: id });
  return renderHtml(c, views.advocacyCampaignDetailPage(user, campaign, shares));
}, 'advocacy.manage'));

app.post('/admin/advocacy/:id/archive', requireAuth(async (c, user) => {
  const id = Number(c.req.param('id'));
  advocacy.archiveAdvocacyCampaign(id);
  audit(c, 'archive', 'advocacy_campaigns', id, 'Campaña de advocacy archivada');
  return c.redirect('/admin/advocacy?message=' + encodeURIComponent('Campaña archivada.') + '&error=0');
}, 'advocacy.manage'));

// --------------------------------------------------------------------------
// Employee Advocacy advocate feed routes
// --------------------------------------------------------------------------

app.get('/advocacy', requireAuth(async (c, user) => {
  const feed = advocacy.getAdvocacyFeedForUser(user.id);
  const accounts = listAllAccounts().filter(a => a.status === 'active');
  const message = c.req.query('message') || undefined;
  const isError = c.req.query('error') === '1';
  return renderHtml(c, views.advocacyFeedPage(user, feed, accounts, message, isError));
}, 'advocacy.view'));

app.get('/advocacy/:campaign/share', requireAuth(async (c, user) => {
  const campaignId = Number(c.req.param('campaign'));
  const campaign = advocacy.getAdvocacyCampaign(campaignId, tenantScope(c));
  if (!campaign) return c.notFound();
  const accounts = listAllAccounts().filter(a => a.status === 'active');
  return renderHtml(c, views.advocacySharePage(user, campaign, accounts));
}, 'advocacy.share'));

app.post('/advocacy/:campaign/variants', requireAuth(async (c, user) => {
  const campaignId = Number(c.req.param('campaign'));
  const campaign = advocacy.getAdvocacyCampaign(campaignId, tenantScope(c));
  if (!campaign) return c.json({ error: 'Campaña no encontrada' }, 404);

  const body = await c.req.json();
  const accountIds: number[] = Array.isArray(body.account_ids) ? body.account_ids.map(Number).filter((n: number) => !isNaN(n)) : [];
  const accounts = listAllAccounts().filter(a => a.status === 'active' && accountIds.includes(a.account_id));

  const result = await advocacy.suggestAdvocacyVariants(campaign, user, accounts, { llmConfigId: body.llm_config_id });
  if (!result.success) return c.json({ error: result.error }, 500);
  return c.json({ variants: result.variants });
}, 'advocacy.share'));

app.post('/advocacy/:campaign/schedule', requireAuth(async (c, user) => {
  const campaignId = Number(c.req.param('campaign'));
  const campaign = advocacy.getAdvocacyCampaign(campaignId, tenantScope(c));
  if (!campaign) return c.notFound();

  const body = await c.req.parseBody();
  const accountId = Number(body.account_id);
  const account = listAllAccounts().find(a => a.account_id === accountId && a.status === 'active');
  if (!account) {
    return c.redirect(`/advocacy/${campaignId}/share?message=${encodeURIComponent('Cuenta no encontrada')}&error=1`);
  }

  const variantContent = String(body.variant_content || '').trim();
  if (!variantContent) {
    return c.redirect(`/advocacy/${campaignId}/share?message=${encodeURIComponent('El contenido es obligatorio')}&error=1`);
  }

  const scheduledDate = String(body.scheduled_date || '').trim();
  const scheduledTime = String(body.scheduled_time || '').trim();
  const scheduledAt = scheduledDate && scheduledTime ? new Date(`${scheduledDate}T${scheduledTime}`).toISOString() : null;
  const shareNow = String(body.share_now || '') === 'on';
  const finalScheduledAt = shareNow ? new Date().toISOString() : scheduledAt;

  try {
    const share = advocacy.scheduleAdvocacyShare(campaignId, user.id, account, variantContent, finalScheduledAt);
    if (shareNow) {
      await advocacy.publishDueAdvocacyShares();
    }
    audit(c, 'schedule', 'advocacy_shares', share.id, `Share agendado en ${account.channel}:${account.account_id}`);
    return c.redirect('/advocacy?message=' + encodeURIComponent(shareNow ? 'Contenido compartido.' : 'Share agendado correctamente.') + '&error=0');
  } catch (err: any) {
    logger.error('[advocacy schedule]', err.message);
    return c.redirect(`/advocacy/${campaignId}/share?message=${encodeURIComponent('Error: ' + err.message)}&error=1`);
  }
}, 'advocacy.share'));

app.get('/advocacy/my-shares', requireAuth(async (c, user) => {
  const shares = advocacy.listMyAdvocacyShares(user.id);
  return renderHtml(c, views.advocacyMySharesPage(user, shares));
}, 'advocacy.view'));

app.get('/admin/blog', requireAuth(async (c, user) => {
  const posts = listBlogPosts();
  return renderHtml(c, views.blogListPage(user, posts));
}));

app.get('/admin/blog/new', requireAuth(async (c, user) => {
  return renderHtml(c, views.blogFormPage(user));
}));

app.post('/admin/blog', requireAuth(async (c, user) => {
  const body = await c.req.parseBody();
  const result = saveBlogPost({
    title: String(body.title || ''),
    content: String(body.content || ''),
    description: String(body.description || ''),
    author: String(body.author || 'Equipo editorial'),
    category: String(body.category || 'ia'),
    country: String(body.country || 'both') as any,
    keywords: String(body.keywords || ''),
    heroImage: String(body.hero_image || '') || null,
    heroAlt: String(body.hero_alt || '') || null,
    draft: String(body.draft || '') === 'on',
  });

  if (!result.success) {
    return renderHtml(c, views.blogFormPage(user, undefined, result.error, true));
  }

  const posts = listBlogPosts();
  return renderHtml(c, views.blogListPage(user, posts, 'Artículo creado.', false));
}));

app.get('/admin/blog/:slug', requireAuth(async (c, user) => {
  const slug = c.req.param('slug');
  const post = getBlogPost(slug);
  if (!post) return c.notFound();
  return renderHtml(c, views.blogFormPage(user, post));
}));

app.post('/admin/blog/:slug', requireAuth(async (c, user) => {
  const slug = c.req.param('slug');
  const body = await c.req.parseBody();
  const result = updateBlogPost(slug, {
    title: String(body.title || ''),
    content: String(body.content || ''),
    description: String(body.description || ''),
    author: String(body.author || 'Equipo editorial'),
    category: String(body.category || 'ia'),
    country: String(body.country || 'both') as any,
    keywords: String(body.keywords || ''),
    heroImage: String(body.hero_image || '') || null,
    heroAlt: String(body.hero_alt || '') || null,
    draft: String(body.draft || '') === 'on',
  });

  const post = getBlogPost(slug);
  return renderHtml(c, views.blogFormPage(user, post, result.success ? 'Artículo guardado.' : result.error, !result.success));
}));

app.post('/admin/blog/:slug/delete', requireAuth(async (c, user) => {
  const slug = c.req.param('slug');
  const result = deleteBlogPost(slug);
  const posts = listBlogPosts();
  return renderHtml(c, views.blogListPage(user, posts, result.success ? 'Artículo eliminado.' : result.error, !result.success));
}));

app.get('/admin/accounts', requireAuth(async (c, user) => {
  // S1 piloto: listado filtrado por tenant (fail-closed, ver src/tenant.ts).
  const accounts = dbAllTenant(db, getTenantContext(c), 'SELECT * FROM linkedin_accounts ORDER BY created_at DESC');
  const { message, isError } = readFlash(c);
  return renderHtml(c, views.accountsPage(user, accounts, isError ? message : undefined, isError ? undefined : message));
}));

app.get('/admin/accounts/:id', requireAuth(withStepUp('credentials_view', async (c, user) => {
  const id = idParam(c);
  // S1 piloto: cross-tenant = 403 (contrato), inexistente = 404.
  const account = dbGetTenant(db, getTenantContext(c), 'SELECT * FROM linkedin_accounts WHERE id = ?', [id]);
  if (!account) {
    if (belongsToOtherTenant(db, getTenantContext(c), 'linkedin_accounts', id)) {
      return renderHtml(c, renderPermissionDeniedPage(c, user), 403);
    }
    return c.notFound();
  }
  return renderHtml(c, views.accountDetailPage(user, account));
})));

app.get('/admin/accounts/:id/edit', requireAuth(async (c, user) => {
  const id = idParam(c);
  // S1 piloto: cross-tenant = 403 (contrato), inexistente = 404.
  const account = dbGetTenant(db, getTenantContext(c), 'SELECT * FROM linkedin_accounts WHERE id = ?', [id]);
  if (!account) {
    if (belongsToOtherTenant(db, getTenantContext(c), 'linkedin_accounts', id)) {
      return renderHtml(c, renderPermissionDeniedPage(c, user), 403);
    }
    return c.notFound();
  }
  return renderHtml(c, views.accountFormPage(user, account));
}));

app.post('/admin/accounts/:id/update', requireAuth(async (c, user) => {
  const id = idParam(c);
  const ctx = getTenantContext(c);
  // S1 piloto: la cuenta debe pertenecer al tenant (fail-closed).
  const account = dbGetTenant<any>(db, ctx, 'SELECT * FROM linkedin_accounts WHERE id = ?', [id]);
  if (!account) {
    if (belongsToOtherTenant(db, ctx, 'linkedin_accounts', id)) {
      return renderHtml(c, renderPermissionDeniedPage(c, user), 403);
    }
    return c.notFound();
  }

  const body = await c.req.parseBody();
  const name = String(body.name || '').trim();
  const status = String(body.status || 'active') as 'active' | 'inactive' | 'expired';
  let organizationUrn = String(body.organization_urn || '').trim();
  if (organizationUrn && !organizationUrn.startsWith('urn:li:organization:')) {
    return renderHtml(c, views.accountFormPage(user, account, 'El URN de organización debe tener formato urn:li:organization:{id}.'));
  }
  if (!organizationUrn) organizationUrn = '';

  if (!name) {
    return renderHtml(c, views.accountFormPage(user, account, 'El nombre es obligatorio.'));
  }

  dbRunTenant(db, ctx, "UPDATE linkedin_accounts SET name = ?, status = ?, organization_urn = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?", [name, status, organizationUrn || null, id]);
  return c.redirect(`/admin/accounts/${id}`);
}));

// ABM de tenants del dueno (owner): solo user id=1 con tenant_id NULL; resto = 403.
// No hay borrado fisico: suspender corta el acceso y conserva los datos (src/tenants.ts).
function renderTenantsForbidden(c: any, user: any) {
  return renderHtml(c, renderPermissionDeniedPage(c, user), 403);
}

app.get('/admin/tenants', requireAuth(async (c, user) => {
  if (!getTenantContext(c).isOwner) return renderTenantsForbidden(c, user);
  const { message, isError } = readFlash(c);
  return renderHtml(c, views.tenantsPage(user, listTenants(), isError ? message : undefined, isError ? undefined : message, planByTenant(), countUsersByTenant()));
}));

app.get('/admin/tenants/new', requireAuth(async (c, user) => {
  if (!getTenantContext(c).isOwner) return renderTenantsForbidden(c, user);
  return renderHtml(c, views.tenantFormPage(user));
}));

app.post('/admin/tenants/new', requireAuth(async (c, user) => {
  if (!getTenantContext(c).isOwner) return renderTenantsForbidden(c, user);
  const body = await c.req.parseBody();
  const values = { name: String(body.name || ''), slug: String(body.slug || ''), partner_id: String(body.partner_id || '') };
  const result = createTenant(values);
  if (!result.ok) {
    return renderHtml(c, views.tenantFormPage(user, undefined, values, result.error), 400);
  }
  return c.redirect(`/admin/tenants?message=${encodeURIComponent(`Creaste el tenant "${values.name.trim()}". Ahora asignale usuarios desde Configurar → Usuarios para que puedan entrar.`)}`);
}));

app.get('/admin/tenants/:id/edit', requireAuth(async (c, user) => {
  if (!getTenantContext(c).isOwner) return renderTenantsForbidden(c, user);
  const tenant = getTenant(c.req.param('id'));
  if (!tenant) return c.notFound();
  return renderHtml(c, views.tenantFormPage(user, tenant));
}));

app.post('/admin/tenants/:id/edit', requireAuth(async (c, user) => {
  if (!getTenantContext(c).isOwner) return renderTenantsForbidden(c, user);
  const id = c.req.param('id');
  const tenant = getTenant(id);
  if (!tenant) return c.notFound();
  const body = await c.req.parseBody();
  const values = { name: String(body.name || ''), partner_id: String(body.partner_id || '') };
  const result = updateTenant(id, values);
  if (!result.ok) {
    return renderHtml(c, views.tenantFormPage(user, tenant, { ...tenant, ...values }, result.error), 400);
  }
  return c.redirect(`/admin/tenants?message=${encodeURIComponent(`Guardaste los cambios del tenant "${values.name.trim()}".`)}`);
}));

app.post('/admin/tenants/:id/suspend', requireAuth(withStepUp('tenant_suspend', async (c, user) => {
  if (!getTenantContext(c).isOwner) return renderTenantsForbidden(c, user);
  const id = c.req.param('id');
  const result = setTenantStatus(id, 'suspended');
  if (!result.ok) {
    return c.redirect(`/admin/tenants?message=${encodeURIComponent(result.error)}&error=1`);
  }
  return c.redirect(`/admin/tenants?message=${encodeURIComponent('Tenant suspendido: sus usuarios ya no pueden entrar. Los datos quedan guardados y podés reactivarlo cuando quieras.')}`);
})));

app.post('/admin/tenants/:id/reactivate', requireAuth(withStepUp('tenant_reactivate', async (c, user) => {
  if (!getTenantContext(c).isOwner) return renderTenantsForbidden(c, user);
  const id = c.req.param('id');
  const result = setTenantStatus(id, 'active');
  if (!result.ok) {
    return c.redirect(`/admin/tenants?message=${encodeURIComponent(result.error)}&error=1`);
  }
  return c.redirect(`/admin/tenants?message=${encodeURIComponent('Tenant reactivado: sus usuarios ya pueden entrar de nuevo.')}`);
})));

app.get('/admin/linkedin/products', requireAuth(async (c, user) => {
  if (user.role !== 'admin') return c.redirect('/admin');
  const products = getAllLinkedInApiProducts();
  const { message, isError } = readFlash(c);
  return renderHtml(c, views.linkedinProductsPage(user, products, message, isError));
}));

app.post('/admin/linkedin/products', requireAuth(async (c, user) => {
  if (user.role !== 'admin') return c.redirect('/admin');
  const body = await c.req.parseBody();
  createLinkedInApiProduct(
    String(body.product_name || '').trim(),
    (String(body.status || 'pending') as any),
    String(body.requested_at || '') || undefined,
    String(body.approved_at || '') || undefined,
    String(body.expires_at || '') || undefined,
    String(body.renewal_url || '').trim() || undefined,
    String(body.notes || '').trim() || undefined
  );
  return c.redirect('/admin/linkedin/products?message=Producto+agregado&error=0');
}));

app.post('/admin/linkedin/products/:id', requireAuth(async (c, user) => {
  if (user.role !== 'admin') return c.redirect('/admin');
  const id = idParam(c);
  const body = await c.req.parseBody();
  updateLinkedInApiProduct(id, {
    productName: String(body.product_name || '').trim() || undefined,
    status: (String(body.status || '') as any) || undefined,
    requestedAt: String(body.requested_at || '') || undefined,
    approvedAt: String(body.approved_at || '') || undefined,
    expiresAt: String(body.expires_at || '') || undefined,
    renewalUrl: String(body.renewal_url || '').trim() || undefined,
    notes: String(body.notes || '').trim() || undefined,
  });
  return c.redirect('/admin/linkedin/products?message=Producto+actualizado&error=0');
}));

app.post('/admin/linkedin/products/:id/delete', requireAuth(async (c, user) => {
  if (user.role !== 'admin') return c.redirect('/admin');
  const id = idParam(c);
  deleteLinkedInApiProduct(id);
  return c.redirect('/admin/linkedin/products?message=Producto+eliminado&error=0');
}));

// CW-110: bandeja de comentarios de LinkedIn (Comments API). HITL: cada
// respuesta u ocultamiento es un click manual del operador; nada es automático.
app.get('/admin/linkedin/comments', requireAuth(async (c, user) => {
  const accounts = dbAllTenant(db, getTenantContext(c), "SELECT * FROM linkedin_accounts WHERE status = 'active' ORDER BY created_at DESC");
  const accountId = c.req.query('account');
  const postUrn = (c.req.query('post') || '').trim();
  const { message, isError } = readFlash(c);

  let comments: any[] = [];
  let loadError: string | undefined;
  const account: any = accountId ? accounts.find((a: any) => String(a.id) === String(accountId)) : undefined;
  if (account && postUrn) {
    if (account.mock) {
      loadError = 'La cuenta de prueba (mock) no tiene comentarios reales. Conectá una cuenta de LinkedIn para usar la bandeja.';
    } else {
      const refresh = await refreshLinkedInAccountIfNeeded(account);
      if (refresh.error) {
        loadError = refresh.error;
      } else {
        try {
          comments = await listLinkedInComments(refresh.accessToken, postUrn);
        } catch (err: any) {
          loadError = err.message;
        }
      }
    }
  }

  return renderHtml(c, views.linkedinCommentsPage(user, accounts, {
    accountId: account ? String(account.id) : '',
    postUrn,
    comments,
    error: loadError || (isError ? message : undefined),
    success: !isError ? message : undefined,
  }));
}));

app.post('/admin/linkedin/comments/reply', requireAuth(async (c, _user) => {
  const body = await c.req.parseBody();
  const accountId = parseInt(String(body.account_id || '0'));
  const commentUrn = String(body.comment_urn || '').trim();
  const text = String(body.text || '').trim();
  const postUrn = String(body.post_urn || '').trim();
  const account: any = dbGetTenant(db, getTenantContext(c), 'SELECT * FROM linkedin_accounts WHERE id = ?', [accountId]);
  if (!account || account.status !== 'active' || account.mock) {
    return c.redirect(`/admin/linkedin/comments?account=${accountId}&post=${encodeURIComponent(postUrn)}&message=Cuenta+no+disponible+para+responder&error=1`);
  }
  const refresh = await refreshLinkedInAccountIfNeeded(account);
  if (refresh.error) {
    return c.redirect(`/admin/linkedin/comments?account=${accountId}&post=${encodeURIComponent(postUrn)}&message=${encodeURIComponent(refresh.error)}&error=1`);
  }
  try {
    await replyToLinkedInComment(refresh.accessToken, commentUrn, text);
    return c.redirect(`/admin/linkedin/comments?account=${accountId}&post=${encodeURIComponent(postUrn)}&message=Respuesta+publicada&error=0`);
  } catch (err: any) {
    return c.redirect(`/admin/linkedin/comments?account=${accountId}&post=${encodeURIComponent(postUrn)}&message=${encodeURIComponent(err.message)}&error=1`);
  }
}));

app.post('/admin/linkedin/comments/hide', requireAuth(async (c, _user) => {
  const body = await c.req.parseBody();
  const accountId = parseInt(String(body.account_id || '0'));
  const commentUrn = String(body.comment_urn || '').trim();
  const postUrn = String(body.post_urn || '').trim();
  const account: any = dbGetTenant(db, getTenantContext(c), 'SELECT * FROM linkedin_accounts WHERE id = ?', [accountId]);
  if (!account || account.status !== 'active' || account.mock) {
    return c.redirect(`/admin/linkedin/comments?account=${accountId}&post=${encodeURIComponent(postUrn)}&message=Cuenta+no+disponible&error=1`);
  }
  const refresh = await refreshLinkedInAccountIfNeeded(account);
  if (refresh.error) {
    return c.redirect(`/admin/linkedin/comments?account=${accountId}&post=${encodeURIComponent(postUrn)}&message=${encodeURIComponent(refresh.error)}&error=1`);
  }
  try {
    await hideLinkedInComment(refresh.accessToken, commentUrn);
    return c.redirect(`/admin/linkedin/comments?account=${accountId}&post=${encodeURIComponent(postUrn)}&message=Comentario+ocultado&error=0`);
  } catch (err: any) {
    return c.redirect(`/admin/linkedin/comments?account=${accountId}&post=${encodeURIComponent(postUrn)}&message=${encodeURIComponent(err.message)}&error=1`);
  }
}));

app.get('/admin/users', requireAuth(async (c, user) => {
  if (!hasPermission(user.id, 'users.manage')) return renderHtml(c, renderPermissionDeniedPage(c, user), 403);
  const users = getAllUsers().map(u => ({ ...u, role_ids: getUserRoles(u.id).map(r => r.id) }));
  const roles = getAllRoles();
  return renderHtml(c, views.usersPageWithRoles(user, users, roles));
}, 'users.manage'));

app.get('/admin/users/new', requireAuth(async (c, user) => {
  if (!hasPermission(user.id, 'users.manage')) return renderHtml(c, renderPermissionDeniedPage(c, user), 403);
  return renderHtml(c, await views.userFormPageWithRoles(user, getAllRoles()));
}, 'users.manage'));

app.get('/admin/users/:id', requireAuth(async (c, user) => {
  if (!hasPermission(user.id, 'users.manage')) return renderHtml(c, renderPermissionDeniedPage(c, user), 403);
  const id = idParam(c);
  const editUser = getUserById(id);
  if (!editUser) return c.notFound();
  const showQr = c.req.query('qr') === '1';
  const { message, isError } = readFlash(c);
  const userWithRoles = { ...editUser, role_ids: getUserRoles(id).map(r => r.id) };
  return renderHtml(c, await views.userFormPageWithRoles(user, getAllRoles(), userWithRoles, message, isError, showQr));
}, 'users.manage'));

app.post('/admin/users', requireAuth(async (c, user) => {
  if (!hasPermission(user.id, 'users.manage')) return renderHtml(c, renderPermissionDeniedPage(c, user), 403);
  const body = await c.req.parseBody();
  if (isHoneypotFilled(body as Record<string, unknown>)) {
    return renderHtml(c, await views.userFormPageWithRoles(user, getAllRoles(), undefined, 'Solicitud rechazada.', true));
  }
  const parsed = parseFormBody(body as Record<string, unknown>, createUserSchema);
  if (!parsed.success) {
    return renderHtml(c, await views.userFormPageWithRoles(user, getAllRoles(), undefined, parsed.errors.join('; '), true));
  }

  const { username, password, role_ids: roleIds } = parsed.data;

  if (getUserByUsername(username)) {
    return renderHtml(c, await views.userFormPageWithRoles(user, getAllRoles(), undefined, 'El usuario ya existe.', true));
  }

  try {
    const newUser = await createUser(username, password, 'editor', roleIds);
    audit(c, 'create', 'users', newUser.id, `Usuario ${username} creado`);
    return c.redirect(`/admin/users/${newUser.id}?qr=1`);
  } catch (err: any) {
    logger.error('[users] Error creating user:', err);
    return renderHtml(c, await views.userFormPageWithRoles(user, getAllRoles(), undefined, err.message || 'Error al crear el usuario.', true));
  }
}, 'users.manage'));

app.post('/admin/users/:id', requireAuth(async (c, user) => {
  if (!hasPermission(user.id, 'users.manage')) return renderHtml(c, renderPermissionDeniedPage(c, user), 403);
  const id = idParam(c);
  const editUser = getUserById(id);
  if (!editUser) return c.notFound();

  const body = await c.req.parseBody();
  if (isHoneypotFilled(body as Record<string, unknown>)) {
    const userWithRoles = { ...editUser, role_ids: getUserRoles(id).map(r => r.id) };
    return renderHtml(c, await views.userFormPageWithRoles(user, getAllRoles(), userWithRoles, 'Solicitud rechazada.', true));
  }
  const parsed = parseFormBody(body as Record<string, unknown>, updateUserSchema);
  if (!parsed.success) {
    const userWithRoles = { ...editUser, role_ids: getUserRoles(id).map(r => r.id) };
    return renderHtml(c, await views.userFormPageWithRoles(user, getAllRoles(), userWithRoles, parsed.errors.join('; '), true));
  }

  const { password, role_ids: roleIds } = parsed.data;
  await updateUser(id, { password: password || undefined });
  setUserRoles(id, roleIds);
  audit(c, 'update', 'users', id, 'Roles y contraseña actualizados');
  return c.redirect('/admin/users');
}, 'users.manage'));

app.post('/admin/users/:id/delete', requireAuth(async (c, user) => {
  if (!hasPermission(user.id, 'users.manage')) return renderHtml(c, renderPermissionDeniedPage(c, user), 403);
  const id = idParam(c);
  if (id === user.id) {
    const users = getAllUsers().map(u => ({ ...u, role_ids: getUserRoles(u.id).map(r => r.id) }));
    return renderHtml(c, views.usersPageWithRoles(user, users, getAllRoles(), 'No podés eliminar tu propio usuario.', true));
  }
  deleteUser(id);
  audit(c, 'delete', 'users', id, 'Usuario eliminado');
  return c.redirect('/admin/users');
}, 'users.manage'));

app.post('/admin/users/:id/reset-2fa', requireAuth(async (c, user) => {
  if (!hasPermission(user.id, 'users.manage')) return renderHtml(c, renderPermissionDeniedPage(c, user), 403);
  const id = idParam(c);
  const editUser = getUserById(id);
  if (!editUser) return c.notFound();
  await updateUser(id, { totpSecret: PENDING_TOTP });
  // S9: también se borra el factor cifrado, el estado de intentos/grace y las
  // marcas de step-up del usuario (si las tiene).
  twofa.resetFactor(id);
  twofa.auditTwofa('2fa.reset', {
    actorId: user.id, actorUsername: user.username, tenantId: user.tenant_id,
    role: twofa.mapContractRole(user), result: 'ok', details: `admin-reset del 2FA de ${editUser.username} (id ${id})`,
    ip: getClientIp(c),
  });
  audit(c, 'reset_2fa', 'users', id, '2FA reseteado');
  return c.redirect('/admin/users');
}, 'users.manage'));

app.post('/admin/users/:id/test-2fa', requireAuth(async (c, user) => {
  if (!hasPermission(user.id, 'users.manage')) return renderHtml(c, renderPermissionDeniedPage(c, user), 403);
  const id = idParam(c);
  const editUser = getUserById(id);
  if (!editUser) return c.notFound();
  const body = await c.req.parseBody();
  const token = String(body.token || '');
  if (editUser.totp_secret === PENDING_TOTP) {
    return c.redirect(`/admin/users/${id}?message=${encodeURIComponent('El usuario todavía no configuró 2FA')}&error=1`);
  }
  const valid = verifyTOTP(token, editUser.totp_secret);
  return c.redirect(`/admin/users/${id}?message=${encodeURIComponent(valid ? 'Código 2FA válido' : 'Código 2FA inválido')}&error=${valid ? '0' : '1'}`);
}, 'users.manage'));

app.get('/admin/security/events', requireAuth(async (c, _user) => {
  if (!hasPermission(_user.id, 'system.admin')) {
    return c.json({ error: 'No tenés permiso para ver eventos de seguridad.' }, 403);
  }
  const limit = Math.min(500, parseInt(c.req.query('limit') || '100', 10));
  const offset = Math.max(0, parseInt(c.req.query('offset') || '0', 10));
  const events = getSecurityEvents(limit, offset);
  const total = countSecurityEvents();
  return c.json({ events, total, limit, offset });
}, 'system.admin'));

app.get('/admin/security', requireAuth(async (c, user) => {
  const message = c.req.query('message') || undefined;
  const isError = c.req.query('error') === '1';
  return renderHtml(
    c,
    views.securityDashboardPage(user, {
      lastReport: loadLastAuditReport(),
      allowlist: getAdminIpAllowlist(),
      bruteForceWindow: BRUTE_FORCE_WINDOW_MINUTES,
      bruteForceMaxFailures: BRUTE_FORCE_MAX_FAILURES,
      bruteForceBlockMinutes: BRUTE_FORCE_BLOCK_MINUTES,
      loginRateLimit: 10,
      adminRateLimit: 120,
      apiRateLimit: 300,
    }, message, isError)
  );
}, 'security.view'));

app.get('/admin/security/scan', requireAuth(async (c, user) => {
  const message = c.req.query('message') || undefined;
  const isError = c.req.query('error') === '1';
  const canManage = hasPermission(user.id, 'security.manage');
  return renderHtml(
    c,
    views.securityScanPage(user, { report: loadLastAuditReport(), canManage }, message, isError)
  );
}, 'security.view'));

app.post('/admin/security/scan/run', requireAuth(async (c, user) => {
  if (!hasPermission(user.id, 'security.manage')) {
    return renderHtml(c, renderPermissionDeniedPage(c, user), 403);
  }
  const fix = c.req.query('fix') === '1';
  try {
    const report = await runDependencyAudit({ fix });
    const severeCount = report.summary.critical + report.summary.high;
    if (severeCount > 0) {
      createNotification(
        'warning',
        'Vulnerabilidades detectadas',
        `Scan encontró ${report.summary.critical} críticas y ${report.summary.high} altas. Revisá /admin/security/scan.`,
        '/admin/security/scan'
      );
    }
    const msg = fix
      ? `Scan completado. ${report.summary.total} vulnerabilidades encontradas. Fix ${report.summary.fixApplied ? 'aplicado' : 'falló'}.`
      : `Scan completado. ${report.summary.total} vulnerabilidades encontradas.`;
    return c.redirect(`/admin/security/scan?message=${encodeURIComponent(msg)}&error=${severeCount > 0 ? '1' : '0'}`);
  } catch (err: any) {
    return c.redirect(`/admin/security/scan?message=${encodeURIComponent('Error al ejecutar scan: ' + err.message)}&error=1`);
  }
}, 'security.manage'));

app.get('/admin/profile', requireAuth(async (c, user) => {
  const { message, isError } = readFlash(c);
  return renderHtml(c, views.profilePage(user, message || undefined, isError));
}));

app.post('/admin/profile', requireAuth(async (c, user) => {
  const body = await c.req.parseBody();
  const parsed = parseFormBody(body as Record<string, unknown>, changePasswordSchema);
  if (!parsed.success) {
    return renderHtml(c, views.profilePage(user, parsed.errors.join('; '), true));
  }
  const { current_password, new_password } = parsed.data;
  const dbUser = getUserById(user.id);
  if (!dbUser) return c.notFound();
  const valid = await verifyPassword(current_password, dbUser.password_hash);
  if (!valid) {
    return renderHtml(c, views.profilePage(user, 'La contraseña actual es incorrecta', true));
  }
  try {
    await updateUser(user.id, { password: new_password });
    audit(c, 'change_password', 'users', user.id, 'Cambio de contraseña propio');
    return c.redirect('/admin/profile?message=' + encodeURIComponent('Contraseña actualizada') + '&error=0');
  } catch (err: any) {
    return renderHtml(c, views.profilePage(user, err.message || 'Error al cambiar la contraseña', true));
  }
}));

// === Roles and audit logs ===

app.get('/admin/roles', requireAuth(async (c, user) => {
  if (!hasPermission(user.id, 'roles.manage')) return renderHtml(c, renderPermissionDeniedPage(c, user), 403);
  const roles = getAllRoles();
  const permissions = getAllPermissions();
  const rolesWithPerms = roles.map(r => ({
    ...r,
    permission_ids: getRolePermissions(r.id).map(p => p.id),
  }));
  const { message, isError } = readFlash(c);
  return renderHtml(c, views.rolesPage(user, rolesWithPerms, permissions, message, isError));
}, 'roles.manage'));

app.get('/admin/roles/new', requireAuth(async (c, user) => {
  if (!hasPermission(user.id, 'roles.manage')) return renderHtml(c, renderPermissionDeniedPage(c, user), 403);
  return renderHtml(c, views.roleFormPage(user, getAllPermissions()));
}, 'roles.manage'));

app.get('/admin/roles/:id', requireAuth(async (c, user) => {
  if (!hasPermission(user.id, 'roles.manage')) return renderHtml(c, renderPermissionDeniedPage(c, user), 403);
  const id = idParam(c);
  const role = getRoleById(id);
  if (!role) return c.notFound();
  return renderHtml(c, views.roleFormPage(user, getAllPermissions(), { ...role, permission_ids: getRolePermissions(id).map(p => p.id) }));
}, 'roles.manage'));

app.post('/admin/roles', requireAuth(async (c, user) => {
  if (!hasPermission(user.id, 'roles.manage')) return renderHtml(c, renderPermissionDeniedPage(c, user), 403);
  const body = await c.req.parseBody();
  const name = String(body.name || '').trim();
  const description = String(body.description || '').trim();
  const permissionIds = (Array.isArray(body.permissions) ? body.permissions : body.permissions ? [body.permissions] : []).map((id: any) => parseInt(String(id))).filter((id: number) => !isNaN(id));
  if (!name) {
    return renderHtml(c, views.roleFormPage(user, getAllPermissions(), undefined, 'El nombre es obligatorio.', true));
  }
  const role = createRole(name, description);
  setRolePermissions(role.id, permissionIds);
  audit(c, 'create', 'roles', role.id, `Rol ${name} creado`);
  return c.redirect('/admin/roles');
}, 'roles.manage'));

app.post('/admin/roles/:id', requireAuth(async (c, user) => {
  if (!hasPermission(user.id, 'roles.manage')) return renderHtml(c, renderPermissionDeniedPage(c, user), 403);
  const id = idParam(c);
  const role = getRoleById(id);
  if (!role) return c.notFound();
  if (role.is_default) return c.redirect('/admin/roles?message=No+se+puede+editar+un+rol+predeterminado&error=1');
  const body = await c.req.parseBody();
  const name = String(body.name || '').trim();
  const description = String(body.description || '').trim();
  const permissionIds = (Array.isArray(body.permissions) ? body.permissions : body.permissions ? [body.permissions] : []).map((pid: any) => parseInt(String(pid))).filter((pid: number) => !isNaN(pid));
  if (!name) {
    return renderHtml(c, views.roleFormPage(user, getAllPermissions(), { ...role, permission_ids: getRolePermissions(id).map(p => p.id) }, 'El nombre es obligatorio.', true));
  }
  updateRole(id, name, description);
  setRolePermissions(id, permissionIds);
  audit(c, 'update', 'roles', id, `Rol ${name} actualizado`);
  return c.redirect('/admin/roles');
}, 'roles.manage'));

app.post('/admin/roles/:id/delete', requireAuth(async (c, user) => {
  if (!hasPermission(user.id, 'roles.manage')) return renderHtml(c, renderPermissionDeniedPage(c, user), 403);
  const id = idParam(c);
  const role = getRoleById(id);
  if (role?.is_default) return c.redirect('/admin/roles?message=No+se+puede+eliminar+un+rol+predeterminado&error=1');
  deleteRole(id);
  audit(c, 'delete', 'roles', id, 'Rol eliminado');
  return c.redirect('/admin/roles');
}, 'roles.manage'));

app.get('/admin/audit-logs', requireAuth(async (c, user) => {
  if (!hasPermission(user.id, 'users.manage')) return renderHtml(c, renderPermissionDeniedPage(c, user), 403);
  const logs = getAuditLogs(200);
  return renderHtml(c, views.auditLogsPage(user, logs));
}, 'users.manage'));

app.get('/admin/prompts', requireAuth(async (c, user) => {
  const prompts = getAllPrompts();
  return renderHtml(c, views.promptsPage(user, prompts));
}, 'prompts.edit'));

app.get('/admin/prompts/new', requireAuth(async (c, user) => {
  return renderHtml(c, views.promptFormPage(user));
}, 'prompts.edit'));

// === Prompt maestro de imágenes ===

const IMAGE_MASTER_NAMES = ['image_master', 'image_edit_master'];

function getImageMasterPromptOrDefault(name: string): any {
  return getPromptByName(name) || {
    id: 0,
    name,
    content: '',
    category: 'image',
    is_default: 0,
    is_active: 1,
    created_at: '',
    updated_at: '',
  };
}

app.get('/admin/prompts/image-master', requireAuth((c, user) => {
  const name = IMAGE_MASTER_NAMES.includes(String(c.req.query('name') || '')) ? String(c.req.query('name')) : 'image_master';
  const prompt = getImageMasterPromptOrDefault(name);
  const references = getImagePromptReferences(name);
  const { message, isError } = readFlash(c);
  return renderHtml(c, views.imageMasterPromptPage(user, prompt as any, references, getBrand(), name as any, message, isError));
}, 'prompts.edit'));

app.post('/admin/prompts/image-master', requireOwner(async (c, _user) => {
  const body = await c.req.parseBody();
  const content = String(body.content || '');
  const name = IMAGE_MASTER_NAMES.includes(String(body.name || '')) ? String(body.name) : 'image_master';
  const existing = getPromptByName(name);
  if (existing) {
    updatePrompt(existing.id, name, content, false, true, 'image');
  } else {
    createPrompt(name, content, false, 'image');
  }
  return c.redirect(`/admin/prompts/image-master?name=${encodeURIComponent(name)}&message=${encodeURIComponent('Prompt guardado')}`);
}, 'prompts.edit'));

app.post('/admin/prompts/image-master/references', requireOwner(async (c, _user) => {
  const body = await c.req.parseBody();
  const file = body.reference as File | undefined;
  const description = String(body.description || '');
  const name = IMAGE_MASTER_NAMES.includes(String(body.name || '')) ? String(body.name) : 'image_master';
  if (!file || !(file instanceof File)) {
    return c.redirect(`/admin/prompts/image-master?name=${encodeURIComponent(name)}&message=${encodeURIComponent('No se envió imagen')}&error=1`);
  }
  // Hardening: size cap + magic-byte re-verification. The stored extension is
  // derived from the sniffed MIME type, never from the original filename.
  if (file.size > 5 * 1024 * 1024) {
    return c.redirect(`/admin/prompts/image-master?name=${encodeURIComponent(name)}&message=${encodeURIComponent('Imagen muy grande (máximo 5 MB)')}&error=1`);
  }
  const buffer = Buffer.from(await file.arrayBuffer());
  const sniffed = sniffImageMime(buffer);
  if (!sniffed) {
    return c.redirect(`/admin/prompts/image-master?name=${encodeURIComponent(name)}&message=${encodeURIComponent('El archivo no es una imagen válida')}&error=1`);
  }
  const extByMime: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/gif': 'gif', 'image/webp': 'webp' };
  const refDir = ensureImagePromptReferencesDir();
  const safeName = `${Date.now()}-${Math.random().toString(36).slice(2, 10)}.${extByMime[sniffed]}`;
  const filePath = resolve(refDir, safeName);
  await Bun.write(filePath, buffer);
  createImagePromptReference(safeName, file.name, description, 0, name);
  return c.redirect(`/admin/prompts/image-master?name=${encodeURIComponent(name)}&message=${encodeURIComponent('Referencia subida')}`);
}, 'prompts.edit'));

app.post('/admin/prompts/image-master/references/:id/delete', requireOwner(async (c, _user) => {
  const id = idParam(c);
  const ref = getImagePromptReferenceById(id);
  const name = ref && IMAGE_MASTER_NAMES.includes(ref.prompt_name) ? ref.prompt_name : 'image_master';
  if (ref) {
    const filePath = resolve(ensureImagePromptReferencesDir(), ref.filename);
    try { if (existsSync(filePath)) unlinkSync(filePath); } catch {}
    deleteImagePromptReference(id);
  }
  return c.redirect(`/admin/prompts/image-master?name=${encodeURIComponent(name)}&message=${encodeURIComponent('Referencia eliminada')}`);
}, 'prompts.edit'));

app.get('/admin/prompts/:id', requireAuth(async (c, user) => {
  const id = idParam(c);
  const prompt = getPromptById(id);
  if (!prompt) return c.notFound();
  return renderHtml(c, views.promptFormPage(user, prompt));
}, 'prompts.edit'));

const VALID_PROMPT_TYPES: PromptType[] = ['text', 'system_master', 'community_master', 'image_master', 'image_edit_master', 'video_master', 'audio_master'];

function parsePromptType(value: unknown): PromptType {
  const type = String(value || 'text').trim();
  return VALID_PROMPT_TYPES.includes(type as PromptType) ? (type as PromptType) : 'text';
}

function parseQualityOptionsJSON(body: Record<string, unknown>): string {
  const raw = body.quality_options;
  const checked = Array.isArray(raw) ? raw.map(String) : raw ? [String(raw)] : [];
  const options: Record<string, boolean> = {};
  for (const def of QUALITY_OPTION_DEFINITIONS) {
    options[def.key] = checked.includes(def.key);
  }
  return JSON.stringify(options);
}

app.post('/admin/api/prompts/generate-from-url', requireOwner(async (c) => {
  let body: any;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ success: false, error: 'Cuerpo inválido' }, 400);
  }
  const url = String(body.url || '').trim();
  const promptType = String(body.type || 'system_master').trim();
  if (!url) {
    return c.json({ success: false, error: 'URL requerida' }, 400);
  }
  const result = await generatePromptFromUrl(url, promptType);
  // Defensa SSRF / anti-inyeccion: rechazos forenses van con 400 explicito.
  return c.json(result, result.success ? 200 : result.blocked ? 400 : 200);
}, 'prompts.edit'));

app.post('/admin/prompts', requireOwner(async (c, user) => {
  const body = await c.req.parseBody();
  const name = String(body.name || '').trim();
  const content = String(body.content || '').trim();
  const category = String(body.category || 'system').trim();
  const type = parsePromptType(body.type);
  const isDefault = String(body.is_default || '') === 'on';
  const qualityOptionsJSON = parseQualityOptionsJSON(body as Record<string, unknown>);

  if (!name || !content) {
    return renderHtml(c, views.promptFormPage(user, undefined, 'Nombre y contenido son obligatorios.', true));
  }

  createPrompt(name, content, isDefault, category, type, qualityOptionsJSON);
  remember('master_prompt', `${name}\n\n${content.slice(0, 2000)}`, { name, category, type, isDefault }).catch(() => {});
  return c.redirect('/admin/prompts');
}, 'prompts.edit'));

app.post('/admin/prompts/:id', requireOwner(async (c, user) => {
  const id = idParam(c);
  const prompt = getPromptById(id);
  if (!prompt) return c.notFound();

  const body = await c.req.parseBody();
  const name = String(body.name || '').trim();
  const content = String(body.content || '').trim();
  const category = String(body.category || 'system').trim();
  const type = parsePromptType(body.type);
  const isDefault = String(body.is_default || '') === 'on';
  const isActive = String(body.is_active || '') === 'on';
  const qualityOptionsJSON = parseQualityOptionsJSON(body as Record<string, unknown>);

  if (!name || !content) {
    return renderHtml(c, views.promptFormPage(user, prompt, 'Nombre y contenido son obligatorios.', true));
  }

  updatePrompt(id, name, content, isDefault, isActive, category, type, qualityOptionsJSON);
  remember('master_prompt', `${name}\n\n${content.slice(0, 2000)}`, { name, category, type, isDefault, promptId: id }).catch(() => {});
  return c.redirect('/admin/prompts');
}, 'prompts.edit'));

app.post('/admin/prompts/:id/delete', requireOwner(async (c, _user) => {
  const id = idParam(c);
  deletePrompt(id);
  return c.redirect('/admin/prompts');
}, 'prompts.edit'));

app.get('/admin/phrases-to-avoid', requireAuth(async (c, user) => {
  const phrases = getAllPhrasesToAvoid();
  const { message, isError } = readFlash(c);
  return renderHtml(c, views.phrasesToAvoidPage(user, phrases, message || undefined, isError));
}, 'prompts.view'));

app.post('/admin/phrases-to-avoid', requireAuth(async (c, user) => {
  const body = await c.req.parseBody();
  const phrase = String(body.phrase || '').trim();
  const category = String(body.category || 'custom').trim();
  if (!phrase) {
    return renderHtml(c, views.phrasesToAvoidPage(user, getAllPhrasesToAvoid(), 'La frase es obligatoria.', true));
  }
  createPhraseToAvoid(phrase, category);
  return c.redirect('/admin/phrases-to-avoid?message=Frase agregada');
}, 'prompts.edit'));

app.post('/admin/phrases-to-avoid/:id', requireAuth(async (c, user) => {
  const id = idParam(c);
  const body = await c.req.parseBody();
  const phrase = String(body.phrase || '').trim();
  const category = String(body.category || 'custom').trim();
  const isActive = String(body.is_active || '') === 'on';
  if (!phrase) {
    return renderHtml(c, views.phrasesToAvoidPage(user, getAllPhrasesToAvoid(), 'La frase es obligatoria.', true));
  }
  updatePhraseToAvoid(id, { phrase, category, isActive });
  return c.redirect('/admin/phrases-to-avoid?message=Frase actualizada');
}, 'prompts.edit'));

app.post('/admin/phrases-to-avoid/:id/delete', requireAuth(async (c, _user) => {
  const id = idParam(c);
  deletePhraseToAvoid(id);
  return c.redirect('/admin/phrases-to-avoid?message=Frase+eliminada');
}, 'prompts.edit'));

// === Knowledge base + prompt factory API (brand KB, sources, factory, versions) ===
app.route('/admin/api/knowledge', createKnowledgeRoutes(requireAuth));

app.get('/admin/knowledge', requireAuth(async (c, user) => {
  return renderHtml(c, renderKnowledgePage(user));
}, 'prompts.view'));

app.route('/admin/api/knowledge/connectors', createConnectorRoutes(requireAuth));

app.get('/admin/knowledge/connectors', requireAuth(async (c, user) => {
  return renderHtml(c, renderConnectorsPage(user, listKnowledgeConnectors()));
}, 'prompts.view'));

app.route('/admin/knowledge/graph', createGraphragRoutes(requireAuth));

app.route('/admin/evals', createEvalsRoutes(requireAuth));

app.route('/admin/observability', createObservabilityRoutes(requireAuth));

app.route('/admin/settings/llm-adapters', createLoraAdapterRoutes(requireAuth));

// Public embeddable chat widget (website clients): GET /embed.js + POST /api/embed/chat.
registerEmbedRoutes(app);

app.post('/admin/accounts/:id/test', requireAuth(async (c, _user) => {
  const id = idParam(c);
  // S1 piloto: la cuenta debe pertenecer al tenant (fail-closed).
  const ctx = getTenantContext(c);
  const account = dbGetTenant<any>(db, ctx, 'SELECT * FROM linkedin_accounts WHERE id = ?', [id]);
  if (!account) {
    if (belongsToOtherTenant(db, ctx, 'linkedin_accounts', id)) {
      return c.json({ error: 'No tenés permiso para realizar esta acción.' }, 403);
    }
    return c.notFound();
  }

  const result = await testLinkedInConnection(account.account_type, account);
  if (result.success) {
    dbRunTenant(db, ctx, "UPDATE linkedin_accounts SET status = 'active', name = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?", [account.name, id]);
  } else {
    dbRunTenant(db, ctx, "UPDATE linkedin_accounts SET status = 'expired', updated_at = CURRENT_TIMESTAMP WHERE id = ?", [id]);
  }
  const message = formatTestResult(result.success, result.message, result.error);
  return c.redirect(`/admin/accounts?message=${encodeURIComponent(message)}&error=${result.success ? '0' : '1'}`);
}));

app.get('/admin/accounts/linkedin/diagnostics', requireAuth(async (c, user) => {
  const accounts = db.prepare('SELECT * FROM linkedin_accounts ORDER BY account_type, name').all() as any[];
  const recentErrors = db.prepare(`
    SELECT channel, error_message, created_at
    FROM publications
    WHERE error_message IS NOT NULL AND error_message != ''
      AND channel LIKE 'linkedin%'
    ORDER BY created_at DESC
    LIMIT 10
  `).all() as any[];
  const products = getAllLinkedInApiProducts();
  const { message, isError } = readFlash(c);
  // CW-LinkedIn apps: mostrar el estado real (settings del wizard > env).
  const linkedinCfg = {
    personal: getLinkedInAppConfig('personal'),
    page: getLinkedInAppConfig('page'),
    community: getLinkedInAppConfig('community'),
  };
  return renderHtml(c, views.linkedinDiagnosticsPage(user, linkedinCfg, accounts, products, recentErrors, isError ? message : undefined, isError ? undefined : message));
}));

app.post('/admin/accounts/linkedin/diagnostics/test', requireAuth(async (c, _user) => {
  const body = await c.req.parseBody();
  const type = String(body.type || '') as 'personal' | 'page' | 'community';
  const id = body.id ? parseInt(String(body.id), 10) : null;

  if (id) {
    const account = db.prepare('SELECT * FROM linkedin_accounts WHERE id = ?').get(id) as any;
    if (!account) {
      return c.redirect('/admin/accounts/linkedin/diagnostics?message=Cuenta+no+encontrada&error=1');
    }
    const result = await testLinkedInConnection(account.account_type, account);
    if (result.success) {
      db.prepare("UPDATE linkedin_accounts SET status = 'active', updated_at = CURRENT_TIMESTAMP WHERE id = ?").run(id);
    } else {
      db.prepare("UPDATE linkedin_accounts SET status = 'expired', updated_at = CURRENT_TIMESTAMP WHERE id = ?").run(id);
    }
    const message = formatTestResult(result.success, `${account.name}: ${result.message}`, result.error);
    return c.redirect(`/admin/accounts/linkedin/diagnostics?message=${encodeURIComponent(message)}&error=${result.success ? '0' : '1'}`);
  }

  // Test the app without a linked account: only verify configured credentials.
  if (type !== 'personal' && type !== 'page' && type !== 'community') {
    return c.redirect(`/admin/accounts/linkedin/diagnostics?message=${encodeURIComponent(formatTestResult(false, 'Tipo de app inválido', 'Type debe ser personal, page o community'))}&error=1`);
  }
  const cfg = getLinkedInAppConfig(type);
  if (!cfg.clientId || !cfg.clientSecret) {
    return c.redirect(`/admin/accounts/linkedin/diagnostics?message=${encodeURIComponent(formatTestResult(false, `App ${type} no configurada`, 'Faltan LINKEDIN_*_CLIENT_ID / CLIENT_SECRET'))}&error=1`);
  }
  const message = formatTestResult(true, `App ${type} configurada · client_id=${cfg.clientId.slice(0, 6)}…`);
  return c.redirect(`/admin/accounts/linkedin/diagnostics?message=${encodeURIComponent(message)}&error=0`);
}));

app.post('/admin/accounts/:id/delete', requireAuth(async (c, _user) => {
  const id = idParam(c);
  // S1 piloto: solo se borra si la cuenta pertenece al tenant (fail-closed).
  const ctx = getTenantContext(c);
  const result = dbRunTenant(db, ctx, 'DELETE FROM linkedin_accounts WHERE id = ?', [id]);
  if (result.changes === 0 && belongsToOtherTenant(db, ctx, 'linkedin_accounts', id)) {
    return c.json({ error: 'No tenés permiso para realizar esta acción.' }, 403);
  }
  return c.redirect('/admin/accounts');
}));

app.get('/admin/linkedin/connect/:type', requireAuth(async (c, _user) => {
  const type = c.req.param('type') as 'personal' | 'page' | 'community';
  if (type !== 'personal' && type !== 'page' && type !== 'community') return c.notFound();

  const state = crypto.randomUUID();
  setCookie(c, 'linkedin_state', state, { path: '/', maxAge: 600, httpOnly: true, sameSite: 'Lax' });
  setCookie(c, 'linkedin_type', type, { path: '/', maxAge: 600, httpOnly: true, sameSite: 'Lax' });
  return c.redirect(getLinkedInAuthUrl(type, state));
}));

app.get('/admin/linkedin/callback', requireAuth(async (c, user) => {
  const code = c.req.query('code');
  const state = c.req.query('state');
  const savedState = getCookie(c, 'linkedin_state');
  const error = c.req.query('error');
  const errorDescription = c.req.query('error_description');

  logger.info('[LinkedIn callback personal]', { code: code ? 'present' : 'missing', state, savedState, error, errorDescription });

  if (error) {
    return renderHtml(c, views.accountsPage(user, [], `LinkedIn error: ${error} - ${errorDescription || 'sin descripción'}`));
  }

  if (!code || state !== savedState) {
    return renderHtml(c, views.accountsPage(user, [], `Error de autenticación con LinkedIn. code=${code ? 'ok' : 'missing'}, state=${state === savedState ? 'ok' : 'mismatch'}`));
  }

  try {
    const tokens = await exchangeCodeForToken('personal', code);
    if (!tokens) throw new Error('No tokens received');

    const profile = await getLinkedInProfile(tokens.access_token);

    createLinkedInAccount(
      profile.name,
      'personal',
      profile.id,
      profile.profileUrl || '',
      tokens.access_token,
      tokens.refresh_token || '',
      new Date(Date.now() + (tokens.expires_in || 3600) * 1000).toISOString(),
      'openid profile email w_member_social',
      user.tenant_id || undefined
    );

    deleteCookie(c, 'linkedin_state', { path: '/' });
    deleteCookie(c, 'linkedin_type', { path: '/' });
    return c.redirect('/admin/accounts');
  } catch (err: any) {
    logger.error('[LinkedIn callback personal error]', err.message);
    return renderHtml(c, views.accountsPage(user, [], err.message));
  }
}));

app.get('/admin/linkedin/page-callback', requireAuth(async (c, user) => {
  const code = c.req.query('code');
  const state = c.req.query('state');
  const savedState = getCookie(c, 'linkedin_state');
  const savedType = getCookie(c, 'linkedin_type') as 'page' | 'community' | undefined;
  const error = c.req.query('error');
  const errorDescription = c.req.query('error_description');

  logger.info('[LinkedIn callback page/community]', { type: savedType, code: code ? 'present' : 'missing', state, savedState, error, errorDescription });

  if (error) {
    return renderHtml(c, views.accountsPage(user, [], `LinkedIn error: ${error} - ${errorDescription || 'sin descripción'}`));
  }

  if (!code || state !== savedState) {
    return renderHtml(c, views.accountsPage(user, [], `Error de autenticación con LinkedIn. code=${code ? 'ok' : 'missing'}, state=${state === savedState ? 'ok' : 'mismatch'}`));
  }

  // If the user started a community connection but the app shares the page callback,
  // detect the real type from the cookie and connect as community.
  const isCommunity = savedType === 'community';
  const type = isCommunity ? 'community' : 'page';
  const accountType = isCommunity ? 'community' : 'page';
  const scopes = isCommunity
    ? 'openid profile email r_member_social r_organization_social'
    : 'openid profile email w_member_social w_organization_social';

  try {
    const tokens = await exchangeCodeForToken(type, code);
    if (!tokens) throw new Error('No tokens received');

    const profile = await getLinkedInProfile(tokens.access_token);

    // Community API is read-only: link to the authorizing profile.
    if (isCommunity) {
      createLinkedInAccount(
        profile.name,
        'community',
        profile.id,
        profile.profileUrl || '',
        tokens.access_token,
        tokens.refresh_token || '',
        new Date(Date.now() + (tokens.expires_in || 3600) * 1000).toISOString(),
        scopes,
        user.tenant_id || undefined
      );

      deleteCookie(c, 'linkedin_state', { path: '/' });
      deleteCookie(c, 'linkedin_type', { path: '/' });
      return c.redirect('/admin/accounts');
    }

    // For a company page we must pick the managed organization.
    const organizations = await fetchLinkedInOrganizations(tokens.access_token);
    if (!organizations.length) {
      return renderHtml(c, views.accountsPage(user, [], 'La cuenta de LinkedIn no administra ninguna página empresa. Asegurate de tener rol ADMINISTRATOR en la organización y de que la app tenga el producto Share on LinkedIn.'));
    }

    // With a single organization, link it directly.
    if (organizations.length === 1) {
      const org = organizations[0];
      createLinkedInAccount(
        org.name,
        'page',
        profile.id,
        profile.profileUrl || '',
        tokens.access_token,
        tokens.refresh_token || '',
        new Date(Date.now() + (tokens.expires_in || 3600) * 1000).toISOString(),
        scopes,
        org.urn,
        user.tenant_id || undefined
      );

      deleteCookie(c, 'linkedin_state', { path: '/' });
      deleteCookie(c, 'linkedin_type', { path: '/' });
      return c.redirect('/admin/accounts');
    }

    // Multiple organizations: show a selection page.
    const bundle = encodeLinkedInPageBundle(tokens, profile);
    return renderHtml(c, views.linkedinPageSelectPage(user, organizations, bundle));
  } catch (err: any) {
    logger.error('[LinkedIn callback page/community error]', err.message);
    return renderHtml(c, views.accountsPage(user, [], err.message));
  }
}));

app.get('/admin/linkedin/page-select', requireAuth(async (c, user) => {
  const bundle = c.req.query('bundle') || '';
  const parsed = decodeLinkedInPageBundle(bundle);
  if (!parsed) {
    return renderHtml(c, views.accountsPage(user, [], 'El enlace de selección de página expiró. Volvé a conectar la cuenta de empresa.'));
  }
  try {
    const organizations = await fetchLinkedInOrganizations(parsed.access_token);
    if (!organizations.length) {
      return renderHtml(c, views.accountsPage(user, [], 'La cuenta de LinkedIn no administra ninguna página empresa.'));
    }
    return renderHtml(c, views.linkedinPageSelectPage(user, organizations, bundle));
  } catch (err: any) {
    return renderHtml(c, views.accountsPage(user, [], 'Error al cargar organizaciones: ' + err.message));
  }
}));

app.post('/admin/linkedin/page-select', requireAuth(async (c, user) => {
  const body = await c.req.parseBody();
  const bundle = String(body.bundle || '');
  const organizationUrn = String(body.organization_urn || '');
  const parsed = decodeLinkedInPageBundle(bundle);

  if (!parsed || !organizationUrn) {
    return renderHtml(c, views.accountsPage(user, [], 'Datos incompletos o enlace expirado. Volvé a conectar la cuenta de empresa.'));
  }

  try {
    const organizations = await fetchLinkedInOrganizations(parsed.access_token);
    const selected = organizations.find(o => o.urn === organizationUrn);
    if (!selected) {
      return renderHtml(c, views.accountsPage(user, [], 'La página seleccionada ya no está disponible para este usuario.'));
    }

    const scopes = 'openid profile email w_member_social w_organization_social';
    createLinkedInAccount(
      selected.name,
      'page',
      parsed.profile.id,
      parsed.profile.profileUrl || '',
      parsed.access_token,
      parsed.refresh_token || '',
      new Date(Date.now() + (parsed.expires_in || 3600) * 1000).toISOString(),
      scopes,
      selected.urn,
      user.tenant_id || undefined
    );

    deleteCookie(c, 'linkedin_state', { path: '/' });
    deleteCookie(c, 'linkedin_type', { path: '/' });
    return c.redirect('/admin/accounts');
  } catch (err: any) {
    logger.error('[LinkedIn page-select error]', err.message);
    return renderHtml(c, views.accountsPage(user, [], err.message));
  }
}));

app.get('/admin/linkedin/community-callback', requireAuth(async (c, user) => {
  const code = c.req.query('code');
  const state = c.req.query('state');
  const savedState = getCookie(c, 'linkedin_state');
  const error = c.req.query('error');
  const errorDescription = c.req.query('error_description');

  logger.info('[LinkedIn callback community]', { code: code ? 'present' : 'missing', state, savedState, error, errorDescription });

  if (error) {
    return renderHtml(c, views.accountsPage(user, [], `LinkedIn error: ${error} - ${errorDescription || 'sin descripción'}`));
  }

  if (!code || state !== savedState) {
    return renderHtml(c, views.accountsPage(user, [], `Error de autenticación con LinkedIn. code=${code ? 'ok' : 'missing'}, state=${state === savedState ? 'ok' : 'mismatch'}`));
  }

  try {
    const tokens = await exchangeCodeForToken('community', code);
    if (!tokens) throw new Error('No tokens received');

    const profile = await getLinkedInProfile(tokens.access_token);

    createLinkedInAccount(
      profile.name,
      'community',
      profile.id,
      profile.profileUrl || '',
      tokens.access_token,
      tokens.refresh_token || '',
      new Date(Date.now() + (tokens.expires_in || 3600) * 1000).toISOString(),
      'openid profile email r_member_social r_organization_social',
      user.tenant_id || undefined
    );

    deleteCookie(c, 'linkedin_state', { path: '/' });
    deleteCookie(c, 'linkedin_type', { path: '/' });
    return c.redirect('/admin/accounts');
  } catch (err: any) {
    logger.error('[LinkedIn callback community error]', err.message);
    return renderHtml(c, views.accountsPage(user, [], err.message));
  }
}));

// Guarda las credenciales de APP de LinkedIn (Client ID/Secret por tipo) desde
// el wizard. El secret vacío significa "no cambiar". Se persiste en
// app_settings (secret encriptado) y getLinkedInAppConfig lo lee con fallback
// a las env vars LINKEDIN_*.
app.post('/admin/settings/linkedin/app', requireAuth(async (c, _user) => {
  const body = await c.req.parseBody();
  const type = String(body.type || '') as 'personal' | 'page' | 'community';
  // Cuando el form viene de la página standalone /admin/settings/linkedin-app,
  // volvemos ahí; si no, seguimos yendo al paso 2 del wizard.
  const direct = String(body.return_to || '') === '/admin/settings/linkedin-app';
  const redirectTo = (query: string) => c.redirect(direct
    ? `/admin/settings/linkedin-app${query.replace(/^&/, '?')}`
    : `/admin/wizard/linkedin?step=2${query}`);

  if (type !== 'personal' && type !== 'page' && type !== 'community') {
    return redirectTo(`&error=${encodeURIComponent('Tipo de cuenta de LinkedIn inválido.')}`);
  }

  const clientId = String(body.client_id || '').trim();
  const clientSecret = String(body.client_secret || '').trim();
  if (!clientId && !clientSecret) {
    return redirectTo(`&error=${encodeURIComponent('Completá al menos el Client ID o el Client Secret.')}`);
  }

  if (clientId) setAppSetting(`linkedin_app_${type}_client_id`, clientId);
  if (clientSecret) setAppSetting(`linkedin_app_${type}_client_secret`, encryptSecretSafe(clientSecret));

  const label = { personal: 'perfil personal', page: 'página de empresa', community: 'Community API' }[type];
  return redirectTo(`&saved=1&message=${encodeURIComponent(`Credenciales de la app de LinkedIn (${label}) guardadas.`)}`);
}));

app.get('/admin/settings/linkedin-app', requireAuth(async (c, user) => {
  const { message, isError } = readFlash(c);
  return renderHtml(c, views.linkedinAppPage(user, message, isError));
}));

// === Twitter / X routes ===

app.get('/admin/twitter/connect', requireAuth(async (c, _user) => {
  const auth = await getTwitterAuthUrl();
  setCookie(c, 'twitter_verifier', auth.codeVerifier, { path: '/', maxAge: 600, httpOnly: true, sameSite: 'Lax' });
  setCookie(c, 'twitter_state', auth.state, { path: '/', maxAge: 600, httpOnly: true, sameSite: 'Lax' });
  return c.redirect(auth.url);
}));

app.get('/admin/twitter/callback', requireAuth(async (c, user) => {
  const code = c.req.query('code');
  const state = c.req.query('state');
  const savedState = getCookie(c, 'twitter_state');
  const codeVerifier = getCookie(c, 'twitter_verifier');
  const error = c.req.query('error');
  const errorDescription = c.req.query('error_description');

  logger.info('[Twitter callback]', { code: code ? 'present' : 'missing', state, savedState, verifier: codeVerifier ? 'present' : 'missing', error });

  if (error) {
    return renderHtml(c, views.twitterAccountsPage(user, [], `Twitter error: ${error} - ${errorDescription || 'sin descripción'}`));
  }

  if (!code || !codeVerifier || state !== savedState) {
    return renderHtml(c, views.twitterAccountsPage(user, [], `Error de autenticación con Twitter. code=${code ? 'ok' : 'missing'}, verifier=${codeVerifier ? 'ok' : 'missing'}, state=${state === savedState ? 'ok' : 'mismatch'}`));
  }

  try {
    const tokens = await exchangeTwitterCode(code, codeVerifier);
    if (!tokens.success) throw new Error(tokens.error || 'No tokens received');

    const expiresAt = tokens.expiresIn
      ? new Date(Date.now() + tokens.expiresIn * 1000).toISOString()
      : undefined;

    createTwitterAccount(
      tokens.name || tokens.username || 'Cuenta X',
      tokens.username || '',
      tokens.accessToken!,
      tokens.refreshToken,
      expiresAt
    );

    deleteCookie(c, 'twitter_state', { path: '/' });
    deleteCookie(c, 'twitter_verifier', { path: '/' });
    return c.redirect('/admin/twitter');
  } catch (err: any) {
    logger.error('[Twitter callback error]', err.message);
    return renderHtml(c, views.twitterAccountsPage(user, [], err.message));
  }
}));

app.get('/admin/twitter', requireAuth(async (c, user) => {
  const accounts = getAllTwitterAccounts();
  const { message, isError } = readFlash(c);
  return renderHtml(c, views.twitterAccountsPage(user, accounts, message, isError));
}));

app.get('/admin/twitter/:id', requireAuth(async (c, user) => {
  const id = idParam(c);
  const account = getTwitterAccountById(id);
  if (!account) return c.notFound();
  const { message, isError } = readFlash(c);
  return renderHtml(c, views.twitterAccountDetailPage(user, account, message, isError));
}));

app.post('/admin/twitter/:id/test', requireAuth(async (c, _user) => {
  const id = idParam(c);
  const account = getTwitterAccountById(id);
  if (!account) return c.notFound();

  try {
    const profile = await getTwitterProfile(account.access_token);
    if (!profile.success) throw new Error(profile.error);

    updateTwitterAccount(id, {
      name: profile.name || account.name,
      username: profile.username || account.username || undefined,
      status: 'active',
    });
    const message = formatTestResult(true, 'Cuenta activa: @' + (profile.username || account.username));
    return c.redirect(`/admin/twitter/${id}?message=${encodeURIComponent(message)}&error=0`);
  } catch (err: any) {
    updateTwitterAccount(id, { status: 'expired' });
    const message = formatTestResult(false, 'Error al validar la cuenta', err.message);
    return c.redirect(`/admin/twitter/${id}?message=${encodeURIComponent(message)}&error=1`);
  }
}));

app.post('/admin/twitter/:id/delete', requireAuth(async (c, _user) => {
  const id = idParam(c);
  deleteTwitterAccount(id);
  return c.redirect('/admin/twitter');
}));

// === Community Manager: listado unificado ===

app.get('/admin/community', requireAuth(async (c, user) => {
  const data = {
    linkedin: db.prepare("SELECT * FROM linkedin_accounts ORDER BY name").all(),
    twitter: getAllTwitterAccounts(),
    facebook: getAllFacebookAccounts(),
    instagram: getAllInstagramAccounts(),
    bluesky: getAllBlueskyAccounts(),
    tiktok: getAllTiktokAccounts(),
    pinterest: getAllPinterestAccounts(),
    google_business: getAllGoogleBusinessAccounts(),
    youtube: getAllYoutubeAccounts(),
    threads: getAllThreadsAccounts(),
    mastodon: getAllMastodonAccounts(),
    telegram: getAllTelegramAccounts(),
    reddit: getAllRedditAccounts(),
    twitch: getAllTwitchAccounts(),
  };
  const { message, isError } = readFlash(c);
  return renderHtml(c, views.communityPage(user, data, message, isError));
}));

// === Facebook routes ===

app.get('/admin/facebook/connect', requireAuth(async (c, _user) => {
  const state = crypto.randomUUID();
  setCookie(c, 'facebook_state', state, { path: '/', maxAge: 600, httpOnly: true, sameSite: 'Lax' });
  return c.redirect(getFacebookAuthUrl(state));
}));

app.get('/admin/facebook/callback', requireAuth(async (c, user) => {
  const code = c.req.query('code');
  const state = c.req.query('state');
  const savedState = getCookie(c, 'facebook_state');
  if (!code || state !== savedState) {
    return renderHtml(c, views.facebookAccountsPage(user, [], 'Error de autenticación con Facebook'));
  }
  const exchange = await exchangeFacebookCode(code);
  if (!exchange.success) {
    return renderHtml(c, views.facebookAccountsPage(user, [], exchange.error));
  }
  const longLived = await getLongLivedFacebookToken(exchange.accessToken!);
  const userToken = longLived.success ? longLived.accessToken : exchange.accessToken;
  const pages = await listFacebookPages(userToken!);
  if (!pages.success || !pages.pages?.length) {
    createFacebookAccount({ name: 'Facebook (sin páginas)', userAccessToken: userToken, status: 'inactive' });
  } else {
    for (const page of pages.pages) {
      createFacebookAccount({
        name: page.name,
        pageId: page.id,
        pageAccessToken: page.access_token,
        userAccessToken: userToken,
        scopes: config.facebook.scope,
      });
    }
  }
  deleteCookie(c, 'facebook_state', { path: '/' });
  return c.redirect('/admin/facebook');
}));

app.get('/admin/facebook', requireAuth(async (c, user) => {
  const accounts = getAllFacebookAccounts();
  const { message, isError } = readFlash(c);
  return renderHtml(c, views.facebookAccountsPage(user, accounts, message, isError));
}));

app.get('/admin/facebook/:id', requireAuth(async (c, user) => {
  const id = idParam(c);
  const account = getFacebookAccountById(id);
  if (!account) return c.notFound();
  const { message, isError } = readFlash(c);
  return renderHtml(c, views.facebookAccountDetailPage(user, account, message, isError));
}));

app.post('/admin/facebook/:id/test', requireAuth(async (c, _user) => {
  const id = idParam(c);
  const account = getFacebookAccountById(id);
  if (!account) return c.notFound();
  const refresh = await refreshFacebookAccount(account);
  if (!refresh.success) {
    updateFacebookAccount(id, { status: 'expired' });
    const message = formatTestResult(false, 'Error al validar la cuenta', refresh.error);
    return c.redirect(`/admin/facebook/${id}?message=${encodeURIComponent(message)}&error=1`);
  }
  const profile = await getFacebookPageMetrics(account);
  updateFacebookAccount(id, {
    user_access_token: refresh.userAccessToken,
    page_access_token: refresh.pageAccessToken,
    status: profile.success ? 'active' : 'expired',
  });
  const message = profile.success
    ? formatTestResult(true, 'Cuenta activa')
    : formatTestResult(false, 'Token válido pero no se pudieron leer métricas', profile.error);
  return c.redirect(`/admin/facebook/${id}?message=${encodeURIComponent(message)}&error=${profile.success ? '0' : '1'}`);
}));

app.post('/admin/facebook/:id/delete', requireAuth(async (c, _user) => {
  const id = idParam(c);
  deleteFacebookAccount(id);
  return c.redirect('/admin/facebook');
}));

// === Instagram routes ===

app.get('/admin/instagram/connect', requireAuth(async (c, _user) => {
  const state = crypto.randomUUID();
  setCookie(c, 'instagram_state', state, { path: '/', maxAge: 600, httpOnly: true, sameSite: 'Lax' });
  return c.redirect(getInstagramAuthUrl(state));
}));

app.get('/admin/instagram/callback', requireAuth(async (c, user) => {
  const code = c.req.query('code');
  const state = c.req.query('state');
  const savedState = getCookie(c, 'instagram_state');
  if (!code || state !== savedState) {
    return renderHtml(c, views.instagramAccountsPage(user, [], 'Error de autenticación con Instagram'));
  }
  const exchange = await exchangeInstagramCode(code);
  if (!exchange.success) {
    return renderHtml(c, views.instagramAccountsPage(user, [], exchange.error));
  }
  const igAccounts = await listInstagramBusinessAccounts(exchange.accessToken!);
  if (!igAccounts.success || !igAccounts.accounts?.length) {
    createInstagramAccount({ name: 'Instagram (sin cuentas business)', accessToken: exchange.accessToken, status: 'inactive' });
  } else {
    for (const acc of igAccounts.accounts) {
      createInstagramAccount({
        name: acc.username || acc.pageName,
        instagramId: acc.instagramId,
        pageId: acc.pageId,
        accessToken: acc.pageAccessToken,
      });
    }
  }
  deleteCookie(c, 'instagram_state', { path: '/' });
  return c.redirect('/admin/instagram');
}));

app.get('/admin/instagram', requireAuth(async (c, user) => {
  const accounts = getAllInstagramAccounts();
  const { message, isError } = readFlash(c);
  return renderHtml(c, views.instagramAccountsPage(user, accounts, message, isError));
}));

app.get('/admin/instagram/:id', requireAuth(async (c, user) => {
  const id = idParam(c);
  const account = getInstagramAccountById(id);
  if (!account) return c.notFound();
  const { message, isError } = readFlash(c);
  return renderHtml(c, views.instagramAccountDetailPage(user, account, message, isError));
}));

app.post('/admin/instagram/:id/test', requireAuth(async (c, _user) => {
  const id = idParam(c);
  const account = getInstagramAccountById(id);
  if (!account) return c.notFound();
  if (!account.instagram_id || !account.access_token) {
    const message = formatTestResult(false, 'Cuenta incompleta', 'Faltan datos de la cuenta de Instagram.');
    return c.redirect(`/admin/instagram/${id}?message=${encodeURIComponent(message)}&error=1`);
  }
  const profile = await getInstagramProfile(account.instagram_id, account.access_token);
  updateInstagramAccount(id, { status: profile.success ? 'active' : 'expired' });
  const message = profile.success
    ? formatTestResult(true, 'Cuenta activa: @' + (profile.username || ''))
    : formatTestResult(false, 'Error al validar la cuenta', profile.error);
  return c.redirect(`/admin/instagram/${id}?message=${encodeURIComponent(message)}&error=${profile.success ? '0' : '1'}`);
}));

app.post('/admin/instagram/:id/delete', requireAuth(async (c, _user) => {
  const id = idParam(c);
  deleteInstagramAccount(id);
  return c.redirect('/admin/instagram');
}));

// CW-187: exponer insights de audiencia. La UI vive en el detalle de la
// cuenta (/admin/instagram/:id, card "Audiencia"); este endpoint dispara la
// consulta a la Graph API y persiste el resultado en metadata.audienceInsights
// para la card, el best-time module y el estudio de contenido.
app.post('/admin/instagram/:id/insights/refresh', requireAuth(async (c, _user) => {
  const id = idParam(c);
  const account = getInstagramAccountById(id);
  if (!account) return c.notFound();
  const result = await refreshInstagramAudienceInsights(id);
  const message = result.success
    ? 'Insights de audiencia actualizados.'
    : `No se pudieron actualizar los insights: ${result.error || 'error desconocido'}`;
  return c.redirect(`/admin/instagram/${id}?message=${encodeURIComponent(message)}&error=${result.success ? '0' : '1'}`);
}, 'accounts.manage'));

// CW-126: bandeja de comentarios de Instagram (Graph API, scope
// instagram_manage_comments). Mismo patrón HITL que la bandeja CW-110 de
// LinkedIn: cada respuesta u ocultamiento es un click manual del operador;
// nada es automático.
app.get('/admin/instagram/comments', requireAuth(async (c, user) => {
  const accounts = getAllInstagramAccounts().filter((a: any) => a.status === 'active');
  const accountId = c.req.query('account');
  const mediaId = (c.req.query('media') || '').trim();
  const { message, isError } = readFlash(c);

  let media: any[] = [];
  let comments: any[] = [];
  let loadError: string | undefined;
  const account: any = accountId ? accounts.find((a: any) => String(a.id) === String(accountId)) : undefined;
  if (account) {
    if (!account.instagram_id || !account.access_token) {
      loadError = 'La cuenta no tiene Instagram ID o access token. Reconectala para moderar comentarios.';
    } else {
      try {
        media = await listInstagramMedia(account.access_token, account.instagram_id);
        if (mediaId) {
          comments = await listInstagramComments(account.access_token, mediaId);
        }
      } catch (err: any) {
        loadError = err.message;
      }
    }
  }

  return renderHtml(c, views.instagramCommentsPage(user, accounts, {
    accountId: account ? String(account.id) : '',
    media,
    mediaId,
    comments,
    error: loadError || (isError ? message : undefined),
    success: !isError ? message : undefined,
  }));
}));

app.post('/admin/instagram/comments/reply', requireAuth(async (c, _user) => {
  const body = await c.req.parseBody();
  const accountId = parseInt(String(body.account_id || '0'));
  const commentId = String(body.comment_id || '').trim();
  const message = String(body.message || '').trim();
  const mediaId = String(body.media_id || '').trim();
  const account: any = getInstagramAccountById(accountId);
  if (!account || account.status !== 'active' || !account.instagram_id || !account.access_token) {
    return c.redirect(`/admin/instagram/comments?account=${accountId}&media=${encodeURIComponent(mediaId)}&message=Cuenta+no+disponible+para+responder&error=1`);
  }
  try {
    await replyToInstagramComment(account.access_token, commentId, message);
    return c.redirect(`/admin/instagram/comments?account=${accountId}&media=${encodeURIComponent(mediaId)}&message=Respuesta+publicada&error=0`);
  } catch (err: any) {
    return c.redirect(`/admin/instagram/comments?account=${accountId}&media=${encodeURIComponent(mediaId)}&message=${encodeURIComponent(err.message)}&error=1`);
  }
}));

app.post('/admin/instagram/comments/hide', requireAuth(async (c, _user) => {
  const body = await c.req.parseBody();
  const accountId = parseInt(String(body.account_id || '0'));
  const commentId = String(body.comment_id || '').trim();
  const mediaId = String(body.media_id || '').trim();
  const account: any = getInstagramAccountById(accountId);
  if (!account || account.status !== 'active' || !account.instagram_id || !account.access_token) {
    return c.redirect(`/admin/instagram/comments?account=${accountId}&media=${encodeURIComponent(mediaId)}&message=Cuenta+no+disponible&error=1`);
  }
  try {
    await hideInstagramComment(account.access_token, commentId);
    return c.redirect(`/admin/instagram/comments?account=${accountId}&media=${encodeURIComponent(mediaId)}&message=Comentario+ocultado&error=0`);
  } catch (err: any) {
    return c.redirect(`/admin/instagram/comments?account=${accountId}&media=${encodeURIComponent(mediaId)}&message=${encodeURIComponent(err.message)}&error=1`);
  }
}));

// Estudio de contenido (modulo content_studio): grilla de habilidades de IA
// para generar contenido de redes con voz de marca. La pagina consulta las
// rutas API /admin/api/content-studio/* registradas mas abajo.
app.get('/admin/content-studio', requireAuth(async (c, user) => {
  const enabled = await hasFeatureForRequest('content_studio', c);
  // CW-191 unificación UX: con el módulo activo, el Estudio vive como tab del
  // centro omnicanal; apagado sigue mostrando el aviso de activación.
  if (enabled) return c.redirect('/admin/omni?tab=estudio');
  const instagramAccounts = getAllInstagramAccounts().filter((a: any) => a.status === 'active');
  return renderHtml(c, views.contentStudioPage(user, { enabled, instagramAccounts }));
}));

// Linter de caption (advisory): valida gancho, hashtags, longitud y voz de
// marca del tenant. Solo devuelve issues; nunca bloquea el guardado.
app.post('/admin/api/caption-lint', requireAuth(async (c, _user) => {
  let body: any = null;
  try { body = await c.req.json(); } catch { /* cuerpo vacio o invalido */ }
  const caption = String(body?.caption ?? '').slice(0, 10000);
  const tenantCtx = getTenantContext(c);
  const scope = tenantCtx.isOwner ? undefined : tenantCtx.tenantId ?? undefined;
  const profiles = listBrandVoiceProfiles(undefined, scope);
  const active = profiles.find(p => p.is_active) || profiles[0];
  const result = lintCaption(caption, { brandVoice: brandVoiceFromProfile(active) });
  return c.json(result);
}));

// === Content Studio routes ===
// Equipo de especialistas de IA para contenido de redes. Detras: playbooks en
// content-studio.ts que usan generateContent() (cadena de fallback real). El
// toggle content_studio viene apagado por default (DEFAULT_OFF_FEATURES).

// POST /admin/api/content-studio/run - ejecuta un playbook y persiste la corrida.
app.post('/admin/api/content-studio/run', requireAuth(async (c, _user) => {
  if (!isContentStudioEnabled() || !(await hasFeatureForRequest('content_studio', c))) {
    return c.json({ error: 'El módulo Content Studio no está activo.' }, 403);
  }
  let body: any = null;
  try { body = await c.req.json(); } catch { /* cuerpo vacio o invalido */ }
  const skillId = String(body?.skillId ?? '');
  if (!getContentStudioSkill(skillId)) {
    return c.json({ error: 'Skill desconocida. Elegí una de las 13 disponibles.' }, 400);
  }
  let accountId: number | null = null;
  if (body?.accountId != null && body.accountId !== '') {
    accountId = Math.floor(Number(body.accountId));
    if (!accountId || accountId <= 0) return c.json({ error: 'accountId inválido.' }, 400);
  }
  const tenantCtx = getTenantContext(c);
  try {
    const { run } = await runContentStudioSkill({
      skillId,
      accountId,
      brief: body?.brief != null ? String(body.brief) : undefined,
      tenantId: tenantIdForInsert(tenantCtx),
      tenantScope: tenantCtx.isOwner ? undefined : tenantCtx.tenantId ?? undefined,
    });
    if (run.status === 'failed') {
      return c.json({ error: run.error || 'La IA no generó contenido.' }, 502);
    }
    return c.json({ run: contentStudioRunToApi(run) }, 200);
  } catch (err) {
    if (err instanceof ContentStudioInputError) {
      return c.json({ error: err.message }, 400);
    }
    throw err;
  }
}));

// GET /admin/api/content-studio/history - corridas del tenant (el owner ve todo).
app.get('/admin/api/content-studio/history', requireAuth(async (c, _user) => {
  if (!isContentStudioEnabled() || !(await hasFeatureForRequest('content_studio', c))) {
    return c.json({ error: 'El módulo Content Studio no está activo.' }, 403);
  }
  const tenantCtx = getTenantContext(c);
  const scope = tenantCtx.isOwner ? undefined : tenantCtx.tenantId ?? undefined;
  const limitRaw = Math.floor(Number(c.req.query('limit') ?? '20'));
  const limit = Number.isFinite(limitRaw) && limitRaw > 0 ? Math.min(limitRaw, 100) : 20;
  return c.json({ runs: listContentStudioRuns(scope, limit).map(contentStudioRunToApi) });
}));

// POST /admin/api/content-studio/:id/to-draft - convierte la salida en borrador.
app.post('/admin/api/content-studio/:id/to-draft', requireAuth(async (c, _user) => {
  if (!isContentStudioEnabled() || !(await hasFeatureForRequest('content_studio', c))) {
    return c.json({ error: 'El módulo Content Studio no está activo.' }, 403);
  }
  const tenantCtx = getTenantContext(c);
  const scope = tenantCtx.isOwner ? undefined : tenantCtx.tenantId ?? undefined;
  const runId = Math.floor(Number(c.req.param('id')));
  if (!runId || runId <= 0) return c.json({ error: 'Corrida inválida.' }, 400);
  const run = getContentStudioRun(runId, scope);
  if (!run) return c.json({ error: 'Corrida no encontrada.' }, 404);
  const output = (run.output || '').trim();
  if (!output) return c.json({ error: 'La corrida no tiene contenido para convertir.' }, 400);
  const skill = getContentStudioSkill(run.skill_id);
  const draft = createManualDraft({
    title: `${skill?.label ?? 'Content Studio'} — Content Studio`,
    content: output,
    content_type: 'post',
    status: 'pending',
    tenantId: tenantIdForInsert(tenantCtx),
    network: 'instagram',
  });
  linkContentStudioRunDraft(run.id, draft.id);
  return c.json({ draftId: draft.id }, 200);
}));

// === Bluesky routes ===

app.get('/admin/bluesky/connect', requireAuth(async (c, user) => {
  return renderHtml(c, views.blueskyConnectPage(user));
}));

app.post('/admin/bluesky/connect', requireAuth(async (c, user) => {
  const body = await c.req.parseBody();
  const handle = String(body.handle || '').trim();
  const appPassword = String(body.app_password || '').trim();
  if (!handle || !appPassword) {
    return renderHtml(c, views.blueskyConnectPage(user, 'Handle y app-password son obligatorios.', true));
  }
  const session = await exchangeBlueskyCredentials(handle, appPassword);
  if (!session.success) {
    return renderHtml(c, views.blueskyConnectPage(user, session.error, true));
  }
  createBlueskyAccount({
    handle: session.handle || handle,
    appPassword,
    accessToken: session.accessToken,
    did: session.did,
  });
  return c.redirect('/admin/bluesky');
}));

app.get('/admin/bluesky', requireAuth(async (c, user) => {
  const accounts = getAllBlueskyAccounts();
  const { message, isError } = readFlash(c);
  return renderHtml(c, views.blueskyAccountsPage(user, accounts, message, isError));
}));

app.get('/admin/bluesky/:id', requireAuth(async (c, user) => {
  const id = idParam(c);
  const account = getBlueskyAccountById(id);
  if (!account) return c.notFound();
  const { message, isError } = readFlash(c);
  return renderHtml(c, views.blueskyAccountDetailPage(user, account, message, isError));
}));

app.post('/admin/bluesky/:id/test', requireAuth(async (c, _user) => {
  const id = idParam(c);
  const account = getBlueskyAccountById(id);
  if (!account) return c.notFound();
  const profile = await getBlueskyProfile(account);
  updateBlueskyAccount(id, { status: profile.success ? 'active' : 'expired' });
  const message = profile.success
    ? formatTestResult(true, 'Cuenta activa: @' + (profile.handle || ''))
    : formatTestResult(false, 'Error al validar la cuenta', profile.error);
  return c.redirect(`/admin/bluesky/${id}?message=${encodeURIComponent(message)}&error=${profile.success ? '0' : '1'}`);
}));

app.post('/admin/bluesky/:id/delete', requireAuth(async (c, _user) => {
  const id = idParam(c);
  deleteBlueskyAccount(id);
  return c.redirect('/admin/bluesky');
}));

// === TikTok routes ===

app.get('/admin/tiktok/connect', requireAuth(async (c, _user) => {
  const state = crypto.randomUUID();
  setCookie(c, 'tiktok_state', state, { path: '/', maxAge: 600, httpOnly: true, sameSite: 'Lax' });
  return c.redirect(getTiktokAuthUrl(state));
}));

app.get('/admin/tiktok/callback', requireAuth(async (c, user) => {
  const code = c.req.query('code');
  const state = c.req.query('state');
  const savedState = getCookie(c, 'tiktok_state');
  if (!code || state !== savedState) {
    return renderHtml(c, views.tiktokAccountsPage(user, [], 'Error de autenticación con TikTok'));
  }
  const exchange = await exchangeTiktokCode(code);
  if (!exchange.success) {
    return renderHtml(c, views.tiktokAccountsPage(user, [], exchange.error));
  }
  const profile = await getTiktokProfile(exchange.accessToken!);
  createTiktokAccount({
    name: profile.displayName || profile.username || 'Cuenta TikTok',
    openId: profile.openId || exchange.openId,
    accessToken: exchange.accessToken,
    refreshToken: exchange.refreshToken,
    scopes: exchange.scope,
  });
  deleteCookie(c, 'tiktok_state', { path: '/' });
  return c.redirect('/admin/tiktok');
}));

app.get('/admin/tiktok', requireAuth(async (c, user) => {
  const accounts = getAllTiktokAccounts();
  const { message, isError } = readFlash(c);
  return renderHtml(c, views.tiktokAccountsPage(user, accounts, message, isError));
}));

app.get('/admin/tiktok/:id', requireAuth(async (c, user) => {
  const id = idParam(c);
  const account = getTiktokAccountById(id);
  if (!account) return c.notFound();
  const { message, isError } = readFlash(c);
  return renderHtml(c, views.tiktokAccountDetailPage(user, account, message, isError));
}));

app.post('/admin/tiktok/:id/test', requireAuth(async (c, _user) => {
  const id = idParam(c);
  const account = getTiktokAccountById(id);
  if (!account) return c.notFound();
  if (account.refresh_token) {
    const refresh = await refreshTiktokToken(account.refresh_token);
    if (refresh.success) {
      updateTiktokAccount(id, { access_token: refresh.accessToken, refresh_token: refresh.refreshToken, status: 'active' });
    } else {
      updateTiktokAccount(id, { status: 'expired' });
      const message = formatTestResult(false, 'Error al renovar el token de TikTok', refresh.error);
      return c.redirect(`/admin/tiktok/${id}?message=${encodeURIComponent(message)}&error=1`);
    }
  }
  const profile = await getTiktokProfile(account.access_token!);
  updateTiktokAccount(id, { status: profile.success ? 'active' : 'expired' });
  const message = profile.success
    ? formatTestResult(true, 'Cuenta activa')
    : formatTestResult(false, 'Error al validar la cuenta', profile.error);
  return c.redirect(`/admin/tiktok/${id}?message=${encodeURIComponent(message)}&error=${profile.success ? '0' : '1'}`);
}));

app.post('/admin/tiktok/:id/delete', requireAuth(async (c, _user) => {
  const id = idParam(c);
  deleteTiktokAccount(id);
  return c.redirect('/admin/tiktok');
}));

// === Pinterest routes ===

app.get('/admin/pinterest/connect', requireAuth(async (c, _user) => {
  const state = crypto.randomUUID();
  setCookie(c, 'pinterest_state', state, { path: '/', maxAge: 600, httpOnly: true, sameSite: 'Lax' });
  return c.redirect(getPinterestAuthUrl(state));
}));

app.get('/admin/pinterest/callback', requireAuth(async (c, user) => {
  const code = c.req.query('code');
  const state = c.req.query('state');
  const savedState = getCookie(c, 'pinterest_state');
  if (!code || state !== savedState) {
    return renderHtml(c, views.pinterestAccountsPage(user, [], 'Error de autenticación con Pinterest'));
  }
  const exchange = await exchangePinterestCode(code);
  if (!exchange.success) {
    return renderHtml(c, views.pinterestAccountsPage(user, [], exchange.error));
  }
  const profile = await getPinterestProfile(exchange.accessToken!);
  const boards = await listPinterestBoards(exchange.accessToken!);
  createPinterestAccount({
    name: profile.name || profile.username || 'Cuenta Pinterest',
    boardId: boards.boards?.[0]?.id,
    accessToken: exchange.accessToken,
    refreshToken: exchange.refreshToken,
    scopes: config.pinterest.scope,
  });
  deleteCookie(c, 'pinterest_state', { path: '/' });
  return c.redirect('/admin/pinterest');
}));

app.get('/admin/pinterest', requireAuth(async (c, user) => {
  const accounts = getAllPinterestAccounts();
  const { message, isError } = readFlash(c);
  return renderHtml(c, views.pinterestAccountsPage(user, accounts, message, isError));
}));

app.get('/admin/pinterest/:id', requireAuth(async (c, user) => {
  const id = idParam(c);
  const account = getPinterestAccountById(id);
  if (!account) return c.notFound();
  const { message, isError } = readFlash(c);
  return renderHtml(c, views.pinterestAccountDetailPage(user, account, message, isError));
}));

app.post('/admin/pinterest/:id/test', requireAuth(async (c, _user) => {
  const id = idParam(c);
  const account = getPinterestAccountById(id);
  if (!account) return c.notFound();
  if (account.refresh_token) {
    const refresh = await refreshPinterestToken(account.refresh_token);
    if (refresh.success) {
      updatePinterestAccount(id, { access_token: refresh.accessToken, refresh_token: refresh.refreshToken, status: 'active' });
    } else {
      updatePinterestAccount(id, { status: 'expired' });
      const message = formatTestResult(false, 'Error al renovar el token de Pinterest', refresh.error);
      return c.redirect(`/admin/pinterest/${id}?message=${encodeURIComponent(message)}&error=1`);
    }
  }
  const profile = await getPinterestProfile(account.access_token!);
  updatePinterestAccount(id, { status: profile.success ? 'active' : 'expired' });
  const message = profile.success
    ? formatTestResult(true, 'Cuenta activa')
    : formatTestResult(false, 'Error al validar la cuenta', profile.error);
  return c.redirect(`/admin/pinterest/${id}?message=${encodeURIComponent(message)}&error=${profile.success ? '0' : '1'}`);
}));

app.get('/admin/pinterest/:id/trends', requireAuth(async (c, user) => {
  const id = idParam(c);
  const account = getPinterestAccountById(id);
  if (!account) return c.notFound();
  if (!isPinterestTrendsApiEnabled()) {
    return renderHtml(c, views.pinterestTrendsPage(user, account, [], 'Activalo desde Módulos → Redes: "Ideas de contenido con Trends API".', true));
  }
  const region = c.req.query('region') || 'US';
  const trendType = c.req.query('trend_type') === 'top' ? 'top' : 'growing';
  const result = await getTopTrendingPinterestKeywords(account.access_token!, { region, trendType, limit: 25 });
  if (!result.success) {
    return renderHtml(c, views.pinterestTrendsPage(user, account, [], result.error || 'Error al consultar la Trends API de Pinterest.', true));
  }
  return renderHtml(c, views.pinterestTrendsPage(user, account, result.keywords || []));
}));

app.post('/admin/pinterest/:id/delete', requireAuth(async (c, _user) => {
  const id = idParam(c);
  deletePinterestAccount(id);
  return c.redirect('/admin/pinterest');
}));

// === Google Business Profile routes ===

function encodeGoogleBusinessBundle(tokens: { access_token: string; refresh_token?: string | null; expires_in?: number; scopes?: string }, profile?: { email?: string; name?: string }): string {
  const payload = JSON.stringify({
    access_token: tokens.access_token,
    refresh_token: tokens.refresh_token || null,
    expires_in: tokens.expires_in || 3600,
    scopes: tokens.scopes || '',
    profile,
    created_at: Date.now(),
  });
  return encodeURIComponent(encryptSecret(payload)!);
}

function decodeGoogleBusinessBundle(bundle: string): { access_token: string; refresh_token: string | null; expires_in: number; scopes: string; profile?: { email?: string; name?: string } } | null {
  try {
    const decrypted = decryptSecret(decodeURIComponent(bundle));
    if (!decrypted) return null;
    const parsed = JSON.parse(decrypted);
    if (!parsed.access_token) return null;
    if (!parsed.created_at || Date.now() - parsed.created_at > 10 * 60 * 1000) return null;
    return parsed;
  } catch {
    return null;
  }
}

app.get('/admin/google-business/connect', requireAuth(async (c, _user) => {
  const state = crypto.randomUUID();
  setCookie(c, 'google_business_state', state, { path: '/', maxAge: 600, httpOnly: true, sameSite: 'Lax' });
  return c.redirect(getGoogleBusinessAuthUrl(state));
}));

app.get('/admin/google-business/callback', requireAuth(async (c, user) => {
  const code = c.req.query('code');
  const state = c.req.query('state');
  const savedState = getCookie(c, 'google_business_state');
  if (!code || state !== savedState) {
    return renderHtml(c, views.googleBusinessAccountsPage(user, [], 'Error de autenticación con Google'));
  }
  const exchange = await exchangeGoogleBusinessCode(code);
  if (!exchange.success) {
    return renderHtml(c, views.googleBusinessAccountsPage(user, [], exchange.error));
  }
  const locations = await listGoogleBusinessLocations(exchange.accessToken!);
  if (!locations.success || !locations.locations?.length) {
    createGoogleBusinessAccount({
      name: 'Google Business (sin ubicaciones)',
      accessToken: exchange.accessToken,
      refreshToken: exchange.refreshToken ?? undefined,
      expiresAt: exchange.expiresIn ? new Date(Date.now() + exchange.expiresIn * 1000).toISOString() : undefined,
      scopes: exchange.scopes,
      status: 'inactive',
    });
    deleteCookie(c, 'google_business_state', { path: '/' });
    return c.redirect('/admin/google-business');
  }
  const bundle = encodeGoogleBusinessBundle({
    access_token: exchange.accessToken!,
    refresh_token: exchange.refreshToken,
    expires_in: exchange.expiresIn,
    scopes: exchange.scopes,
  });
  deleteCookie(c, 'google_business_state', { path: '/' });
  return renderHtml(c, views.googleBusinessLocationSelectPage(user, locations.locations, bundle));
}));

app.post('/admin/google-business/select', requireAuth(async (c, _user) => {
  const body = await c.req.parseBody();
  const bundle = decodeGoogleBusinessBundle(String(body.bundle || ''));
  const locationName = String(body.location_name || '');
  const locationId = String(body.location_id || '');
  if (!bundle) {
    return c.redirect('/admin/google-business?message=La+sesi%C3%B3n+expir%C3%B3%2C+volv%C3%A9+a+intentar&error=1');
  }
  if (!locationId) {
    return c.redirect('/admin/google-business?message=Seleccion%C3%A1+una+ubicaci%C3%B3n&error=1');
  }
  createGoogleBusinessAccount({
    name: locationName || `Google Business ${locationId}`,
    locationId,
    accessToken: bundle.access_token,
    refreshToken: bundle.refresh_token ?? undefined,
    expiresAt: bundle.expires_in ? new Date(Date.now() + bundle.expires_in * 1000).toISOString() : undefined,
    scopes: bundle.scopes,
  });
  return c.redirect('/admin/google-business');
}));

app.get('/admin/google-business', requireAuth(async (c, user) => {
  const accounts = getAllGoogleBusinessAccounts();
  const { message, isError } = readFlash(c);
  return renderHtml(c, views.googleBusinessAccountsPage(user, accounts, message, isError));
}));

app.get('/admin/google-business/:id', requireAuth(async (c, user) => {
  const id = idParam(c);
  const account = getGoogleBusinessAccountById(id);
  if (!account) return c.notFound();
  const { message, isError } = readFlash(c);
  return renderHtml(c, views.googleBusinessAccountDetailPage(user, account, message, isError));
}));

app.post('/admin/google-business/:id/test', requireAuth(async (c, _user) => {
  const id = idParam(c);
  const account = getGoogleBusinessAccountById(id);
  if (!account) return c.notFound();
  if (!account.access_token) {
    updateGoogleBusinessAccount(id, { status: 'expired' });
    const message = formatTestResult(false, 'Cuenta sin token de acceso', 'Falta access_token');
    return c.redirect(`/admin/google-business/${id}?message=${encodeURIComponent(message)}&error=1`);
  }
  const result = await testGoogleBusinessConnection({
    access_token: account.access_token,
    refresh_token: account.refresh_token,
    expires_at: account.expires_at,
    location_id: account.location_id,
  });
  if (result.success) {
    updateGoogleBusinessAccount(id, { status: 'active' });
  } else {
    updateGoogleBusinessAccount(id, { status: 'expired' });
  }
  const message = formatTestResult(result.success, result.message, result.error);
  return c.redirect(`/admin/google-business/${id}?message=${encodeURIComponent(message)}&error=${result.success ? '0' : '1'}`);
}));

app.post('/admin/google-business/:id/delete', requireAuth(async (c, _user) => {
  const id = idParam(c);
  deleteGoogleBusinessAccount(id);
  return c.redirect('/admin/google-business');
}));

app.post('/admin/google-business/:id/publish', requireAuth(async (c, user) => {
  const id = idParam(c);
  const account = getGoogleBusinessAccountById(id);
  if (!account) return c.notFound();
  if (!account.location_id) {
    return c.redirect(`/admin/google-business/${id}?message=${encodeURIComponent('La cuenta no tiene una ubicación vinculada')}&error=1`);
  }
  const body = await c.req.parseBody();
  const postType = String(body.post_type || 'UPDATE') as GoogleBusinessPostType;
  const content = String(body.content || '');
  if (!content.trim()) {
    return c.redirect(`/admin/google-business/${id}?message=${encodeURIComponent('El contenido es obligatorio')}&error=1`);
  }

  let accessToken = account.access_token;
  if (account.refresh_token) {
    const expiresAt = account.expires_at ? new Date(account.expires_at) : null;
    const needsRefresh = !expiresAt || (expiresAt.getTime() - Date.now()) < 5 * 60 * 1000;
    if (needsRefresh) {
      const refresh = await refreshGoogleBusinessToken(account.refresh_token);
      if (refresh.success && refresh.accessToken) {
        accessToken = refresh.accessToken;
        updateGoogleBusinessAccount(id, {
          access_token: refresh.accessToken,
          refresh_token: refresh.refreshToken || account.refresh_token,
          expires_at: refresh.expiresIn ? new Date(Date.now() + refresh.expiresIn * 1000).toISOString() : null,
        });
      }
    }
  }

  const options: any = { summary: content };
  if (postType === 'EVENT') {
    options.eventTitle = String(body.event_title || '');
    options.eventStartTime = String(body.event_start || '');
    options.eventEndTime = String(body.event_end || '');
  } else if (postType === 'OFFER') {
    options.offerTitle = String(body.offer_title || '');
    options.offerTerms = String(body.offer_terms || '');
    options.couponCode = String(body.coupon_code || '');
  }

  const result = await publishGoogleBusinessPost(accessToken!, account.location_id, postType, content, options);
  if (!result.success) {
    return c.redirect(`/admin/google-business/${id}?message=${encodeURIComponent('Error al publicar: ' + result.error)}&error=1`);
  }
  db.prepare(`
    INSERT INTO publications (draft_id, channel, account_id, external_id, published_at, status, url, error_message)
    VALUES (NULL, 'google_business', ?, ?, CURRENT_TIMESTAMP, 'success', ?, NULL)
  `).run(id, result.id || null, result.url || null);
  audit(c, 'publish', 'google_business', id, `Publicación manual en Google Business: ${result.id || ''}`);
  return c.redirect(`/admin/google-business/${id}?message=${encodeURIComponent('Publicado correctamente')}&error=0`);
}));

app.post('/admin/google-business/:id/sync-reviews', requireAuth(async (c, user) => {
  const id = idParam(c);
  const account = getGoogleBusinessAccountById(id);
  if (!account) return c.notFound();
  if (!account.location_id) {
    return c.redirect(`/admin/google-business/${id}?message=${encodeURIComponent('La cuenta no tiene una ubicación vinculada')}&error=1`);
  }

  let accessToken = account.access_token;
  if (account.refresh_token) {
    const expiresAt = account.expires_at ? new Date(account.expires_at) : null;
    const needsRefresh = !expiresAt || (expiresAt.getTime() - Date.now()) < 5 * 60 * 1000;
    if (needsRefresh) {
      const refresh = await refreshGoogleBusinessToken(account.refresh_token);
      if (refresh.success && refresh.accessToken) {
        accessToken = refresh.accessToken;
        updateGoogleBusinessAccount(id, {
          access_token: refresh.accessToken,
          refresh_token: refresh.refreshToken || account.refresh_token,
          expires_at: refresh.expiresIn ? new Date(Date.now() + refresh.expiresIn * 1000).toISOString() : null,
        });
      }
    }
  }

  const reviewsRes = await fetchGoogleBusinessReviews(accessToken!, account.location_id);
  if (!reviewsRes.success) {
    return c.redirect(`/admin/google-business/${id}/reviews?message=${encodeURIComponent('Error al sincronizar: ' + reviewsRes.error)}&error=1`);
  }

  let created = 0;
  let updated = 0;
  for (const review of reviewsRes.reviews || []) {
    const existing = getGoogleBusinessReviewByExternalId(id, review.reviewId);
    if (existing) {
      db.prepare(`
        UPDATE google_business_reviews SET
          author_name = ?,
          author_photo_url = ?,
          rating = ?,
          comment = ?,
          reply_text = ?,
          replied_at = ?,
          review_date = ?,
          raw_json = ?,
          fetched_at = CURRENT_TIMESTAMP,
          updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
      `).run(
        review.reviewer?.displayName || existing.author_name,
        review.reviewer?.profilePhotoUrl || existing.author_photo_url,
        ratingToNumber(review.starRating),
        review.comment || existing.comment,
        review.reviewReply?.comment || existing.reply_text,
        review.reviewReply?.updateTime || existing.replied_at,
        review.createTime || existing.review_date,
        JSON.stringify(review),
        existing.id
      );
      updated++;
    } else {
      createGoogleBusinessReview({
        accountId: id,
        externalReviewId: review.reviewId,
        authorName: review.reviewer?.displayName,
        authorPhotoUrl: review.reviewer?.profilePhotoUrl,
        rating: ratingToNumber(review.starRating),
        comment: review.comment,
        replyText: review.reviewReply?.comment,
        repliedAt: review.reviewReply?.updateTime,
        reviewDate: review.createTime,
        rawJson: review,
      });
      created++;
    }
  }
  audit(c, 'sync_reviews', 'google_business', id, `Sincronizadas ${created} nuevas, ${updated} actualizadas`);
  return c.redirect(`/admin/google-business/${id}/reviews?message=${encodeURIComponent(`${created} nueva(s), ${updated} actualizada(s)`)}&error=0`);
}));

app.get('/admin/google-business/:id/reviews', requireAuth(async (c, user) => {
  const id = idParam(c);
  const account = getGoogleBusinessAccountById(id);
  if (!account) return c.notFound();
  const reviews = getGoogleBusinessReviews(id);
  const { message, isError } = readFlash(c);
  return renderHtml(c, views.googleBusinessReviewsPage(user, account, reviews, message, isError));
}));

app.post('/admin/google-business/reviews/:reviewId/reply', requireAuth(async (c, user) => {
  const reviewId = parseInt(c.req.param('reviewId'));
  const review = getGoogleBusinessReviewById(reviewId);
  if (!review) return c.notFound();
  const account = getGoogleBusinessAccountById(review.account_id);
  if (!account || !account.location_id) return c.notFound();
  const body = await c.req.parseBody();
  const replyText = String(body.reply_text || '').trim();
  if (!replyText) {
    return c.redirect(`/admin/google-business/${review.account_id}/reviews?message=${encodeURIComponent('La respuesta no puede estar vacía')}&error=1`);
  }

  let accessToken = account.access_token;
  if (account.refresh_token) {
    const expiresAt = account.expires_at ? new Date(account.expires_at) : null;
    const needsRefresh = !expiresAt || (expiresAt.getTime() - Date.now()) < 5 * 60 * 1000;
    if (needsRefresh) {
      const refresh = await refreshGoogleBusinessToken(account.refresh_token);
      if (refresh.success && refresh.accessToken) {
        accessToken = refresh.accessToken;
        updateGoogleBusinessAccount(account.id, {
          access_token: refresh.accessToken,
          refresh_token: refresh.refreshToken || account.refresh_token,
          expires_at: refresh.expiresIn ? new Date(Date.now() + refresh.expiresIn * 1000).toISOString() : null,
        });
      }
    }
  }

  const result = await replyToGoogleBusinessReview(accessToken!, account.location_id, review.external_review_id, replyText);
  if (!result.success) {
    return c.redirect(`/admin/google-business/${review.account_id}/reviews?message=${encodeURIComponent('Error al responder: ' + result.error)}&error=1`);
  }
  updateGoogleBusinessReviewReply(reviewId, replyText);
  audit(c, 'reply_review', 'google_business', reviewId, `Respuesta a reseña ${review.external_review_id}`);
  return c.redirect(`/admin/google-business/${review.account_id}/reviews?message=${encodeURIComponent('Respuesta guardada')}&error=0`);
}));

// === Unified reviews dashboard ===

app.get('/admin/reviews', requireAuth(async (c, user) => {
  const channel = c.req.query('channel') || '';
  const accountId = c.req.query('account_id') || '';
  const status = c.req.query('status') || '';
  const rating = c.req.query('rating') || '';
  const search = c.req.query('search') || '';
  const dateFrom = c.req.query('date_from') || '';
  const dateTo = c.req.query('date_to') || '';

  const filters: Parameters<typeof listReviews>[0] = {};
  if (channel) filters.channel = channel;
  if (accountId) filters.accountId = parseInt(accountId);
  if (status) filters.status = status as ReviewStatus;
  if (rating) filters.rating = parseInt(rating);
  if (search) filters.search = search;
  if (dateFrom) filters.dateFrom = dateFrom;
  if (dateTo) filters.dateTo = dateTo;

  const reviews = listReviews(filters);
  const counts = {
    total: countReviews(),
    active: countReviews({ status: 'active' }),
    replied: countReviews({ status: 'replied' }),
    ignored: countReviews({ status: 'ignored' }),
    archived: countReviews({ status: 'archived' }),
  };

  const googleAccounts = getAllGoogleBusinessAccounts();
  const accounts = googleAccounts.map(a => ({ id: a.id, name: a.name, channel: 'google_business' }));

  const { message, isError } = readFlash(c);
  return renderHtml(c, views.reviewsDashboardPage(user, reviews, accounts, { channel, accountId, status, rating, search, dateFrom, dateTo }, counts, message, isError));
}, 'reviews.view'));

app.post('/admin/reviews/sync', requireAuth(async (c, user) => {
  const body = await c.req.parseBody();
  const accountId = body.account_id ? parseInt(String(body.account_id)) : undefined;
  let totalCreated = 0;
  let totalUpdated = 0;
  let errors: string[] = [];

  const accounts = accountId
    ? [getGoogleBusinessAccountById(accountId)].filter(Boolean)
    : getAllGoogleBusinessAccounts().filter(a => a.status === 'active');

  for (const account of accounts) {
    if (!account || !account.location_id) continue;
    const result = await fetchAndSyncGoogleBusinessReviews(account.id);
    if (result.success) {
      totalCreated += result.created;
      totalUpdated += result.updated;
    } else {
      errors.push(`${account.name}: ${result.error}`);
    }
  }

  const message = errors.length
    ? `Sincronización parcial: ${totalCreated} nueva(s), ${totalUpdated} actualizada(s). Errores: ${errors.join('; ')}`
    : `Sincronizadas ${totalCreated} nueva(s), ${totalUpdated} actualizada(s)`;
  audit(c, 'sync_reviews', 'reviews', undefined, message);
  return c.redirect(`/admin/reviews?message=${encodeURIComponent(message)}&error=${errors.length ? 1 : 0}`);
}, 'reviews.sync'));

app.get('/admin/reviews/:id/reply', requireAuth(async (c, user) => {
  const id = idParam(c);
  const review = getReviewById(id);
  if (!review) return c.notFound();
  const account = review.channel === 'google_business' ? getGoogleBusinessAccountById(review.account_id) : undefined;
  const suggestion = c.req.query('suggestion');
  return renderHtml(c, views.reviewReplyPage(user, review, account, suggestion));
}, 'reviews.view'));

app.post('/admin/reviews/:id/suggest', requireAuth(async (c, user) => {
  const id = idParam(c);
  const review = getReviewById(id);
  if (!review) return c.notFound();
  const body = await c.req.parseBody();
  const tone = String(body.tone || 'professional') as SuggestReviewReplyOptions['tone'];
  const result = await suggestReviewReply(review, { tone });
  if (!result.success) {
    return c.redirect(`/admin/reviews/${id}/reply?message=${encodeURIComponent('Error al sugerir: ' + result.error)}&error=1`);
  }
  audit(c, 'suggest_review_reply', 'reviews', id, `Sugerencia IA tono ${tone}`);
  return c.redirect(`/admin/reviews/${id}/reply?suggestion=${encodeURIComponent(result.text)}&message=${encodeURIComponent('Sugerencia generada')}&error=0`);
}, 'reviews.suggest'));

app.post('/admin/reviews/:id/reply', requireAuth(async (c, user) => {
  const id = idParam(c);
  const review = getReviewById(id);
  if (!review) return c.notFound();
  const body = await c.req.parseBody();
  const replyText = String(body.reply_text || '').trim();
  if (!replyText) {
    return c.redirect(`/admin/reviews/${id}/reply?message=${encodeURIComponent('La respuesta no puede estar vacía')}&error=1`);
  }
  const result = await sendReviewReply(review.channel, review.account_id, id, replyText);
  if (!result.success) {
    return c.redirect(`/admin/reviews/${id}/reply?message=${encodeURIComponent('Error al enviar: ' + result.error)}&error=1`);
  }
  audit(c, 'reply_review', 'reviews', id, `Respuesta enviada a reseña ${review.external_review_id}`);
  return c.redirect(`/admin/reviews?message=${encodeURIComponent('Respuesta enviada')}&error=0`);
}, 'reviews.reply'));

app.post('/admin/reviews/:id/status', requireAuth(async (c, user) => {
  const id = idParam(c);
  const review = getReviewById(id);
  if (!review) return c.notFound();
  const body = await c.req.parseBody();
  const status = String(body.status || '');
  if (!['active', 'replied', 'ignored', 'archived'].includes(status)) {
    return c.redirect(`/admin/reviews?message=${encodeURIComponent('Estado inválido')}&error=1`);
  }
  updateReviewStatus(id, status as ReviewStatus);
  audit(c, 'update_review_status', 'reviews', id, `Estado cambiado a ${status}`);
  return c.redirect(`/admin/reviews?message=${encodeURIComponent('Estado actualizado')}&error=0`);
}, 'reviews.manage'));

// === Ad Comments Sync routes ===

app.get('/admin/ad-accounts', requireAuth(async (c, user) => {
  const message = c.req.query('message') || undefined;
  const isError = c.req.query('error') === '1';
  return renderHtml(c, views.adAccountsPage(user, getAdAccounts(), message, isError));
}, 'ad_comments.view'));

app.get('/admin/ad-accounts/new', requireAuth(async (c, user) => {
  const error = c.req.query('error') === '1' ? decodeURIComponent(String(c.req.query('message') || '')) : undefined;
  return renderHtml(c, views.adAccountFormPage(user, undefined, error));
}, 'ad_comments.manage'));

app.post('/admin/ad-accounts/new', requireAuth(async (c, user) => {
  const body = await c.req.parseBody();
  const id = body.id ? Number(body.id) : undefined;
  const channel = String(body.channel || '').trim();
  const adAccountId = String(body.ad_account_id || '').trim();
  const networkAccountId = String(body.network_account_id || '').trim() || null;
  const accessToken = String(body.access_token || '').trim();
  const status = String(body.status || 'active') as AdAccount['status'];

  if (!channel || !adAccountId || !listAdCommentChannels().includes(channel)) {
    return c.redirect('/admin/ad-accounts/new?message=' + encodeURIComponent('Canal y Ad Account ID son obligatorios') + '&error=1');
  }

  if (id) {
    const existing = getAdAccountById(id);
    if (!existing) return c.notFound();
    updateAdAccount(id, {
      channel,
      adAccountId,
      networkAccountId,
      accessToken: accessToken && accessToken !== '••••••••' ? accessToken : undefined,
      status,
    });
    audit(c, 'update', 'ad_account', id, `Usuario ${user.username}`);
    return c.redirect('/admin/ad-accounts?message=' + encodeURIComponent('Cuenta actualizada') + '&error=0');
  }

  createAdAccount({
    channel,
    networkAccountId,
    adAccountId,
    accessToken: accessToken || null,
    status,
    createdBy: user.id,
  });
  audit(c, 'create', 'ad_account', undefined, `Usuario ${user.username}`);
  return c.redirect('/admin/ad-accounts?message=' + encodeURIComponent('Cuenta creada') + '&error=0');
}, 'ad_comments.manage'));

app.post('/admin/ad-accounts/:id/delete', requireAuth(async (c, user) => {
  const id = idParam(c);
  deleteAdAccount(id);
  audit(c, 'delete', 'ad_account', id, `Usuario ${user.username}`);
  return c.redirect('/admin/ad-accounts?message=' + encodeURIComponent('Cuenta eliminada') + '&error=0');
}, 'ad_comments.manage'));

app.post('/admin/ad-accounts/:id/test', requireAuth(async (c, user) => {
  const id = idParam(c);
  const account = getAdAccountById(id);
  if (!account) return c.notFound();

  const { fetchAdComments } = await import('./ad-comments');
  const result = await fetchAdComments(account);
  if (result.error) {
    audit(c, 'test_connection', 'ad_account', id, `Falló: ${result.error}`);
    return c.redirect('/admin/ad-accounts?message=' + encodeURIComponent(`Prueba fallida: ${result.error}`) + '&error=1');
  }
  audit(c, 'test_connection', 'ad_account', id, `OK - ${result.comments.length} comentarios detectados`);
  return c.redirect('/admin/ad-accounts?message=' + encodeURIComponent(`Conexión OK. Comentarios detectados: ${result.comments.length}`) + '&error=0');
}, 'ad_comments.manage'));

app.get('/admin/ad-comments', requireAuth(async (c, user) => {
  const status = c.req.query('status') || undefined;
  const channel = c.req.query('channel') || undefined;
  const accountIdParam = c.req.query('account_id') || '';
  const accountId = accountIdParam ? parseInt(accountIdParam) : undefined;
  const message = c.req.query('message') || undefined;
  const isError = c.req.query('error') === '1';

  const comments = getAdComments({
    status: status as AdComment['status'],
    channel,
    adAccountId: Number.isNaN(accountId as any) ? undefined : accountId,
    limit: 200,
  });
  const accounts = getAdAccounts();
  const counts = countAdCommentsByStatus();

  return renderHtml(c, views.adCommentsPage(user, comments, accounts, { status, channel, accountId: Number.isNaN(accountId as any) ? undefined : accountId }, counts, message, isError));
}, 'ad_comments.view'));

app.post('/admin/ad-comments/sync', requireAuth(async (c, user) => {
  try {
    const results = await syncAdComments();
    const totalSaved = results.reduce((sum, r) => sum + r.saved, 0);
    const failed = results.filter(r => r.error);
    const message = failed.length
      ? `Sincronización parcial: ${totalSaved} guardados. Errores: ${failed.map(f => `${f.channel}: ${f.error}`).join('; ')}`
      : `Sincronizados ${totalSaved} comentarios de ads`;
    audit(c, 'sync', 'ad_comments', undefined, `Usuario ${user.username}: ${message}`);
    return c.redirect('/admin/ad-comments?message=' + encodeURIComponent(message) + '&error=' + (failed.length ? 1 : 0));
  } catch (err: any) {
    return c.redirect('/admin/ad-comments?message=' + encodeURIComponent('Error: ' + err.message) + '&error=1');
  }
}, 'ad_comments.manage'));

app.get('/admin/ad-comments/import', requireAuth(async (c, user) => {
  const message = c.req.query('message') || undefined;
  const isError = c.req.query('error') === '1';
  return renderHtml(c, views.adCommentImportPage(user, getAdAccounts(), message, isError));
}, 'ad_comments.manage'));

app.post('/admin/ad-comments/import', requireAuth(async (c, user) => {
  const body = await c.req.parseBody();
  const accountId = parseInt(String(body.account_id || ''));
  const csvText = String(body.csv || '');
  if (!accountId || !csvText.trim()) {
    return c.redirect('/admin/ad-comments/import?message=' + encodeURIComponent('Cuenta y CSV son obligatorios') + '&error=1');
  }
  const result = importAdCommentsCsv(csvText, accountId);
  audit(c, 'import', 'ad_comments', accountId, `Usuario ${user.username}: ${result.saved} guardados, ${result.errors.length} errores`);
  const message = result.errors.length
    ? `Importados ${result.saved} comentarios. Errores: ${result.errors.join('; ')}`
    : `Importados ${result.saved} comentarios`;
  return c.redirect('/admin/ad-comments?message=' + encodeURIComponent(message) + '&error=' + (result.errors.length ? 1 : 0));
}, 'ad_comments.manage'));

app.get('/admin/ad-comments/:id/reply', requireAuth(async (c, user) => {
  const id = idParam(c);
  const comment = getAdCommentById(id);
  if (!comment) return c.notFound();
  const account = getAdAccountById(comment.ad_account_id);
  if (!account) return c.notFound();
  const suggestion = c.req.query('suggestion') || undefined;
  const message = c.req.query('message') || undefined;
  const isError = c.req.query('error') === '1';
  return renderHtml(c, views.adCommentReplyPage(user, comment, account, suggestion, message, isError));
}, 'ad_comments.view'));

app.post('/admin/ad-comments/:id/reply', requireAuth(async (c, user) => {
  const id = idParam(c);
  const comment = getAdCommentById(id);
  if (!comment) return c.notFound();
  const account = getAdAccountById(comment.ad_account_id);
  if (!account) return c.notFound();
  const body = await c.req.parseBody();
  const replyText = String(body.reply_text || '').trim();
  if (!replyText) {
    return c.redirect(`/admin/ad-comments/${id}/reply?message=${encodeURIComponent('La respuesta no puede estar vacía')}&error=1`);
  }
  const result = await replyToAdComment(account.channel, account.id, id, replyText);
  if (!result.success) {
    return c.redirect(`/admin/ad-comments/${id}/reply?message=${encodeURIComponent('Error al enviar: ' + result.error)}&error=1`);
  }
  audit(c, 'reply', 'ad_comments', id, `Respuesta enviada a comentario ${comment.external_comment_id}`);
  return c.redirect('/admin/ad-comments?message=' + encodeURIComponent('Respuesta enviada') + '&error=0');
}, 'ad_comments.manage'));

app.post('/admin/ad-comments/:id/status', requireAuth(async (c, user) => {
  const id = idParam(c);
  const comment = getAdCommentById(id);
  if (!comment) return c.notFound();
  const body = await c.req.parseBody();
  const status = String(body.status || '');
  if (!['active', 'replied', 'hidden', 'archived'].includes(status)) {
    return c.redirect('/admin/ad-comments?message=' + encodeURIComponent('Estado inválido') + '&error=1');
  }
  markAdCommentStatus(id, status as AdComment['status']);
  audit(c, 'update_status', 'ad_comments', id, `Usuario ${user.username}: ${status}`);
  return c.redirect('/admin/ad-comments?message=' + encodeURIComponent('Estado actualizado') + '&error=0');
}, 'ad_comments.manage'));

// === Ads module routes ===

app.route('/admin/ads', adsRoutes);

// === YouTube routes ===

app.get('/admin/youtube/connect', requireAuth(async (c, _user) => {
  const state = crypto.randomUUID();
  setCookie(c, 'youtube_state', state, { path: '/', maxAge: 600, httpOnly: true, sameSite: 'Lax' });
  return c.redirect(getYouTubeAuthUrl(state));
}));

app.get('/admin/youtube/callback', requireAuth(async (c, user) => {
  const code = c.req.query('code');
  const state = c.req.query('state');
  const savedState = getCookie(c, 'youtube_state');
  if (!code || state !== savedState) {
    return renderHtml(c, views.youtubeAccountsPage(user, [], 'Error de autenticación con YouTube'));
  }
  const exchange = await exchangeYouTubeCode(code);
  if (!exchange.success) {
    return renderHtml(c, views.youtubeAccountsPage(user, [], exchange.error));
  }
  const channel = await getYouTubeChannel(exchange.accessToken!);
  createYoutubeAccount({
    name: channel.success ? channel.channel!.title : 'Cuenta YouTube',
    channelId: channel.success ? channel.channel!.id : undefined,
    channelTitle: channel.success ? channel.channel!.title : undefined,
    accessToken: exchange.accessToken,
    refreshToken: exchange.refreshToken,
    expiresAt: exchange.expiresIn ? new Date(Date.now() + exchange.expiresIn * 1000).toISOString() : undefined,
    scopes: exchange.scopes,
    profileUrl: channel.success ? `https://www.youtube.com/channel/${channel.channel!.id}` : undefined,
  });
  deleteCookie(c, 'youtube_state', { path: '/' });
  audit(c, 'connect', 'youtube', undefined, `Cuenta de YouTube conectada`);
  return c.redirect('/admin/youtube');
}));

app.get('/admin/youtube', requireAuth(async (c, user) => {
  const accounts = getAllYoutubeAccounts();
  const { message, isError } = readFlash(c);
  return renderHtml(c, views.youtubeAccountsPage(user, accounts, message, isError, getYouTubeQuotaStatus()));
}));

app.get('/admin/youtube/:id', requireAuth(async (c, user) => {
  const id = idParam(c);
  const account = getYoutubeAccountById(id);
  if (!account) return c.notFound();
  const { message, isError } = readFlash(c);
  return renderHtml(c, views.youtubeAccountDetailPage(user, account, message, isError));
}));

app.post('/admin/youtube/:id/test', requireAuth(async (c, _user) => {
  const id = idParam(c);
  const account = getYoutubeAccountById(id);
  if (!account) return c.notFound();
  if (!account.access_token) {
    updateYoutubeAccount(id, { status: 'expired' });
    const message = formatTestResult(false, 'Cuenta sin token de acceso', 'Falta access_token');
    return c.redirect(`/admin/youtube/${id}?message=${encodeURIComponent(message)}&error=1`);
  }
  const result = await testYouTubeConnection({
    access_token: account.access_token,
    refresh_token: account.refresh_token,
    expires_at: account.expires_at,
  });
  if (result.success) {
    updateYoutubeAccount(id, { status: 'active' });
  } else {
    updateYoutubeAccount(id, { status: 'expired' });
  }
  const message = formatTestResult(result.success, result.message, result.error);
  return c.redirect(`/admin/youtube/${id}?message=${encodeURIComponent(message)}&error=${result.success ? '0' : '1'}`);
}));

app.post('/admin/youtube/:id/refresh', requireAuth(async (c, _user) => {
  const id = idParam(c);
  const account = getYoutubeAccountById(id);
  if (!account) return c.notFound();
  if (!account.refresh_token) {
    const message = formatTestResult(false, 'No hay refresh token', 'Falta refresh_token');
    return c.redirect(`/admin/youtube/${id}?message=${encodeURIComponent(message)}&error=1`);
  }
  const result = await refreshYouTubeToken(account.refresh_token);
  if (result.success && result.accessToken) {
    updateYoutubeAccount(id, {
      access_token: result.accessToken,
      refresh_token: result.refreshToken || account.refresh_token,
      expires_at: result.expiresIn ? new Date(Date.now() + result.expiresIn * 1000).toISOString() : null,
      status: 'active',
    });
    const message = formatTestResult(true, 'Token refrescado');
    audit(c, 'refresh_token', 'youtube', id, 'Refresh manual de token');
    return c.redirect(`/admin/youtube/${id}?message=${encodeURIComponent(message)}&error=0`);
  }
  updateYoutubeAccount(id, { status: 'expired' });
  const message = formatTestResult(false, 'No se pudo refrescar el token', result.error);
  return c.redirect(`/admin/youtube/${id}?message=${encodeURIComponent(message)}&error=1`);
}));

app.post('/admin/youtube/:id/delete', requireAuth(async (c, _user) => {
  const id = idParam(c);
  deleteYoutubeAccount(id);
  audit(c, 'delete', 'youtube', id, 'Cuenta de YouTube eliminada');
  return c.redirect('/admin/youtube');
}));

app.get('/admin/youtube/:id/analytics', requireAuth(async (c, user) => {
  const id = idParam(c);
  const account = getYoutubeAccountById(id);
  if (!account) return c.notFound();

  const videoId = c.req.query('video_id') || '';
  const startDate = c.req.query('start_date') || new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const endDate = c.req.query('end_date') || new Date().toISOString().slice(0, 10);

  if (!videoId) {
    return renderHtml(c, views.youtubeAccountDetailPage(user, account, 'Video ID requerido para analytics', true));
  }

  let accessToken = account.access_token;
  if (account.refresh_token) {
    const expiresAt = account.expires_at ? new Date(account.expires_at) : null;
    const needsRefresh = !expiresAt || (expiresAt.getTime() - Date.now()) < 5 * 60 * 1000;
    if (needsRefresh) {
      const refresh = await refreshYouTubeToken(account.refresh_token);
      if (refresh.success && refresh.accessToken) {
        accessToken = refresh.accessToken;
        updateYoutubeAccount(id, {
          access_token: refresh.accessToken,
          refresh_token: refresh.refreshToken || account.refresh_token,
          expires_at: refresh.expiresIn ? new Date(Date.now() + refresh.expiresIn * 1000).toISOString() : null,
        });
      }
    }
  }

  // Varias IDs separadas por coma = analytics batch en una sola llamada.
  const videoIds = videoId.split(',').map((v: string) => v.trim()).filter(Boolean);
  if (videoIds.length > 1) {
    const batch = await fetchYouTubeBatchStats(accessToken!, videoIds, startDate, endDate);
    if (!batch.success) {
      return renderHtml(c, views.youtubeAccountDetailPage(user, account, batch.error, true));
    }
    return renderHtml(c, views.youtubeAccountDetailPage(user, account, undefined, false, undefined, batch.videos));
  }

  const analytics = await fetchYouTubeAnalytics(accessToken!, videoId, startDate, endDate);
  if (!analytics.success) {
    return renderHtml(c, views.youtubeAccountDetailPage(user, account, analytics.error, true));
  }
  return renderHtml(c, views.youtubeAccountDetailPage(user, account, undefined, false, analytics));
}));

// === Threads routes ===

app.get('/admin/threads/auth-url', requireAuth(async (c, _user) => {
  const state = crypto.randomUUID();
  setCookie(c, 'threads_state', state, { path: '/', maxAge: 600, httpOnly: true, sameSite: 'Lax' });
  return c.redirect(getThreadsAuthUrl(state));
}));

app.get('/admin/threads/callback', requireAuth(async (c, user) => {
  const code = c.req.query('code');
  const state = c.req.query('state');
  const savedState = getCookie(c, 'threads_state');
  if (!code || state !== savedState) {
    return renderHtml(c, views.threadsAccountsPage(user, [], 'Error de autenticación con Threads'));
  }
  const exchange = await exchangeThreadsCode(code);
  if (!exchange.success) {
    return renderHtml(c, views.threadsAccountsPage(user, [], exchange.error));
  }
  const profile = await getThreadsUser(exchange.accessToken!);
  createThreadsAccount({
    name: profile.success ? `@${profile.user!.username}` : 'Cuenta Threads',
    username: profile.success ? profile.user!.username : undefined,
    threadsId: profile.success ? profile.user!.id : undefined,
    accessToken: exchange.accessToken,
    expiresAt: exchange.expiresIn ? new Date(Date.now() + exchange.expiresIn * 1000).toISOString() : undefined,
    scopes: exchange.scopes,
    profileUrl: profile.success ? `https://www.threads.net/@${profile.user!.username}` : undefined,
  });
  deleteCookie(c, 'threads_state', { path: '/' });
  audit(c, 'connect', 'threads', undefined, `Cuenta de Threads conectada`);
  return c.redirect('/admin/threads');
}));

app.get('/admin/threads', requireAuth(async (c, user) => {
  const accounts = getAllThreadsAccounts();
  const { message, isError } = readFlash(c);
  return renderHtml(c, views.threadsAccountsPage(user, accounts, message, isError));
}));

app.get('/admin/threads/:id', requireAuth(async (c, user) => {
  const id = idParam(c);
  const account = getThreadsAccountById(id);
  if (!account) return c.notFound();
  const { message, isError } = readFlash(c);
  return renderHtml(c, views.threadsAccountDetailPage(user, account, message, isError));
}));

app.post('/admin/threads/:id/test', requireAuth(async (c, _user) => {
  const id = idParam(c);
  const account = getThreadsAccountById(id);
  if (!account) return c.notFound();
  if (!account.access_token) {
    updateThreadsAccount(id, { status: 'expired' });
    const message = formatTestResult(false, 'Cuenta sin token de acceso', 'Falta access_token');
    return c.redirect(`/admin/threads/${id}?message=${encodeURIComponent(message)}&error=1`);
  }
  const result = await testThreadsConnection({
    access_token: account.access_token,
    threads_id: account.threads_id,
  });
  if (result.success) {
    updateThreadsAccount(id, { status: 'active' });
  } else {
    updateThreadsAccount(id, { status: 'expired' });
  }
  const message = formatTestResult(result.success, result.message, result.error);
  return c.redirect(`/admin/threads/${id}?message=${encodeURIComponent(message)}&error=${result.success ? '0' : '1'}`);
}));

app.post('/admin/threads/:id/delete', requireAuth(async (c, _user) => {
  const id = idParam(c);
  deleteThreadsAccount(id);
  audit(c, 'delete', 'threads', id, 'Cuenta de Threads eliminada');
  return c.redirect('/admin/threads');
}));

// === Mastodon routes ===

app.get('/admin/mastodon/auth-url', requireAuth(async (c, _user) => {
  const instance = String(c.req.query('instance') || config.mastodon.defaultInstance).trim();
  if (!instance) {
    return renderHtml(c, views.mastodonAccountsPage(c.get('user'), [], 'Falta la URL de la instancia de Mastodon', true));
  }
  const registration = await registerMastodonApp(instance);
  if (!registration.success || !registration.clientId || !registration.clientSecret) {
    return renderHtml(c, views.mastodonAccountsPage(c.get('user'), [], registration.error || 'No se pudo registrar la app en Mastodon', true));
  }
  const state = crypto.randomUUID();
  setCookie(c, 'mastodon_state', state, { path: '/', maxAge: 600, httpOnly: true, sameSite: 'Lax' });
  setCookie(c, 'mastodon_instance', instance, { path: '/', maxAge: 600, httpOnly: true, sameSite: 'Lax' });
  setCookie(c, 'mastodon_client_id', registration.clientId, { path: '/', maxAge: 600, httpOnly: true, sameSite: 'Lax' });
  setCookie(c, 'mastodon_client_secret', registration.clientSecret, { path: '/', maxAge: 600, httpOnly: true, sameSite: 'Lax' });
  return c.redirect(getMastodonAuthUrl(instance, state, registration.clientId));
}));

app.get('/admin/mastodon/callback', requireAuth(async (c, user) => {
  const code = c.req.query('code');
  const state = c.req.query('state');
  const savedState = getCookie(c, 'mastodon_state');
  const instance = getCookie(c, 'mastodon_instance');
  const clientId = getCookie(c, 'mastodon_client_id');
  const clientSecret = getCookie(c, 'mastodon_client_secret');
  if (!code || !instance || !clientId || !clientSecret || state !== savedState) {
    return renderHtml(c, views.mastodonAccountsPage(user, [], 'Error de autenticación con Mastodon', true));
  }
  const exchange = await exchangeMastodonCode(instance, code, clientId, clientSecret);
  if (!exchange.success) {
    return renderHtml(c, views.mastodonAccountsPage(user, [], exchange.error, true));
  }
  const profile = await getMastodonAccount(exchange.accessToken!, instance);
  createMastodonAccount({
    name: profile.success ? `${profile.user!.display_name || profile.user!.username} (${profile.user!.acct})` : 'Cuenta Mastodon',
    username: profile.success ? profile.user!.acct || profile.user!.username : undefined,
    instanceUrl: instance,
    accessToken: exchange.accessToken,
    clientId,
    clientSecret,
    scopes: exchange.scopes,
    profileUrl: profile.success ? profile.user!.url : undefined,
    metadata: profile.success ? { avatar: profile.user!.avatar, acct: profile.user!.acct } : {},
  });
  deleteCookie(c, 'mastodon_state', { path: '/' });
  deleteCookie(c, 'mastodon_instance', { path: '/' });
  deleteCookie(c, 'mastodon_client_id', { path: '/' });
  deleteCookie(c, 'mastodon_client_secret', { path: '/' });
  audit(c, 'connect', 'mastodon', undefined, `Cuenta de Mastodon conectada en ${instance}`);
  return c.redirect('/admin/mastodon');
}));

app.get('/admin/mastodon', requireAuth(async (c, user) => {
  const accounts = getAllMastodonAccounts();
  const { message, isError } = readFlash(c);
  return renderHtml(c, views.mastodonAccountsPage(user, accounts, message, isError));
}));

app.get('/admin/mastodon/:id', requireAuth(async (c, user) => {
  const id = idParam(c);
  const account = getMastodonAccountById(id);
  if (!account) return c.notFound();
  const { message, isError } = readFlash(c);
  return renderHtml(c, views.mastodonAccountDetailPage(user, account, message, isError));
}));

app.post('/admin/mastodon/:id/test', requireAuth(async (c, _user) => {
  const id = idParam(c);
  const account = getMastodonAccountById(id);
  if (!account) return c.notFound();
  if (!account.access_token) {
    updateMastodonAccount(id, { status: 'expired' });
    const message = formatTestResult(false, 'Cuenta sin token de acceso', 'Falta access_token');
    return c.redirect(`/admin/mastodon/${id}?message=${encodeURIComponent(message)}&error=1`);
  }
  const result = await testMastodonConnection({
    access_token: account.access_token,
    instance_url: account.instance_url,
  });
  if (result.success) {
    updateMastodonAccount(id, { status: 'active' });
  } else {
    updateMastodonAccount(id, { status: 'expired' });
  }
  const message = formatTestResult(result.success, result.message, result.error);
  return c.redirect(`/admin/mastodon/${id}?message=${encodeURIComponent(message)}&error=${result.success ? '0' : '1'}`);
}));

app.post('/admin/mastodon/:id/delete', requireAuth(async (c, _user) => {
  const id = idParam(c);
  deleteMastodonAccount(id);
  audit(c, 'delete', 'mastodon', id, 'Cuenta de Mastodon eliminada');
  return c.redirect('/admin/mastodon');
}));

function ratingToNumber(rating?: string): number | null {
  const map: Record<string, number> = { ONE: 1, TWO: 2, THREE: 3, FOUR: 4, FIVE: 5 };
  return rating ? (map[rating] ?? null) : null;
}

// === Metrics collection helpers ===

async function collectLinkedInPersonalMetrics(): Promise<{ collected: number; errors: number }> {
  let collected = 0;
  let errors = 0;
  const publications = db.prepare(`
    SELECT p.*, a.access_token
    FROM publications p
    JOIN linkedin_accounts a ON a.id = p.account_id
    WHERE p.channel = 'linkedin_personal'
      AND p.status = 'success'
      AND p.external_id IS NOT NULL
      AND p.external_id != ''
      AND a.status = 'active'
  `).all() as any[];

  for (const pub of publications) {
    try {
      const metrics = await fetchLinkedInPersonalPostMetrics(pub.external_id, { access_token: pub.access_token });
      if (metrics.error) {
        logger.warn(`[Metrics] LinkedIn personal publication #${pub.id}: ${metrics.error}`);
        errors++;
        continue;
      }
      createLinkedInAnalytics(pub.id, {
        likes: metrics.likes,
        comments: metrics.comments,
        shares: metrics.shares,
        impressions: metrics.impressions,
        clicks: metrics.clicks,
        rawJson: metrics.raw ? JSON.stringify(metrics.raw) : undefined,
      });
      createSocialMetric({
        publication_id: pub.id,
        channel: 'linkedin_personal',
        metric_date: new Date().toISOString(),
        impressions: metrics.impressions ?? null,
        reach: null,
        reactions: metrics.likes ?? 0,
        comments: metrics.comments ?? 0,
        shares: metrics.shares ?? 0,
        clicks: metrics.clicks ?? null,
        saves: null,
        followers: null,
        raw_json: metrics.raw ? JSON.stringify(metrics.raw) : null,
      });
      collected++;
    } catch (err: any) {
      logger.error(`[Metrics] Error collecting LinkedIn personal metrics for publication #${pub.id}: ${err.message}`);
      errors++;
    }
  }
  return { collected, errors };
}

function refreshBlogMetrics(): { collected: number } {
  const summary = getBlogViewsSummary(30);
  let collected = 0;
  for (const row of summary) {
    const pub = getBlogPublicationBySlug(row.article_slug);
    if (!pub) continue;
    createSocialMetric({
      publication_id: pub.id,
      channel: 'blog',
      metric_date: new Date().toISOString(),
      impressions: row.views,
      reach: row.views,
      reactions: null,
      comments: null,
      shares: null,
      clicks: null,
      saves: null,
      followers: null,
      raw_json: JSON.stringify({ source: 'blog_views', article_slug: row.article_slug, views: row.views }),
    });
    db.prepare('UPDATE publications SET view_count = ? WHERE id = ?').run(row.views, pub.id);
    collected++;
  }
  return { collected };
}

let isCollectingMetrics = false;

/**
 * collectAllMetrics - Aggregate metrics from LinkedIn, blog views, and ad platforms.
 *
 * Coordinates LinkedIn personal metrics, blog view refreshes, and ad-platform
 * synchronizations. A local lock prevents concurrent runs; unexpected errors are
 * logged and returned as error counts rather than thrown.
 *
 * @returns Counts of collected metrics and errors per source.
 */
export async function collectAllMetrics(): Promise<{ linkedin: number; linkedinErrors: number; blog: number; ads: number; adErrors: number }> {
  if (isCollectingMetrics) {
    logger.info('[Metrics] Collection already in progress, skipping');
    return { linkedin: 0, linkedinErrors: 0, blog: 0, ads: 0, adErrors: 0 };
  }
  isCollectingMetrics = true;
  logger.info('[Metrics] Starting metrics collection');
  try {
    const { collected: linkedin, errors: linkedinErrors } = await collectLinkedInPersonalMetrics();
    const { collected: blog } = refreshBlogMetrics();
    const { saved: ads, errors: adErrors } = await syncAllAdMetrics();
    logger.info(`[Metrics] Collection complete: LinkedIn=${linkedin} (errors=${linkedinErrors}), Blog=${blog}, Ads=${ads} (errors=${adErrors})`);
    return { linkedin, linkedinErrors, blog, ads, adErrors };
  } catch (err: any) {
    logger.error(`[Metrics] Unexpected error during collection: ${err.message}`);
    return { linkedin: 0, linkedinErrors: 1, blog: 0, ads: 0, adErrors: 1 };
  } finally {
    isCollectingMetrics = false;
  }
}

// === Analytics cross-network ===

app.get('/admin/analytics', requireAuth(async (c, user) => {
  if (!hasPermission(user.id, 'analytics.view')) return renderHtml(c, renderPermissionDeniedPage(c, user), 403);
  const { message, isError } = readFlash(c);
  const days = parseInt(c.req.query('days') || '30', 10);
  const validDays = [7, 30, 90].includes(days) ? days : 30;
  const data = buildAnalyticsData(validDays);
  return renderHtml(c, views.analyticsDashboardPage(user, data, message, isError));
}, 'analytics.view'));

app.get('/admin/best-time-to-post', requireAuth(async (c, user) => {
  if (!hasPermission(user.id, 'analytics.view')) return renderHtml(c, renderPermissionDeniedPage(c, user), 403);
  const network = String(c.req.query('network') || '');
  const days = parseInt(c.req.query('days') || '90', 10);
  const validDays = [30, 60, 90].includes(days) ? days : 90;
  const channels = ['blog', 'linkedin_personal', 'linkedin_page', 'linkedin_community', 'twitter', 'facebook_page', 'instagram', 'bluesky', 'tiktok', 'pinterest', 'google_business'];
  const slots = getBestTimesToPost({ network: network || undefined, days: validDays, count: 5 });
  const heatmap = getBestTimeHeatmap(network || undefined, validDays);
  return renderHtml(c, views.bestTimeToPostPage(user, { selectedNetwork: network, networks: channels, slots, heatmap, days: validDays }));
}, 'analytics.view'));

app.get('/admin/hashtags', requireAuth(async (c, user) => {
  if (!hasPermission(user.id, 'hashtags.view')) return renderHtml(c, renderPermissionDeniedPage(c, user), 403);
  const q = String(c.req.query('q') || '');
  const category = String(c.req.query('category') || '');
  const network = String(c.req.query('network') || '');
  const message = String(c.req.query('message') || '');
  const isError = String(c.req.query('error') || '') === '1';
  const tenantId = tenantIdForInsert(getTenantContext(c));
  const tags = q
    ? searchHashtags(q, { category: category as any, network, activeOnly: false, limit: 200, tenantId })
    : listHashtags({ category: category as any, network, activeOnly: false, limit: 200, tenantId });
  return renderHtml(c, views.hashtagBankPage(user, tags, { q, category, network }, message, isError));
}, 'hashtags.view'));

app.post('/admin/hashtags', requireAuth(async (c, user) => {
  if (!hasPermission(user.id, 'hashtags.manage')) return c.json({ error: 'Sin permiso' }, 403);
  const body = await c.req.parseBody();
  const tag = String(body.tag || '').trim();
  const category = String(body.category || '').trim() as any;
  const network = String(body.network || 'all').trim();
  const country = String(body.country || 'both').trim();
  const score = parseFloat(String(body.score || '0'));
  if (!tag || !['branded', 'niche', 'trending', 'location', 'community'].includes(category)) {
    return c.redirect('/admin/hashtags?error=1&message=' + encodeURIComponent('Tag o categoría inválidos'));
  }
  createHashtag({ tag, category, network, country, score: Number.isFinite(score) ? score : 0, isActive: true, tenantId: tenantIdForInsert(getTenantContext(c)) });
  audit(c, 'create', 'hashtag_bank', 0, `Hashtag creado: #${tag}`);
  return c.redirect('/admin/hashtags?message=' + encodeURIComponent('Hashtag agregado'));
}, 'hashtags.manage'));

app.post('/admin/hashtags/suggest', requireAuth(async (c, user) => {
  if (!hasPermission(user.id, 'hashtags.view')) return c.json({ error: 'Sin permiso' }, 403);
  const body = await c.req.json();
  const suggestions = await suggestHashtags({
    content: String(body.content || ''),
    keywords: String(body.keywords || ''),
    network: String(body.network || 'linkedin'),
    country: String(body.country || 'both'),
    count: Math.min(20, Math.max(1, parseInt(String(body.count || '8'), 10) || 8)),
    audience: String(body.audience || ''),
    useLlm: body.useLlm !== false,
    tenantId: tenantIdForInsert(getTenantContext(c)),
  });
  return c.json({ suggestions });
}, 'hashtags.view'));

app.post('/admin/hashtags/:id/delete', requireAuth(async (c, user) => {
  if (!hasPermission(user.id, 'hashtags.manage')) return c.json({ error: 'Sin permiso' }, 403);
  const id = parseInt(c.req.param('id'), 10);
  const hashtagTenant = tenantIdForInsert(getTenantContext(c));
  const hashtag = getHashtagById(id, hashtagTenant);
  deleteHashtag(id, hashtagTenant);
  audit(c, 'delete', 'hashtag_bank', id, hashtag ? `Eliminado #${hashtag.tag}` : 'Hashtag eliminado');
  return c.redirect('/admin/hashtags?message=' + encodeURIComponent('Hashtag eliminado'));
}, 'hashtags.manage'));

app.post('/admin/hashtags/:id/toggle', requireAuth(async (c, user) => {
  if (!hasPermission(user.id, 'hashtags.manage')) return c.json({ error: 'Sin permiso' }, 403);
  const id = parseInt(c.req.param('id'), 10);
  toggleHashtagActive(id, tenantIdForInsert(getTenantContext(c)));
  audit(c, 'update', 'hashtag_bank', id, 'Cambio de estado activo/inactivo');
  return c.redirect('/admin/hashtags?message=' + encodeURIComponent('Estado actualizado'));
}, 'hashtags.manage'));

app.get('/admin/analytics/export/csv', requireAuth(async (c, user) => {
  if (!hasPermission(user.id, 'analytics.export')) return renderHtml(c, renderPermissionDeniedPage(c, user), 403);
  const days = parseInt(c.req.query('days') || '30', 10);
  const validDays = [7, 30, 90].includes(days) ? days : 30;
  const data = buildAnalyticsData(validDays);
  const publications = db.prepare(`
    SELECT p.*, d.title as draft_title
    FROM publications p
    LEFT JOIN drafts d ON d.id = p.draft_id
    ORDER BY p.created_at DESC
  `).all() as any[];
  const metrics = getSocialMetrics(undefined, validDays);
  const rows = [
    ['periodo', 'metrica', 'actual', 'anterior', 'cambio_pct'].join(','),
    ['actual', 'impresiones', data.comparison.impressions.current, data.comparison.impressions.previous, data.comparison.impressions.change.toFixed(2)].join(','),
    ['actual', 'engagement', data.comparison.engagement.current, data.comparison.engagement.previous, data.comparison.engagement.change.toFixed(2)].join(','),
    ['actual', 'clicks', data.comparison.clicks.current, data.comparison.clicks.previous, data.comparison.clicks.change.toFixed(2)].join(','),
    ['actual', 'vistas_blog', data.comparison.blogViews.current, data.comparison.blogViews.previous, data.comparison.blogViews.change.toFixed(2)].join(','),
    ['actual', 'publicaciones', data.comparison.publications.current, data.comparison.publications.previous, data.comparison.publications.change.toFixed(2)].join(','),
    '',
    ['id', 'draft_id', 'draft_title', 'channel', 'status', 'published_at', 'impressions', 'reactions', 'comments', 'shares', 'clicks'].join(','),
    ...publications.map(p => {
      const m = metrics.find((x: any) => x.publication_id === p.id);
      return [
        p.id, p.draft_id, `"${String(p.draft_title || '').replace(/"/g, '""')}"`, p.channel, p.status,
        p.published_at || '', m?.impressions || 0, m?.reactions || 0, m?.comments || 0, m?.shares || 0, m?.clicks || 0,
      ].join(',');
    }),
  ].join('\n');
  return new Response(rows, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="analytics-${validDays}d.csv"`,
    },
  });
}, 'analytics.export'));

app.get('/admin/analytics/export/pdf', requireAuth(async (c, user) => {
  if (!hasPermission(user.id, 'analytics.export')) return renderHtml(c, renderPermissionDeniedPage(c, user), 403);
  const days = parseInt(c.req.query('days') || '30', 10);
  const validDays = [7, 30, 90].includes(days) ? days : 30;
  const data = buildAnalyticsData(validDays);
  const brand = getBrand();
  const dateRangeLabel = `Últimos ${validDays} días`;

  const comparisonRows = Object.values(data.comparison).map((m: any) => `
    <tr>
      <td>${m.label}</td>
      <td>${m.current.toLocaleString('es-AR')}</td>
      <td>${m.previous.toLocaleString('es-AR')}</td>
      <td style="color:${m.change >= 0 ? '#22c55e' : '#ef4444'}">${m.change >= 0 ? '▲' : '▼'} ${Math.abs(m.change).toFixed(1)}%</td>
    </tr>
  `).join('');

  const channelRows = Object.entries(data.byChannel)
    .filter(([_, m]: [string, any]) => m.publications || m.impressions || m.engagement || m.clicks)
    .map(([ch, m]: [string, any]) => `
      <tr>
        <td>${ch}</td>
        <td>${m.publications.toLocaleString('es-AR')}</td>
        <td>${m.impressions.toLocaleString('es-AR')}</td>
        <td>${m.engagement.toLocaleString('es-AR')}</td>
        <td>${m.clicks.toLocaleString('es-AR')}</td>
      </tr>
    `).join('');

  const topPostRows = data.topPosts.map((p: any) => `
    <tr>
      <td>${p.draft_title || 'Sin título'}</td>
      <td>${p.channel}</td>
      <td>${p.score.toLocaleString('es-AR')}</td>
    </tr>
  `).join('');

  const html = `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8">
  <title>Reporte Analytics — ${escapeHtml(brand.company_name || 'Panel IA')}</title>
  <style>
    :root { --cyan: #00f0ff; --card: #0b1220; --border: rgba(255,255,255,0.1); --muted: #94a3b8; --success: #22c55e; --danger: #ef4444; }
    body { font-family: 'Montserrat', sans-serif; background: #050b14; color: #e2e8f0; margin: 0; padding: 24px; }
    h1 { color: var(--cyan); font-size: 1.6rem; margin-bottom: 4px; }
    .meta { color: var(--muted); margin-bottom: 24px; }
    .section { margin-bottom: 24px; page-break-inside: avoid; }
    h2 { font-size: 1.15rem; margin-bottom: 12px; border-bottom: 1px solid var(--border); padding-bottom: 6px; }
    table { width: 100%; border-collapse: collapse; font-size: 0.9rem; }
    th, td { text-align: left; padding: 10px 8px; border-bottom: 1px solid var(--border); }
    th { color: var(--cyan); text-transform: uppercase; font-size: 0.75rem; letter-spacing: 0.5px; }
    .actions { margin-bottom: 24px; }
    button { background: var(--cyan); color: #050b14; border: none; padding: 10px 18px; border-radius: 8px; font-weight: 600; cursor: pointer; }
    @media print { .actions { display: none; } body { background: #fff; color: #111; } h1 { color: #0066cc; } }
  </style>
</head>
<body>
  <div class="actions"><button type="button" id="print-report-btn">Guardar como PDF</button></div>
  <script>document.getElementById('print-report-btn').addEventListener('click', function(){ window.print(); });</script>
  <h1>Reporte Analytics</h1>
  <div class="meta">${escapeHtml(brand.company_name || 'Panel IA')} · ${dateRangeLabel} · Generado ${new Date().toLocaleString('es-AR')}</div>

  <div class="section">
    <h2>Comparación con período anterior</h2>
    <table>
      <thead><tr><th>Métrica</th><th>Actual</th><th>Anterior</th><th>Cambio</th></tr></thead>
      <tbody>${comparisonRows}</tbody>
    </table>
  </div>

  <div class="section">
    <h2>Comparativa por red</h2>
    <table>
      <thead><tr><th>Red</th><th>Publicaciones</th><th>Impresiones</th><th>Engagement</th><th>Clicks</th></tr></thead>
      <tbody>${channelRows || '<tr><td colspan="5">No hay datos.</td></tr>'}</tbody>
    </table>
  </div>

  ${data.topPosts.length ? `
  <div class="section">
    <h2>Top publicaciones</h2>
    <table>
      <thead><tr><th>Título</th><th>Canal</th><th>Score</th></tr></thead>
      <tbody>${topPostRows}</tbody>
    </table>
  </div>
  ` : ''}
</body>
</html>`;

  return new Response(html, {
    headers: { 'Content-Type': 'text/html; charset=utf-8' },
  });
}, 'analytics.export'));

function hashIp(ip: string): string {
  return createHash('sha256').update(ip).update(config.encryptionKey || '').digest('hex').slice(0, 32);
}

app.post('/track-view', async (c) => {
  try {
    const body = await c.req.json();
    const slug = String(body?.article_slug || '').trim();
    if (!slug) return c.json({ error: 'article_slug requerido' }, 400);

    const forwarded = c.req.header('x-forwarded-for');
    const realIp = c.req.header('x-real-ip');
    const remoteAddr = (c as any).env?.remoteAddr?.address || 'unknown';
    const ip = forwarded?.split(',')[0]?.trim() || realIp || remoteIpPlaceholder(remoteAddr);
    const ipHash = hashIp(ip);

    const todayCount = countBlogViewsToday(slug, ipHash);
    if (todayCount >= 100) {
      return c.json({ ok: true, throttled: true }, 429);
    }

    createBlogView(slug, ipHash, String(body?.referrer || '').slice(0, 500) || undefined);
    const pub = getBlogPublicationBySlug(slug);
    if (pub) incrementPublicationViewCount(pub.id);
    return c.json({ ok: true });
  } catch (err: any) {
    logger.error(`[track-view] Error: ${err.message}`);
    return c.json({ error: 'Error registrando vista' }, 500);
  }
});

function remoteIpPlaceholder(addr: string): string {
  return addr || 'unknown';
}

app.post('/admin/analytics/refresh', requireAuth(async (c, user) => {
  if (!hasPermission(user.id, 'analytics.refresh')) {
    return renderHtml(c, renderPermissionDeniedPage(c, user), 403);
  }
  const result = await collectAllMetrics();
  const message = `Métricas actualizadas: LinkedIn ${result.linkedin}, Blog ${result.blog}, Ads ${result.ads}`;
  return c.redirect(`/admin/analytics?message=${encodeURIComponent(message)}&error=0`);
}, 'analytics.refresh'));

// === KPI goals API ===

app.get('/admin/analytics/goals', requireAuth(async (c, user) => {
  if (!hasPermission(user.id, 'analytics.view')) return c.json({ error: 'Sin permiso' }, 403);
  return c.json({ goals: getAllKpiGoals() });
}, 'analytics.view'));

app.post('/admin/analytics/goals', requireAuth(async (c, user) => {
  if (!hasPermission(user.id, 'analytics.refresh')) return c.json({ error: 'Sin permiso' }, 403);
  try {
    const body = await c.req.json();
    const key = String(body?.kpi_key || '').trim();
    const value = body?.goal_value === null || body?.goal_value === undefined ? null : Number(body.goal_value);
    const goalType = String(body?.goal_type || 'fixed');
    const enabled = body?.enabled !== false;
    if (!key) return c.json({ error: 'kpi_key requerido' }, 400);
    if (value !== null && (isNaN(value) || value < 0)) return c.json({ error: 'goal_value inválido' }, 400);
    const goal = createKpiGoal(key, value, goalType, enabled);
    audit(c, 'create', 'analytics_goals', goal.id, `Creado KPI goal ${key}`);
    return c.json({ goal });
  } catch (err: any) {
    return c.json({ error: err.message }, 400);
  }
}, 'analytics.refresh'));

app.post('/admin/analytics/goals/:id', requireAuth(async (c, user) => {
  if (!hasPermission(user.id, 'analytics.refresh')) return c.json({ error: 'Sin permiso' }, 403);
  try {
    const id = idParam(c);
    const existing = getKpiGoalById(id);
    if (!existing) return c.json({ error: 'Goal no encontrado' }, 404);
    const body = await c.req.json();
    const fields: any = {};
    if (body?.kpi_key !== undefined) fields.kpi_key = String(body.kpi_key).trim();
    if (body?.goal_value !== undefined) fields.goal_value = body.goal_value === null ? null : Number(body.goal_value);
    if (body?.goal_type !== undefined) fields.goal_type = String(body.goal_type);
    if (body?.enabled !== undefined) fields.enabled = Boolean(body.enabled);
    if (fields.goal_value !== undefined && fields.goal_value !== null && (isNaN(fields.goal_value) || fields.goal_value < 0)) {
      return c.json({ error: 'goal_value inválido' }, 400);
    }
    updateKpiGoal(id, fields);
    audit(c, 'update', 'analytics_goals', id, `Actualizado KPI goal ${existing.kpi_key}`);
    return c.json({ goal: getKpiGoalById(id) });
  } catch (err: any) {
    return c.json({ error: err.message }, 400);
  }
}, 'analytics.refresh'));

app.post('/admin/analytics/goals/:id/delete', requireAuth(async (c, user) => {
  if (!hasPermission(user.id, 'analytics.refresh')) return c.json({ error: 'Sin permiso' }, 403);
  const id = idParam(c);
  const existing = getKpiGoalById(id);
  if (!existing) return c.json({ error: 'Goal no encontrado' }, 404);
  deleteKpiGoal(id);
  audit(c, 'delete', 'analytics_goals', id, `Eliminado KPI goal ${existing.kpi_key}`);
  return c.json({ ok: true });
}, 'analytics.refresh'));

// === Analytics alerts API ===

app.get('/admin/analytics/alerts', requireAuth(async (c, user) => {
  if (!hasPermission(user.id, 'analytics.view')) return c.json({ error: 'Sin permiso' }, 403);
  return c.json({ alerts: getAllAnalyticsAlerts() });
}, 'analytics.view'));

app.post('/admin/analytics/alerts', requireAuth(async (c, user) => {
  if (!hasPermission(user.id, 'analytics.refresh')) return c.json({ error: 'Sin permiso' }, 403);
  try {
    const body = await c.req.json();
    const kpiKey = String(body?.kpi_key || '').trim();
    const condition = String(body?.condition || 'below');
    const threshold = Number(body?.threshold);
    const enabled = body?.enabled !== false;
    if (!kpiKey) return c.json({ error: 'kpi_key requerido' }, 400);
    if (!['below', 'above', 'drop', 'spike'].includes(condition)) return c.json({ error: 'condition inválida' }, 400);
    if (isNaN(threshold)) return c.json({ error: 'threshold numérico requerido' }, 400);
    const alert = createAnalyticsAlert({ kpiKey, condition: condition as any, threshold, enabled });
    audit(c, 'create', 'analytics_alerts', alert.id, `Creada alerta ${kpiKey} ${condition} ${threshold}`);
    return c.json({ alert });
  } catch (err: any) {
    return c.json({ error: err.message }, 400);
  }
}, 'analytics.refresh'));

app.post('/admin/analytics/alerts/:id', requireAuth(async (c, user) => {
  if (!hasPermission(user.id, 'analytics.refresh')) return c.json({ error: 'Sin permiso' }, 403);
  try {
    const id = idParam(c);
    const existing = getAllAnalyticsAlerts().find(a => a.id === id);
    if (!existing) return c.json({ error: 'Alerta no encontrada' }, 404);
    const body = await c.req.json();
    const fields: any = {};
    if (body?.kpi_key !== undefined) fields.kpi_key = String(body.kpi_key).trim();
    if (body?.condition !== undefined) {
      fields.condition = String(body.condition);
      if (!['below', 'above', 'drop', 'spike'].includes(fields.condition)) return c.json({ error: 'condition inválida' }, 400);
    }
    if (body?.threshold !== undefined) {
      fields.threshold = Number(body.threshold);
      if (isNaN(fields.threshold)) return c.json({ error: 'threshold numérico requerido' }, 400);
    }
    if (body?.enabled !== undefined) fields.enabled = Boolean(body.enabled);
    updateAnalyticsAlert(id, fields);
    audit(c, 'update', 'analytics_alerts', id, `Actualizada alerta ${existing.kpi_key}`);
    return c.json({ alert: getAllAnalyticsAlerts().find(a => a.id === id) });
  } catch (err: any) {
    return c.json({ error: err.message }, 400);
  }
}, 'analytics.refresh'));

app.post('/admin/analytics/alerts/:id/delete', requireAuth(async (c, user) => {
  if (!hasPermission(user.id, 'analytics.refresh')) return c.json({ error: 'Sin permiso' }, 403);
  const id = idParam(c);
  const existing = getAllAnalyticsAlerts().find(a => a.id === id);
  if (!existing) return c.json({ error: 'Alerta no encontrada' }, 404);
  deleteAnalyticsAlert(id);
  audit(c, 'delete', 'analytics_alerts', id, `Eliminada alerta ${existing.kpi_key}`);
  return c.json({ ok: true });
}, 'analytics.refresh'));

app.post('/admin/analytics/alerts/:id/read', requireAuth(async (c, user) => {
  if (!hasPermission(user.id, 'analytics.view')) return c.json({ error: 'Sin permiso' }, 403);
  const id = idParam(c);
  markAnalyticsAlertRead(id);
  audit(c, 'read', 'analytics_alerts', id, 'Alerta marcada como leída');
  return c.json({ ok: true });
}, 'analytics.view'));

function pctChange(current: number, previous: number): number {
  if (previous > 0) return ((current - previous) / previous) * 100;
  if (current > 0) return 100;
  return 0;
}

function buildAnalyticsData(days = 30) {
  const totalPublications = (db.prepare("SELECT COUNT(*) as c FROM publications WHERE status = 'success'").get() as any).c;
  const draftsTotal = (db.prepare('SELECT COUNT(*) as c FROM drafts').get() as any).c;
  const draftsApproved = (db.prepare("SELECT COUNT(*) as c FROM drafts WHERE status = 'approved'").get() as any).c;
  const approvalRate = draftsTotal > 0 ? (draftsApproved / draftsTotal) * 100 : 0;
  const publicationsError = (db.prepare("SELECT COUNT(*) as c FROM publications WHERE status = 'error'").get() as any).c;
  const errorRate = totalPublications + publicationsError > 0 ? (publicationsError / (totalPublications + publicationsError)) * 100 : 0;

  const metricsCurrent = getSocialMetrics(undefined, days);
  const totalImpressions = metricsCurrent.reduce((sum, m) => sum + (m.impressions || 0), 0);
  const totalEngagement = metricsCurrent.reduce((sum, m) => sum + (m.reactions || 0) + (m.comments || 0) + (m.shares || 0), 0);
  const totalClicks = metricsCurrent.reduce((sum, m) => sum + (m.clicks || 0), 0);
  const engagementRate = totalImpressions > 0 ? (totalEngagement / totalImpressions) * 100 : 0;
  const ctr = totalImpressions > 0 ? (totalClicks / totalImpressions) * 100 : 0;

  const goals = getAllKpiGoals();
  const goalMap: Record<string, number | null> = {};
  for (const g of goals) goalMap[g.kpi_key] = g.enabled ? g.goal_value : null;

  const kpis = [
    { key: 'engagement_rate', label: 'Engagement rate', value: Math.round(engagementRate * 10) / 10, goal: goalMap['engagement_rate'], higherIsBetter: true, trend: 0 },
    { key: 'ctr', label: 'CTR', value: Math.round(ctr * 10) / 10, goal: goalMap['ctr'], higherIsBetter: true, trend: 0 },
    { key: 'approval_rate', label: 'Approval rate', value: Math.round(approvalRate * 10) / 10, goal: goalMap['approval_rate'], higherIsBetter: true, trend: 0 },
    { key: 'publication_error_rate', label: 'Error rate publicaciones', value: Math.round(errorRate * 10) / 10, goal: goalMap['publication_error_rate'], higherIsBetter: false, trend: 0 },
    { key: 'impressions', label: `Impresiones (${days}d)`, value: totalImpressions, goal: null, higherIsBetter: true, trend: 0 },
    { key: 'engagement', label: `Engagement (${days}d)`, value: totalEngagement, goal: null, higherIsBetter: true, trend: 0 },
  ];

  const channels = ['blog', 'linkedin_personal', 'linkedin_page', 'linkedin_community', 'twitter', 'facebook_page', 'instagram', 'bluesky', 'tiktok', 'pinterest'];
  const channelAccountQuery: Record<string, { table: string; where?: string; statusField?: string }> = {
    linkedin_personal: { table: 'linkedin_accounts', where: "account_type = 'personal'" },
    linkedin_page: { table: 'linkedin_accounts', where: "account_type = 'page'" },
    linkedin_community: { table: 'linkedin_accounts', where: "account_type = 'community'" },
    twitter: { table: 'twitter_accounts' },
    facebook_page: { table: 'facebook_accounts' },
    instagram: { table: 'instagram_accounts' },
    bluesky: { table: 'bluesky_accounts' },
    tiktok: { table: 'tiktok_accounts' },
    pinterest: { table: 'pinterest_accounts' },
    blog: { table: 'publications', where: "channel = 'blog' AND status = 'success'", statusField: 'ignore' },
  };

  const connectedChannels = new Set<string>();
  for (const ch of channels) {
    const cfg = channelAccountQuery[ch];
    if (!cfg) continue;
    const statusClause = cfg.statusField === 'ignore' ? '' : "status = 'active'";
    const where = cfg.where ? `${statusClause ? 'AND ' : ''}${cfg.where}` : '';
    const count = (db.prepare(`SELECT COUNT(*) as c FROM ${cfg.table} WHERE ${statusClause} ${where}`.trim()).get() as any).c;
    if (count > 0) connectedChannels.add(ch);
  }

  const byChannel: Record<string, any> = {};
  for (const ch of channels) {
    byChannel[ch] = { impressions: 0, engagement: 0, clicks: 0, shares: 0, reactions: 0, comments: 0, publications: 0, connected: connectedChannels.has(ch) };
  }
  for (const m of metricsCurrent) {
    if (!byChannel[m.channel]) continue;
    byChannel[m.channel].impressions += m.impressions || 0;
    byChannel[m.channel].engagement += (m.reactions || 0) + (m.comments || 0) + (m.shares || 0);
    byChannel[m.channel].clicks += m.clicks || 0;
    byChannel[m.channel].shares += m.shares || 0;
    byChannel[m.channel].reactions += m.reactions || 0;
    byChannel[m.channel].comments += m.comments || 0;
  }
  const pubsByChannel = db.prepare("SELECT channel, COUNT(*) as c FROM publications WHERE status = 'success' GROUP BY channel").all() as any[];
  for (const row of pubsByChannel) {
    if (byChannel[row.channel]) byChannel[row.channel].publications = row.c;
  }

  const trends: Record<string, { date: string; impressions: number; engagement: number; clicks: number }[]> = {};
  for (const ch of channels) trends[ch] = [];
  const trendRows = db.prepare(`
    SELECT channel, date(metric_date) as date,
      COALESCE(SUM(impressions), 0) as impressions,
      COALESCE(SUM(reactions + comments + shares), 0) as engagement,
      COALESCE(SUM(clicks), 0) as clicks
    FROM social_metrics
    WHERE metric_date >= datetime('now', '-${days} days')
    GROUP BY channel, date(metric_date)
    ORDER BY date ASC
  `).all() as any[];
  for (const row of trendRows) {
    if (!trends[row.channel]) trends[row.channel] = [];
    trends[row.channel].push({
      date: row.date,
      impressions: Number(row.impressions) || 0,
      engagement: Number(row.engagement) || 0,
      clicks: Number(row.clicks) || 0,
    });
  }

  // === Comparison: current vs previous period ===
  const prevStart = `datetime('now', '-${days * 2} days')`;
  const prevEnd = `datetime('now', '-${days} days')`;
  const prevMetrics = db.prepare(`
    SELECT
      COALESCE(SUM(impressions), 0) as impressions,
      COALESCE(SUM(reactions + comments + shares), 0) as engagement,
      COALESCE(SUM(clicks), 0) as clicks
    FROM social_metrics
    WHERE metric_date >= ${prevStart} AND metric_date < ${prevEnd}
  `).get() as any;

  const blogViewsCurrentRows = getBlogViewsDaily(days);
  const blogViewsCurrent = blogViewsCurrentRows.reduce((sum, r) => sum + (r.views || 0), 0);
  const blogViewsPrevRow = db.prepare(`
    SELECT COUNT(*) as views
    FROM blog_views
    WHERE view_date >= ${prevStart} AND view_date < ${prevEnd}
  `).get() as any;
  const blogViewsPrevious = blogViewsPrevRow?.views || 0;

  const pubsCurrentRow = db.prepare(`
    SELECT COUNT(*) as c FROM publications
    WHERE created_at >= datetime('now', '-${days} days')
  `).get() as any;
  const pubsPreviousRow = db.prepare(`
    SELECT COUNT(*) as c FROM publications
    WHERE created_at >= ${prevStart} AND created_at < ${prevEnd}
  `).get() as any;
  const pubsCurrent = pubsCurrentRow?.c || 0;
  const pubsPrevious = pubsPreviousRow?.c || 0;

  const comparison = {
    impressions: { label: 'Impresiones', current: totalImpressions, previous: Number(prevMetrics.impressions) || 0, change: pctChange(totalImpressions, Number(prevMetrics.impressions) || 0) },
    engagement: { label: 'Engagement', current: totalEngagement, previous: Number(prevMetrics.engagement) || 0, change: pctChange(totalEngagement, Number(prevMetrics.engagement) || 0) },
    clicks: { label: 'Clicks', current: totalClicks, previous: Number(prevMetrics.clicks) || 0, change: pctChange(totalClicks, Number(prevMetrics.clicks) || 0) },
    blogViews: { label: 'Vistas blog', current: blogViewsCurrent, previous: blogViewsPrevious, change: pctChange(blogViewsCurrent, blogViewsPrevious) },
    publications: { label: 'Publicaciones', current: pubsCurrent, previous: pubsPrevious, change: pctChange(pubsCurrent, pubsPrevious) },
  };

  // === Charts data ===
  const blogViews = blogViewsCurrentRows;

  const linkedInRows = db.prepare(`
    SELECT date(metric_date) as date,
      COALESCE(SUM(impressions), 0) as impressions,
      COALESCE(SUM(clicks), 0) as clicks
    FROM social_metrics
    WHERE channel IN ('linkedin_personal', 'linkedin_page', 'linkedin_community')
      AND metric_date >= datetime('now', '-${days} days')
    GROUP BY date(metric_date)
    ORDER BY date ASC
  `).all() as any[];
  const linkedIn = linkedInRows.map(r => ({
    date: r.date,
    impressions: Number(r.impressions) || 0,
    clicks: Number(r.clicks) || 0,
  }));

  const pubsStatusRows = db.prepare(`
    SELECT date(created_at) as date, status, COUNT(*) as c
    FROM publications
    WHERE created_at >= datetime('now', '-${days} days')
    GROUP BY date(created_at), status
    ORDER BY date ASC
  `).all() as any[];
  const pubsStatusMap = new Map<string, { success: number; error: number; pending: number }>();
  for (const r of pubsStatusRows) {
    const entry = pubsStatusMap.get(r.date) || { success: 0, error: 0, pending: 0 };
    if (r.status === 'success') entry.success = r.c;
    else if (r.status === 'error') entry.error = r.c;
    else if (r.status === 'pending') entry.pending = r.c;
    pubsStatusMap.set(r.date, entry);
  }
  const publicationsByStatus = Array.from(pubsStatusMap.entries()).map(([date, counts]) => ({ date, ...counts }));

  // === Top performing posts ===
  const topPosts = db.prepare(`
    SELECT
      p.id,
      p.draft_id,
      d.title as draft_title,
      p.channel,
      p.published_at,
      p.view_count as views,
      COALESCE(la.impressions, 0) as impressions,
      COALESCE(la.clicks, 0) as clicks,
      COALESCE(la.likes, 0) + COALESCE(la.comments, 0) * 2 + COALESCE(la.shares, 0) * 3 + COALESCE(la.clicks, 0) * 2 as engagement_score
    FROM publications p
    LEFT JOIN drafts d ON d.id = p.draft_id
    LEFT JOIN (
      SELECT publication_id, likes, comments, shares, impressions, clicks
      FROM linkedin_analytics
      WHERE id IN (SELECT MAX(id) FROM linkedin_analytics GROUP BY publication_id)
    ) la ON la.publication_id = p.id
    WHERE p.status = 'success'
    ORDER BY
      CASE
        WHEN p.channel = 'blog' THEN p.view_count
        ELSE COALESCE(la.likes, 0) + COALESCE(la.comments, 0) * 2 + COALESCE(la.shares, 0) * 3 + COALESCE(la.clicks, 0) * 2
      END DESC
    LIMIT 5
  `).all() as any[];
  const topPostsFormatted = topPosts.map(p => ({
    id: p.id,
    draft_id: p.draft_id,
    draft_title: p.draft_title,
    channel: p.channel,
    published_at: p.published_at,
    score: p.channel === 'blog' ? p.views : (p.engagement_score || 0),
    impressions: p.impressions || 0,
    clicks: p.clicks || 0,
    views: p.views || 0,
  }));

  const heatmap: number[][] = Array.from({ length: 24 }, () => Array(7).fill(0));
  const pubs = db.prepare("SELECT strftime('%w', published_at) as dow, strftime('%H', published_at) as hour FROM publications WHERE status = 'success' AND published_at IS NOT NULL").all() as any[];
  for (const p of pubs) {
    const h = parseInt(p.hour);
    const dow = parseInt(p.dow);
    if (!isNaN(h) && !isNaN(dow) && h >= 0 && h < 24 && dow >= 0 && dow < 7) {
      heatmap[h][dow] += 1;
    }
  }

  const publications = db.prepare(`
    SELECT p.*, d.title as draft_title
    FROM publications p
    LEFT JOIN drafts d ON d.id = p.draft_id
    ORDER BY p.created_at DESC
    LIMIT 100
  `).all() as any[];
  const latestMetrics = db.prepare(`
    SELECT publication_id, impressions, reactions, comments, shares, clicks
    FROM social_metrics
    WHERE id IN (
      SELECT MAX(id) FROM social_metrics GROUP BY publication_id
    )
  `).all() as any[];
  const metricMap = new Map<number, any>();
  for (const m of latestMetrics) metricMap.set(m.publication_id, m);
  for (const p of publications) {
    const m = metricMap.get(p.id);
    p.metric = m || { impressions: 0, reactions: 0, comments: 0, shares: 0, clicks: 0 };
  }

  const alerts = getAllAnalyticsAlerts();
  const activeAlerts = alerts.filter(a => a.enabled && !a.is_read);

  return {
    kpis,
    byChannel,
    trends,
    heatmap,
    publications,
    alerts,
    activeAlerts,
    days,
    comparison,
    charts: { blogViews, linkedIn, publicationsByStatus },
    topPosts: topPostsFormatted,
  };
}

// === Help center (unified with docs) ===

app.get('/admin/help', requireAuth(async (c, user) => {
  const message = c.req.query('message');
  const q = String(c.req.query('q') || '').trim();
  const topicId = String(c.req.query('topic') || '').trim();
  const progress = getHelpProgress(user.id);
  const categories = listDocCategories();
  if (topicId) {
    const topic = getHelpTopic(topicId);
    if (topic) return renderHtml(c, views.helpTopicPage(user, topic, progress, categories));
    return c.redirect(`/admin/help?q=${encodeURIComponent(topicId)}`);
  }
  if (q) {
    const results = searchDocs(q);
    return renderHtml(c, views.helpSearchPage(user, q, results, categories, progress));
  }
  return renderHtml(c, views.helpCenterPage(user, progress, categories, message));
}));

app.get('/admin/help/search', requireAuth(async (c, user) => {
  const q = String(c.req.query('q') || '').trim();
  const progress = getHelpProgress(user.id);
  const categories = listDocCategories();
  const results = q ? searchDocs(q) : [];
  return renderHtml(c, views.helpSearchPage(user, q, results, categories, progress));
}));

// Authenticated screenshots for help docs (must come before /admin/help/*)
app.get('/admin/help-screenshots/*', requireAuth(async (c) => {
  const relativePath = c.req.path.replace(/^\/admin\/help-screenshots\//, '');
  const shotsDir = resolve(process.cwd(), 'docs', 'screenshots');
  const filePath = resolve(shotsDir, relativePath);
  if (!filePath.startsWith(shotsDir)) return c.notFound();
  const file = Bun.file(filePath);
  if (!(await file.exists())) return c.notFound();
  return new Response(file);
}));

app.get('/admin/help/*', requireAuth((c, user) => {
  const filePath = c.req.path.replace(/^\/admin\/help\//, '');
  if (!filePath) return c.redirect('/admin/help');
  const doc = renderDoc(filePath);
  if (!doc) return c.notFound();
  const categories = listDocCategories();
  return renderHtml(c, views.helpDocPage(user, doc, categories, filePath));
}));

app.post('/admin/help/toggle', requireAuth(async (c, user) => {
  const body = await c.req.parseBody();
  const key = String(body.key || '');
  const completed = String(body.completed || '') === '1';
  if (!key) return c.redirect('/admin/help');
  setHelpProgress(user.id, key, completed);
  return c.redirect('/admin/help');
}));

// === Tour completion API ===

function tourCompletedKey(userId: number): string {
  return `tour_completed_${userId}`;
}

app.get('/admin/api/tour/completed', requireAuth((c, user) => {
  const queryUserId = Number(c.req.query('userId'));
  const userId = queryUserId || user.id;
  const completed = getAppSetting(tourCompletedKey(userId)) === 'true';
  return c.json({ completed });
}));

app.post('/admin/api/tour/complete', requireAuth(async (c, user) => {
  let body: any = {};
  try {
    body = await c.req.json();
  } catch {
    // form or empty body
  }
  const userId = Number(body.userId) || user.id;
  setAppSetting(tourCompletedKey(userId), 'true');
  audit(c, 'update', 'app_settings', undefined, `Tour completado para usuario ${userId}`);
  return c.json({ ok: true });
}));

app.get('/admin/api/tour/steps', requireAuth((c) => {
  const locale = c.req.query('locale') === 'en' ? 'en' : 'es';
  const raw = getAppSetting(TOUR_STEPS_SETTING_KEY);
  const steps: TourStep[] = parseTourSteps(raw) || getDefaultTourSteps(locale);
  return c.json({ steps, locale, source: raw ? 'config' : 'default' });
}));

// === Docs (private /admin/docs and public /docs) ===
// Both areas share the docs engine and template; the public one skips auth
// and rewrites internal /admin/docs links to /docs.

app.get('/admin/docs', requireAuth((c, user) => {
  const categories = listDocCategories();
  return renderHtml(c, views.docsCenterPage(user, categories, views.ADMIN_DOCS_AREA));
}));

app.get('/admin/docs/search', requireAuth(async (c, user) => {
  const q = String(c.req.query('q') || '').trim();
  if (c.req.header('accept')?.includes('application/json')) {
    return c.json({ results: q ? searchDocs(q) : [] });
  }
  const categories = listDocCategories();
  return renderHtml(c, views.docsSearchPage(user, q, q ? searchDocs(q) : [], categories, views.ADMIN_DOCS_AREA));
}));

app.get('/admin/docs/*', requireAuth((c, user) => {
  const filePath = c.req.path.replace(/^\/admin\/docs\//, '');
  if (!filePath) return c.redirect('/admin/docs');
  const doc = renderDoc(filePath);
  if (!doc) return c.notFound();
  const categories = listDocCategories();
  return renderHtml(c, views.docsDocPage(user, doc, categories, filePath, views.ADMIN_DOCS_AREA));
}));

// Docs chatbot (admin only, same auth as /admin/docs). The CSRF middleware
// protects these POST endpoints like every other /admin/* mutation.
app.post('/admin/docs/chat', requireAuth(async (c, user) => {
  let body: any = null;
  try {
    body = await c.req.json();
  } catch {
    body = null;
  }
  const message = String(body?.message ?? '').trim().slice(0, 2000);
  if (!message) return c.json({ error: 'El mensaje es obligatorio.' }, 400);
  // Rate limit per IP (mismo criterio que el chat público): cada pregunta
  // consume el LLM local (Ollama), así que el tope es 2 preguntas/min por IP.
  const rl = checkRateLimit(`docs-chat:${clientIp(c)}`, 2, 60 * 1000);
  if (rl.limited) return sendRateLimitResponse(c, rl);
  const history = sanitizeHistory(body?.history);
  const answer = await answerDocsQuestion(message, history);
  audit(c, 'chat', 'docs', undefined, `Docs chat question from ${user.username}: ${message.slice(0, 120)}`);
  return c.json(answer);
}));

app.post('/admin/docs/chat/reindex', requireAuth((c, user) => {
  const chunks = rebuildChunkIndex();
  audit(c, 'reindex', 'docs', undefined, `Docs chat index rebuilt by ${user.username}: ${chunks.length} chunks`);
  return c.json({ ok: true, chunks: chunks.length });
}));

app.post('/admin/docs/chat/feedback', requireAuth(async (c, user) => {
  let body: any = null;
  try {
    body = await c.req.json();
  } catch {
    body = null;
  }
  const messageId = String(body?.message_id ?? '').trim().slice(0, 80);
  const vote = body?.vote === 'up' || body?.vote === 'down' ? (body.vote as 'up' | 'down') : null;
  if (!messageId || !vote) return c.json({ error: 'message_id y vote (up|down) son obligatorios.' }, 400);
  recordFeedback(messageId, vote);
  return c.json({ ok: true });
}));

app.get('/docs', (c) => c.redirect('/docs/'));

app.get('/docs/', async (c) => {
  const categories = listDocCategories();
  const sessionUser = await getUser(c);
  return renderHtml(c, views.docsCenterPage(undefined, categories, views.PUBLIC_DOCS_AREA, Boolean(sessionUser)));
});

app.get('/docs/search', async (c) => {
  const q = String(c.req.query('q') || '').trim();
  if (c.req.header('accept')?.includes('application/json')) {
    return c.json({ results: q ? searchDocs(q) : [] });
  }
  const categories = listDocCategories();
  const sessionUser = await getUser(c);
  return renderHtml(c, views.docsSearchPage(undefined, q, q ? searchDocs(q) : [], categories, views.PUBLIC_DOCS_AREA, Boolean(sessionUser)));
});

app.post('/docs/feedback', async (c) => {
  let body: any = null;
  try {
    body = await c.req.json();
  } catch {
    body = null;
  }
  const page = String(body?.page ?? '').trim().slice(0, 500);
  const vote = body?.vote === 'up' || body?.vote === 'down' ? (body.vote as 'up' | 'down') : null;
  if (!page || !vote) return c.json({ error: 'page y vote (up|down) son obligatorios.' }, 400);
  const forwarded = c.req.header('x-forwarded-for');
  const realIp = c.req.header('x-real-ip');
  const ip = forwarded?.split(',')[0]?.trim() || realIp?.trim() || 'unknown';
  const result = recordPageFeedback(page, vote, ip);
  if (!result.ok) return c.json({ error: result.error }, result.status);
  return c.json({ ok: true });
});

/* Public docs chatbot (F5): retrieval is hard-filtered to docs whose
 * front-matter marks audience: public (see src/docs-chat.ts), so no admin
 * or internal doc can leak through it. Light per-IP rate limit because a
 * question can trigger LLM generation. */
const docsChatHitsByIp = new Map<string, number[]>();
const DOCS_CHAT_RATE_LIMIT = 2;
const DOCS_CHAT_WINDOW_MS = 60_000;

function docsChatRateLimited(ip: string): boolean {
  const now = Date.now();
  const recent = (docsChatHitsByIp.get(ip) || []).filter((t) => now - t < DOCS_CHAT_WINDOW_MS);
  if (recent.length >= DOCS_CHAT_RATE_LIMIT) {
    docsChatHitsByIp.set(ip, recent);
    return true;
  }
  recent.push(now);
  docsChatHitsByIp.set(ip, recent);
  if (docsChatHitsByIp.size > 5000) {
    for (const [key, ts] of docsChatHitsByIp) {
      if (ts.length === 0 || now - ts[ts.length - 1] > DOCS_CHAT_WINDOW_MS) docsChatHitsByIp.delete(key);
    }
  }
  return false;
}

function clientIp(c: any): string {
  const forwarded = c.req.header('x-forwarded-for');
  const realIp = c.req.header('x-real-ip');
  return forwarded?.split(',')[0]?.trim() || realIp?.trim() || 'unknown';
}

app.post('/docs/chat', async (c) => {
  const ip = clientIp(c);
  if (docsChatRateLimited(ip)) return c.json({ error: 'Demasiadas preguntas. Intentá de nuevo en un minuto.' }, 429);
  let body: any = null;
  try {
    body = await c.req.json();
  } catch {
    body = null;
  }
  const message = String(body?.message ?? '').trim().slice(0, 2000);
  if (!message) return c.json({ error: 'El mensaje es obligatorio.' }, 400);
  const history = sanitizeHistory(body?.history);
  const answer = await answerPublicDocsQuestion(message, history);
  return c.json(answer);
});

app.post('/docs/chat/feedback', async (c) => {
  let body: any = null;
  try {
    body = await c.req.json();
  } catch {
    body = null;
  }
  const messageId = String(body?.message_id ?? '').trim().slice(0, 80);
  const vote = body?.vote === 'up' || body?.vote === 'down' ? (body.vote as 'up' | 'down') : null;
  if (!messageId || !vote) return c.json({ error: 'message_id y vote (up|down) son obligatorios.' }, 400);
  recordFeedback(messageId, vote, 'public');
  return c.json({ ok: true });
});

app.get('/docs/*', async (c) => {
  const filePath = c.req.path.replace(/^\/docs\//, '');
  if (!filePath) return c.redirect('/docs/');
  const doc = renderDoc(filePath, { public: true });
  if (!doc) return c.notFound();
  const categories = listDocCategories();
  const sessionUser = await getUser(c);
  return renderHtml(c, views.docsDocPage(undefined, doc, categories, filePath, views.PUBLIC_DOCS_AREA, Boolean(sessionUser)));
});

// Vendored docs libraries (mermaid, highlight.js) — self-hosted, no CDN.
app.get('/vendor/*', async (c) => {
  const relativePath = c.req.path.replace(/^\/vendor\//, '');
  const vendorDir = resolve(import.meta.dir, '../public/vendor');
  const filePath = resolve(vendorDir, relativePath);
  if (!filePath.startsWith(vendorDir)) return c.notFound();
  const file = Bun.file(filePath);
  if (!(await file.exists())) return c.notFound();
  return fileResponse(file, filePath);
});

// === Wizards ===

export function renderWizardIndexPage(user: { id: number; username: string; role: string; tenant_id?: string | null }, completedId?: string) {
  // Checklist real de configuración inicial: da contexto de avance global arriba
  // de todo y un chip por tarjeta en los wizards que mapean a un ítem (ver
  // WIZARD_CHECKLIST_ITEM). Todo try/catch: un fallo nunca tumba la página.
  let setup: SetupChecklist | undefined;
  try {
    setup = computeSetupChecklist(user.tenant_id ?? 'default');
  } catch {
    setup = undefined;
  }
  const setupItemById = new Map((setup?.items || []).map((i) => [i.id, i]));
  const setupBanner = setup
    ? `<div class="card" data-setup-summary style="margin-bottom:18px;">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:16px;flex-wrap:wrap;">
          <div>
            <strong>Configuración inicial: ${setup.percent}% completa</strong>
            <span style="color:var(--muted);"> · ${setup.done} de ${setup.total} pasos listos</span>
          </div>
          <a href="/admin" style="font-size:0.85rem;">Ver en el panel →</a>
        </div>
        <div role="progressbar" aria-valuenow="${setup.percent}" aria-valuemin="0" aria-valuemax="100"
             style="height:8px;background:var(--border);border-radius:99px;overflow:hidden;margin-top:10px;">
          <div style="height:100%;width:${setup.percent}%;background:var(--cyan, #22d3ee);border-radius:99px;"></div>
        </div>
      </div>`
    : '';
  const hubCard = `
    <a href="/admin/activation" class="wizard-card" data-hub-card="activation">
      <div class="wizard-card-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v3"/><path d="M12 18v3"/><path d="M3 12h3"/><path d="M18 12h3"/><circle cx="12" cy="12" r="4"/></svg></div>
      <h3>Centro de activación</h3>
      <p>Secciones complementarias (redes, ads, email, CRM): estado real y acceso directo a configurar cada una. Todo apagado por defecto.</p>
    </a>`;
  // CW-173: wizard unificado de Lanzar (página propia /admin/launch, no del
  // framework de wizards). Va último en el orden sugerido: necesita borrador,
  // marca, prompts, LLM, email y cuentas ya configuradas.
  const launchCard = `
    <a href="/admin/launch" class="wizard-card" data-hub-card="launch">
      <span class="wizard-order">17</span>
      <div class="wizard-card-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4.5 16.5c-1.5 1.26-2 5-2 5s3.74-.5 5-2c.71-.84.7-2.13-.09-2.91a2.18 2.18 0 0 0-2.91-.09z"/><path d="m12 15-3-3a22 22 0 0 1 2-3.95A12.88 12.88 0 0 1 22 2c0 2.72-.78 7.5-6 11a22.35 22.35 0 0 1-4 2z"/><path d="M9 12H4s.55-3.03 2-4c1.62-1.08 5 0 5 0"/><path d="M12 15v5s3.03-.55 4-2c1.08-1.62 0-5 0-5"/></svg></div>
      <h3>Lanzar campaña</h3>
      <p>Elegí un borrador aprobado, los destinos (redes, blog, email), el diseño con vista previa por red e imagen por destino, cuándo publicar y confirmá. Todo en un solo asistente.</p>
    </a>`;
  // Suggested setup order: numbers run 1..N in sequence; steps that can be
  // done together share a number with a letter suffix (6.a, 6.b, ...).
  const ORDER_LABELS: Record<string, string> = {
    onboarding: '1',
    general: '2',
    brand: '3',
    modules: '4',
    prompts: '5',
    llm: '6',
    email: '7.a',
    'email-channel': '7.b',
    'search-verification': '8.a',
    seo: '8.b',
    'looker-studio': '8.c',
    wordpress: '8.d',
    linkedin: '9.a',
    twitter: '9.b',
    facebook: '9.c',
    instagram: '9.d',
    bluesky: '9.e',
    tiktok: '9.f',
    pinterest: '9.g',
    youtube: '9.h',
    threads: '9.i',
    mastodon: '9.j',
    reddit: '9.k',
    twitch: '9.l',
    telegram: '9.m',
    'google-business': '9.n',
    ads: '10',
    'crm-connectors': '11',
    automation: '12',
    mcp: '13',
    'ai-writers': '14.a',
    research: '14.b',
    grammar: '14.c',
    plagiarism: '14.d',
    templates: '15.a',
    tutorials: '15.b',
    'home-agentico': '16',
  };
  const orderKey = (id: string): [number, string] => {
    const label = ORDER_LABELS[id];
    if (!label) return [999, id];
    const dot = label.indexOf('.');
    return dot === -1
      ? [parseInt(label, 10), '']
      : [parseInt(label.slice(0, dot), 10), label.slice(dot + 1)];
  };
  const sortedWizards = [...allWizards].sort((a, b) => {
    const [na, sa] = orderKey(a.id);
    const [nb, sb] = orderKey(b.id);
    return na !== nb ? na - nb : sa.localeCompare(sb);
  });
  // CW-177: indicador de progreso por tarjeta. Cuatro estados posibles:
  // - validate() roto (cuando el wizard lo define) -> "Error en la configuración" (rojo)
  // - sin fila en wizard_progress -> "Sin configurar" (gris)
  // - completed -> "✓ Completo (100%)" (verde)
  // - resto -> "N% · En curso" (ambar), N = paso actual / total, tope 99%.
  const wizardCardStatus = (w: { id: string; steps: unknown[] }): string => {
    if (!hasWizardProgress(user.id, w.id)) {
      return '<div class="wizard-card-status none">Sin configurar</div>';
    }
    // CW-178 (W2): el estado de error pisa al resto. El validator de cada
    // wizard (src/wizards/validate.ts) inspecciona el progreso guardado; si la
    // config está incompleta o rota se muestra el error aunque haya progreso.
    try {
      const issue = validateWizardConfig(w.id, getWizardProgress(user.id, w.id) as Record<string, any>);
      if (issue) return '<div class="wizard-card-status error">Error en la configuración</div>';
    } catch {
      return '<div class="wizard-card-status error">Error en la configuración</div>';
    }
    const state = getWizardState(user.id, w.id);
    if (state.completed) {
      return '<div class="wizard-card-status done">✓ Completo (100%)</div>';
    }
    const pct = Math.min(99, Math.round(((state.step + 1) / w.steps.length) * 100));
    return `<div class="wizard-card-status progress">${pct}% · En curso</div>`;
  };
  const cards = sortedWizards.map(w => {
    const checklistItemId = WIZARD_CHECKLIST_ITEM[w.id];
    const checklistItem = checklistItemId ? setupItemById.get(checklistItemId) : undefined;
    const checklistChip = checklistItem
      ? checklistItem.done
        ? '<div class="wizard-card-checklist done">✓ Paso del checklist listo</div>'
        : '<div class="wizard-card-checklist pending">○ Falta en el checklist</div>'
      : '';
    return `
    <a href="/admin/wizard/${w.id}" class="wizard-card">
      <span class="wizard-order">${ORDER_LABELS[w.id] ?? ''}</span>
      <div class="wizard-card-icon">${w.icon || ''}</div>
      <h3>${escapeHtml(w.title)}</h3>
      <p>${escapeHtml(w.description)}</p>
      ${wizardCardStatus(w)}
      ${checklistChip}
    </a>
  `;
  }).join('');
  // Banner de confirmación al finalizar un wizard (POST redirige con
  // ?completed=<id>): muestra el nombre del wizard completado y la grilla
  // ya refleja el estado actualizado de sus tarjetas (✓ Completo).
  const completedWizard = completedId ? allWizards.find(w => w.id === completedId) : null;
  const completedBanner = completedWizard
    ? `<div class="alert alert-success">✓ Completaste «${escapeHtml(completedWizard.title)}». Quedó guardado; su tarjeta muestra ✓ Completo (100%). Podés continuar con otro asistente.</div>`
    : '';
  const content = `
    <section class="hero"><h1>Asistentes de configuración</h1><p>Guías paso a paso para configurar cada área del panel.</p><p class="wizard-order-hint">El número de cada tarjeta indica el orden sugerido. Los pasos con la misma numeración (ej. 6.a, 6.b) pueden hacerse juntos o en cualquier orden.</p></section>
    ${setupBanner}
    ${completedBanner}
    <div class="wizard-grid">${hubCard}${cards}${launchCard}</div>
    <style>
      .wizard-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 16px; }
      .wizard-card { position: relative; background: var(--card-bg, #0f172a); border: 1px solid var(--border, #1e293b); border-radius: 12px; padding: 18px; text-decoration: none; color: inherit; transition: transform .15s, border-color .15s; }
      .wizard-card:hover { transform: translateY(-2px); border-color: var(--cyan, #06b6d4); }
      .wizard-order { position: absolute; top: 12px; right: 12px; background: var(--cyan, #06b6d4); color: #001016; font-size: 0.78rem; font-weight: 700; padding: 2px 8px; border-radius: 999px; }
      .wizard-order-hint { color: var(--muted, #94a3b8); font-size: 0.9rem; max-width: 720px; }
      .wizard-card-icon { color: var(--cyan, #06b6d4); margin-bottom: 10px; }
      .wizard-card-icon svg { width: 28px; height: 28px; }
      .wizard-card h3 { margin: 0 0 6px; font-size: 1.05rem; }
      .wizard-card p { margin: 0; color: var(--muted, #94a3b8); font-size: 0.9rem; }
      .wizard-card-status { margin-top: 10px; font-size: 0.82rem; font-weight: 600; }
      .wizard-card-status.done { color: #22c55e; }
      .wizard-card-status.progress { color: #f59e0b; }
      .wizard-card-status.none { color: var(--muted, #94a3b8); }
      .wizard-card-status.error { color: #ef4444; }
      .wizard-card-checklist { margin-top: 6px; font-size: 0.78rem; font-weight: 600; }
      .wizard-card-checklist.done { color: #22c55e; }
      .wizard-card-checklist.pending { color: #f59e0b; }
    </style>
  `;
  return views.layout('Wizards de configuración', content, user);
}

app.get('/admin/wizards', requireAuth(async (c, user) => {
  return renderHtml(c, renderWizardIndexPage(user, c.req.query('completed') || undefined));
}));

// CW-130 (PARITY): the panel's own Activation Hub — complementary sections
// OFF by default, read-only state rows with "Configurar" deep-links
// (data-no-toggle="true", no switches).
app.get('/admin/activation', requireAuth(async (c, user) => {
  const data = getWizardProgress(user.id, 'onboarding');
  return renderHtml(c, renderActivationHubPage(user, data));
}));

/**
 * wizardRenderData - Data exposed to wizard step renderers.
 *
 * Merges the resolved brand settings UNDER the wizard's own saved progress,
 * so cross-wizard values (e.g. company_name filled in the "general" wizard,
 * which lands in brand_settings) are visible in every wizard's previews and
 * prefill every brand-keyed field with the current real values. The wizard's
 * own saved data always wins over the brand fallback.
 */
export function wizardRenderData(userId: number, wizardId: string): Record<string, any> {
  return { ...getBrand(), ...getWizardProgress(userId, wizardId) };
}

app.get('/admin/wizard/:id', requireAuth(async (c, user) => {
  const id = c.req.param('id');
  const wizard = wizardById[id];
  if (!wizard) return c.notFound();
  const data = wizardRenderData(user.id, id);
  // Pasos condicionales (`when`): la lista visible se resuelve con los datos
  // guardados, así solo aparecen los pasos del proveedor elegido.
  const steps = filterWizardSteps(wizard.steps, data);
  let step = parseInt(c.req.query('step') || '0', 10) || 0;
  if (step < 0) step = 0;
  if (step >= steps.length) step = steps.length - 1;
  const savedStep = getWizardStep(user.id, id);
  if (savedStep > 0 && !c.req.query('step')) {
    step = Math.min(savedStep, steps.length - 1);
  }
  // CW-171: el paso 'test' del wizard LLM ejecuta el test real con los datos
  // ya cargados en wizard_progress (sin guardar nada) y muestra el resultado.
  const stepCtx: any = { wizardId: id, stepIndex: step, totalSteps: steps.length, data, panelUrl: config.panelUrl };
  if (id === 'llm' && steps[step].id === 'test') {
    const provider = String(data.provider || '').trim();
    const endpoint = String(data.endpoint || '').trim();
    const model = String(data.model || '').trim();
    if (provider && endpoint && model) {
      try {
        const result = await testLlmConfig({ provider, endpoint, api_key: data.api_key ? String(data.api_key).trim() : null, model });
        stepCtx.llmTestResult = result.success
          ? { success: true, model: result.model, text: result.text }
          : { success: false, error: result.error };
      } catch (err: any) {
        stepCtx.llmTestResult = { success: false, error: err?.message || 'Error inesperado al probar la conexión.' };
      }
    } else {
      stepCtx.llmTestResult = { success: false, skipped: true, error: 'Faltan datos (proveedor, endpoint o modelo). Volvé al paso anterior.' };
    }
  }
  // El paso 'test' del wizard de canal de email prueba la CONEXIÓN de
  // Reteia mailing (perfil de la cuenta) con la API key guardada en
  // wizard_progress. Reteia mailing no tiene envío unitario: no se ofrece el
  // campo test_email para este proveedor.
  if (id === 'email-channel' && steps[step].id === 'test') {
    const provider = String(data.provider || '').trim();
    if (provider === 'reteiamailing') {
      const apiKey = String(data.api_key || '').trim();
      if (apiKey) {
        try {
          const result = await testEnvialoSimpleConnection(apiKey);
          stepCtx.mailingTestResult = result.success
            ? { success: true, profile: result.profile }
            : { success: false, error: result.error };
        } catch (err: any) {
          stepCtx.mailingTestResult = { success: false, error: err?.message || 'Error inesperado al probar la conexión.' };
        }
      } else {
        stepCtx.mailingTestResult = { success: false, skipped: true, error: 'Falta la API key. Volvé al paso de credenciales.' };
      }
    }
  }
  let body = renderStepBody(steps[step], stepCtx);
  const uploadErr = c.req.query('error');
  if (uploadErr) {
    body = infoBox('warning', 'No se pudo subir el archivo', escapeHtml(uploadErr)) + body;
  }
  if (c.req.query('saved') === '1') {
    body = infoBox('success', 'Paso guardado', 'Los datos del paso anterior quedaron guardados. Continuá con este paso o tocá «Guardar y finalizar» si era el último.') + body;
  }
  return renderHtml(c, renderWizardLayout({ ...wizard, steps }, step, body, user));
}));

app.post('/admin/wizard/:id', requireAuth(async (c, user) => {
  const id = c.req.param('id');
  const wizard = wizardById[id];
  if (!wizard) return c.notFound();

  const body = await c.req.parseBody();
  // CW-167: si un paso trae inputs file (marca, OG del editor SEO), el archivo
  // se sube acá y el campo destino (sin sufijo _upload) recibe la ruta pública
  // resultante. Los errores no abortan el paso: se muestran como warning.
  let uploadError: string | null = null;
  for (const [key, value] of Object.entries(body)) {
    if (!(value instanceof File) || key.startsWith('_')) continue;
    delete body[key];
    if (!value.name || value.size === 0) continue; // input file sin archivo
    const targetKey = key.endsWith('_upload') ? key.slice(0, -'_upload'.length) : key;
    const kind = targetKey.toLowerCase().includes('favicon') ? 'favicon' : 'image';
    try {
      body[targetKey] = await saveUploadedFile(value, kind as UploadKind);
    } catch (err: any) {
      uploadError = err instanceof UploadError
        ? err.message
        : 'No se pudo subir el archivo. Intentá con otro.';
    }
  }
  const action = String(body._action || 'next');
  let step = parseInt(String(body._step || '0'), 10) || 0;
  if (step < 0) step = 0;

  let data = getWizardProgress(user.id, id);

  // Pasos condicionales (`when`): el paso que se envía se resuelve contra los
  // datos ANTES de mergearlo (así fue renderizado); el destino se resuelve
  // contra los datos YA mergeados (el tipo de CRM elegido en este paso decide
  // cuál es el siguiente paso visible).
  const visibleBefore = filterWizardSteps(wizard.steps, data);
  if (step >= visibleBefore.length) step = Math.max(0, visibleBefore.length - 1);

  if (action !== 'prev') {
    const currentStep = visibleBefore[step];
    const stepData = currentStep.fields ? parseStepFields(currentStep.fields, body as any) : {};
    // Merge any extra posted fields into data.
    for (const [key, value] of Object.entries(body)) {
      if (key.startsWith('_')) continue;
      // CW-144: los campos declarados del paso ya fueron normalizados por
      // parseStepFields (checkbox → boolean, etc.); no los pise con el valor
      // crudo del body (repeated keys de un multi-select también vienen como
      // array acá y last-win por default rompería la normalización).
      if (key in stepData) continue;
      stepData[key] = value;
    }
    data = { ...data, ...stepData };
  }

  if (action === 'prev') {
    step = Math.max(0, step - 1);
  } else if (action === 'finish') {
    // CW-171: la API key del wizard LLM se persiste encriptada en llm_configs;
    // no dejar una copia en claro en wizard_progress. applyWizardSave corre
    // primero porque necesita la key completa.
    await applyWizardSave(id, data, user.id);
    if (id === 'llm' && 'api_key' in data) {
      const { api_key, ...redacted } = data as Record<string, any>;
      data = redacted;
    }
    // CW-175: la contraseña del admin nuevo se persiste solo como hash en
    // users; no dejar copia en claro en wizard_progress.
    if ('admin_password' in data) {
      const { admin_password, ...redacted } = data as Record<string, any>;
      data = redacted;
    }
    saveWizardProgress(user.id, id, step, data, true);
    const doneBase = wizard.doneUrl || '/admin/wizards';
    const doneSep = doneBase.includes('?') ? '&' : '?';
    return c.redirect(`${doneBase}${doneSep}completed=${encodeURIComponent(id)}`);
  } else {
    // next / skip: avanzar dentro de la lista visible según los datos ya
    // mergeados (puede haber cambiado con este paso, ej. tipo de CRM).
    const visibleAfter = filterWizardSteps(wizard.steps, data);
    step = Math.max(0, Math.min(visibleAfter.length - 1, step + 1));
  }

  saveWizardProgress(user.id, id, step, data);
  const errQ = uploadError ? `&error=${encodeURIComponent(uploadError)}` : '';
  // Feedback de que el paso quedó guardado: solo en «Siguiente» (prev/skip no
  // guardan datos del paso, sería mentira mostrarlo).
  const savedQ = action === 'next' ? '&saved=1' : '';
  return c.redirect(`/admin/wizard/${id}?step=${step}${savedQ}${errQ}`);
}));

export async function applyWizardSave(wizardId: string, data: Record<string, any>, userId: number) {
  try {
    switch (wizardId) {
      case 'general': {
        // Brand identity must land in brand_settings (read by getBrand()/consumers),
        // not in orphaned app_settings keys that nothing reads.
        if (data.company_name) setBrandSetting('company_name', String(data.company_name));
        if (data.website_name) setBrandSetting('website_name', String(data.website_name));
        if (data.website_url) setBrandSetting('website_url', String(data.website_url));
        if (data.timezone) setAppSetting('panel_timezone', String(data.timezone));
        if (data.language) setAppSetting('panel_language', String(data.language));
        if (data.notification_email_to) setAppSetting('notification_email_to', String(data.notification_email_to));
        if (data.notification_email_from) setAppSetting('notification_email_from', String(data.notification_email_from));
        if (data.slack_webhook_url !== undefined) setAppSetting('slack_webhook_url', encryptSecretSafe(String(data.slack_webhook_url)));
        // Datos del admin del step "users": el wizard AGREGA usuarios y nunca
        // renombra/pisa el usuario actual (antes updateUserProfile renombraba
        // la cuenta logueada y el admin perdía acceso: CW-175).
        // - admin_email propio: siempre actualizable.
        // - admin_username igual al actual: sin cambios de nombre.
        // - admin_username nuevo + admin_password: crea un NUEVO admin (mismo
        //   tenant que el usuario actual); sin contraseña solo se avisa.
        // - Renombrar solo al owner por defecto del first-run (user id 1), que
        //   es el flujo documentado de "perfil del admin principal" en la
        //   instalación nueva (el id 1 es el único con poderes de dueño).
        const adminUsername = String(data.admin_username || '').trim();
        const adminEmail = data.admin_email !== undefined ? String(data.admin_email).trim() : undefined;
        const adminPassword = data.admin_password ? String(data.admin_password) : '';
        try {
          const current = getUserById(userId);
          if (adminEmail !== undefined && (!adminUsername || adminUsername === current?.username)) {
            await updateUserProfile(userId, { email: adminEmail });
          }
          if (adminUsername && current && adminUsername !== current.username) {
            const taken = getUserByUsername(adminUsername);
            if (taken) {
              logger.warn(`[wizard] El usuario "${adminUsername}" ya existe (id ${taken.id}): no se tocó.`);
            } else if (userId === 1) {
              await updateUserProfile(userId, {
                username: adminUsername,
                ...(adminEmail !== undefined ? { email: adminEmail } : {}),
              });
            } else if (adminPassword) {
              const created = await createUser(
                adminUsername,
                adminPassword,
                'admin',
                undefined,
                true,
                current.tenant_id ?? 'default',
              );
              if (adminEmail) await updateUserProfile(created.id, { email: adminEmail });
              logger.info(`[wizard] Nuevo usuario admin creado: ${adminUsername} (id ${created.id})`);
            } else {
              logger.warn('[wizard] admin_username distinto al actual sin admin_password: no se creó el usuario. Completá la contraseña en el paso Usuarios.');
            }
          }
        } catch (err: any) {
          logger.warn('[wizard] No se pudo persistir el perfil del admin:', err.message);
        }
        if (data.enable_2fa !== undefined) {
          setAppSetting('admin_2fa_required', data.enable_2fa ? 'true' : 'false');
        }
        // CW-138 (H5): opt-in del home agéntico desde el paso opcional del
        // first-run. Solo se toca si el paso se renderizó (parseStepFields
        // garantiza boolean; ausencia = el paso no participó de esta corrida).
        if (typeof data.home_agentico_enabled === 'boolean') {
          setFeatureOverride('home_agentico', data.home_agentico_enabled, undefined);
        }
        if (typeof data.home_brief_enabled === 'boolean') {
          setAppSetting('home_brief_enabled', data.home_brief_enabled ? 'true' : 'false');
        }
        // CW-140: opt-in del aviso de mensajes entrantes desde el first-run
        // (paridad con Módulos). Mismo criterio que home_agentico: solo se
        // toca si el paso participó de esta corrida (boolean presente).
        if (typeof data.inbound_notify_enabled === 'boolean') {
          setFeatureOverride('inbound_notify', data.inbound_notify_enabled, undefined);
        }
        // CW-143: opt-in del aviso de leads entrantes desde el first-run
        // (paridad con Módulos). Mismo criterio: ausencia = no tocar.
        if (typeof data.lead_notify_enabled === 'boolean') {
          setFeatureOverride('lead_notify', data.lead_notify_enabled, undefined);
        }
        // CW-144: precarga opcional de un responsable de área de leads desde el
        // first-run. El checkbox normalizado por parseStepFields decide si el
        // paso participó; solo con enabled=true + nombre/email/área válidos se
        // crea la fila (tenant 'default', como el resto del wizard general).
        if (typeof data.lead_responsibles_enabled === 'boolean') {
          if (data.lead_responsibles_enabled) {
            const name = String(data.responsible_name || '').trim();
            const email = String(data.responsible_email || '').trim();
            const area = typeof data.responsible_area === 'string' ? data.responsible_area : '';
            if (name && email && isLeadArea(area)) {
              createLeadResponsible('default', { name, email, areas: [area] });
            }
          }
        }
        break;
      }
      case 'home-agentico': {
        // CW-138 (H5): activación del módulo default-OFF + settings del brief
        // matinal. parseStepFields normaliza los checkboxes a boolean, así el
        // desmarcado persiste como OFF (no como "no tocar").
        if (typeof data.home_agentico_enabled === 'boolean') {
          setFeatureOverride('home_agentico', data.home_agentico_enabled, undefined);
        }
        if (typeof data.home_brief_enabled === 'boolean') {
          setAppSetting('home_brief_enabled', data.home_brief_enabled ? 'true' : 'false');
        }
        if (data.home_brief_hour !== undefined && data.home_brief_hour !== '') {
          const hour = Number(data.home_brief_hour);
          if (Number.isFinite(hour)) {
            setAppSetting('home_brief_hour', String(Math.min(23, Math.max(0, Math.round(hour)))));
          }
        }
        break;
      }
      case 'ia-sota': {
        // Módulos IA SOTA (default-OFF): cada checkbox normalizado por
        // parseStepFields persiste su override individual con el mismo
        // mecanismo de Módulos. Ausencia = el paso no participó: no tocar.
        for (const feature of IA_SOTA_FEATURES) {
          if (typeof data[feature] === 'boolean') {
            setFeatureOverride(feature, data[feature], undefined);
          }
        }
        break;
      }
      // CW-202: wizards de cobertura completa. Cada save devuelve lo aplicado;
      // ausencia de checkbox = no tocar el feature (mismo contrato que ia-sota).
      case 'equipo-accesos': applyEquipoSave(data); break;
      case 'contenido-avanzado': applyContenidoSave(data); break;
      case 'audiencia': applyAudienciaSave(data); break;
      case 'multimedia': applyMultimediaSave(data); break;
      case 'analitica': applyAnaliticaSave(data); break;
      case 'conocimiento': applyConocimientoSave(data); break;
      case 'api-acceso': applyApiAccesoSave(data); break;
      case 'marca-blanca': applyMarcaBlancaSave(data); break;
      case 'agentes-autonomos': applyAgentesAutonomosSave(data); break;
      case 'ajustes-sistema': applyAjustesSistemaSave(data); break;
      case 'modules': {
        // Applies the chosen module preset (esencial/estandar/avanzado/total).
        applyPreset(String(data.module_preset || ''));
        break;
      }
      case 'brand': {
        // Same fix as 'general': brand keys belong in brand_settings so the
        // palette/logo/slogan actually reach getBrand() consumers.
        const brandKeys = ['logo_path', 'favicon_path', 'primary_color', 'secondary_color', 'accent_color', 'text_color', 'muted_color', 'slogan', 'company_data', 'panel_title', 'email_from_name'];
        for (const key of brandKeys) {
          if (data[key] !== undefined) setBrandSetting(key as any, String(data[key]));
        }
        invalidateBrandCache();
        break;
      }
      case 'mcp': {
        if (data.mcp_enabled !== undefined) setAppSetting('mcp_server_enabled', data.mcp_enabled ? 'true' : 'false');
        if (data.mcp_api_key) setAppSetting('mcp_api_key', String(data.mcp_api_key));
        if (data.panel_url) setAppSetting('panel_url', String(data.panel_url));
        if (data.allowed_tools) {
          const tools = String(data.allowed_tools).split('\n').map(s => s.trim()).filter(Boolean);
          setAppSetting('mcp_allowed_tools', JSON.stringify(tools));
        }
        break;
      }
      case 'plagiarism': {
        const s = getPlagiarismSettings();
        setPlagiarismSettings({
          enabled: data.enabled === true || data.enabled === 'true',
          default_provider: data.default_provider || s.default_provider,
          searxng_url: data.searxng_url !== undefined ? String(data.searxng_url) : s.searxng_url,
          copyleaks_endpoint: data.copyleaks_endpoint !== undefined ? String(data.copyleaks_endpoint) : s.copyleaks_endpoint,
          copyleaks_api_key: data.copyleaks_api_key ? String(data.copyleaks_api_key) : undefined,
        });
        break;
      }
      case 'ai-writers': {
        // Per-connector feature flag (OFF by default) + encrypted API key.
        // Manual connectors (GrowthBar, ParagraphAI, Anyword) only persist
        // the flag; their 'api key' concept does not apply.
        for (const wid of AI_WRITER_IDS) {
          const patch: {
            enabled: boolean;
            apiKey?: string;
            contentType?: string;
            workflowId?: string;
            template?: string;
          } = {
            enabled: data[`${wid}_enabled`] === true || data[`${wid}_enabled`] === 'true',
          };
          const apiKey = data[`${wid}_api_key`] ? String(data[`${wid}_api_key`]) : '';
          if (apiKey && apiKey !== '••••••••') patch.apiKey = apiKey;
          if (data[`${wid}_content_type`] !== undefined) patch.contentType = String(data[`${wid}_content_type`]);
          if (data[`${wid}_workflow_id`] !== undefined) patch.workflowId = String(data[`${wid}_workflow_id`]);
          if (data[`${wid}_template`] !== undefined) patch.template = String(data[`${wid}_template`]);
          setAiWriterSettings(wid, patch);
        }
        break;
      }
      case 'research': {
        const s = getResearchSettings();
        setResearchSettings({
          default_provider: data.default_provider || s.default_provider,
          searxng_url: data.searxng_url !== undefined ? String(data.searxng_url) : s.searxng_url,
          tavily_api_key: data.tavily_api_key ? String(data.tavily_api_key) : undefined,
          serpapi_api_key: data.serpapi_api_key ? String(data.serpapi_api_key) : undefined,
          firecrawl_endpoint: data.firecrawl_endpoint !== undefined ? String(data.firecrawl_endpoint) : s.firecrawl_endpoint,
          firecrawl_api_key: data.firecrawl_api_key ? String(data.firecrawl_api_key) : undefined,
        });
        break;
      }
      case 'seo': {
        const gscJson = data.gsc_service_account_json ? String(data.gsc_service_account_json).trim() : '';
        if (gscJson) {
          try { JSON.parse(gscJson); setAppSetting('gsc_service_account_json', encryptSecret(gscJson) ?? ''); } catch {}
        }
        setAppSetting('gsc_site_url', data.gsc_site_url ? String(data.gsc_site_url).trim() : '');
        setAppSetting('dataforseo_login', data.dataforseo_login ? String(data.dataforseo_login).trim() : '');
        if (data.dataforseo_password) setAppSetting('dataforseo_password', encryptSecret(String(data.dataforseo_password)) ?? '');
        if (data.google_trends_api_key) setAppSetting('google_trends_api_key', encryptSecret(String(data.google_trends_api_key)) ?? '');
        break;
      }
      case 'email-channel': {
        const provider = String(data.provider || 'brevo');
        const isSmtp = provider === 'smtp';
        createEmailConfig({
          name: String(data.name || `Canal ${provider}`),
          provider,
          apiKey: isSmtp ? String(data.smtp_pass || '') : String(data.api_key || ''),
          endpoint: isSmtp
            ? `smtp://${data.smtp_host || 'localhost'}:${data.smtp_port || 587}`
            : (data.endpoint ? String(data.endpoint) : undefined),
          fromName: String(data.from_name || ''),
          fromEmail: String(data.from_email || ''),
          isDefault: true,
          enabled: true,
        });
        // Reteia mailing: la misma API key alimenta el módulo de campañas
        // (mismo mecanismo de cifrado que /admin/settings/envialosimple).
        if (provider === 'reteiamailing' && data.api_key) {
          setAppSetting('envialosimple_api_key', encryptSecret(String(data.api_key)) ?? '');
          setAppSetting('envialosimple_enabled', 'true');
        }
        break;
      }
      case 'wordpress': {
        createWordPressSite({
          name: String(data.name || 'WordPress'),
          url: String(data.url || ''),
          username: String(data.username || ''),
          appPassword: String(data.app_password || ''),
          defaultCategory: data.default_category ? Number(data.default_category) : null,
          defaultTags: data.default_tags ? String(data.default_tags).split(',').map(t => t.trim()).filter(Boolean) : [],
          enabled: true,
        });
        break;
      }
      case 'grammar': {
        const s = getGrammarSettings();
        setGrammarSettings({
          languagetoolUrl: data.languagetool_url !== undefined ? String(data.languagetool_url) : s.languagetoolUrl,
          languagetoolApiKey: data.languagetool_api_key ? String(data.languagetool_api_key) : undefined,
          cloudUrl: data.cloud_url !== undefined ? String(data.cloud_url) : s.cloudUrl,
          cloudApiKey: data.cloud_api_key ? String(data.cloud_api_key) : undefined,
          ollamaUrl: data.ollama_url !== undefined ? String(data.ollama_url) : s.ollamaUrl,
          ollamaModel: data.ollama_model !== undefined ? String(data.ollama_model) : s.ollamaModel,
          ollamaFallback: data.ollama_fallback !== undefined ? Boolean(data.ollama_fallback) : s.ollamaFallback,
          cloudFallback: data.cloud_fallback !== undefined ? Boolean(data.cloud_fallback) : s.cloudFallback,
          autoCheck: data.auto_check !== undefined ? Boolean(data.auto_check) : s.autoCheck,
          language: data.language !== undefined ? String(data.language) : s.language,
        });
        break;
      }
      case 'templates': {
        if (data.seed_defaults) {
          seedDefaultTemplates(userId);
        }
        break;
      }
      case 'search-verification': {
        const domain = normalizeDomain(String(data.domain || ''));
        if (domain) {
          // El token SIEMPRE se copia de la consola del buscador (el panel no
          // puede inventarlo: Google/Bing comparan contra lo que registraron).
          const token = String(data.custom_token || '').trim() || undefined;
          createSearchVerification({
            domain,
            provider: data.provider === 'bing' ? 'bing' : 'google',
            method: data.method === 'html' ? 'html' : 'dns',
            token,
            notes: `Creado desde el wizard por el usuario ${userId}`,
          });
        }
        break;
      }
      case 'looker-studio': {
        const projectId = String(data.looker_project_id || '').trim();
        if (projectId) {
          createLookerStudioConnection({
            name: String(data.looker_project_id || 'Looker Studio'),
            project_id: projectId,
            report_id: data.looker_report_id ? String(data.looker_report_id).trim() : null,
            embed_url: data.looker_embed_url ? String(data.looker_embed_url).trim() : null,
            client_id_encrypted: data.looker_client_id ? (encryptSecret(String(data.looker_client_id).trim()) ?? null) : null,
            client_secret_encrypted: data.looker_client_secret ? (encryptSecret(String(data.looker_client_secret).trim()) ?? null) : null,
            redirect_uri: `${config.panelUrl}/admin/integrations/looker-studio/callback`,
            scopes: 'https://www.googleapis.com/auth/datastudio',
            enabled: true,
          });
        }
        break;
      }
      case 'automation': {
        const provider = String(data.automation_provider || 'custom').trim() as WebhookIntegration['provider'];
        const direction = String(data.automation_direction || 'outbound').trim() as WebhookIntegration['direction'];
        const events = String(data.automation_events || '')
          .split(',')
          .map((e: string) => e.trim())
          .filter(Boolean);
        createWebhookIntegration({
          name: String(data.automation_name || `Automatización ${provider}`).trim(),
          provider,
          direction,
          webhookUrl: String(data.automation_webhook_url || '').trim() || null,
          secret: String(data.automation_secret || '').trim() || null,
          signingSecret: String(data.automation_signing_secret || '').trim() || null,
          events,
          payloadTemplate: null,
          isActive: data.automation_is_active === true || data.automation_is_active === 'true',
        });
        break;
      }
      case 'prompts': {
        // CW-169: el wizard guardaba prompt_<id>_content en wizard_progress pero
        // ningún consumidor lo leía: todos usan getPromptByName() sobre la tabla
        // `prompts`. Sincronizar acá los 6 maestros (mismo criterio que el POST
        // /admin/prompts/image-master: update si existe, create si no).
        const MASTER_PROMPT_META: Record<string, { category: string }> = {
          system_master: { category: 'system' },
          community_master: { category: 'system' },
          image_master: { category: 'image' },
          image_edit_master: { category: 'image' },
          video_master: { category: 'video' },
          audio_master: { category: 'audio' },
        };
        for (const [name, meta] of Object.entries(MASTER_PROMPT_META)) {
          const content = String(data[`prompt_${name}_content`] || '').trim();
          if (!content) continue; // paso salteado: no pisar lo que haya en la tabla
          const existing = getPromptByName(name);
          if (existing) {
            updatePrompt(existing.id, name, content, existing.is_default === 1, true, existing.category, existing.type as PromptType, existing.quality_options || '{}');
          } else {
            createPrompt(name, content, false, meta.category, name as PromptType, '{}');
          }
        }
        break;
      }
      case 'llm': {
        // CW-169 (misma clase de bug que 'prompts'): provider/endpoint/modelo
        // morían en wizard_progress. Se persiste una config por proveedor:
        // actualiza la activa del mismo provider si existe, si no crea una nueva.
        const provider = String(data.provider || '').trim();
        const endpoint = String(data.endpoint || '').trim();
        const model = String(data.model || '').trim();
        if (!provider || !endpoint || !model) break;
        const existing = getActiveLlmConfigs().find((cfg) => cfg.provider === provider);
        const apiKey = data.api_key ? String(data.api_key).trim() : undefined;
        if (existing) {
          updateLlmConfig(existing.id, {
            name: data.name ? String(data.name).trim() : undefined,
            endpoint,
            model,
            apiKey,
            temperature: data.temperature !== undefined ? Number(data.temperature) : undefined,
            maxTokens: data.max_tokens !== undefined ? Number(data.max_tokens) : undefined,
            isLocal: provider === 'ollama' ? true : undefined,
          });
        } else {
          const hasAny = getActiveLlmConfigs().length > 0;
          createLlmConfig(
            provider,
            data.name ? String(data.name).trim() : `${provider} default`,
            model,
            endpoint,
            apiKey,
            data.temperature !== undefined ? Number(data.temperature) : 0.7,
            data.max_tokens !== undefined ? Number(data.max_tokens) : 2000,
            !hasAny, // default solo si es la primera config activa
            true,
            provider === 'ollama'
          );
        }
        break;
      }
      // Email (notifications), ads and social wizards are informational / guided;
      // users land on the specific config pages to persist credentials securely.
      default:
        break;
    }
    reloadConfigFromDb();
  } catch (err: any) {
    logger.warn(`[wizard] No se pudo aplicar guardado de ${wizardId}:`, err.message);
  }
}

// === Ads onboarding wizard (dedicated route) ===

app.get('/admin/onboarding/ads', requireAuth(async (c, user) => {
  const wizard = adsOnboardingWizard;
  let step = parseInt(c.req.query('step') || '0', 10) || 0;
  if (step < 0) step = 0;
  if (step >= wizard.steps.length) step = wizard.steps.length - 1;
  const savedStep = getWizardStep(user.id, wizard.id);
  if (savedStep > 0 && !c.req.query('step')) {
    step = Math.min(savedStep, wizard.steps.length - 1);
  }
  const data = getWizardProgress(user.id, wizard.id);
  const body = renderStepBody(wizard.steps[step], { wizardId: wizard.id, stepIndex: step, totalSteps: wizard.steps.length, data, panelUrl: config.panelUrl });
  return renderHtml(c, renderWizardLayout(wizard, step, body, user));
}, 'ads.view'));

app.post('/admin/onboarding/ads', requireAuth(async (c, user) => {
  const wizard = adsOnboardingWizard;
  const body = await c.req.parseBody();
  const action = String(body._action || 'next');
  let step = parseInt(String(body._step || '0'), 10) || 0;
  if (step < 0 || step >= wizard.steps.length) step = 0;

  let data = getWizardProgress(user.id, wizard.id);

  if (action !== 'prev') {
    const currentStep = wizard.steps[step];
    const stepData = currentStep.fields ? parseStepFields(currentStep.fields, body as any) : {};
    for (const [key, value] of Object.entries(body)) {
      if (key.startsWith('_')) continue;
      stepData[key] = value;
    }
    data = { ...data, ...stepData };
  }

  if (action === 'prev') {
    step = Math.max(0, step - 1);
  } else if (action === 'skip') {
    step = Math.min(wizard.steps.length - 1, step + 1);
  } else if (action === 'finish') {
    saveWizardProgress(user.id, wizard.id, step, data, true);
    audit(c, 'complete', 'ads_onboarding', undefined, `Usuario ${user.username}`);
    return c.redirect('/admin/ads?onboarding=completed');
  } else {
    step = Math.min(wizard.steps.length - 1, step + 1);
  }

  saveWizardProgress(user.id, wizard.id, step, data);
  return c.redirect(`/admin/onboarding/ads?step=${step}`);
}, 'ads.view'));

app.post('/admin/onboarding/ads/test', requireAuth(async (c, user) => {
  const body = await c.req.parseBody();
  const platform = String(body.platform || '');
  const step = parseInt(String(body._step || '2'), 10) || 2;
  const data = getWizardProgress(user.id, adsOnboardingWizard.id);

  const account = getAdAccounts({ channel: platform, status: 'active' })[0];
  let result: { ok: boolean; message?: string; error?: string } = { ok: false, error: 'No hay cuenta conectada para esta plataforma' };

  if (account) {
    const connector = getAdsConnector(platform);
    if (connector) {
      try {
        result = await connector.testConnection(account);
      } catch (err: any) {
        result = { ok: false, error: err?.message || String(err) };
      }
    } else {
      result = { ok: false, error: 'No hay conector disponible' };
    }
  }

  data[`test_${platform}`] = result;
  saveWizardProgress(user.id, adsOnboardingWizard.id, step, data);
  audit(c, 'test_connection', 'ads_account', account?.id, `Usuario ${user.username}: ${platform} - ${result.ok ? 'OK' : result.error}`);
  return c.redirect(`/admin/onboarding/ads?step=${step}`);
}, 'ads.manage'));

// === BYOK wizard (dedicated routes, CW-84) ===
//
// Served by dedicated routes (not the generic /admin/wizard/:id) because saving
// and testing need the request tenant context and visible Spanish feedback.
// The wizard form is pointed here via the formAction override of
// renderWizardLayout; quick actions (toggle/clear) use button formaction.

/**
 * @summary Wizard progress enriched with the tenant's live BYOK state.
 *
 * The `_saved`/`_usage`/`_events` keys are read by the wizard's custom step
 * renders; they never include key material (public masked view only).
 */
function byokWizardData(userId: number, tenantId: string): Record<string, unknown> {
  const data = getWizardProgress(userId, 'byok');
  return {
    ...data,
    _saved: getByokPublicConfig(tenantId) ?? null,
    _usage: getLlmUsage(tenantId),
    _events: listByokEvents(tenantId, 5),
  };
}

app.get('/admin/byok', requireAuth(async (c, user) => {
  const wizard = byokWizard;
  const tenantId = tenantIdForInsert(getTenantContext(c));
  let step = parseInt(c.req.query('step') || '0', 10) || 0;
  if (step < 0) step = 0;
  if (step >= wizard.steps.length) step = wizard.steps.length - 1;
  const savedStep = getWizardStep(user.id, wizard.id);
  if (savedStep > 0 && !c.req.query('step')) {
    step = Math.min(savedStep, wizard.steps.length - 1);
  }
  const data = byokWizardData(user.id, tenantId);
  const body = renderStepBody(wizard.steps[step], { wizardId: wizard.id, stepIndex: step, totalSteps: wizard.steps.length, data, panelUrl: config.panelUrl });
  const message = String(c.req.query('message') || '');
  const isError = c.req.query('error') === '1';
  const banner = message
    ? infoBox(isError ? 'warning' : 'success', isError ? 'Atención' : 'Listo', escapeHtml(message))
    : '';
  return renderHtml(c, renderWizardLayout(wizard, step, banner + body, user, '/admin/byok'));
}, 'settings.view'));

app.post('/admin/byok', requireAuth(async (c, user) => {
  const wizard = byokWizard;
  const tenantId = tenantIdForInsert(getTenantContext(c));
  const body = await c.req.parseBody();
  const action = String(body._action || 'next');
  let step = parseInt(String(body._step || '0'), 10) || 0;
  if (step < 0 || step >= wizard.steps.length) step = 0;

  let data = getWizardProgress(user.id, wizard.id);

  if (action !== 'prev') {
    const currentStep = wizard.steps[step];
    const stepData = currentStep.fields ? parseStepFields(currentStep.fields, body as any) : {};
    for (const [key, value] of Object.entries(body)) {
      if (key.startsWith('_')) continue;
      stepData[key] = value;
    }
    data = { ...data, ...stepData };
    // Checkbox OFF posts nothing: normalize it explicitly on the last step.
    if (step === wizard.steps.length - 1) {
      data.enabled = body.enabled === '1' || body.enabled === 'on' ? '1' : '';
    }
  }

  if (action === 'prev') {
    step = Math.max(0, step - 1);
    saveWizardProgress(user.id, wizard.id, step, data);
    return c.redirect(`/admin/byok?step=${step}`);
  }

  if (action !== 'finish') {
    step = Math.min(wizard.steps.length - 1, step + 1);
    saveWizardProgress(user.id, wizard.id, step, data);
    return c.redirect(`/admin/byok?step=${step}`);
  }

  // Finish: persist DISABLED, run the real connection test (timeout-bounded),
  // and only enable the override when the provider answers. The plaintext key
  // is never kept in wizard progress or logs.
  const provider = isByokProvider(data.provider) ? data.provider : 'openrouter';
  const wantsEnabled = data.enabled === true || data.enabled === 'true' || data.enabled === 'on' || data.enabled === '1';
  let apiKey: string | undefined;
  if (typeof data.api_key === 'string' && data.api_key.trim() !== '' && data.api_key !== BYOK_KEY_MASK) {
    apiKey = data.api_key.trim();
  }
  const validationError = saveByokConfig(tenantId, {
    provider,
    apiKey,
    baseUrl: String(data.base_url || ''),
    modelDefault: String(data.model_default || ''),
    enabled: false,
  });
  if (validationError) {
    return c.redirect(`/admin/byok?step=1&error=1&message=${encodeURIComponent(validationError)}`);
  }
  const cfg = getByokConfig(tenantId);
  const decrypted = cfg ? decryptSecret(cfg.apiKeyEncrypted) : null;
  const test = await pingByokProvider({
    provider,
    apiKey: decrypted || '',
    baseUrl: String(data.base_url || ''),
    model: String(data.model_default || ''),
  });
  if (!test.ok) {
    markByokVerification(tenantId, { ok: false, error: test.error });
    recordByokEvent(tenantId, 'verification_failed', `Prueba de conexión al guardar: ${test.error || 'error desconocido'}`);
    audit(c, 'test_connection', 'byok_config', tenantId, `BYOK ${provider}: prueba fallida`);
    return c.redirect(`/admin/byok?step=2&error=1&message=${encodeURIComponent(`Guardado, pero la prueba de conexión falló: ${test.error || 'error desconocido'}`)}`);
  }
  markByokVerification(tenantId, { ok: true });
  recordByokEvent(tenantId, 'verified', `Conexión verificada con el modelo ${test.model || String(data.model_default)}.`);
  let message: string;
  if (wantsEnabled) {
    setByokEnabled(tenantId, true);
    recordByokEvent(tenantId, 'enabled', `Override BYOK activado para ${provider} (${String(data.model_default)}).`);
    message = 'Proveedor propio activado: las llamadas de IA de tu empresa usan tu cuenta.';
  } else {
    message = 'Configuración guardada y verificada (override desactivado; el panel sigue usando el proveedor del sistema).';
  }
  saveWizardProgress(user.id, wizard.id, step, { ...data, api_key: data.api_key ? BYOK_KEY_MASK : '' }, true);
  audit(c, 'update', 'byok_config', tenantId, `BYOK guardado: ${provider} · ${String(data.model_default)} · ${wantsEnabled ? 'activado' : 'inactivo'}`);
  return c.redirect(`/admin/byok?step=2&message=${encodeURIComponent(message)}`);
}, 'settings.edit'));

app.post('/admin/byok/toggle', requireAuth(async (c, user) => {
  const tenantId = tenantIdForInsert(getTenantContext(c));
  const body = await c.req.parseBody();
  const cfg = getByokConfig(tenantId);
  if (!cfg) {
    return c.redirect(`/admin/byok?step=2&error=1&message=${encodeURIComponent('No hay configuración BYOK guardada todavía.')}`);
  }
  const enable = String(body._action || '') === 'toggle_on';
  if (!enable) {
    setByokEnabled(tenantId, false);
    recordByokEvent(tenantId, 'disabled', `Override BYOK desactivado para ${cfg.provider}.`);
    audit(c, 'disable', 'byok_config', tenantId, `BYOK desactivado: ${cfg.provider}`);
    return c.redirect(`/admin/byok?step=2&message=${encodeURIComponent('Proveedor propio desactivado. El panel vuelve al proveedor del sistema.')}`);
  }
  const decrypted = decryptSecret(cfg.apiKeyEncrypted);
  if (!decrypted) {
    return c.redirect(`/admin/byok?step=1&error=1&message=${encodeURIComponent(`Falta la API key. Pegala en el paso "Credenciales" antes de activar ${cfg.provider}.`)}`);
  }
  const test = await pingByokProvider({ provider: cfg.provider, apiKey: decrypted, baseUrl: cfg.baseUrl, model: cfg.modelDefault });
  if (!test.ok) {
    markByokVerification(tenantId, { ok: false, error: test.error });
    recordByokEvent(tenantId, 'verification_failed', `Intento de activación: ${test.error || 'error desconocido'}`);
    audit(c, 'test_connection', 'byok_config', tenantId, `BYOK activación fallida: ${cfg.provider}`);
    return c.redirect(`/admin/byok?step=2&error=1&message=${encodeURIComponent(`No se pudo activar: ${test.error || 'error desconocido'}`)}`);
  }
  markByokVerification(tenantId, { ok: true });
  setByokEnabled(tenantId, true);
  recordByokEvent(tenantId, 'enabled', `Override BYOK activado para ${cfg.provider} (${cfg.modelDefault}).`);
  audit(c, 'enable', 'byok_config', tenantId, `BYOK activado: ${cfg.provider}`);
  return c.redirect(`/admin/byok?step=2&message=${encodeURIComponent('Proveedor propio activado: las llamadas de IA usan tu cuenta.')}`);
}, 'settings.edit'));

app.post('/admin/byok/clear', requireAuth(async (c, user) => {
  const tenantId = tenantIdForInsert(getTenantContext(c));
  clearByokConfig(tenantId);
  recordByokEvent(tenantId, 'cleared', 'Configuración BYOK eliminada; vuelve el proveedor del sistema.');
  saveWizardProgress(user.id, byokWizard.id, 0, {}, true);
  audit(c, 'delete', 'byok_config', tenantId, 'BYOK eliminado');
  return c.redirect(`/admin/byok?step=0&message=${encodeURIComponent('Configuración eliminada. El panel usa el proveedor del sistema.')}`);
}, 'settings.edit'));

// === Onboarding wizard (CW-82, slice S6): alta de cliente nuevo end-to-end ===
// Owner-only (crear tenants es operación del dueño, como /admin/tenants).
// Progressive provisioning: al avanzar hacia los pasos 2/3/4 se ejecuta el
// paso correspondiente (reteia/odoo/sgchat); los fallos quedan persistidos
// en onboarding_runs y se reintentan por paso sin duplicar nada.

function renderOnboardingForbidden(c: any, user: any) {
  return renderHtml(c, renderPermissionDeniedPage(c, user), 403);
}

/**
 * @summary Live run (if any) bound to this wizard session's tenant slug.
 */
function onboardingRunForWizard(data: Record<string, unknown>) {
  const slug = String(data.tenant_slug || '').trim();
  return slug ? getOnboardingRun(slug) : undefined;
}

/**
 * @summary Real collaborators for the provisioning steps (SgChat MCP consumer).
 */
function onboardingDeps(): OnboardingDeps {
  return {
    sgchatListTools: listSgChatTools,
    sgchatCall: async (tool, args) => {
      const res = await callSgChatTool(tool, args);
      if (!res) return null;
      return res.ok ? { ok: true } : { ok: false, error: res.error };
    },
  };
}

/**
 * @summary CW-83: registra en el audit log append-only la ejecución del paso
 * Odoo del onboarding (actor humano: la disparó una persona desde el wizard,
 * aunque la escritura la haga el MCP de Odoo). Args y resultado se enmascaran
 * antes de persistir (email → j***@dominio.com).
 */
function auditOdooOnboardingStep(
  c: any,
  user: { username?: string },
  run: { tenant_slug: string; customer_name: string; admin_email: string },
  stepResult: Awaited<ReturnType<typeof runOnboardingStep>>
): void {
  recordAgentAudit({
    tenantId: getTenantContext(c).tenantId ?? 'default',
    tool: 'customer.provision',
    scope: 'ventas',
    kind: 'write',
    args: { tenant_slug: run.tenant_slug, name: run.customer_name, email: run.admin_email },
    resultValue: { status: stepResult.step.status, ref: stepResult.step.ref ?? null, error: stepResult.step.error ?? null },
    result: stepResult.ok ? 'success' : 'error',
    actor: 'human',
    actorId: user.username ?? null,
  });
}

/**
 * @summary Step indexes that trigger a provisioning step on entry.
 */
const ONBOARDING_STEP_EXECUTION: Record<number, OnboardingStep> = { 1: 'reteia', 2: 'odoo', 3: 'sgchat' };

function onboardingWizardData(userId: number, data: Record<string, unknown>, slugHint?: string) {
  const run = onboardingRunForWizard(data) ?? (slugHint ? getOnboardingRun(slugHint) : undefined);
  return {
    ...data,
    ...(run && !data.tenant_slug
      ? { tenant_slug: run.tenant_slug, customer_name: run.customer_name, plan: run.plan, admin_email: run.admin_email }
      : {}),
    _run: run ?? null,
    _deep: {
      odooWebUrl: (process.env.ODOO_WEB_URL || '').trim(),
      sgchatBaseUrl: (getSgChatMcpConfig().baseUrl || '').trim(),
    },
  };
}

app.get('/admin/onboarding', requireAuth(async (c, user) => {
  if (!getTenantContext(c).isOwner) return renderOnboardingForbidden(c, user);
  const wizard = onboardingWizard;
  const slugHint = String(c.req.query('slug') || '').trim() || undefined;
  let step = parseInt(c.req.query('step') || '0', 10) || 0;
  if (step < 0) step = 0;
  if (step >= wizard.steps.length) step = wizard.steps.length - 1;
  const baseData = getWizardProgress(user.id, wizard.id);
  const data = onboardingWizardData(user.id, baseData, slugHint);
  const body = renderStepBody(wizard.steps[step], { wizardId: wizard.id, stepIndex: step, totalSteps: wizard.steps.length, data, panelUrl: config.panelUrl });
  const message = String(c.req.query('message') || '');
  const isError = c.req.query('error') === '1';
  const banner = message
    ? infoBox(isError ? 'warning' : 'success', isError ? 'Atención' : 'Listo', escapeHtml(message))
    : '';
  const html = renderWizardLayout(wizard, step, `<style>${onboardingCss()}</style>` + banner + body, user, '/admin/onboarding');
  return renderHtml(c, html);
}));

app.post('/admin/onboarding', requireAuth(async (c, user) => {
  if (!getTenantContext(c).isOwner) return renderOnboardingForbidden(c, user);
  const wizard = onboardingWizard;
  const body = await c.req.parseBody();
  const action = String(body._action || 'next');
  let step = parseInt(String(body._step || '0'), 10) || 0;
  if (step < 0 || step >= wizard.steps.length) step = 0;

  let data = getWizardProgress(user.id, wizard.id);
  if (action !== 'prev') {
    const currentStep = wizard.steps[step];
    // CW-129: normalize declarative fields first (checkboxes -> boolean when
    // unchecked, since browsers don't submit them) like the generic wizard
    // route does; then merge any extra posted fields as before.
    const stepData: Record<string, unknown> = currentStep.fields
      ? parseStepFields(currentStep.fields, body as any)
      : {};
    for (const [key, value] of Object.entries(body)) {
      if (key.startsWith('_')) continue;
      stepData[key] = value;
    }
    data = { ...data, ...stepData };
  }

  if (action === 'prev') {
    step = Math.max(0, step - 1);
    saveWizardProgress(user.id, wizard.id, step, data);
    return c.redirect(`/admin/onboarding?step=${step}`);
  }

  // Leaving the data step: create (or resume) the run. Idempotent by slug.
  if (step === 0 && (action === 'next' || action === 'finish')) {
    const created = createOnboardingRun({
      customerName: String(data.customer_name || ''),
      tenantSlug: String(data.tenant_slug || ''),
      plan: String(data.plan || ''),
      adminEmail: String(data.admin_email || ''),
    });
    if (!created.ok) {
      return c.redirect(`/admin/onboarding?step=0&error=1&message=${encodeURIComponent(created.error)}`);
    }
    data.tenant_slug = created.run.tenant_slug;
    audit(c, 'create', 'onboarding_run', created.run.tenant_slug, created.existing
      ? `Alta de cliente reanudada: ${created.run.customer_name} (${created.run.tenant_slug})`
      : `Alta de cliente iniciada: ${created.run.customer_name} (${created.run.tenant_slug}, plan ${created.run.plan})`);
  }

  if (action !== 'finish') {
    step = Math.min(wizard.steps.length - 1, step + 1);
    saveWizardProgress(user.id, wizard.id, step, data);
    // Progressive provisioning: execute the step of the page being entered.
    const toRun = ONBOARDING_STEP_EXECUTION[step];
    const run = onboardingRunForWizard(data);
    if (toRun && run && run.steps[toRun].status !== 'done') {
      const stepResult = await runOnboardingStep(run.id, toRun, onboardingDeps());
      // CW-83: el paso Odoo ejecutado por un humano (provisioning via MCP) va
      // al audit log append-only con actor 'human' (misma traza que las tools
      // agénticas). Los otros pasos no tocan Odoo: no se auditan aca.
      if (toRun === 'odoo') auditOdooOnboardingStep(c, user, run, stepResult);
    }
    return c.redirect(`/admin/onboarding?step=${step}`);
  }

  // Finish from the summary: persist completion and report honest state.
  const run = onboardingRunForWizard(data);
  saveWizardProgress(user.id, wizard.id, step, data, true);
  if (run) {
    const pending = ONBOARDING_STEPS.filter((s) => run.steps[s].status !== 'done');
    audit(c, 'update', 'onboarding_run', run.tenant_slug, pending.length
      ? `Asistente finalizado con pendientes: ${pending.join(', ')}`
      : 'Asistente finalizado: alta completa en los 3 sistemas');
    const message = pending.length
      ? `Asistente finalizado. Quedaron pendientes: ${pending.join(', ')}. Podés volver a este asistente y reintentarlos sin duplicar nada.`
      : `Alta de "${run.customer_name}" completa: Reteia, Odoo y SgChat confirmaron.`;
    return c.redirect(`/admin/onboarding?step=${wizard.steps.length - 1}&message=${encodeURIComponent(message)}&error=${pending.length ? '1' : '0'}`);
  }
  return c.redirect('/admin/onboarding?step=0&message=' + encodeURIComponent('Asistente finalizado.'));
}));

/**
 * @summary CW-130 (PARITY): First-Run plan endpoint — additive JSON exposing
 * the wizard state with the shared shape {essential[], activated[], cursor,
 * essential_done, guided_done}. Read-only, owner-only (same gate as the
 * wizard routes); never breaks the existing HTML routes.
 */
app.get('/admin/onboarding/plan', requireAuth(async (c, user) => {
  if (!getTenantContext(c).isOwner) return c.json({ error: 'forbidden' }, 403);
  const data = getWizardProgress(user.id, onboardingWizard.id);
  const state = getWizardState(user.id, onboardingWizard.id);
  const run = onboardingRunForWizard(data);
  return c.json(firstRunPlan({ data, run: run ?? null, stepIndex: state.step, completed: state.completed }));
}));

app.post('/admin/onboarding/retry', requireAuth(async (c, user) => {
  if (!getTenantContext(c).isOwner) return renderOnboardingForbidden(c, user);
  const body = await c.req.parseBody();
  const stepName = String(body.retry_step || '');
  const targetStep = Number(body.retry_step_index ?? body._step ?? 0) || 0;
  const stepIndex = ONBOARDING_STEPS.indexOf(stepName as OnboardingStep);
  if (stepIndex === -1) {
    return c.redirect(`/admin/onboarding?step=${targetStep}&error=1&message=${encodeURIComponent('Paso inválido para reintentar.')}`);
  }
  const data = getWizardProgress(user.id, onboardingWizard.id);
  const run = onboardingRunForWizard(data);
  if (!run) {
    return c.redirect('/admin/onboarding?step=0&error=1&message=' + encodeURIComponent('Todavía no hay un alta iniciada. Completá el paso 1.'));
  }
  const result = await runOnboardingStep(run.id, stepName as OnboardingStep, onboardingDeps());
  // CW-83: el reintento del paso Odoo ejecutado por un humano queda en el
  // audit log append-only con actor 'human' (exitoso o fallido).
  if (stepName === 'odoo') auditOdooOnboardingStep(c, user, run, result);
  audit(c, 'retry', 'onboarding_run', run.tenant_slug, `Reintento del paso ${stepName}: ${result.step.status}`);
  const stepPage = ({ reteia: 1, odoo: 2, sgchat: 3 } as Record<string, number>)[stepName] ?? targetStep;
  const message = result.step.status === 'done'
    ? `Paso "${stepName}" confirmado.`
    : result.step.status === 'manual'
      ? `Paso "${stepName}" quedó en carga manual: seguí las instrucciones en pantalla.`
      : `El paso "${stepName}" sigue sin confirmar: ${result.step.error || 'error sin detalle'}`;
  return c.redirect(`/admin/onboarding?step=${stepPage}&error=${result.step.status === 'done' ? '0' : '1'}&message=${encodeURIComponent(message)}`);
}));

app.post('/admin/onboarding/sgchat-confirm', requireAuth(async (c, user) => {
  if (!getTenantContext(c).isOwner) return renderOnboardingForbidden(c, user);
  const body = await c.req.parseBody();
  const data = getWizardProgress(user.id, onboardingWizard.id);
  const runId = String(body.confirm_run || '') || (onboardingRunForWizard(data)?.id ?? '');
  if (!runId) {
    return c.redirect('/admin/onboarding?step=3&error=1&message=' + encodeURIComponent('No encontramos el alta para confirmar.'));
  }
  const result = confirmSgChatManual(runId, user.username);
  if (!result.ok) {
    return c.redirect(`/admin/onboarding?step=3&error=1&message=${encodeURIComponent(result.error)}`);
  }
  audit(c, 'confirm_manual', 'onboarding_run', result.run.tenant_slug, `Paso sgchat confirmado manualmente por ${user.username}`);
  return c.redirect(`/admin/onboarding?step=3&message=${encodeURIComponent('Confirmado: el paso de SgChat quedó cargado a mano y registrado.')}`);
}));

// === Search verification admin routes ===

app.get('/admin/search-verification', requireAuth(async (c, user) => {
  let message = String(c.req.query('message') || '');
  const isError = c.req.query('error') === '1';
  // Vuelta del wizard finalizado (doneUrl ?completed=<wizardId>): confirmar en
  // pantalla en vez de quedar en silencio.
  if (!message && c.req.query('completed')) {
    message = 'Verificación creada desde el asistente. Ahora publicá el registro en tu DNS (o subí el archivo HTML), confirmá en la consola del buscador y volvé para marcarla como verificada.';
  }
  const records = getSearchVerifications();
  return renderHtml(c, renderSearchVerificationPage(user, records, message || undefined, isError));
}));

app.get('/admin/search-verification/new', requireAuth((c, user) => c.redirect('/admin/wizard/search-verification')));

app.get('/admin/search-verification/:id', requireAuth(async (c, user) => {
  const id = Number(c.req.param('id'));
  const record = getSearchVerificationById(id);
  if (!record) return c.notFound();
  return renderHtml(c, renderSearchVerificationDetailPage(user, record));
}));

app.post('/admin/search-verification/:id/verify-dns', requireAuth(async (c, user) => {
  const id = Number(c.req.param('id'));
  const record = getSearchVerificationById(id);
  if (!record) return c.notFound();
  const result = verifyDnsRecord(record.domain, record.token);
  const message = result.instructions;
  return renderHtml(c, renderSearchVerificationDetailPage(user, record, { ok: result.ok, message }));
}));

app.post('/admin/search-verification/:id/verify-html', requireAuth(async (c, user) => {
  const id = Number(c.req.param('id'));
  const record = getSearchVerificationById(id);
  if (!record) return c.notFound();
  const result = verifyHtmlFile(record.domain, record.html_filename || 'google', record.token);
  const message = result.instructions;
  return renderHtml(c, renderSearchVerificationDetailPage(user, record, { ok: result.ok, message }));
}));

app.post('/admin/search-verification/:id/mark-verified', requireAuth(async (c, user) => {
  const id = Number(c.req.param('id'));
  const record = getSearchVerificationById(id);
  if (!record) return c.notFound();
  updateSearchVerification(id, { status: 'verified', verifiedAt: new Date().toISOString() });
  return c.redirect(`/admin/search-verification?message=${encodeURIComponent('Dominio marcado como verificado.')}`);
}));

app.post('/admin/search-verification/:id/delete', requireAuth(async (c, user) => {
  const id = Number(c.req.param('id'));
  const ok = deleteSearchVerification(id);
  return c.redirect(ok
    ? `/admin/search-verification?message=${encodeURIComponent('Verificación eliminada.')}`
    : `/admin/search-verification?message=${encodeURIComponent('No se encontró la verificación.')}&error=1`);
}));

function getSettingsValues() {
  return {};
}

app.get('/admin/settings-panel', requireAuth(async (c, user) => {
  const { message, isError } = readFlash(c);
  return renderHtml(c, views.settingsPanelPage(user, message, isError));
}));

app.get('/admin/settings', requireAuth(async (c) => {
  return c.redirect('/admin/settings-panel');
}));

app.get('/admin/system', requireAuth(async (c) => {
  return c.redirect('/admin/settings-panel#hub-sistema');
}, 'users.manage', 'roles.manage', 'settings.edit', 'email.edit', 'security.view'));

app.get('/admin/settings/guardrails', requireAuth(async (c, user) => {
  const cfg = getGuardrailConfig();
  const message = c.req.query('message') || undefined;
  const isError = c.req.query('error') === '1';
  return renderHtml(c, views.guardrailsSettingsPage(user, cfg, undefined, message, isError));
}, 'settings.view'));

app.post('/admin/settings/guardrails/save', requireAuth(async (c, user) => {
  const body = await c.req.parseBody();
  const parsed = parseFormBody(body as Record<string, unknown>, guardrailConfigSchema);
  if (!parsed.success) {
    const cfg = getGuardrailConfig();
    return renderHtml(c, views.guardrailsSettingsPage(user, cfg, undefined, parsed.errors.join('; '), true));
  }
  saveGuardrailConfig(parsed.data);
  audit(c, 'update', 'guardrail_config', undefined, 'Configuración de guardrails actualizada');
  return c.redirect('/admin/settings/guardrails?message=' + encodeURIComponent('Configuración guardada') + '&error=0');
}, 'settings.edit'));

app.post('/admin/settings/guardrails/test', requireAuth(async (c) => {
  const { prompt } = await c.req.json() as { prompt?: string };
  const guard = await checkPrompt(String(prompt || ''));
  return c.json(guard);
}, 'settings.view'));

// CW-161: Guard semántico — segundo veredicto (PromptGuard ONNX local +
// Llama Guard LLM) para los mismos call sites async que el scanner regex
// (injection-scan, CW-159). Default: todo off = cero cambio de comportamiento.
app.get('/admin/settings/guard', requireOwner(async (c, user) => {
  const cfg = getSemanticGuardConfig();
  const message = c.req.query('message') || undefined;
  const isError = c.req.query('error') === '1';
  const providers = getAllLlmConfigs().map((r) => ({ id: String(r.id), name: r.name, provider: r.provider }));
  const status = {
    promptguard: getPromptGuardModelStatus(),
    ollama: await ollamaGuardModelStatus(cfg),
  };
  return renderHtml(c, views.semanticGuardSettingsPage(user, cfg, status, providers, message, isError));
}, 'llm.edit'));

app.post('/admin/settings/guard/save', requireOwner(async (c, user) => {
  const body = await c.req.parseBody();
  const mode = (v: unknown): GuardMode => (v === 'audit' || v === 'enforce' ? v : 'off');
  const current = getSemanticGuardConfig();
  const timeoutRaw = Number(body.llmTimeoutMs);
  const next: SemanticGuardConfig = {
    ...current,
    promptguardMode: mode(body.promptguardMode),
    llmMode: mode(body.llmMode),
    llmProvider: String(body.llmProvider ?? 'none').trim() || 'none',
    llmModel: String(body.llmModel ?? '').trim() || 'llama-guard3:1b',
    llmEndpoint: String(body.llmEndpoint ?? '').trim(),
    llmTimeoutMs: Number.isFinite(timeoutRaw) ? Math.min(Math.max(Math.round(timeoutRaw), 200), 60000) : 3000,
    failClosed: body.failClosed === 'on' || body.failClosed === 'true',
    llmCategories: String(body.llmCategories ?? '').split('\n').map((s) => s.trim()).filter(Boolean),
  };
  // API key write-only: blank keeps the stored value.
  saveSemanticGuardConfig(next, String(body.llmApiKey ?? '').trim());
  audit(c, 'update', 'guard_semantic', undefined, 'Configuración del guard semántico actualizada');
  return c.redirect('/admin/settings/guard?message=' + encodeURIComponent('Configuración guardada') + '&error=0');
}, 'llm.edit'));

app.post('/admin/api/guard/test', requireOwner(async (c) => {
  const { text } = await c.req.json() as { text?: string };
  const sample = String(text ?? '');
  return c.json({ regex: scanImperativeContent(sample), semantic: await scanSemantic(sample) });
}, 'llm.edit'));

app.post('/admin/api/guard/model/download', requireOwner(async (c) => {
  const result = await downloadPromptGuardModel();
  if (!result.ok) return c.json(result, 502);
  return c.json(result);
}, 'llm.edit'));

app.post('/admin/api/guard/ollama/pull', requireOwner(async (c) => {
  const result = await ollamaPullGuardModel(getSemanticGuardConfig());
  if (!result.ok) return c.json(result, 502);
  return c.json(result);
}, 'llm.edit'));

app.get('/admin/settings/llm', requireOwner(async (c, user) => {
  const configs = getAllLlmConfigs();
  const editId = c.req.query('edit');
  const editing = editId ? getLlmConfigById(parseInt(editId)) : undefined;
  const values = editing ? { id: editing.id } : getSettingsValues();

  let models: string[] = [];
  if (editing) {
    if (editing.provider === 'ollama') {
      const res = await listOllamaModels(editing.api_key, editing.endpoint);
      models = res.success ? res.models : [];
    } else if (editing.provider === 'openrouter') {
      const res = await listOpenRouterModels(editing.api_key);
      models = res.success ? res.models : [];
    } else if (isOpenAiCompatible(editing.provider)) {
      const res = await listOpenAiCompatibleModels(editing.endpoint || '', editing.api_key || '');
      models = res.success ? res.models : [];
    }
  }

  return renderHtml(c, views.settingsPage(user, configs, values, editing, undefined, false, models));
}, 'llm.edit'));

app.get('/admin/notifications', requireAuth(async (c, user) => {
  const notifications = getAllNotifications();
  return renderHtml(c, views.notificationsPage(user, notifications));
}));

app.post('/admin/notifications/:id/read', requireAuth(async (c, _user) => {
  const id = idParam(c);
  markNotificationRead(id);
  return c.redirect('/admin/notifications');
}));

app.post('/admin/notifications/read-all', requireAuth(async (c, _user) => {
  markAllNotificationsRead();
  return c.redirect('/admin/notifications');
}));

app.post('/admin/notifications/:id/delete', requireAuth(async (c, _user) => {
  const id = idParam(c);
  deleteNotification(id);
  return c.redirect('/admin/notifications');
}));

// GET /admin/email legacy redirige a la configuración unificada de canales de
// email (/admin/email-configs). Los POST legacy (settings/test/subscriptions/
// reports) siguen vivos para integraciones directas.
app.get('/admin/email', requireAuth(async (c) => c.redirect('/admin/email-configs')));

app.post('/admin/email/settings', requireAuth(async (c, user) => {
  const body = await c.req.parseBody();
  const parsed = parseFormBody(body as Record<string, unknown>, emailSettingsSchema);
  if (!parsed.success) {
    return renderHtml(c, views.emailSettingsPage(user, getEmailSettings(), getAllEmailSubscriptions(), getAllScheduledReports(), EMAIL_EVENTS, parsed.errors.join('; '), true));
  }

  const { smtp_host, smtp_port, smtp_user, smtp_pass, smtp_secure, from_address, from_name, enabled } = parsed.data;
  const settings = saveEmailSettings({
    smtpHost: smtp_host || '',
    smtpPort: smtp_port || 587,
    smtpUser: smtp_user || '',
    smtpPass: smtp_pass || '',
    smtpSecure: !!smtp_secure,
    fromAddress: from_address || '',
    fromName: from_name || '',
    enabled: !!enabled,
  });
  audit(c, 'update', 'email_settings', undefined, 'Configuración SMTP guardada');
  return renderHtml(c, views.emailSettingsPage(user, settings, getAllEmailSubscriptions(), getAllScheduledReports(), EMAIL_EVENTS, 'Configuración SMTP guardada.'));
}, 'email.edit'));

app.post('/admin/email/test', requireAuth(async (c, user) => {
  const settings = getEmailSettings();
  const subs = getEmailSubscriptionsForEvent('daily_digest');
  const to = subs.length ? subs[0].email : (settings?.smtp_user || user.username);
  try {
    const { buildEmailTemplate } = await import('./email-templates');
    const brand = getEffectiveBrand();
    const subject = `Test de email — ${brand.panel_title || brand.company_name || 'Panel'}`;
    const { html: htmlBody, text: textBody } = buildEmailTemplate({
      brand,
      subject,
      bodyHtml: '<p>Este es un email de prueba desde el panel.</p><p>Si lo recibiste, la configuración de email funciona correctamente.</p>',
    });
    const result = await sendEmail({
      to,
      subject,
      textBody,
      htmlBody,
    });
    if (!result.success) {
      const message = formatTestResult(false, 'Error enviando email de prueba', result.error);
      return renderHtml(c, views.emailSettingsPage(user, settings, getAllEmailSubscriptions(), getAllScheduledReports(), EMAIL_EVENTS, message, true));
    }
    const message = formatTestResult(true, `Email de prueba enviado a ${to} vía ${result.provider}.`);
    return renderHtml(c, views.emailSettingsPage(user, settings, getAllEmailSubscriptions(), getAllScheduledReports(), EMAIL_EVENTS, message));
  } catch (err: any) {
    const message = formatTestResult(false, 'Error enviando email de prueba', err.message);
    return renderHtml(c, views.emailSettingsPage(user, settings, getAllEmailSubscriptions(), getAllScheduledReports(), EMAIL_EVENTS, message, true));
  }
}, 'email.edit'));

app.post('/admin/email/subscriptions', requireAuth(async (c, user) => {
  const body = await c.req.parseBody();
  const email = String(body.email || '').trim();
  const name = String(body.name || '').trim();
  const events = Array.isArray(body.events) ? body.events.map(String) : body.events ? [String(body.events)] : [];
  if (!email) {
    return renderHtml(c, views.emailSettingsPage(user, getEmailSettings(), getAllEmailSubscriptions(), getAllScheduledReports(), EMAIL_EVENTS, 'El email es obligatorio.', true));
  }
  createEmailSubscription(email, name, events);
  return c.redirect('/admin/email-configs');
}, 'email.edit'));

app.get('/admin/email/subscriptions/:id/edit', requireAuth(async (c, user) => {
  const id = idParam(c);
  const sub = getEmailSubscriptionById(id);
  if (!sub) return c.redirect('/admin/email-configs');
  return renderHtml(c, views.emailSubscriptionEditPage(user, sub, EMAIL_EVENTS));
}, 'email.edit'));

app.post('/admin/email/subscriptions/:id', requireAuth(async (c, user) => {
  const id = idParam(c);
  const body = await c.req.parseBody();
  const email = String(body.email || '').trim();
  const name = String(body.name || '').trim();
  const events = Array.isArray(body.events) ? body.events.map(String) : body.events ? [String(body.events)] : [];
  const enabled = String(body.enabled || '') === 'on';
  if (!email) {
    const sub = getEmailSubscriptionById(id);
    return renderHtml(c, views.emailSubscriptionEditPage(user, sub!, EMAIL_EVENTS, 'El email es obligatorio.', true));
  }
  updateEmailSubscription(id, { email, name, events, enabled });
  return c.redirect('/admin/email-configs');
}, 'email.edit'));

app.post('/admin/email/subscriptions/:id/toggle', requireAuth(async (c, _user) => {
  const id = idParam(c);
  const sub = getEmailSubscriptionById(id);
  if (sub) updateEmailSubscription(id, { enabled: !sub.enabled });
  return c.redirect('/admin/email-configs');
}, 'email.edit'));

app.post('/admin/email/subscriptions/:id/delete', requireAuth(async (c, _user) => {
  const id = idParam(c);
  deleteEmailSubscription(id);
  return c.redirect('/admin/email-configs');
}, 'email.edit'));

app.post('/admin/email/reports', requireAuth(async (c, _user) => {
  const body = await c.req.parseBody();
  upsertScheduledReport({
    reportType: 'daily',
    enabled: String(body.daily_enabled || '') === 'on',
    hour: parseInt(String(body.daily_hour || '9'), 10),
    subject: String(body.daily_subject || 'Resumen diario — Panel IA'),
  });
  upsertScheduledReport({
    reportType: 'weekly',
    enabled: String(body.weekly_enabled || '') === 'on',
    hour: parseInt(String(body.weekly_hour || '9'), 10),
    dayOfWeek: parseInt(String(body.weekly_day || '1'), 10),
    subject: String(body.weekly_subject || 'Reporte semanal — Panel IA'),
  });
  return c.redirect('/admin/email-configs');
}, 'email.edit'));

function getDeployAccounts() {
  return {
    linkedin: db.prepare("SELECT * FROM linkedin_accounts ORDER BY account_type, name").all(),
    twitter: getAllTwitterAccounts(),
    facebook: getAllFacebookAccounts(),
    instagram: getAllInstagramAccounts(),
    bluesky: getAllBlueskyAccounts(),
    tiktok: getAllTiktokAccounts(),
    pinterest: getAllPinterestAccounts(),
    google_business: getAllGoogleBusinessAccounts(),
    youtube: getAllYoutubeAccounts(),
    threads: getAllThreadsAccounts(),
    mastodon: getAllMastodonAccounts(),
  };
}

app.get('/admin/deploy', requireAuth(async (c, user) => {
  const ctx = getDeployContext();
  return renderHtml(c, views.deployPage(user, '', ctx.recentPosts, '', false, ctx.approvedDrafts, ctx.accounts, [], ctx.compositions, ctx.videoProjects, ctx.selectableItems, ctx.websites));
}, 'deploy.run', 'deploy.view'));

app.post('/admin/settings/save', requireOwner(async (c, user) => {
  const body = await c.req.parseBody();
  const parsed = parseFormBody(body as Record<string, unknown>, llmConfigSchema);
  if (!parsed.success) {
    const configs = getAllLlmConfigs();
    const editing = body.id ? getLlmConfigById(Number(body.id)) : undefined;
    return renderHtml(c, views.settingsPage(user, configs, getSettingsValues(), editing, parsed.errors.join('; '), true, []));
  }

  const { id, provider, name, endpoint, api_key: apiKey, model, temperature, max_tokens: maxTokens, is_local, cost_cap_usd, timeout_ms, retries, cooldown_ms, stable_prefix, keep_alive } = parsed.data;
  const isDefault = String(body.is_default || '') === 'on';
  const isActive = String(body.is_active || '') === 'on';
  // Edición: si el campo viene presente pero vacío, se LIMPIA la columna
  // (el zod mapea ''→undefined; con el body crudo distinguimos "vaciar" de "no tocar").
  const rawPrefix = typeof body.stable_prefix === 'string' ? body.stable_prefix.trim() : undefined;
  const stablePrefixToSave = rawPrefix === '' ? '' : stable_prefix;

  if (id) {
    // Write-only key field: a blank api_key keeps the stored value.
    updateLlmConfig(id, { provider, name, model, endpoint, apiKey: apiKey || undefined, temperature, maxTokens, isDefault, isActive, isLocal: is_local, costCapUsd: cost_cap_usd, timeoutMs: timeout_ms, retries, cooldownMs: cooldown_ms, stablePrefix: stablePrefixToSave, keepAlive: keep_alive });
    audit(c, 'update', 'llm', id, `Config LLM ${name} actualizada`);
  } else {
    const cfg = createLlmConfig(provider, name, model, endpoint || undefined, apiKey || undefined, temperature, maxTokens, isDefault, isActive, is_local, cost_cap_usd, timeout_ms, retries, cooldown_ms, stable_prefix, keep_alive);
    audit(c, 'create', 'llm', cfg.id, `Config LLM ${name} creada`);
  }

  return c.redirect('/admin/settings/llm');
}));

// CW-196: ambas acciones de la card "Contexto del sitio web" son owner-only,
// igual que la página que las renderiza (GET /admin/settings/llm usa
// requireOwner): el override del flag es global y no tiene sentido para
// usuarios de tenant.
app.post('/admin/settings/refresh-site-context', requireOwner(async (c, user) => {
  if (!hasPermission(user.id, 'settings.edit')) return renderHtml(c, renderPermissionDeniedPage(c, user), 403);
  const result = await refreshSiteContext();
  const message = result.success
    ? `Contexto del sitio actualizado. Páginas indexadas: ${result.success}. Chunks semánticos: ${result.chunks}.`
    : `No se pudo actualizar el contexto. Errores: ${result.errors.join('; ')}`;
  return renderHtml(c, views.settingsPage(user, getAllLlmConfigs(), getSettingsValues(), undefined, message, result.success === 0, []));
}, 'settings.edit'));

// CW-196: toggle de la búsqueda híbrida RAG (BM25 + vectorial + RRF + re-rank).
// Semántica default-OFF: setFeatureOverride persiste el estado explícito
// (enabled=1 prende, enabled=0 apaga); sin fila el flag queda apagado.
app.post('/admin/settings/rag-hybrid', requireOwner(async (c, user) => {
  if (!hasPermission(user.id, 'settings.edit')) return renderHtml(c, renderPermissionDeniedPage(c, user), 403);
  const body = await c.req.parseBody();
  const enabled = body.enabled === 'on';
  setFeatureOverride('rag_hybrid', enabled);
  audit(c, 'toggle', 'settings', 0, `Búsqueda híbrida RAG ${enabled ? 'activada' : 'desactivada'}`);
  return c.redirect('/admin/settings/llm');
}, 'settings.edit'));

app.post('/admin/settings/:id/default', requireOwner(async (c, user) => {
  if (!hasPermission(user.id, 'llm.edit')) return renderHtml(c, renderPermissionDeniedPage(c, user), 403);
  const id = idParam(c);
  updateLlmConfig(id, { isDefault: true });
  audit(c, 'set_default', 'llm', id, 'Configuración LLM marcada como default');
  return c.redirect('/admin/settings/llm');
}, 'llm.edit'));

app.post('/admin/settings/:id/toggle', requireOwner(async (c, user) => {
  if (!hasPermission(user.id, 'llm.edit')) return renderHtml(c, renderPermissionDeniedPage(c, user), 403);
  const id = idParam(c);
  const cfg = getLlmConfigById(id);
  if (cfg) {
    updateLlmConfig(id, { isActive: !cfg.is_active });
  }
  audit(c, 'toggle', 'llm', id, 'Estado LLM cambiado');
  return c.redirect('/admin/settings/llm');
}, 'llm.edit'));

app.post('/admin/settings/:id/delete', requireOwner(async (c, user) => {
  if (!hasPermission(user.id, 'llm.edit')) return renderHtml(c, renderPermissionDeniedPage(c, user), 403);
  const id = idParam(c);
  deleteLlmConfig(id);
  audit(c, 'delete', 'llm', id, 'Configuración LLM eliminada');
  return c.redirect('/admin/settings/llm');
}, 'llm.edit'));

app.post('/admin/settings/:id/move-up', requireOwner(async (c, user) => {
  if (!hasPermission(user.id, 'llm.edit')) return renderHtml(c, renderPermissionDeniedPage(c, user), 403);
  const id = idParam(c);
  const configs = getAllLlmConfigs();
  const idx = configs.findIndex(cfg => cfg.id === id);
  if (idx > 0) {
    const prev = configs[idx - 1];
    const curr = configs[idx];
    updateLlmConfigSortOrder(prev.id, curr.sort_order);
    updateLlmConfigSortOrder(curr.id, prev.sort_order);
  }
  audit(c, 'reorder', 'llm', id, 'Prioridad LLM cambiada');
  return c.redirect('/admin/settings/llm');
}, 'llm.edit'));

app.post('/admin/settings/:id/move-down', requireOwner(async (c, user) => {
  if (!hasPermission(user.id, 'llm.edit')) return renderHtml(c, renderPermissionDeniedPage(c, user), 403);
  const id = idParam(c);
  const configs = getAllLlmConfigs();
  const idx = configs.findIndex(cfg => cfg.id === id);
  if (idx >= 0 && idx < configs.length - 1) {
    const next = configs[idx + 1];
    const curr = configs[idx];
    updateLlmConfigSortOrder(next.id, curr.sort_order);
    updateLlmConfigSortOrder(curr.id, next.sort_order);
  }
  audit(c, 'reorder', 'llm', id, 'Prioridad LLM cambiada');
  return c.redirect('/admin/settings/llm');
}, 'llm.edit'));

app.post('/admin/settings/test/:id', requireOwner(async (c, user) => {
  if (!hasPermission(user.id, 'llm.edit')) return renderHtml(c, renderPermissionDeniedPage(c, user), 403);
  const id = idParam(c);
  const cfg = getLlmConfigById(id);
  if (!cfg) {
    return renderHtml(c, views.settingsPage(user, getAllLlmConfigs(), getSettingsValues(), undefined, 'Configuración no encontrada.', true, []));
  }

  const result = await testLlmConfig(cfg);
  const message = result.success
    ? formatTestResult(true, `Conexión OK (${cfg.provider} · ${result.model}). Respuesta: ${result.text}`)
    : formatTestResult(false, `Error de conexión (${cfg.provider})`, result.error);
  audit(c, 'test', 'llm', id, result.success ? 'Conexión OK' : `Error: ${result.error}`);
  return renderHtml(c, views.settingsPage(user, getAllLlmConfigs(), getSettingsValues(), undefined, message, !result.success, []));
}, 'llm.edit'));

// E1 (deprecación de rutas legacy): la tabla email_providers quedó SIN
// consumidor; el reemplazo operativo es /admin/email-configs (email-routes.ts).
// Estas rutas redirigen con aviso en vez de seguir sirviendo el CRUD. El
// código original queda comentado abajo y la tabla NO se elimina todavía.
const EMAIL_PROVIDERS_MOVED_MESSAGE = 'Esta sección se movió';
const redirectEmailProvidersLegacy = (c: any) =>
  c.redirect(`/admin/email-configs?message=${encodeURIComponent(EMAIL_PROVIDERS_MOVED_MESSAGE)}&error=0`);

app.get('/admin/settings/email-providers', requireOwner((c) => redirectEmailProvidersLegacy(c), 'email.edit'));
app.get('/admin/settings/email-providers/new', requireOwner((c) => redirectEmailProvidersLegacy(c), 'email.edit'));
app.get('/admin/settings/email-providers/:id/edit', requireOwner((c) => redirectEmailProvidersLegacy(c), 'email.edit'));
app.post('/admin/settings/email-providers/save', requireAuth((c) => redirectEmailProvidersLegacy(c), 'email.edit'));
app.post('/admin/settings/email-providers/:id/default', requireAuth((c) => redirectEmailProvidersLegacy(c), 'email.edit'));
app.post('/admin/settings/email-providers/:id/toggle', requireAuth((c) => redirectEmailProvidersLegacy(c), 'email.edit'));
app.post('/admin/settings/email-providers/:id/delete', requireAuth((c) => redirectEmailProvidersLegacy(c), 'email.edit'));
app.post('/admin/settings/email-providers/:id/move-up', requireAuth((c) => redirectEmailProvidersLegacy(c), 'email.edit'));
app.post('/admin/settings/email-providers/:id/move-down', requireAuth((c) => redirectEmailProvidersLegacy(c), 'email.edit'));
app.post('/admin/settings/email-providers/:id/test', requireAuth((c) => redirectEmailProvidersLegacy(c), 'email.edit'));

/*
Código original conservado (E1) — handlers del CRUD legacy de email_providers.
Se retira el acceso HTTP pero NO se borra la implementación todavía. En la
próxima limpieza, eliminar este bloque junto con la tabla email_providers y
las funciones de db.ts que solo usaba este CRUD.

app.get('/admin/settings/email-providers', requireOwner(async (c, user) => {
  const providers = getAllEmailProviders();
  const editId = c.req.query('edit');
  const editing = editId ? getEmailProviderById(parseInt(editId)) : undefined;
  return renderHtml(c, views.emailProvidersPage(user, providers, editing));
}, 'email.edit'));

app.get('/admin/settings/email-providers/new', requireOwner(async (c, user) => {
  return renderHtml(c, views.emailProvidersPage(user, getAllEmailProviders(), undefined));
}, 'email.edit'));

app.get('/admin/settings/email-providers/:id/edit', requireOwner(async (c, user) => {
  const id = idParam(c);
  const editing = getEmailProviderById(id);
  if (!editing) return c.redirect('/admin/settings/email-providers');
  return renderHtml(c, views.emailProvidersPage(user, getAllEmailProviders(), editing));
}, 'email.edit'));

app.post('/admin/settings/email-providers/save', requireAuth(async (c, user) => {
  const body = await c.req.parseBody();
  const parsed = parseFormBody(body as Record<string, unknown>, emailProviderSchema);
  if (!parsed.success) {
    const providers = getAllEmailProviders();
    const editing = body.id ? getEmailProviderById(Number(body.id)) : undefined;
    return renderHtml(c, views.emailProvidersPage(user, providers, editing, parsed.errors.join('; '), true));
  }

  const { id, provider, name, endpoint, region, api_key: apiKey, from_address, from_name } = parsed.data;
  const isDefault = String(body.is_default || '') === 'on';
  const isActive = String(body.is_active || '') === 'on';

  if (id) {
    // Write-only key field: a blank api_key keeps the stored value.
    updateEmailProvider(id, { provider, name, endpoint, region, apiKey: apiKey || undefined, fromAddress: from_address, fromName: from_name, isDefault, isActive });
    audit(c, 'update', 'email_provider', id, `Proveedor email ${name} actualizado`);
  } else {
    const cfg = createEmailProvider(provider, name, from_address, from_name, apiKey, endpoint, region, {}, isDefault, isActive);
    audit(c, 'create', 'email_provider', cfg.id, `Proveedor email ${name} creado`);
  }

  return c.redirect('/admin/settings/email-providers');
}, 'email.edit'));

app.post('/admin/settings/email-providers/:id/default', requireAuth(async (c, user) => {
  if (!hasPermission(user.id, 'email.edit')) return renderHtml(c, renderPermissionDeniedPage(c, user), 403);
  const id = idParam(c);
  updateEmailProvider(id, { isDefault: true });
  audit(c, 'set_default', 'email_provider', id, 'Proveedor email marcado como default');
  return c.redirect('/admin/settings/email-providers');
}, 'email.edit'));

app.post('/admin/settings/email-providers/:id/toggle', requireAuth(async (c, user) => {
  if (!hasPermission(user.id, 'email.edit')) return renderHtml(c, renderPermissionDeniedPage(c, user), 403);
  const id = idParam(c);
  const cfg = getEmailProviderById(id);
  if (cfg) {
    updateEmailProvider(id, { isActive: !cfg.is_active });
  }
  audit(c, 'toggle', 'email_provider', id, 'Estado proveedor email cambiado');
  return c.redirect('/admin/settings/email-providers');
}, 'email.edit'));

app.post('/admin/settings/email-providers/:id/delete', requireAuth(async (c, user) => {
  if (!hasPermission(user.id, 'email.edit')) return renderHtml(c, renderPermissionDeniedPage(c, user), 403);
  const id = idParam(c);
  deleteEmailProvider(id);
  audit(c, 'delete', 'email_provider', id, 'Proveedor email eliminado');
  return c.redirect('/admin/settings/email-providers');
}, 'email.edit'));

app.post('/admin/settings/email-providers/:id/move-up', requireAuth(async (c, user) => {
  if (!hasPermission(user.id, 'email.edit')) return renderHtml(c, renderPermissionDeniedPage(c, user), 403);
  const id = idParam(c);
  const providers = getAllEmailProviders();
  const idx = providers.findIndex(p => p.id === id);
  if (idx > 0) {
    const prev = providers[idx - 1];
    const curr = providers[idx];
    updateEmailProviderSortOrder(prev.id, curr.sort_order);
    updateEmailProviderSortOrder(curr.id, prev.sort_order);
  }
  audit(c, 'reorder', 'email_provider', id, 'Prioridad proveedor email cambiada');
  return c.redirect('/admin/settings/email-providers');
}, 'email.edit'));

app.post('/admin/settings/email-providers/:id/move-down', requireAuth(async (c, user) => {
  if (!hasPermission(user.id, 'email.edit')) return renderHtml(c, renderPermissionDeniedPage(c, user), 403);
  const id = idParam(c);
  const providers = getAllEmailProviders();
  const idx = providers.findIndex(p => p.id === id);
  if (idx >= 0 && idx < providers.length - 1) {
    const next = providers[idx + 1];
    const curr = providers[idx];
    updateEmailProviderSortOrder(next.id, curr.sort_order);
    updateEmailProviderSortOrder(curr.id, next.sort_order);
  }
  audit(c, 'reorder', 'email_provider', id, 'Prioridad proveedor email cambiada');
  return c.redirect('/admin/settings/email-providers');
}, 'email.edit'));

app.post('/admin/settings/email-providers/:id/test', requireAuth(async (c, user) => {
  if (!hasPermission(user.id, 'email.edit')) return renderHtml(c, renderPermissionDeniedPage(c, user), 403);
  const id = idParam(c);
  const cfg = getEmailProviderById(id);
  if (!cfg) {
    return renderHtml(c, views.emailProvidersPage(user, getAllEmailProviders(), undefined, 'Proveedor no encontrado.', true));
  }

  const settings = getEmailSettings();
  const subscriptions = getEmailSubscriptionsForEvent('daily_digest');
  const to = subscriptions.length ? subscriptions[0].email : (settings?.smtp_user || user.username);
  const result = await testEmailProvider(cfg, to);
  const message = result.success
    ? formatTestResult(true, `Email de prueba enviado vía ${cfg.provider} a ${to}.`)
    : formatTestResult(false, `Error enviando email de prueba (${cfg.provider})`, result.error);
  audit(c, 'test', 'email_provider', id, result.success ? 'Test OK' : `Error: ${result.error}`);
  return renderHtml(c, views.emailProvidersPage(user, getAllEmailProviders(), undefined, message, !result.success));
}, 'email.edit'));
*/

app.get('/admin/settings/models', requireOwner(async (c) => {
  const provider = c.req.query('provider') || 'ollama';
  const endpoint = (c.req.query('endpoint') || '').trim();
  const apiKey = (c.req.query('api_key') || '').trim();

  let result: { success: boolean; models: string[]; error?: string } = { success: false, models: [] };
  if (provider === 'ollama') {
    result = await listOllamaModels(apiKey, endpoint);
  } else if (provider === 'openrouter') {
    result = await listOpenRouterModels(apiKey);
  } else if (isOpenAiCompatible(provider)) {
    result = await listOpenAiCompatibleModels(endpoint, apiKey);
  } else {
    result = { success: false, models: [], error: `Provider ${provider} no soporta listado de modelos.` };
  }

  return c.json(result);
}, 'llm.edit'));

// CW-171: test de conexión contra credenciales aún NO guardadas (uso desde el
// wizard de LLM). POST (no GET) para que la API key no quede en access logs.
app.post('/admin/settings/test-llm', requireOwner(async (c) => {
  // El wizard y la vista moderna mandan JSON; el form clásico manda
  // form-encoded. parseBody() no parsea JSON, así que se discrimina por
  // content-type (sin esto el "Probar conexión" del wizard siempre daba 400).
  const ct = c.req.header('content-type') || '';
  const body: Record<string, unknown> = ct.includes('application/json')
    ? await c.req.json().catch(() => ({}))
    : await c.req.parseBody();
  const provider = String(body.provider || '').trim();
  const endpoint = String(body.endpoint || '').trim();
  const apiKey = String(body.api_key || '').trim();
  const model = String(body.model || '').trim();
  if (!provider || !endpoint || !model) {
    return c.json({ success: false, error: 'Faltan provider, endpoint o model.' }, 400);
  }
  const result = await testLlmConfig({ provider, endpoint, api_key: apiKey || null, model });
  return c.json({ success: result.success, model: result.model, text: result.text, error: result.error });
}, 'llm.edit'));

// CW-177: test de conexión de la app de Facebook con las credenciales guardadas
// en el wizard (pueden no estar guardadas aún en app_settings). POST para que
// el secret no quede en access logs. Solo lee wizard_progress del usuario.
app.post('/admin/settings/test-facebook', requireAuth(async (c, user) => {
  const data = getWizardProgress(user.id, 'facebook') as Record<string, any>;
  const appId = String(data.client_id || '').trim();
  const appSecret = String(data.client_secret || '').trim();
  if (!appId || !appSecret) {
    return c.json({ success: false, error: 'Faltan client_id o client_secret del wizard de Facebook.' }, 400);
  }
  try {
    const appToken = `${appId}|${appSecret}`;
    const res = await fetch(`https://graph.facebook.com/v18.0/${encodeURIComponent(appId)}?fields=id&access_token=${encodeURIComponent(appToken)}`);
    const body = await res.json().catch(() => ({}));
    if (!res.ok || body.error) {
      return c.json({ success: false, error: body.error?.message || `HTTP ${res.status}` });
    }
    return c.json({ success: true, message: `App de Facebook verificada (id=${body.id ?? appId}).` });
  } catch (err: any) {
    return c.json({ success: false, error: err.message });
  }
}, 'social.edit'));

// CW-177: test de conexión de las apps de LinkedIn (settings/wizard) contra las
// cuentas conectadas. Devuelve un resultado por tipo de app (personal, page,
// community): configurada o no, y éxito de token si hay cuenta del tipo.
app.post('/admin/settings/test-linkedin', requireAuth(async (c) => {
  const types: Array<'personal' | 'page' | 'community'> = ['personal', 'page', 'community'];
  const accounts = getAllLinkedInAccounts();
  const results: Array<Record<string, unknown>> = [];
  for (const type of types) {
    const cfg = getLinkedInAppConfig(type);
    const configured = !!(cfg.clientId && cfg.clientSecret);
    if (!configured) {
      results.push({ type, configured: false, success: false, error: `App ${type} no configurada.` });
      continue;
    }
    const account = [...accounts].reverse().find(a => a.account_type === type);
    if (!account) {
      results.push({ type, configured: true, success: true, message: `App ${type} configurada; no hay cuenta conectada para probar el token.` });
      continue;
    }
    try {
      const result = await testLinkedInConnection(type, account as any);
      results.push({ type, configured: true, success: result.success, message: result.message, error: result.error });
    } catch (err: any) {
      results.push({ type, configured: true, success: false, error: err.message });
    }
  }
  return c.json({ results });
}, 'social.edit'));

// CW-177: test de envío con la configuración del wizard de email-channel (puede
// no estar guardada aún en email_configs). Soporta providers de API key y SMTP;
// reteiamailing envía mediante campañas y no admite envío único de prueba.
app.post('/admin/wizard/email-channel/test-send', requireAuth(async (c, user) => {
  const body = await c.req.json().catch(() => ({})) as { test_email?: string };
  const to = String(body.test_email || '').trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) {
    return c.json({ success: false, error: 'Email de destino inválido.' }, 400);
  }
  const data = getWizardProgress(user.id, 'email-channel') as Record<string, any>;
  const provider = String(data.provider || '').trim();
  const fromEmail = String(data.from_email || '').trim();
  const fromName = String(data.from_name || '').trim() || fromEmail;
  if (!provider) {
    return c.json({ success: false, error: 'Todavía no elegiste un proveedor en el wizard de email.' }, 400);
  }
  if (provider === 'reteiamailing') {
    return c.json({ success: false, error: 'Reteia mailing envía mediante campañas: no admite envío de prueba individual.' });
  }
  if (provider === 'smtp') {
    const host = String(data.smtp_host || '').trim();
    const port = parseInt(String(data.smtp_port || ''), 10);
    const smtpUser = String(data.smtp_user || '').trim();
    const smtpPass = String(data.smtp_pass || '');
    if (!host || !port || !fromEmail) {
      return c.json({ success: false, error: 'Faltan host, puerto o remitente SMTP.' }, 400);
    }
    const smtpCfg: SmtpConfig = {
      host,
      port,
      user: smtpUser,
      pass: smtpPass,
      secure: data.smtp_secure === true || data.smtp_secure === 'true' || data.smtp_secure === 'on' || data.smtp_secure === 1,
      fromAddress: fromEmail,
      fromName,
    };
    try {
      await sendEmailSmtp(smtpCfg, to, 'Test de conexión - Panel', 'Este es un email de prueba enviado desde el panel. Si lo recibiste, la configuración funciona correctamente.');
      return c.json({ success: true });
    } catch (err: any) {
      return c.json({ success: false, error: err.message });
    }
  }
  const apiKey = String(data.api_key || '').trim();
  if (!apiKey || !fromEmail) {
    return c.json({ success: false, error: 'Faltan API key o remitente.' }, 400);
  }
  // Config efímera (id=0): sendTestEmail la usa para enviar sin tocar la tabla.
  const config: EmailConfig = {
    id: 0,
    name: String(data.name || 'wizard-test'),
    provider: provider as EmailConfig['provider'],
    api_key_encrypted: encryptSecret(apiKey) ?? '',
    endpoint: String(data.endpoint || '').trim() || null,
    from_name: fromName,
    from_email: fromEmail,
    is_default: 0,
    enabled: 1,
    test_sent_at: null,
    created_at: '',
    updated_at: '',
  };
  const result = await sendTestEmail(config, to);
  return c.json({ success: result.success, error: result.error });
}, 'email.edit'));

app.post('/admin/settings/list-models/:id', requireAuth(async (c, user) => {
  if (!hasPermission(user.id, 'llm.edit')) return renderHtml(c, renderPermissionDeniedPage(c, user), 403);
  const id = idParam(c);
  const cfg = getLlmConfigById(id);
  if (!cfg) {
    return renderHtml(c, views.settingsPage(user, getAllLlmConfigs(), getSettingsValues(), undefined, 'Configuración no encontrada.', true, []));
  }

  let models: string[] = [];
  let error = '';
  if (cfg.provider === 'ollama') {
    const res = await listOllamaModels(cfg.api_key, cfg.endpoint);
    models = res.models;
    error = res.error || '';
  } else if (cfg.provider === 'openrouter') {
    const res = await listOpenRouterModels(cfg.api_key);
    models = res.models;
    error = res.error || '';
  } else if (isOpenAiCompatible(cfg.provider)) {
    const res = await listOpenAiCompatibleModels(cfg.endpoint || '', cfg.api_key || '');
    models = res.models;
    error = res.error || '';
  } else {
    error = `Provider ${cfg.provider} no soporta listado de modelos.`;
  }

  const message = models.length
    ? `Modelos disponibles (${cfg.name}): ${models.slice(0, 30).join(', ')}${models.length > 30 ? ` y ${models.length - 30} más.` : '.'}`
    : `No se pudieron listar modelos: ${error || 'respuesta vacía'}`;
  return renderHtml(c, views.settingsPage(user, getAllLlmConfigs(), getSettingsValues(), cfg, message, !models.length, models));
}, 'llm.edit'));

// === Ajustes de marca ===

app.get('/admin/brand', requireAuth((c, user) => {
  if (!hasPermission(user.id, 'brand.edit')) return renderHtml(c, renderPermissionDeniedPage(c, user), 403);
  const { message, isError } = readFlash(c);
  return renderHtml(c, views.brandSettingsPage(user, getBrand(), message, isError));
}, 'brand.edit'));

app.post('/admin/brand', requireAuth(async (c, user) => {
  if (!hasPermission(user.id, 'brand.edit')) return renderHtml(c, renderPermissionDeniedPage(c, user), 403);
  const body = await c.req.parseBody();
  const keys = [
    'company_name', 'slogan', 'company_data', 'logo_path', 'favicon_path',
    'primary_color', 'secondary_color', 'accent_color', 'text_color', 'muted_color',
    'panel_title', 'email_from_name', 'default_blog_author', 'website_url', 'website_name',
    'pwa_theme_color', 'pwa_background_color',
  ];
  for (const key of keys) {
    setBrandSetting(key, String(body[key] ?? ''));
  }
  invalidateBrandCache();
  audit(c, 'update', 'brand', undefined, 'Ajustes de marca guardados');
  return c.redirect('/admin/brand?message=' + encodeURIComponent('Ajustes de marca guardados'));
}, 'brand.edit'));

app.get('/admin/brand/export', requireAuth(async (c, user) => {
  if (!hasPermission(user.id, 'brand.edit')) return renderHtml(c, renderPermissionDeniedPage(c, user), 403);
  const brand = getBrand();
  const prompts = getAllPrompts().filter(p => ['community_master', 'image_master', 'image_edit_master', 'video_master', 'audio_master'].includes(p.name));
  const payload = {
    version: 1,
    exported_at: new Date().toISOString(),
    brand,
    prompts: prompts.map(p => ({ name: p.name, content: p.content, category: p.category })),
  };
  return new Response(JSON.stringify(payload, null, 2), {
    headers: {
      'Content-Type': 'application/json',
      'Content-Disposition': 'attachment; filename="brand-prompts.json"',
    },
  });
}, 'brand.edit'));

app.get('/admin/brand/import', requireAuth(async (c, user) => {
  if (!hasPermission(user.id, 'brand.edit')) return renderHtml(c, renderPermissionDeniedPage(c, user), 403);
  return renderHtml(c, views.brandSettingsPage(user, getBrand(), undefined, false, true));
}, 'brand.edit'));

app.post('/admin/brand/import', requireAuth(async (c, user) => {
  if (!hasPermission(user.id, 'brand.edit')) return renderHtml(c, renderPermissionDeniedPage(c, user), 403);
  const body = await c.req.parseBody();
  const file = body.file as File | undefined;
  if (!file || !(file instanceof File)) {
    return c.redirect('/admin/brand/import?message=No+se+envió+archivo&error=1');
  }
  try {
    const text = await file.text();
    const payload = JSON.parse(text);
    if (payload.brand) {
      for (const [key, value] of Object.entries(payload.brand)) {
        setBrandSetting(key as any, String(value));
      }
      invalidateBrandCache();
    }
    if (Array.isArray(payload.prompts)) {
      for (const p of payload.prompts) {
        const existing = getPromptByName(p.name);
        if (existing) {
          updatePrompt(existing.id, p.name, p.content, false, true, p.category || existing.category);
        } else {
          createPrompt(p.name, p.content, false, p.category || 'system');
        }
      }
    }
    audit(c, 'import', 'brand', undefined, 'Importación de brand + prompts');
    return c.redirect('/admin/brand?message=' + encodeURIComponent('Importación completada'));
  } catch (err: any) {
    return c.redirect('/admin/brand/import?message=' + encodeURIComponent('Error: ' + err.message) + '&error=1');
  }
}, 'brand.edit'));

app.post('/admin/brand/test-email', requireAuth(async (c, user) => {
  if (!hasPermission(user.id, 'brand.edit')) return renderHtml(c, renderPermissionDeniedPage(c, user), 403);
  const settings = getEmailSettings();
  if (!settings || !settings.enabled) {
    return c.redirect('/admin/brand?message=' + encodeURIComponent('El envío de emails no está activo. Configurá SMTP primero.') + '&error=1');
  }
  const to = user.email || settings.smtp_user;
  if (!to) {
    return c.redirect('/admin/brand?message=' + encodeURIComponent('No hay dirección de email destino.') + '&error=1');
  }
  try {
    const { buildEmailTemplate } = await import('./email-templates');
    const brand = getEffectiveBrand();
    const subject = `Test de marca — ${brand.panel_title || brand.company_name || 'Panel'}`;
    const { html: htmlBody, text: textBody } = buildEmailTemplate({
      brand,
      subject,
      bodyHtml: `<p>Este es un email de prueba con la marca configurada.</p><p>Logo, colores y datos de la empresa se renderizan automáticamente.</p>`,
      actionText: 'Ir al panel',
      actionUrl: config.panelUrl,
    });
    const result = await sendEmail({
      to,
      subject,
      textBody,
      htmlBody,
    });
    if (!result.success) {
      return c.redirect('/admin/brand?message=' + encodeURIComponent('Error enviando email de prueba: ' + result.error) + '&error=1');
    }
    audit(c, 'test', 'brand', undefined, `Email de prueba de marca enviado a ${to} vía ${result.provider}`);
    return c.redirect('/admin/brand?message=' + encodeURIComponent(`Email de prueba enviado a ${to} vía ${result.provider}`));
  } catch (err: any) {
    return c.redirect('/admin/brand?message=' + encodeURIComponent('Error enviando email de prueba: ' + err.message) + '&error=1');
  }
}, 'brand.edit'));

app.get('/admin/brand/preview-email', requireAuth(async (c, _user) => {
  const { buildEmailTemplate } = await import('./email-templates');
  const brand = getEffectiveBrand();
  const subject = `Vista previa — ${brand.panel_title || brand.company_name || 'Panel'}`;
  const { html } = buildEmailTemplate({
    brand,
    subject,
    bodyHtml: '<p>Este es un ejemplo de cómo se verán los emails automáticos con la marca configurada.</p><p>Podés incluir reportes, alertas y notificaciones.</p>',
    actionText: 'Ver en el panel',
    actionUrl: config.panelUrl,
  });
  return c.html(html);
}, 'brand.edit'));

// === Configuración de generación de imágenes ===

app.get('/admin/image-configs', requireAuth(async (c, user) => {
  const configs = getAllImageConfigs();
  const editId = c.req.query('edit');
  const editing = editId ? getImageConfigById(parseInt(editId)) : undefined;
  const { message, isError } = readFlash(c);
  return renderHtml(c, views.imageConfigsPage(user, configs, editing, message, isError));
}, 'image.edit'));

app.post('/admin/image-configs/save', requireAuth(async (c, user) => {
  const body = await c.req.parseBody();
  const parsed = parseFormBody(body as Record<string, unknown>, imageConfigSchema);
  if (!parsed.success) {
    const configs = getAllImageConfigs();
    const editing = body.id ? getImageConfigById(Number(body.id)) : undefined;
    return renderHtml(c, views.imageConfigsPage(user, configs, editing, parsed.errors.join('; '), true));
  }

  const { id, provider, name, endpoint, api_key: apiKey, model, size, steps } = parsed.data;
  const isDefault = String(body.is_default || '') === 'on';
  const isActive = String(body.is_active || '') === 'on';

  if (id) {
    updateImageConfig(id, { provider, name, endpoint, apiKey, model, size, steps, isDefault, isActive });
    audit(c, 'update', 'image_configs', id, `Image config ${name} actualizada`);
  } else {
    const cfg = createImageConfig(provider, name, model, endpoint || undefined, apiKey || undefined, size, steps, isDefault, isActive);
    audit(c, 'create', 'image_configs', cfg.id, `Image config ${name} creada`);
  }

  return c.redirect('/admin/image-configs');
}, 'image.edit'));

app.post('/admin/image-configs/:id/default', requireAuth(async (c, _user) => {
  const id = idParam(c);
  updateImageConfig(id, { isDefault: true });
  return c.redirect('/admin/image-configs');
}, 'image.edit'));

app.post('/admin/image-configs/:id/toggle', requireAuth(async (c, _user) => {
  const id = idParam(c);
  const cfg = getImageConfigById(id);
  if (cfg) {
    updateImageConfig(id, { isActive: !cfg.is_active });
  }
  return c.redirect('/admin/image-configs');
}, 'image.edit'));

app.post('/admin/image-configs/:id/delete', requireAuth(async (c, _user) => {
  const id = idParam(c);
  deleteImageConfig(id);
  return c.redirect('/admin/image-configs');
}, 'image.edit'));

app.post('/admin/image-configs/:id/move-up', requireAuth(async (c, _user) => {
  const id = idParam(c);
  const configs = getAllImageConfigs();
  const idx = configs.findIndex(cfg => cfg.id === id);
  if (idx > 0) {
    const prev = configs[idx - 1];
    const curr = configs[idx];
    updateImageConfigSortOrder(prev.id, curr.sort_order);
    updateImageConfigSortOrder(curr.id, prev.sort_order);
  }
  return c.redirect('/admin/image-configs');
}, 'image.edit'));

app.post('/admin/image-configs/:id/move-down', requireAuth(async (c, _user) => {
  const id = idParam(c);
  const configs = getAllImageConfigs();
  const idx = configs.findIndex(cfg => cfg.id === id);
  if (idx >= 0 && idx < configs.length - 1) {
    const next = configs[idx + 1];
    const curr = configs[idx];
    updateImageConfigSortOrder(next.id, curr.sort_order);
    updateImageConfigSortOrder(curr.id, next.sort_order);
  }
  return c.redirect('/admin/image-configs');
}, 'image.edit'));

app.post('/admin/image-configs/:id/test', requireAuth(async (c, _user) => {
  const id = idParam(c);
  const result = await testImageConfig(id);
  const message = result.success
    ? formatTestResult(true, `Test OK · imagen generada: ${result.path}`)
    : formatTestResult(false, 'Error de test de generación de imagen', result.error);
  return c.redirect(`/admin/image-configs?message=${encodeURIComponent(message)}&error=${result.success ? '0' : '1'}`);
}, 'image.edit'));

// === Generación de imágenes ===

app.get('/admin/generate-image', requireAuth(async (c, user) => {
  const configs = getAllImageConfigs();
  const resultParam = c.req.query('result');
  const { message, isError } = readFlash(c);
  let result: GenerateImageResult | undefined;
  let formValues: Record<string, string> | undefined;
  if (resultParam) {
    // Backwards compatibility: legacy redirects carried the payload in the URL.
    try {
      const decoded = JSON.parse(Buffer.from(resultParam, 'base64').toString('utf-8'));
      result = decoded.result;
      formValues = decoded.formValues;
    } catch {
      // Ignore invalid payload.
    }
  } else {
    // Current flow: the POST stores the last result per user and redirects
    // without a query string, so the response header stays small (nginx
    // buffer). Read it once and clear it so it does not accumulate.
    const settingKey = `generate_image_last_result_${user.id}`;
    const stored = getAppSetting(settingKey);
    if (stored) {
      deleteAppSetting(settingKey);
      try {
        const decoded = JSON.parse(stored);
        result = decoded.result;
        formValues = decoded.formValues;
      } catch {
        // Ignore corrupted payload.
      }
    }
  }
  return renderHtml(c, views.generateImagePage(user, configs, result, formValues, message, isError));
}, 'image.view'));

app.post('/admin/generate-image', requireAuth(async (c, user) => {
  const body = await c.req.parseBody();
  const prompt = String(body.prompt || '').trim();
  const configId = body.image_config_id ? parseInt(String(body.image_config_id)) : undefined;
  const network = String(body.network || '').trim() || undefined;
  const sizeValue = String(body.size || '').trim();
  const style = String(body.style || '').trim();
  const branding = String(body.branding || '') === 'on';
  const useReference = String(body.use_reference_image || '') === 'on';
  const referenceImage = useReference ? String(body.reference_image || '').trim() : undefined;
  const editInstruction = useReference ? String(body.edit_instruction || '').trim() : undefined;

  if (!prompt) {
    return c.redirect('/admin/generate-image?message=' + encodeURIComponent('El prompt es obligatorio.') + '&error=1');
  }

  const variants: string[] = [];
  for (const key of Object.keys(body)) {
    const match = key.match(/^image_variant_(.+)$/);
    if (match && NETWORK_SIZES[match[1]] && String(body[key]) === 'on') {
      variants.push(match[1]);
    }
  }

  const imageConfig = configId ? getImageConfigById(configId) : undefined;
  const finalPrompt = buildImagePromptFromUserPrompt(prompt, network, editInstruction);
  const options: GenerateImageOptions = {
    prompt: finalPrompt,
    config: imageConfig,
    slug: 'gen',
    network,
    branding,
    referenceImagePath: referenceImage,
    editInstruction,
    generateVariants: variants.length ? variants : undefined,
  };

  if (sizeValue && sizeValue !== 'auto') {
    options.masterSize = sizeValue;
  }

  // Enforce the monthly image generation limit before consuming provider quota.
  try {
    const { enforceLimitSync, countImageGenerationsThisMonth } = await import('./license');
    const check = enforceLimitSync('image_generations_per_month', countImageGenerationsThisMonth());
    if (!check.allowed) throw new Error(check.message || 'Límite de imágenes generadas por mes alcanzado.');
  } catch (err: any) {
    return c.redirect('/admin/generate-image?message=' + encodeURIComponent('No se pudo generar la imagen. Probá con otra descripción o revisá la configuración de imágenes.') + '&error=1');
  }

  const result = await generateImage(options);
  audit(c, 'generate', 'image', undefined, `Generación de imagen: ${prompt.slice(0, 80)}`);

  // Track the generation so the dashboard and limit checks reflect real usage.
  // Failures are recorded too, so image generation errors are traceable.
  if (result.success && result.path) {
    try {
      createImageGeneration({ userId: user.id, prompt: finalPrompt, resultPath: result.path, status: 'completed' }, true);
    } catch (err: any) {
      logger.warn('[generate-image] No se pudo registrar la generación:', err.message);
    }
  } else if (!result.success) {
    logger.error('[generate-image] Falló la generación de imagen:', result.error || 'error desconocido');
    try {
      createImageGeneration({ userId: user.id, prompt: finalPrompt, status: 'error', errorMessage: result.error || 'error desconocido' }, true);
    } catch (err: any) {
      logger.warn('[generate-image] No se pudo registrar el fallo de la generación:', err.message);
    }
  }

  const formValues: Record<string, string> = {
    prompt,
    image_config_id: String(configId || ''),
    network: network || '',
    size: sizeValue || 'auto',
    style: style || '',
    branding: branding ? 'on' : '',
    use_reference_image: useReference ? 'on' : '',
    reference_image: referenceImage || '',
    edit_instruction: editInstruction || '',
  };
  for (const v of variants) {
    formValues[`image_variant_${v}`] = 'on';
  }

  // Store the last result per user and redirect without a query string: the
  // old base64 payload in the Location header exceeded nginx's header buffer
  // ('upstream sent too big header' -> 502) for large results with variants.
  try {
    setAppSetting(`generate_image_last_result_${user.id}`, JSON.stringify({ result, formValues }));
  } catch (err: any) {
    logger.warn('[generate-image] No se pudo guardar el último resultado:', err.message);
  }
  return c.redirect('/admin/generate-image');
}, 'image.edit'));

app.get('/admin/api/image-gallery', requireAuth(async (c, _user) => {
  return c.json({ images: listGeneratedImages() });
}, 'image.view'));

app.get('/admin/image-gallery', requireAuth(async (c, user) => {
  const images = listGeneratedImages();
  const { message, isError } = readFlash(c);
  return renderHtml(c, views.generatedImageGalleryPage(user, images, message, isError));
}, 'image.view'));

app.post('/admin/image-gallery/use-for-draft', requireAuth(async (c, user) => {
  const body = await c.req.parseBody();
  const imagePath = String(body.image_path || '').trim();
  if (!imagePath) {
    return c.redirect('/admin/image-gallery?message=' + encodeURIComponent('No se recibió una imagen válida.') + '&error=1');
  }

  const insertDraft = db.prepare(`
    INSERT INTO drafts (title, content, content_type, hero_image, hero_alt, category, country, status)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const result = insertDraft.run(
    'Borrador con imagen',
    'Imagen generada seleccionada desde la galería. Revisá y editá el contenido antes de publicar.',
    'post',
    imagePath,
    'Imagen generada por IA',
    'ia',
    'both',
    'pending'
  );
  const draftId = Number(result.lastInsertRowid);
  const asset = registerGeneratedMediaAsset(imagePath, 'image', 'Imagen de galería', 'generated');
  if (asset) {
    createAssetRelation('draft', draftId, 'media_asset', asset.id, 'generated_from');
  }
  audit(c, 'create', 'drafts', draftId, 'Borrador creado desde galería de imágenes');
  return c.redirect(`/admin/review/${draftId}?message=${encodeURIComponent('Borrador creado con la imagen seleccionada')}&error=0`);
}, 'image.edit'));

// === Editor de composiciones de imagen ===

app.get('/admin/image-editor', requireAuth(async (c, user) => {
  const compositions = listImageCompositions();
  const { message, isError } = readFlash(c);
  return renderHtml(c, views.imageEditorGalleryPage(user, compositions, message, isError));
}, 'image.view'));

app.get('/admin/image-editor/new', requireAuth(async (c, user) => {
  const base = c.req.query('base') || '';
  const { message, isError } = readFlash(c);
  return renderHtml(c, views.imageEditorPage(user, undefined, base, message, isError));
}, 'image.view'));

app.get('/admin/image-editor/:id', requireAuth(async (c, user) => {
  const id = idParam(c);
  const composition = getImageComposition(id);
  if (!composition) return c.notFound();
  const { message, isError } = readFlash(c);
  return renderHtml(c, views.imageEditorPage(user, composition, composition.base_image_path, message, isError));
}, 'image.view'));

app.post('/admin/image-editor/save', requireAuth(async (c, user) => {
  let payload: any = {};
  const contentType = c.req.header('content-type') || '';
  if (contentType.includes('application/json')) {
    payload = await c.req.json();
  } else {
    const body = await c.req.parseBody();
    payload = body;
  }

  const id = payload.id ? parseInt(String(payload.id), 10) : undefined;
  const name = String(payload.name || '').trim();
  const baseImagePath = String(payload.base_image_path || payload.baseImagePath || '').trim();
  const width = parseInt(String(payload.width || '1024'), 10);
  const height = parseInt(String(payload.height || '1024'), 10);
  let layers: any[] = [];
  try {
    const rawLayers = typeof payload.layers === 'string' ? payload.layers : JSON.stringify(payload.layers || []);
    const parsed = JSON.parse(rawLayers);
    if (Array.isArray(parsed)) layers = parsed.map(normalizeLayer).filter(Boolean);
  } catch (e: any) {
    return c.json({ success: false, error: 'JSON de capas inválido' }, 400);
  }

  if (!name) {
    return c.json({ success: false, error: 'El nombre es obligatorio' }, 400);
  }
  if (!baseImagePath) {
    return c.json({ success: false, error: 'La imagen base es obligatoria' }, 400);
  }

  try {
    let composition: ReturnType<typeof getImageComposition>;
    if (id) {
      const existing = getImageComposition(id);
      if (!existing) return c.notFound();
      updateImageComposition(id, { name, base_image_path: baseImagePath, width, height, layers });
      composition = getImageComposition(id)!;
      audit(c, 'update', 'image_compositions', id, `Composición ${name} actualizada`);
    } else {
      composition = createImageComposition({ name, base_image_path: baseImagePath, width, height, layers });
      audit(c, 'create', 'image_compositions', composition.id, `Composición ${name} creada`);
    }
    return c.json({ success: true, id: composition.id, redirect: `/admin/image-editor/${composition.id}?message=${encodeURIComponent('Guardado correctamente')}` });
  } catch (err: any) {
    logger.error('[image-editor/save]', err.message);
    return c.json({ success: false, error: err.message }, 500);
  }
}, 'image.edit'));

app.post('/admin/image-editor/:id/render', requireAuth(async (c, user) => {
  const id = idParam(c);
  const composition = getImageComposition(id);
  if (!composition) return c.notFound();
  try {
    const result = await renderComposition(composition);
    if (result.success) {
      audit(c, 'render', 'image_compositions', id, `Composición renderizada: ${result.path}`);
    }
    return c.json(result);
  } catch (err: any) {
    logger.error('[image-editor/render]', err.message);
    return c.json({ success: false, error: err.message }, 500);
  }
}, 'image.edit'));

app.post('/admin/image-editor/:id/delete', requireAuth(async (c, _user) => {
  const id = idParam(c);
  deleteImageComposition(id);
  return c.redirect('/admin/image-editor?message=' + encodeURIComponent('Composición eliminada'));
}, 'image.edit'));

function getDeployContext() {
  return {
    recentPosts: listBlogPosts().slice(0, 10),
    approvedDrafts: db.prepare("SELECT * FROM drafts WHERE status = 'approved' ORDER BY updated_at DESC").all(),
    selectableItems: listSelectableDeployItems(),
    accounts: getDeployAccounts(),
    compositions: listImageCompositions(),
    videoProjects: listVideoProjects(100),
    websites: listWebsites(true),
  };
}

app.post('/admin/build', requireAuth(async (c, user) => {
  const ctx = getDeployContext();
  if (user.role !== 'admin') {
    return renderHtml(c, views.deployPage(user, '', ctx.recentPosts, 'Solo administradores pueden ejecutar build.', true, ctx.approvedDrafts, ctx.accounts, [], ctx.compositions, ctx.videoProjects, ctx.selectableItems, ctx.websites));
  }
  const result = runBuild();
  return renderHtml(c, views.deployPage(user, result.output, ctx.recentPosts, result.success ? 'Build completado.' : `Build falló: ${result.error}`, !result.success, ctx.approvedDrafts, ctx.accounts, [], ctx.compositions, ctx.videoProjects, ctx.selectableItems, ctx.websites));
}, 'deploy.run', 'deploy.view'));

app.post('/admin/deploy', requireAuth(async (c, user) => {
  const ctx = getDeployContext();
  if (user.role !== 'admin') {
    return renderHtml(c, views.deployPage(user, '', ctx.recentPosts, 'Solo administradores pueden ejecutar deploy.', true, ctx.approvedDrafts, ctx.accounts, [], ctx.compositions, ctx.videoProjects, ctx.selectableItems, ctx.websites));
  }
  const body = await c.req.parseBody();
  const rawIds = Array.isArray(body.website_ids) ? body.website_ids : [body.website_ids];
  const websiteIds = rawIds.filter(Boolean).map((id: any) => String(id));
  const result = await runDeploy(websiteIds);
  return renderHtml(c, views.deployPage(user, result.output, ctx.recentPosts, result.success ? 'Deploy completado.' : `Deploy falló: ${result.error}`, !result.success, ctx.approvedDrafts, ctx.accounts, [], ctx.compositions, ctx.videoProjects, ctx.selectableItems, ctx.websites));
}, 'deploy.run', 'deploy.view'));

app.post('/admin/build-and-deploy', requireAuth(async (c, user) => {
  const ctx = getDeployContext();
  if (user.role !== 'admin') {
    return renderHtml(c, views.deployPage(user, '', ctx.recentPosts, 'Solo administradores pueden ejecutar build y deploy.', true, ctx.approvedDrafts, ctx.accounts, [], ctx.compositions, ctx.videoProjects, ctx.selectableItems, ctx.websites));
  }
  const body = await c.req.parseBody();
  const rawIds = Array.isArray(body.website_ids) ? body.website_ids : [body.website_ids];
  const websiteIds = rawIds.filter(Boolean).map((id: any) => String(id));

  const buildResult = runBuild();
  if (!buildResult.success) {
    return renderHtml(c, views.deployPage(user, buildResult.output, ctx.recentPosts, `Build falló: ${buildResult.error}`, true, ctx.approvedDrafts, ctx.accounts, [], ctx.compositions, ctx.videoProjects, ctx.selectableItems, ctx.websites));
  }

  const deployResult = await runDeploy(websiteIds);
  const output = `=== BUILD ===\n${buildResult.output}\n\n=== DEPLOY ===\n${deployResult.output}`;
  return renderHtml(c, views.deployPage(user, output, ctx.recentPosts, deployResult.success ? 'Build y deploy completados.' : `Build OK pero deploy falló: ${deployResult.error}`, !deployResult.success, ctx.approvedDrafts, ctx.accounts, [], ctx.compositions, ctx.videoProjects, ctx.selectableItems, ctx.websites));
}, 'deploy.run', 'deploy.view'));

app.post('/admin/deploy/publish', requireAuth(async (c, user) => {
  if (user.role !== 'admin') {
    return renderHtml(c, views.deployPage(user, '', listBlogPosts().slice(0, 10), 'Solo administradores pueden publicar.', true, [], { linkedin: [], twitter: [], facebook: [], instagram: [], bluesky: [], tiktok: [], pinterest: [], google_business: [], youtube: [], threads: [] }, [], listImageCompositions(), listVideoProjects(100), listSelectableDeployItems(), listWebsites(true)));
  }
  const { results, output, message, isError } = await runDeployPublish(c, user, false);
  const recentPosts = listBlogPosts().slice(0, 10);
  const approvedDrafts = db.prepare("SELECT * FROM drafts WHERE status = 'approved' ORDER BY updated_at DESC").all();
  const compositions = listImageCompositions();
  const videoProjects = listVideoProjects(100);
  return renderHtml(c, views.deployPage(user, output, recentPosts, message, isError, approvedDrafts, getDeployAccounts(), results, compositions, videoProjects, listSelectableDeployItems(), listWebsites(true)));
}, 'deploy.run', 'deploy.view'));

// CW-202: removed POST /admin/deploy/publish-build-deploy — orphan endpoint, no view
// referenced it; the 5-step deploy wizard consumes the /admin/deploy/api/* JSON routes.

app.post('/admin/deploy/api/build', requireAuth(async (c, user) => {
  if (user.role !== 'admin') {
    return c.json({ success: false, output: '', error: 'Solo administradores pueden ejecutar build.' }, 403);
  }
  const result = runBuild();
  return c.json({ success: result.success, output: result.output, error: result.error });
}, 'deploy.run', 'deploy.view'));

app.post('/admin/deploy/api/deploy', requireAuth(async (c, user) => {
  if (user.role !== 'admin') {
    return c.json({ success: false, output: '', error: 'Solo administradores pueden ejecutar deploy.' }, 403);
  }
  const body = await c.req.json();
  const websiteIds = Array.isArray(body.website_ids)
    ? body.website_ids.filter(Boolean).map((id: any) => String(id))
    : [];
  const result = await runDeploy(websiteIds);
  return c.json({ success: result.success, output: result.output, error: result.error });
}, 'deploy.run', 'deploy.view'));

app.post('/admin/deploy/api/publish', requireAuth(async (c, user) => {
  if (user.role !== 'admin') {
    return c.json({ results: [], output: '', message: 'Solo administradores pueden publicar.', isError: true }, 403);
  }
  const payload = await c.req.json() as DeployPublishPayload;
  const { results, output, message, isError } = await runDeployPublishFromPayload(user, payload, false);
  return c.json({ results, output, message, isError });
}, 'deploy.run', 'deploy.view'));

app.post('/admin/deploy/api/test-linkedin', requireAuth(async (c, _user) => {
  const body = await c.req.json() as { id?: number };
  const id = body.id ? Number(body.id) : NaN;
  if (!id || isNaN(id)) {
    return c.json({ success: false, message: 'ID de cuenta inválido.' }, 400);
  }
  const result = await testLinkedInAccountById(id);
  if (!result.found) {
    return c.json({ success: false, message: result.message }, 404);
  }
  return c.json({ success: result.success, message: result.message, error: result.error });
}, 'deploy.run', 'deploy.view'));

// === Websites ===

app.get('/admin/websites', requireAuth(async (c, user) => {
  const { message, isError } = readFlash(c);
  return renderHtml(c, views.websitesPage(user, listWebsites(), message, isError));
}, 'websites.view'));

app.get('/admin/websites/new', requireAuth(async (c, user) => {
  return renderHtml(c, views.websiteFormPage(user));
}, 'websites.manage'));

app.post('/admin/websites', requireAuth(async (c, user) => {
  const body = await c.req.parseBody();
  const name = String(body.name || '').trim();
  const slug = String(body.slug || '').trim();
  const url = String(body.url || '').trim() || null;
  const deployMethod = String(body.deploy_method || 'ssh_rsync') as Website['deploy_method'];
  const sortOrder = parseInt(String(body.sort_order || ''), 10);
  const isActive = String(body.is_active || '') === 'on' ? 1 : 0;
  const isDefault = String(body.is_default || '') === 'on' ? 1 : 0;
  const apiKeyValue = String(body.api_key || '').trim();

  if (!name || !slug) {
    return renderHtml(c, views.websiteFormPage(user, undefined, 'Nombre y slug son obligatorios.', true));
  }
  if (!/^[a-z0-9-]+$/.test(slug)) {
    return renderHtml(c, views.websiteFormPage(user, undefined, 'El slug solo puede contener minúsculas, números y guiones.', true));
  }
  if (getWebsiteBySlug(slug)) {
    return renderHtml(c, views.websiteFormPage(user, undefined, 'Ya existe un sitio con ese slug.', true));
  }

  const website = createWebsite({
    name,
    slug,
    url,
    isActive: isActive === 1,
    isDefault: isDefault === 1,
    deployMethod,
    sortOrder: !isNaN(sortOrder) ? sortOrder : undefined,
    sshHost: String(body.ssh_host || '').trim() || null,
    sshUser: String(body.ssh_user || '').trim() || null,
    sshKeyPath: String(body.ssh_key_path || '').trim() || null,
    sshOptsExtra: String(body.ssh_opts_extra || '').trim() || null,
    remotePath: String(body.remote_path || '').trim() || null,
    localSourcePath: String(body.local_source_path || '').trim() || null,
    verifyUrl: String(body.verify_url || '').trim() || null,
    apiEndpoint: String(body.api_endpoint || '').trim() || null,
    apiKey: apiKeyValue ? encryptSecretSafe(apiKeyValue) : null,
    webhookUrl: String(body.webhook_url || '').trim() || null,
  });
  audit(c, 'create', 'websites', website.id, `Sitio web ${website.name} creado`);
  return c.redirect(`/admin/websites/${website.id}/edit?message=${encodeURIComponent('Sitio web creado')}&error=0`);
}, 'websites.manage'));

app.get('/admin/websites/:id/edit', requireAuth(async (c, user) => {
  const id = idParam(c);
  const website = getWebsite(id);
  if (!website) return c.notFound();
  const { message, isError } = readFlash(c);
  return renderHtml(c, views.websiteFormPage(user, website, message, isError));
}, 'websites.manage'));

app.post('/admin/websites/:id', requireAuth(async (c, user) => {
  const id = idParam(c);
  const existing = getWebsite(id);
  if (!existing) return c.notFound();

  const body = await c.req.parseBody();
  const name = String(body.name || '').trim();
  const slug = String(body.slug || '').trim();
  const url = String(body.url || '').trim() || null;
  const deployMethod = String(body.deploy_method || 'ssh_rsync') as Website['deploy_method'];
  const sortOrder = parseInt(String(body.sort_order || ''), 10);
  const isActive = String(body.is_active || '') === 'on' ? 1 : 0;
  const isDefault = String(body.is_default || '') === 'on' ? 1 : 0;

  if (!name || !slug) {
    return renderHtml(c, views.websiteFormPage(user, existing, 'Nombre y slug son obligatorios.', true));
  }
  if (!/^[a-z0-9-]+$/.test(slug)) {
    return renderHtml(c, views.websiteFormPage(user, existing, 'El slug solo puede contener minúsculas, números y guiones.', true));
  }
  const other = getWebsiteBySlug(slug);
  if (other && other.id !== id) {
    return renderHtml(c, views.websiteFormPage(user, existing, 'Ya existe un sitio con ese slug.', true));
  }

  updateWebsite(id, {
    name,
    slug,
    url,
    is_active: isActive,
    is_default: isDefault,
    deploy_method: deployMethod,
    sort_order: !isNaN(sortOrder) ? sortOrder : existing.sort_order,
    ssh_host: String(body.ssh_host || '').trim() || null,
    ssh_user: String(body.ssh_user || '').trim() || null,
    ssh_key_path: String(body.ssh_key_path || '').trim() || null,
    ssh_opts_extra: String(body.ssh_opts_extra || '').trim() || null,
    remote_path: String(body.remote_path || '').trim() || null,
    local_source_path: String(body.local_source_path || '').trim() || null,
    verify_url: String(body.verify_url || '').trim() || null,
    api_endpoint: String(body.api_endpoint || '').trim() || null,
    api_key: String(body.api_key || '').trim() ? encryptSecretSafe(String(body.api_key || '').trim()) : undefined,
    webhook_url: String(body.webhook_url || '').trim() || null,
  });
  audit(c, 'update', 'websites', id, `Sitio web ${name} actualizado`);
  return c.redirect(`/admin/websites/${id}/edit?message=${encodeURIComponent('Cambios guardados')}&error=0`);
}, 'websites.manage'));

app.post('/admin/websites/:id/delete', requireAuth(async (c, user) => {
  const id = idParam(c);
  const website = getWebsite(id);
  if (!website) return c.notFound();
  deleteWebsite(id);
  audit(c, 'delete', 'websites', id, `Sitio web ${website.name} eliminado`);
  return c.redirect('/admin/websites?message=' + encodeURIComponent('Sitio web eliminado'));
}, 'websites.manage'));

app.post('/admin/api/websites/:id/test', requireAuth(async (c, _user) => {
  const id = idParam(c);
  const result = await testConnection(id);
  return c.json(result);
}, 'websites.view'));

app.post('/admin/api/websites/:id/set-default', requireAuth(async (c, user) => {
  const id = idParam(c);
  const website = getWebsite(id);
  if (!website) return c.notFound();
  updateWebsite(id, { is_default: 1 });
  audit(c, 'update', 'websites', id, `Sitio web ${website.name} marcado como default`);
  return c.json({ success: true });
}, 'websites.manage'));

// === Link in Bio / microsite ===

function parseLinkInBioJsonField<T>(value: unknown, fallback: T): T {
  if (!value) return fallback;
  try {
    return JSON.parse(String(value)) as T;
  } catch {
    return fallback;
  }
}

app.get('/admin/link-in-bio', requireAuth(async (c, user) => {
  const { message, isError } = readFlash(c);
  return renderHtml(c, views.linkInBioListPage(user, listLinkInBioPages(), message, isError));
}, 'link_in_bio.view'));

app.get('/admin/link-in-bio/new', requireAuth(async (c, user) => {
  return renderHtml(c, views.linkInBioFormPage(user));
}, 'link_in_bio.edit'));

app.post('/admin/link-in-bio', requireAuth(async (c, user) => {
  const body = await c.req.parseBody();
  const slug = String(body.slug || '').trim().toLowerCase();
  const title = String(body.title || '').trim();
  const subtitle = String(body.subtitle || '').trim() || null;
  const avatarUrl = String(body.avatar_url || '').trim() || null;
  const isActive = body.is_active === 'on';
  const showSocialIcons = body.show_social_icons === 'on';
  const showRecentPosts = body.show_recent_posts === 'on';
  const theme = parseLinkInBioJsonField<LinkInBioTheme>(body.theme_json, {});
  const links = parseLinkInBioJsonField<LinkInBioLink[]>(body.links_json, []);
  const socialLinks = parseLinkInBioJsonField<SocialLink[]>(body.social_links_json, []);

  const slugCheck = validateSlug(slug);
  if (!slugCheck.ok) {
    return renderHtml(c, views.linkInBioFormPage(user, undefined, slugCheck.error, true), 400);
  }
  if (!title) {
    return renderHtml(c, views.linkInBioFormPage(user, undefined, 'El título es obligatorio.', true), 400);
  }
  if (getLinkInBioPageBySlug(slug)) {
    return renderHtml(c, views.linkInBioFormPage(user, undefined, 'El slug ya existe.', true), 409);
  }

  const page = createLinkInBioPage({
    slug,
    title,
    subtitle,
    avatar_url: avatarUrl,
    is_active: isActive,
    theme,
    links,
    social_links: socialLinks,
    show_social_icons: showSocialIcons,
    show_recent_posts: showRecentPosts,
    created_by: user.id,
  });
  audit(c, 'create', 'link_in_bio', page.id, `Página Link in Bio ${page.title} creada`);
  return c.redirect(`/admin/link-in-bio/${page.id}/edit?message=${encodeURIComponent('Página creada')}&error=0`);
}, 'link_in_bio.edit'));

app.get('/admin/link-in-bio/:id/edit', requireAuth(async (c, user) => {
  const id = idParam(c);
  const page = getLinkInBioPage(id);
  if (!page) return c.notFound();
  const { message, isError } = readFlash(c);
  return renderHtml(c, views.linkInBioFormPage(user, page, message, isError));
}, 'link_in_bio.edit'));

app.post('/admin/link-in-bio/:id', requireAuth(async (c, user) => {
  const id = idParam(c);
  const existing = getLinkInBioPage(id);
  if (!existing) return c.notFound();

  const body = await c.req.parseBody();
  const slug = String(body.slug || '').trim().toLowerCase();
  const title = String(body.title || '').trim();
  const subtitle = String(body.subtitle || '').trim() || null;
  const avatarUrl = String(body.avatar_url || '').trim() || null;
  const isActive = body.is_active === 'on';
  const showSocialIcons = body.show_social_icons === 'on';
  const showRecentPosts = body.show_recent_posts === 'on';
  const theme = parseLinkInBioJsonField<LinkInBioTheme>(body.theme_json, {});
  const links = parseLinkInBioJsonField<LinkInBioLink[]>(body.links_json, []);
  const socialLinks = parseLinkInBioJsonField<SocialLink[]>(body.social_links_json, []);

  const slugCheck = validateSlug(slug);
  if (!slugCheck.ok) {
    return renderHtml(c, views.linkInBioFormPage(user, existing, slugCheck.error, true), 400);
  }
  if (!title) {
    return renderHtml(c, views.linkInBioFormPage(user, existing, 'El título es obligatorio.', true), 400);
  }
  const duplicate = getLinkInBioPageBySlug(slug);
  if (duplicate && duplicate.id !== id) {
    return renderHtml(c, views.linkInBioFormPage(user, existing, 'El slug ya existe.', true), 409);
  }

  updateLinkInBioPage(id, {
    slug,
    title,
    subtitle,
    avatar_url: avatarUrl,
    is_active: isActive,
    theme,
    links,
    social_links: socialLinks,
    show_social_icons: showSocialIcons,
    show_recent_posts: showRecentPosts,
  });
  audit(c, 'update', 'link_in_bio', id, `Página Link in Bio ${title} actualizada`);
  return c.redirect(`/admin/link-in-bio/${id}/edit?message=${encodeURIComponent('Cambios guardados')}&error=0`);
}, 'link_in_bio.edit'));

app.post('/admin/link-in-bio/:id/delete', requireAuth(async (c, user) => {
  const id = idParam(c);
  const page = getLinkInBioPage(id);
  if (!page) return c.notFound();
  deleteLinkInBioPage(id);
  audit(c, 'delete', 'link_in_bio', id, `Página Link in Bio ${page.title} eliminada`);
  return c.redirect('/admin/link-in-bio?message=' + encodeURIComponent('Página eliminada'));
}, 'link_in_bio.edit'));

app.get('/admin/link-in-bio/:id/preview', requireAuth(async (c, user) => {
  const id = idParam(c);
  const page = getLinkInBioPage(id);
  if (!page) return c.notFound();
  const brand = getBrand();
  const html = generateLinkInBioHtml(page, brand, page.social_links);
  return renderHtml(c, views.linkInBioPreviewPage(user, page, html));
}, 'link_in_bio.view'));

app.get('/admin/link-in-bio/:id/deploy', requireAuth(async (c, user) => {
  const id = idParam(c);
  const page = getLinkInBioPage(id);
  if (!page) return c.notFound();
  return renderHtml(c, views.linkInBioDeployPage(user, page, listWebsites()));
}, 'link_in_bio.deploy'));

app.post('/admin/link-in-bio/:id/deploy', requireAuth(async (c, user) => {
  const id = idParam(c);
  const page = getLinkInBioPage(id);
  if (!page) return c.notFound();

  const body = await c.req.parseBody();
  if (body.confirm !== 'on') {
    return renderHtml(c, views.linkInBioDeployPage(user, page, listWebsites(), undefined, 'Tenés que confirmar el deploy.', true), 400);
  }

  const websiteId = body.website_id ? parseInt(String(body.website_id)) : undefined;
  const result = deployLinkInBioPage(page, websiteId);
  audit(c, result.success ? 'deploy' : 'deploy_failed', 'link_in_bio', id, `Deploy ${page.slug}: ${result.success ? result.path : result.error}`);
  return renderHtml(c, views.linkInBioDeployPage(user, page, listWebsites(), result, result.success ? 'Deploy exitoso' : result.error, !result.success));
}, 'link_in_bio.deploy'));

app.get('/bio/:slug', async (c) => {
  const slug = c.req.param('slug');
  const page = getLinkInBioPageBySlug(slug);
  if (!page || !page.is_active) return c.notFound();
  const brand = getBrand();
  const html = generateLinkInBioHtml(page, brand, page.social_links);
  return c.html(html);
});

// Feature routes (SOTA enhancements) must be registered before parameterized /admin/agents routes
// so that /admin/agents/workflows is not captured by /admin/agents/:id.
registerFeatureRoutes(app, requireAuth, renderHtml, tenantScope);
registerModuleRoutes(app, requireAuth, renderHtml);
registerServerSettingsRoutes(app, requireAuth, renderHtml);
registerMediaSettingsRoutes(app, requireAuth, renderHtml);
registerPlagiarismRoutes(app, requireAuth, renderHtml, tenantScope);
registerAiWriterRoutes(app, requireAuth, renderHtml);
registerSeoRoutes(app, requireAuth, renderHtml);
registerUploadRoutes(app, requireAuth);
registerEmailRoutes(app, requireAuth, renderHtml, tenantScope);
registerSlackRoutes(app, requireAuth, renderHtml);
registerNotifierRoutes(app, requireAuth, renderHtml);
registerEnvialoSimpleRoutes(app, requireAuth, renderHtml);
registerMailingStudioRoutes(app, requireAuth, renderHtml);
registerOmniRoutes(app, requireAuth, renderHtml);
registerWordPressRoutes(app, requireAuth, renderHtml, tenantScope);
registerGrammarRoutes(app, requireAuth, renderHtml);
registerBrandVoiceRoutes(app, requireAuth, renderHtml);
registerTemplateRoutes(app, requireAuth, renderHtml);
registerGeoRoutes(app, requireAuth, renderHtml);
registerSgChatMcpRoutes(app, requireAuth);
registerExtensionRoutes(app, requireAuth, renderHtml);
registerTestReportsRoutes(app, requireAuth, renderHtml);
registerJobsRoutes(app, requireAuth, renderHtml);
registerAgenticRoutes(app, requireAuth, renderHtml);
registerHomeRoutes(app, requireAuth);
registerAguiMonitorRoutes(app, requireAuth, renderHtml);
registerAgenticTriggersRoutes(app, requireAuth, renderHtml);
registerGdprRoutes(app, requireAuth, renderHtml);
registerTestReportRoutes(app, requireAuth, renderHtml);
registerLookerStudioRoutes(app, requireAuth, renderHtml);
registerCrmConnectorRoutes(app, requireAuth, renderHtml);
registerCrmGenericRoutes(app, requireAuth, renderHtml);
registerLeadResponsiblesRoutes(app, requireAuth, renderHtml);
registerTelegramRoutes(app, requireAuth, renderHtml);
registerRedditRoutes(app, requireAuth, renderHtml);
registerTwitchRoutes(app, requireAuth, renderHtml);
registerCoeditingRoutes(app, requireAuth);
app.route('/', createTutorialRoutes(requireAuth, renderHtml));
registerUpdateRoutes(app);

// === Competitor benchmarking ===
function formBool(value: unknown): boolean {
  return value === 'on' || value === 'true' || value === true;
}

function parseSocialHandles(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== 'string') return {};
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed as Record<string, string>;
  } catch {
    // ignore
  }
  return {};
}

app.get('/admin/competitors', requireAuth(async (c, user) => {
  const competitors = listCompetitors();
  const message = c.req.query('message') || undefined;
  const isError = c.req.query('error') === '1';
  return renderHtml(c, views.competitorsBenchmarkPage(user, competitors, message, isError));
}, 'competitors.view'));

app.get('/admin/competitors/report', requireAuth(async (c, user) => {
  const competitors = listCompetitors(true);
  const idsParam = c.req.query('competitor_ids');
  const ids = idsParam ? idsParam.split(',').map(Number).filter(Boolean) : undefined;
  const report = ids?.length ? await generateBenchmarkReport(ids) : undefined;
  const message = c.req.query('message') || undefined;
  const isError = c.req.query('error') === '1';
  return renderHtml(c, views.competitorReportPage(user, competitors, report, message, isError));
}, 'competitors.view'));

app.get('/admin/competitors/:id', requireAuth(async (c, user) => {
  const id = parseInt(c.req.param('id') || '');
  const competitor = getCompetitor(id);
  if (!competitor) return c.notFound();
  const posts = getCompetitorPostsByCompetitor(id, 50);
  const analysis = analyzeCompetitor(id);
  const message = c.req.query('message') || undefined;
  const isError = c.req.query('error') === '1';
  return renderHtml(c, views.competitorDetailPage(user, competitor, posts, analysis, message, isError));
}, 'competitors.view'));

app.get('/admin/competitors/:id/analyze', requireAuth(async (c, user) => {
  const id = parseInt(c.req.param('id') || '');
  const competitor = getCompetitor(id);
  if (!competitor) return c.notFound();
  const analysis = analyzeCompetitor(id, { includeInsights: true });
  const message = c.req.query('message') || undefined;
  const isError = c.req.query('error') === '1';
  return renderHtml(c, views.competitorAnalysisPage(user, analysis, message, isError));
}, 'competitors.view'));

app.post('/admin/competitors/create', requireAuth(async (c, user) => {
  const body = await c.req.parseBody();
  const socialHandles = parseSocialHandles(body.social_handles);
  const competitor = addCompetitor({
    name: String(body.name || '').trim(),
    website: String(body.website || '').trim() || undefined,
    rssUrl: String(body.rss_url || '').trim() || undefined,
    socialHandles,
    keywords: String(body.keywords || '').trim() || undefined,
    notes: String(body.notes || '').trim() || undefined,
    isActive: formBool(body.is_active),
    createdBy: user.id,
  });
  audit(c, 'create', 'competitors', competitor.id, `Competidor creado: ${competitor.name}`);
  return c.redirect('/admin/competitors?message=' + encodeURIComponent('Competidor agregado') + '&error=0');
}, 'competitors.manage'));

app.post('/admin/competitors/:id/edit', requireAuth(async (c, user) => {
  const id = parseInt(c.req.param('id') || '');
  const body = await c.req.parseBody();
  const socialHandles = parseSocialHandles(body.social_handles);
  updateCompetitor(id, {
    name: String(body.name || '').trim() || undefined,
    website: String(body.website || '').trim() || undefined,
    rss_url: String(body.rss_url || '').trim() || undefined,
    social_handles: JSON.stringify(socialHandles),
    keywords: String(body.keywords || '').trim() || undefined,
    notes: String(body.notes || '').trim() || undefined,
    is_active: formBool(body.is_active) ? 1 : 0,
  });
  audit(c, 'update', 'competitors', id, 'Competidor actualizado');
  return c.redirect('/admin/competitors?message=' + encodeURIComponent('Competidor actualizado') + '&error=0');
}, 'competitors.manage'));

app.post('/admin/competitors/:id/delete', requireAuth(async (c, user) => {
  const id = parseInt(c.req.param('id') || '');
  const competitor = getCompetitor(id);
  if (!competitor) return c.notFound();
  deleteCompetitorFn(id);
  audit(c, 'delete', 'competitors', id, `Competidor eliminado: ${competitor.name}`);
  return c.redirect('/admin/competitors?message=' + encodeURIComponent('Competidor eliminado') + '&error=0');
}, 'competitors.manage'));

app.post('/admin/competitors/:id/fetch', requireAuth(async (c, user) => {
  const id = parseInt(c.req.param('id') || '');
  const competitor = getCompetitor(id);
  if (!competitor) return c.notFound();
  const result = await fetchCompetitorPosts(competitor);
  audit(c, 'fetch', 'competitors', id, `Fetch posts: ${result.success ? result.posts.length : 0} posts${result.error ? `; error: ${result.error}` : ''}`);
  if (!result.success) {
    return c.redirect(`/admin/competitors/${id}?message=${encodeURIComponent('Error fetch: ' + result.error)}&error=1`);
  }
  return c.redirect(`/admin/competitors/${id}?message=${encodeURIComponent(`${result.posts.length} posts actualizados`)}&error=0`);
}, 'competitors.manage'));

app.post('/admin/competitors/:id/posts', requireAuth(async (c, user) => {
  const id = parseInt(c.req.param('id') || '');
  const competitor = getCompetitor(id);
  if (!competitor) return c.notFound();
  const body = await c.req.parseBody();
  const publishedAt = String(body.published_at || '').trim() || undefined;
  const { saved, errors } = importManualPosts(id, [{
    title: String(body.title || '').trim() || undefined,
    content: String(body.content || '').trim() || undefined,
    url: String(body.external_url || '').trim() || undefined,
    network: String(body.network || '').trim() || undefined,
    engagementEstimate: body.engagement_estimate ? Number(body.engagement_estimate) : undefined,
    publishedAt,
  }]);
  audit(c, 'create', 'competitor_posts', id, `Carga manual: ${saved} posts`);
  if (errors.length) {
    return c.redirect(`/admin/competitors/${id}?message=${encodeURIComponent('Error: ' + errors.join('; '))}&error=1`);
  }
  return c.redirect(`/admin/competitors/${id}?message=${encodeURIComponent(`${saved} post cargado`)}&error=0`);
}, 'competitors.manage'));

app.get('/admin/agents', requireAuth(async (c, user) => {
  const tasks = listAgentTasks(user.id, 50);
  return renderHtml(c, views.agentsPage(user, tasks));
}));

app.post('/admin/agents', requireAuth(async (c, user) => {
  const body = await c.req.parseBody();
  const taskType = String(body.task_type || 'custom') as any;
  const title = String(body.title || '').trim();
  const prompt = String(body.prompt || '').trim();

  if (!title || !prompt) {
    return renderHtml(c, views.agentsPage(user, listAgentTasks(user.id, 50), 'Título y prompt son obligatorios.', true));
  }

  const task = createAgentTask(user.id, taskType, title, prompt);

  // Run the agent task in the background.
  Promise.resolve().then(async () => {
    updateAgentTask(task.id, { status: 'running' });
    const result = await executeAgentTask(taskType, prompt, user.id, (log) => {
      const current = getAgentTask(task.id);
      const logs = current?.logs ? JSON.parse(current.logs) : [];
      logs.push(log);
      updateAgentTask(task.id, { logs: JSON.stringify(logs) });
    });

    const finalLogs = getAgentTask(task.id)?.logs || '[]';
    updateAgentTask(task.id, {
      status: result.success ? 'completed' : 'error',
      result: result.output,
      logs: finalLogs,
      errorMessage: result.error || null,
    });

    if (result.success) {
      createNotification('success', 'Agente completó tarea', `${title}: finalizado con éxito.`, `/admin/agents`);
    } else {
      createNotification('error', 'Agente falló', `${title}: ${result.error}`, `/admin/agents`);
    }
  });

  return c.redirect(`/admin/agents/task/${task.id}`);
}));

app.get('/admin/agents/task/:id', requireAuth(async (c, user) => {
  const id = idParam(c);
  const task = getAgentTask(id);
  if (!task || task.user_id !== user.id) return c.notFound();
  const { message, isError } = readFlash(c);
  return renderHtml(c, views.agentTaskPage(user, task, message, isError));
}));

app.get('/admin/agents/task/:id/status', requireAuth(async (c, user) => {
  const id = idParam(c);
  const task = getAgentTask(id);
  if (!task || task.user_id !== user.id) return c.notFound();
  return c.json({ status: task.status, error_message: task.error_message });
}));

app.post('/admin/agents/task/:id/delete', requireAuth(async (c, user) => {
  const id = idParam(c);
  const task = getAgentTask(id);
  if (!task || task.user_id !== user.id) return c.notFound();
  deleteAgentTask(id);
  return c.redirect('/admin/agents');
}));

app.get('/admin/agents/:id', requireAuth(async (c, user) => {
  const id = idParam(c);
  const task = getAgentTask(id);
  if (!task || task.user_id !== user.id) return c.notFound();
  const { message, isError } = readFlash(c);
  return renderHtml(c, views.agentTaskPage(user, task, message, isError));
}));

app.post('/admin/agents/:id/approve', requireAuth(async (c, user) => {
  const id = idParam(c);
  const task = getAgentTask(id);
  if (!task || task.user_id !== user.id) return c.notFound();
  if (task.task_type !== 'plan') {
    return c.redirect(`/admin/agents/${id}?message=${encodeURIComponent('Solo tareas de tipo plan requieren aprobación')}&error=1`);
  }
  updateAgentTask(id, { approved: true });
  createNotification('info', 'Plan aprobado', `El plan "${task.title}" fue aprobado. Los cambios aún no se aplicaron automáticamente.`, `/admin/agents/${id}`);
  return c.redirect(`/admin/agents/${id}?message=${encodeURIComponent('Plan aprobado. Revisá el resultado y aplicá los cambios manualmente.')}&error=0`);
}));

app.post('/admin/agents/:id/cancel', requireAuth(async (c, user) => {
  const id = idParam(c);
  const task = getAgentTask(id);
  if (!task || task.user_id !== user.id) return c.notFound();
  updateAgentTask(id, { status: 'cancelled' });
  return c.redirect(`/admin/agents/${id}?message=${encodeURIComponent('Tarea cancelada')}&error=0`);
}));

app.post('/admin/agents/memory/refresh', requireAuth(async (c, user) => {
  if (user.role !== 'admin') return c.redirect('/admin/agents');
  const result = await refreshDevMemoryIfNeeded(async (prompt) => {
    const res = await generateContent({ prompt, maxTokens: 1500 });
    return { success: res.success, text: res.text, error: res.error };
  });
  const message = result.skipped
    ? 'La memoria de desarrollo ya está actualizada (menos de 24h).'
    : result.success
    ? `Memoria de desarrollo actualizada (id #${result.id}).`
    : `Error actualizando memoria: ${result.error}`;
  return c.redirect(`/admin/agents?message=${encodeURIComponent(message)}&error=${result.success || result.skipped ? '0' : '1'}`);
}));

app.get('/admin/agents/memory/query', requireOwner(async (c, _user) => {
  const q = String(c.req.query('q') || '').trim();
  if (!q) return c.json({ results: [] });
  const memory = await recall(q, 'dev_memory', 5);
  return c.json(memory);
}));

// === Video generation routes ===

app.get('/admin/video-configs', requireAuth(async (c, user) => {
  const configs = getAllVideoConfigs();
  const editId = c.req.query('edit');
  const editing = editId ? getVideoConfigById(parseInt(editId)) : undefined;
  const { message, isError } = readFlash(c);
  return renderHtml(c, views.videoConfigsPage(user, configs, editing, message, isError));
}, 'video.edit'));

app.post('/admin/video-configs/save', requireAuth(async (c, user) => {
  const body = await c.req.parseBody();
  const parsed = parseFormBody(body as Record<string, unknown>, videoConfigSchema);
  if (!parsed.success) {
    const configs = getAllVideoConfigs();
    const editing = body.id ? getVideoConfigById(Number(body.id)) : undefined;
    return renderHtml(c, views.videoConfigsPage(user, configs, editing, parsed.errors.join('; '), true));
  }

  const { id, provider, name, endpoint, api_key: apiKey, model } = parsed.data;
  const isDefault = String(body.is_default || '') === 'on';
  const isActive = String(body.is_active || '') === 'on';

  if (id) {
    updateVideoConfig(id, { provider: provider as VideoProvider, name, endpoint, apiKey, model, isDefault, isActive });
    audit(c, 'update', 'video_configs', id, `Video config ${name} actualizada`);
  } else {
    const cfg = createVideoConfig(provider, name, model, endpoint || undefined, apiKey || undefined, isDefault, isActive);
    audit(c, 'create', 'video_configs', cfg.id, `Video config ${name} creada`);
  }

  return c.redirect('/admin/video-configs');
}, 'video.edit'));

app.post('/admin/video-configs/:id/default', requireAuth(async (c, _user) => {
  const id = idParam(c);
  updateVideoConfig(id, { isDefault: true });
  return c.redirect('/admin/video-configs');
}, 'video.edit'));

app.post('/admin/video-configs/:id/toggle', requireAuth(async (c, _user) => {
  const id = idParam(c);
  const cfg = getVideoConfigById(id);
  if (cfg) updateVideoConfig(id, { isActive: !cfg.is_active });
  return c.redirect('/admin/video-configs');
}, 'video.edit'));

app.post('/admin/video-configs/:id/delete', requireAuth(async (c, _user) => {
  const id = idParam(c);
  deleteVideoConfig(id);
  return c.redirect('/admin/video-configs');
}, 'video.edit'));

app.post('/admin/video-configs/:id/move-up', requireAuth(async (c, _user) => {
  const id = idParam(c);
  const configs = getAllVideoConfigs();
  const idx = configs.findIndex(cfg => cfg.id === id);
  if (idx > 0) {
    updateVideoConfigSortOrder(configs[idx - 1].id, configs[idx].sort_order);
    updateVideoConfigSortOrder(configs[idx].id, configs[idx - 1].sort_order);
  }
  return c.redirect('/admin/video-configs');
}, 'video.edit'));

app.post('/admin/video-configs/:id/move-down', requireAuth(async (c, _user) => {
  const id = idParam(c);
  const configs = getAllVideoConfigs();
  const idx = configs.findIndex(cfg => cfg.id === id);
  if (idx >= 0 && idx < configs.length - 1) {
    updateVideoConfigSortOrder(configs[idx + 1].id, configs[idx].sort_order);
    updateVideoConfigSortOrder(configs[idx].id, configs[idx + 1].sort_order);
  }
  return c.redirect('/admin/video-configs');
}, 'video.edit'));

app.post('/admin/video-configs/:id/test', requireAuth(async (c, _user) => {
  const id = idParam(c);
  const result = await testVideoConfig(id);
  const message = result.success
    ? formatTestResult(true, 'Test OK · conexión verificada')
    : formatTestResult(false, 'Error de test de generación de video', result.error);
  return c.redirect(`/admin/video-configs?message=${encodeURIComponent(message)}&error=${result.success ? '0' : '1'}`);
}, 'video.edit'));

function renderVideoPage(c: any, user: any, message?: string, isError = false, prefillInitialImage?: string) {
  return renderHtml(c, views.videoPage(
    user,
    getAllVideoConfigs(),
    listVideoJobs(user.id),
    listAudioJobs(100).filter(j => j.status === 'succeeded'),
    getAllAudioConfigs(),
    listGeneratedImages(),
    message,
    isError,
    isFfmpegAvailable(),
    prefillInitialImage
  ));
}

app.get('/admin/video', requireAuth((c, user) => {
  const prefill = c.req.query('initial_image_existing');
  return renderVideoPage(c, user, undefined, false, prefill);
}));

app.post('/admin/video', requireAuth(async (c, user) => {
  const body = await c.req.parseBody();
  const projectName = String(body.project_name || '').trim() || 'Proyecto de video';
  const motionPrompt = String(body.prompt || '').trim();
  const duration = parseInt(String(body.duration || '5'), 10);
  const configId = body.config_id ? parseInt(String(body.config_id)) : undefined;
  const brandingEnabled = String(body.branding_enabled || '') === 'on';

  const style = String(body.style || 'none').trim();

  const initialSource = String(body.initial_image_source || 'upload') as 'upload' | 'generate' | 'existing';
  const initialPrompt = String(body.initial_image_prompt || '').trim();
  const initialExisting = String(body.initial_image_existing || '').trim();
  const initialFile = body.initial_image;

  const finalSource = String(body.final_image_source || 'none') as 'none' | 'upload' | 'generate' | 'existing';
  const finalPrompt = String(body.final_image_prompt || '').trim();
  const finalExisting = String(body.final_image_existing || '').trim();
  const finalFile = body.final_image;

  const audioSource = String(body.audio_source || 'none') as 'none' | 'existing' | 'generate';
  const audioJobId = body.audio_job_id ? parseInt(String(body.audio_job_id)) : undefined;
  const audioConfigId = body.audio_config_id ? parseInt(String(body.audio_config_id)) : undefined;
  const audioPrompt = String(body.audio_prompt || '').trim();
  const audioDuration = parseInt(String(body.audio_duration || '10'), 10);

  const generatedImages = listGeneratedImages();

  // Resolve the initial frame image.
  let initialImagePath: string | undefined;
  if (initialSource === 'generate') {
    if (!initialPrompt) {
      return renderVideoPage(c, user, 'El prompt para generar la imagen inicial es obligatorio.', true);
    }
    const img = await generateReferenceImage(initialPrompt, 'video-initial');
    if (!img.success || !img.path) {
      return renderVideoPage(c, user, img.error || 'Error generando imagen inicial.', true);
    }
    initialImagePath = img.path;
  } else if (initialSource === 'existing') {
    if (!initialExisting || !generatedImages.includes(initialExisting)) {
      return renderVideoPage(c, user, 'Seleccioná una imagen inicial existente válida.', true);
    }
    initialImagePath = initialExisting;
  } else {
    if (!initialFile || !(initialFile instanceof File)) {
      return renderVideoPage(c, user, 'Imagen inicial es obligatoria.', true);
    }
    const initialResult = await uploadVideoReferenceImage(initialFile, 'initial');
    if (!initialResult.success) {
      return renderVideoPage(c, user, initialResult.error, true);
    }
    initialImagePath = initialResult.path;
  }

  // Resolve the optional final frame image.
  let finalImagePath: string | undefined;
  if (finalSource === 'generate') {
    if (!finalPrompt) {
      return renderVideoPage(c, user, 'El prompt para generar la imagen final es obligatorio.', true);
    }
    const img = await generateReferenceImage(finalPrompt, 'video-final');
    if (!img.success || !img.path) {
      return renderVideoPage(c, user, img.error || 'Error generando imagen final.', true);
    }
    finalImagePath = img.path;
  } else if (finalSource === 'existing') {
    if (!finalExisting || !generatedImages.includes(finalExisting)) {
      return renderVideoPage(c, user, 'Seleccioná una imagen final existente válida o cambiá el origen a "Ninguna".', true);
    }
    finalImagePath = finalExisting;
  } else if (finalSource === 'upload') {
    if (!finalFile || !(finalFile instanceof File)) {
      return renderVideoPage(c, user, 'Seleccioná una imagen final o cambiá el origen a "Ninguna".', true);
    }
    const finalResult = await uploadVideoReferenceImage(finalFile, 'final');
    if (!finalResult.success) {
      return renderVideoPage(c, user, finalResult.error, true);
    }
    finalImagePath = finalResult.path;
  }

  const cfg = configId ? getVideoConfigById(configId) : getDefaultVideoConfig();
  if (!cfg) {
    return renderVideoPage(c, user, 'No hay configuración de video activa.', true);
  }

  const overlays = parseTextOverlaysFromBody(body as Record<string, unknown>);
  const useMock = process.env.NODE_ENV === 'test' && String(body.mock || '') === '1';

  // Run the full video workflow in the background.
  (async () => {
    try {
      await runVideoGenerationWorkflow({
        userId: user.id,
        projectName,
        initialImagePath: initialImagePath!,
        finalImagePath,
        motionPrompt,
        style,
        duration: Number.isFinite(duration) ? duration : 5,
        videoConfigId: cfg.id,
        audioSource,
        audioJobId,
        audioConfigId,
        audioPrompt,
        audioDuration: Number.isFinite(audioDuration) ? audioDuration : 10,
        textOverlays: overlays,
        brandingEnabled,
        slug: motionPrompt || projectName,
        mock: useMock,
      });
    } catch (err: any) {
      logger.error('[POST /admin/video] workflow error:', err.message);
    }
  })();

  return c.redirect(`/admin/video?message=${encodeURIComponent('Proyecto encolado. Se crearán el video job, el proyecto y el renderizado final si aplica.')}&error=0`);
}));

app.get('/admin/video/job/:id/sse', requireAuth(async (c, user) => {
  const id = idParam(c);
  const job = getVideoJob(id);
  if (!job || job.user_id !== user.id) return c.notFound();

  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(`data: ${JSON.stringify({ status: job.status, result_url: job.result_url, error: job.error_message })}\n\n`);
      if (job.status === 'completed' || job.status === 'error') {
        controller.enqueue('event: close\ndata: {}\n\n');
        controller.close();
        return;
      }

      const interval = setInterval(() => {
        const current = getVideoJob(id);
        if (!current) {
          clearInterval(interval);
          controller.close();
          return;
        }
        controller.enqueue(`data: ${JSON.stringify({ status: current.status, result_url: current.result_url, error: current.error_message })}\n\n`);
        if (current.status === 'completed' || current.status === 'error') {
          controller.enqueue('event: close\ndata: {}\n\n');
          clearInterval(interval);
          controller.close();
        }
      }, 2000);

      c.req.raw.signal.addEventListener('abort', () => {
        clearInterval(interval);
        controller.close();
      });
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive',
    },
  });
}));

app.post('/admin/video/job/:id/delete', requireAuth(async (c, user) => {
  const id = idParam(c);
  const job = getVideoJob(id);
  if (!job || job.user_id !== user.id) return c.notFound();
  deleteVideoJob(id);
  return c.redirect('/admin/video');
}));

app.get('/admin/video-projects/:id/sse', requireAuth(async (c, user) => {
  const id = idParam(c);
  const project = getVideoProject(id);
  if (!project) return c.notFound();
  const job = getVideoJob(project.video_job_id);
  if (!job || job.user_id !== user.id) return c.notFound();

  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(`data: ${JSON.stringify({
        project_status: project.status,
        project_output: project.output_path,
        job_status: job.status,
        job_result_url: job.result_url,
        error: job.error_message,
      })}\n\n`);
      if (project.status === 'completed' || project.status === 'error') {
        controller.enqueue('event: close\ndata: {}\n\n');
        controller.close();
        return;
      }

      const interval = setInterval(() => {
        const currentProject = getVideoProject(id);
        const currentJob = currentProject ? getVideoJob(currentProject.video_job_id) : undefined;
        if (!currentProject || !currentJob) {
          clearInterval(interval);
          controller.close();
          return;
        }
        controller.enqueue(`data: ${JSON.stringify({
          project_status: currentProject.status,
          project_output: currentProject.output_path,
          job_status: currentJob.status,
          job_result_url: currentJob.result_url,
          error: currentJob.error_message,
        })}\n\n`);
        if (currentProject.status === 'completed' || currentProject.status === 'error') {
          controller.enqueue('event: close\ndata: {}\n\n');
          clearInterval(interval);
          controller.close();
        }
      }, 2000);

      c.req.raw.signal.addEventListener('abort', () => {
        clearInterval(interval);
        controller.close();
      });
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive',
    },
  });
}));

// === Video projects / post-producción ===

function renderVideoProjectsPage(c: any, user: any, message?: string, isError = false) {
  const projects = listVideoProjects(100);
  const jobs = listVideoJobs(user.id, 100);
  return renderHtml(c, views.videoProjectsPage(user, projects, jobs, message, isError));
}

app.get('/admin/video-projects', requireAuth((c, user) => renderVideoProjectsPage(c, user, c.req.query('message'), c.req.query('error') === '1')));

app.get('/admin/video-projects/new', requireAuth((c, user) => {
  const videoJobId = parseInt(c.req.query('video_job_id') || '0');
  const job = getVideoJob(videoJobId);
  if (!job || job.user_id !== user.id) return c.notFound();
  const params = JSON.parse(job.params || '{}');
  const project = createVideoProject({
    name: `Proyecto #${job.id}`,
    videoJobId: job.id,
    initialImagePath: params.initial_image || null,
    finalImagePath: params.final_image || null,
    audioJobId: params.audio_job_id || null,
  });
  return c.redirect(`/admin/video-projects/${project.id}?message=${encodeURIComponent('Proyecto creado. Editá overlays, audio y branding.')}&error=0`);
}));

app.get('/admin/video-projects/:id', requireAuth((c, user) => {
  const id = idParam(c);
  const project = getVideoProject(id);
  if (!project) return c.notFound();
  const job = getVideoJob(project.video_job_id);
  if (!job || job.user_id !== user.id) return c.notFound();
  const { message, isError } = readFlash(c);
  const audioJobs = listAudioJobs(100).filter(j => j.status === 'succeeded');
  return renderHtml(c, views.videoProjectFormPage(user, project, job, audioJobs, message, isError));
}));

app.post('/admin/video-projects/save', requireAuth(async (c, user) => {
  const body = await c.req.parseBody() as Record<string, unknown>;
  const id = body.id ? parseInt(String(body.id)) : undefined;
  const name = String(body.name || '').trim();
  const videoJobId = parseInt(String(body.video_job_id || '0'));
  const brandingEnabled = String(body.branding_enabled || '') === 'on';
  const audioJobId = body.audio_job_id ? parseInt(String(body.audio_job_id)) : null;

  if (!name) {
    const redirectUrl = id ? `/admin/video-projects/${id}` : '/admin/video-projects';
    return c.redirect(`${redirectUrl}?message=${encodeURIComponent('El nombre del proyecto es obligatorio.')}&error=1`);
  }

  const job = getVideoJob(videoJobId);
  if (!job || job.user_id !== user.id) return c.notFound();

  const overlays = parseTextOverlaysFromBody(body);

  if (id) {
    const existing = getVideoProject(id);
    if (!existing || existing.video_job_id !== job.id) return c.notFound();
    updateVideoProject(id, { name, textOverlays: overlays, audioJobId, brandingEnabled, status: 'draft' });
  } else {
    const created = createVideoProject({ name, videoJobId, textOverlays: overlays, audioJobId, brandingEnabled });
    return c.redirect(`/admin/video-projects/${created.id}?message=${encodeURIComponent('Proyecto guardado.')}&error=0`);
  }

  return c.redirect(`/admin/video-projects/${id}?message=${encodeURIComponent('Proyecto actualizado.')}&error=0`);
}));

app.post('/admin/video-projects/:id/render', requireAuth(async (c, user) => {
  const id = idParam(c);
  const project = getVideoProject(id);
  if (!project) return c.notFound();
  const job = getVideoJob(project.video_job_id);
  if (!job || job.user_id !== user.id) return c.notFound();

  if (!isFfmpegAvailable()) {
    notifyFfmpegMissing();
    return c.redirect(`/admin/video-projects/${id}?message=${encodeURIComponent('ffmpeg no está instalado. Instalalo para renderizar.')}&error=1`);
  }

  updateVideoProject(id, { status: 'rendering' });

  (async () => {
    try {
      const result = await applyVideoPostProduction(project);
      if (result.success && result.url) {
        updateVideoProject(id, { status: 'completed', outputPath: result.url });
        notifyExternal({
          event: 'generation_completed',
          type: 'success',
          title: 'Post-producción completada',
          message: `El proyecto #${id} se renderizó correctamente.`,
          link: `/admin/video-projects/${id}`,
        });
      } else {
        updateVideoProject(id, { status: 'error' });
        notifyExternal({
          event: 'generation_failed',
          type: 'error',
          title: 'Post-producción fallida',
          message: `El proyecto #${id} falló: ${result.error}`,
          link: `/admin/video-projects/${id}`,
        });
      }
    } catch (err: any) {
      updateVideoProject(id, { status: 'error' });
      notifyExternal({
        event: 'generation_failed',
        type: 'error',
        title: 'Post-producción fallida',
        message: `El proyecto #${id} falló: ${err.message}`,
        link: `/admin/video-projects/${id}`,
      });
    }
  })();

  return c.redirect(`/admin/video-projects/${id}?message=${encodeURIComponent('Renderizado iniciado. Se notificará al finalizar.')}&error=0`);
}));

app.post('/admin/video-projects/:id/delete', requireAuth(async (c, user) => {
  const id = idParam(c);
  const project = getVideoProject(id);
  if (!project) return c.notFound();
  const job = getVideoJob(project.video_job_id);
  if (!job || job.user_id !== user.id) return c.notFound();
  deleteVideoProject(id);
  return c.redirect('/admin/video-projects?message=Proyecto+eliminado&error=0');
}));

// CW-202 (agente MEDIA): descarga y guardado en biblioteca del MP4 final.
// La post-producción renderizaba el video pero no exponía forma de bajarlo ni
// de archivarlo como asset reutilizable.

/**
 * Resuelve el archivo final renderizado de un proyecto de video.
 *
 * Aplica el mismo control de ownership que las rutas vecinas (404 cuando el
 * job no pertenece al usuario) y confina la ruta dentro de
 * `public/generated/videos` para bloquear path traversal.
 *
 * @param c - Hono request context.
 * @param user - Authenticated user.
 * @param id - Video project id.
 * @returns `{ filePath, project }` o una `Response` de error/redirect.
 */
function resolveVideoProjectOutput(c: any, user: any, id: number): { filePath: string; project: NonNullable<ReturnType<typeof getVideoProject>> } | Response {
  const project = getVideoProject(id);
  if (!project) return c.notFound();
  const job = getVideoJob(project.video_job_id);
  if (!job || job.user_id !== user.id) return c.notFound();
  if (project.status !== 'completed' || !project.output_path) {
    return c.redirect(`/admin/video-projects/${id}?message=${encodeURIComponent('El video final todavía no está renderizado.')}&error=1`);
  }
  const outputPath = project.output_path;
  if (!outputPath.startsWith('/generated/videos/')) return c.notFound();
  const filePath = resolve(config.siteRoot, 'public', outputPath.replace(/^\//, ''));
  const videosDir = resolve(config.siteRoot, 'public', 'generated', 'videos');
  if (!filePath.startsWith(videosDir + '/') || !existsSync(filePath)) return c.notFound();
  return { filePath, project };
}

app.get('/admin/video-projects/:id/download', requireAuth(async (c, user) => {
  const id = idParam(c);
  const resolved = resolveVideoProjectOutput(c, user, id);
  if (resolved instanceof Response) return resolved;
  const { filePath } = resolved;
  const file = Bun.file(filePath);
  if (!(await file.exists())) return c.notFound();
  return new Response(file, {
    headers: {
      'Content-Type': 'video/mp4',
      'Content-Disposition': `attachment; filename="${basename(filePath)}"`,
    },
  });
}));

app.post('/admin/video-projects/:id/save-asset', requireAuth(async (c, user) => {
  const id = idParam(c);
  const resolved = resolveVideoProjectOutput(c, user, id);
  if (resolved instanceof Response) return resolved;
  if (!hasPermission(user.id, 'assets.manage')) return renderHtml(c, renderPermissionDeniedPage(c, user), 403);
  const { filePath, project } = resolved;
  // La biblioteca sirve sus archivos desde public/generated (mismo destino que
  // el upload manual en POST /admin/assets): se copia el MP4 final ahí.
  const originalName = basename(filePath);
  const ext = originalName.includes('.') ? originalName.slice(originalName.lastIndexOf('.')) : '.mp4';
  const targetName = `${Date.now()}-${Math.random().toString(36).slice(2, 10)}${ext}`;
  const targetDir = resolve(process.cwd(), 'public', 'generated');
  mkdirSync(targetDir, { recursive: true });
  copyFileSync(filePath, resolve(targetDir, targetName));
  const asset = createMediaAsset({
    name: project.name,
    type: 'video',
    filename: targetName,
    originalName,
    folder: 'videos',
    description: `Video final del proyecto de post-producción #${project.id}`,
    mimeType: 'video/mp4',
    sizeBytes: statSync(filePath).size,
    createdBy: user.id,
  });
  audit(c, 'create', 'assets', asset.id, `Video del proyecto #${id} guardado en assets`);
  return c.redirect(`/admin/video-projects/${id}?message=${encodeURIComponent('Video guardado en la biblioteca de assets.')}&error=0`);
}));

// === Asset library ===

app.get('/admin/assets', requireAuth(async (c, user) => {
  if (!hasPermission(user.id, 'assets.view')) return renderHtml(c, renderPermissionDeniedPage(c, user), 403);
  const type = c.req.query('type') || undefined;
  const folder = c.req.query('folder') || undefined;
  const search = c.req.query('search') || undefined;
  const { message, isError } = readFlash(c);
  const assets = getAllMediaAssets(type, folder, search);
  const folders = getMediaAssetFolders();
  const relationCounts = new Map<number, number>();
  for (const asset of assets) {
    relationCounts.set(asset.id, getRelatedSources('media_asset', asset.id).length);
  }
  return renderHtml(c, views.assetsPage(user, assets, folders, type, folder, search, message, isError, relationCounts));
}, 'assets.view'));

app.get('/admin/assets/new', requireAuth(async (c, user) => {
  if (!hasPermission(user.id, 'assets.manage')) return renderHtml(c, renderPermissionDeniedPage(c, user), 403);
  return renderHtml(c, views.assetFormPage(user));
}, 'assets.manage'));

app.get('/admin/assets/:id', requireAuth(async (c, user) => {
  if (!hasPermission(user.id, 'assets.manage')) return renderHtml(c, renderPermissionDeniedPage(c, user), 403);
  const id = idParam(c);
  const asset = getMediaAssetById(id);
  if (!asset) return c.notFound();
  const related = getRelatedSourceDetails('media_asset', id);
  const drafts = db.prepare('SELECT id, title FROM drafts ORDER BY updated_at DESC LIMIT 200').all() as { id: number; title: string }[];
  return renderHtml(c, views.assetFormPage(user, asset, undefined, false, related, drafts));
}, 'assets.manage'));

app.post('/admin/assets', requireAuth(async (c, user) => {
  if (!hasPermission(user.id, 'assets.manage')) return renderHtml(c, renderPermissionDeniedPage(c, user), 403);
  const body = await c.req.parseBody();
  const file = body.file as File | undefined;
  if (!file || !(file instanceof File)) {
    return renderHtml(c, views.assetFormPage(user, undefined, 'No se envió archivo.', true));
  }
  // H-idx: validación server-side del upload vía uploads.validateUpload cuando
  // esté disponible (agente UP). Mientras no exista el módulo, este bloque es un
  // no-op. El kind se infiere del MIME: iconos -> favicon, resto de imagenes ->
  // image; otros tipos no se validan acá para no romper videos/audios.
  try {
    const uploadsMod: any = await import('./uploads');
    if (typeof uploadsMod.validateUpload === 'function') {
      const kind = file.type === 'image/x-icon' || file.type === 'image/vnd.microsoft.icon'
        ? 'favicon'
        : (file.type || '').startsWith('image/') ? 'image' : null;
      if (kind) {
        const check = uploadsMod.validateUpload({ size: file.size, mime: file.type, name: file.name }, kind);
        if (!check.ok) {
          return renderHtml(c, views.assetFormPage(user, undefined, check.error || 'Archivo no permitido.', true));
        }
      }
    }
  } catch {
    // uploads.ts no exporta validateUpload todavía: se omite la validación extra.
  }
  const buffer = Buffer.from(await file.arrayBuffer());
  const { processUploadedImage } = await import('./image');
  const ext = file.name.split('.').pop()?.toLowerCase() || 'bin';
  const safeName = `${Date.now()}-${Math.random().toString(36).slice(2, 10)}.${ext}`;
  const targetDir = 'generated';
  const targetPath = resolve(process.cwd(), 'public', targetDir, safeName);
  mkdirSync(dirname(targetPath), { recursive: true });
  if (ext === 'webp' || ext === 'png' || ext === 'jpg' || ext === 'jpeg') {
    const processed = processUploadedImage(buffer, file.type, safeName.replace(/\.[^.]+$/, ''), undefined, { targetDir, quality: 90 });
    if (!processed.success) {
      return renderHtml(c, views.assetFormPage(user, undefined, processed.error, true));
    }
  } else {
    await Bun.write(targetPath, buffer);
  }
  const name = String(body.name || '').trim() || file.name;
  const type = String(body.type || 'image') as MediaAsset['type'];
  const folder = String(body.folder || '').trim() || 'general';
  const tags = String(body.tags || '').split(',').map(t => t.trim()).filter(Boolean);
  const description = String(body.description || '').trim();
  createMediaAsset({ name, type, filename: safeName, originalName: file.name, folder, tags, description });
  audit(c, 'create', 'assets', undefined, `Asset ${name} subido`);
  return c.redirect('/admin/assets?message=' + encodeURIComponent('Asset subido'));
}, 'assets.manage'));

app.post('/admin/assets/:id', requireAuth(async (c, user) => {
  if (!hasPermission(user.id, 'assets.manage')) return renderHtml(c, renderPermissionDeniedPage(c, user), 403);
  const id = idParam(c);
  const asset = getMediaAssetById(id);
  if (!asset) return c.notFound();
  const body = await c.req.parseBody();
  const name = String(body.name || '').trim();
  const type = String(body.type || asset.type) as MediaAsset['type'];
  const folder = String(body.folder || '').trim() || asset.folder;
  const tags = String(body.tags || '').split(',').map(t => t.trim()).filter(Boolean);
  const description = String(body.description || '').trim();
  if (!name) {
    return renderHtml(c, views.assetFormPage(user, asset, 'El nombre es obligatorio.', true));
  }
  updateMediaAsset(id, { name, type, folder, tags: JSON.stringify(tags), description });
  audit(c, 'update', 'assets', id, `Asset ${name} actualizado`);
  return c.redirect('/admin/assets?message=' + encodeURIComponent('Asset actualizado'));
}, 'assets.manage'));

app.post('/admin/assets/:id/delete', requireAuth(async (c, user) => {
  if (!hasPermission(user.id, 'assets.manage')) return renderHtml(c, renderPermissionDeniedPage(c, user), 403);
  const id = idParam(c);
  const asset = getMediaAssetById(id);
  if (asset) {
    const filePath = resolve(process.cwd(), 'public', 'generated', asset.filename);
    try { if (existsSync(filePath)) unlinkSync(filePath); } catch {}
  }
  deleteMediaAsset(id);
  audit(c, 'delete', 'assets', id, 'Asset eliminado');
  return c.redirect('/admin/assets?message=' + encodeURIComponent('Asset eliminado'));
}, 'assets.manage'));

app.post('/admin/assets/:id/relate', requireAuth(async (c, user) => {
  if (!hasPermission(user.id, 'assets.manage')) return renderHtml(c, renderPermissionDeniedPage(c, user), 403);
  const id = idParam(c);
  const asset = getMediaAssetById(id);
  if (!asset) return c.notFound();
  const body = await c.req.parseBody();
  const draftId = parseInt(String(body.draft_id || ''), 10);
  if (!isNaN(draftId) && draftId > 0) {
    createAssetRelation('draft', draftId, 'media_asset', id, 'used_in');
    audit(c, 'create', 'asset_relations', id, `Asset #${id} relacionado con borrador #${draftId}`);
  }
  return c.redirect(`/admin/assets/${id}?message=${encodeURIComponent('Relación creada')}&error=0`);
}, 'assets.manage'));

app.post('/admin/assets/:id/unrelate/:relationId', requireAuth(async (c, user) => {
  if (!hasPermission(user.id, 'assets.manage')) return renderHtml(c, renderPermissionDeniedPage(c, user), 403);
  const id = idParam(c);
  const relationId = parseInt(c.req.param('relationId'));
  const asset = getMediaAssetById(id);
  if (!asset) return c.notFound();
  deleteAssetRelation(relationId);
  audit(c, 'delete', 'asset_relations', relationId, `Relación #${relationId} eliminada del asset #${id}`);
  return c.redirect(`/admin/assets/${id}?message=${encodeURIComponent('Relación eliminada')}&error=0`);
}, 'assets.manage'));

app.post('/admin/media/upload', requireAuth(async (c, user) => {
  const body = await c.req.parseBody();
  const file = body.file as File | undefined;

  if (!file || !(file instanceof File)) {
    return c.json({ success: false, error: 'No se envió archivo' }, 400);
  }

  const ext = file.name.split('.').pop()?.toLowerCase() || '';
  const allowedMime = config.mediaUpload.allowedMimeTypes.some((t: string) =>
    t === file.type || (t.endsWith('/*') && file.type.startsWith(t.slice(0, -1)))
  );
  if (!allowedMime) {
    return c.json({ success: false, error: `Tipo MIME no permitido: ${file.type}` }, 415);
  }
  if (!config.mediaUpload.allowedExtensions.includes(ext)) {
    return c.json({ success: false, error: `Extensión no permitida: ${ext}` }, 415);
  }
  if (file.size > config.mediaUpload.maxSizeBytes) {
    return c.json({ success: false, error: `Archivo demasiado grande: ${(file.size / 1024 / 1024).toFixed(2)} MB` }, 413);
  }

  const buffer = Buffer.from(await file.arrayBuffer());
  const timestamp = Date.now();
  const random = Math.floor(Math.random() * 1_000_000);
  let filename: string;
  const isImage = file.type.startsWith('image/');

  if (isImage) {
    const processed = processUploadedImage(buffer, file.type, file.name.replace(/\.[^.]+$/, ''), undefined, { targetDir: 'generated', quality: 90 });
    if (!processed.success || !processed.filename) {
      return c.json({ success: false, error: processed.error || 'Error al procesar imagen' }, 500);
    }
    filename = processed.filename;
  } else {
    filename = `${timestamp}-${random}.${ext}`;
    const targetPath = resolve(process.cwd(), 'public', 'generated', filename);
    mkdirSync(dirname(targetPath), { recursive: true });
    await Bun.write(targetPath, buffer);
  }

  const asset = createMediaAsset({
    name: file.name,
    type: isImage ? 'image' : 'video',
    filename,
    originalName: file.name,
    folder: 'manual',
    tags: ['manual'],
    description: 'Subido manualmente desde el panel',
    mimeType: file.type,
    sizeBytes: file.size,
    createdBy: user.id,
  });

  audit(c, 'create', 'assets', asset.id, `Asset manual ${asset.name} subido`);
  return c.json({ success: true, asset });
}, 'assets.manage'));

app.get('/admin/drafts/new', requireAuth((c, user) => {
  const { message, isError } = readFlash(c);
  return renderHtml(c, views.manualDraftFormPage(user, getAllMediaAssets('image'), getAllMediaAssets('video'), [], message, isError));
}, 'posts.create'));

app.post('/admin/drafts/new', requireAuth(async (c, user) => {
  const body = await c.req.parseBody();
  const title = String(body.title || '').trim();
  const rawContentHtml = String(body.content_html || '').trim();
  const contentHtml = rawContentHtml ? sanitizeHtml(rawContentHtml) : null;
  const content = contentHtml ? htmlToPlainText(contentHtml) : String(body.content || '').trim();
  const contentType = String(body.content_type || 'post') as 'post' | 'article';
  const category = String(body.category || '').trim();
  const country = String(body.country || 'both') as 'ar' | 'py' | 'both';
  const tone = String(body.tone || '').trim();
  const keywords = String(body.keywords || '').trim();
  const target = String(body.target || '').trim();
  const heroAssetId = parseInt(String(body.hero_asset_id || ''), 10);
  const scheduledDate = String(body.scheduled_date || '').trim();
  const scheduledTime = String(body.scheduled_time || '').trim();
  const channel = String(body.channel || '').trim() as PublicationChannel | '';

  if (!title || !content) {
    return renderHtml(c, views.manualDraftFormPage(user, getAllMediaAssets('image'), getAllMediaAssets('video'), [], 'El título y el contenido son obligatorios.', true));
  }

  let heroImage: string | null = null;
  let heroAlt: string | null = null;
  let asset: MediaAsset | undefined;
  if (!isNaN(heroAssetId) && heroAssetId > 0) {
    asset = getMediaAssetById(heroAssetId);
    if (asset) {
      heroImage = resolveMediaAssetUrl(asset);
      heroAlt = asset.name;
    }
  }

  const draft = createManualDraft({
    title,
    content,
    content_html: contentHtml,
    content_type: contentType,
    category,
    country,
    tone,
    keywords,
    target,
    hero_image: heroImage,
    hero_alt: heroAlt,
    network: channel || null,
    tenantId: tenantIdForInsert(getTenantContext(c)),
  });

  if (asset) {
    createAssetRelation('draft', draft.id, 'media_asset', asset.id, 'used_in');
  }

  if (scheduledDate && scheduledTime && channel) {
    const scheduledAt = buildScheduledAt(scheduledDate, scheduledTime);
    if (scheduledAt) {
      // CW-172: guardar en formato naive UTC (criterio de datetime('now')) para
      // que el tick de publicaciones programadas tome la fila a tiempo.
      db.prepare(`
        INSERT INTO publications (draft_id, channel, account_id, scheduled_at, status)
        VALUES (?, ?, NULL, ?, 'pending')
      `).run(draft.id, channel, scheduledAt.slice(0, 19).replace('T', ' '));
    }
  }

  audit(c, 'create', 'drafts', draft.id, `Borrador manual creado: ${title}`);
  return c.redirect(`/admin/review/${draft.id}?message=${encodeURIComponent('Borrador creado')}&error=0`);
}, 'posts.create'));

app.post('/admin/review/:id/attach-asset', requireAuth(async (c, user) => {
  const id = idParam(c);
  const body = await c.req.parseBody();
  const assetId = parseInt(String(body.asset_id || ''), 10);
  const draft = getDraftById(id);
  const asset = !isNaN(assetId) && assetId > 0 ? getMediaAssetById(assetId) : undefined;

  if (!draft || !asset) {
    return c.notFound();
  }

  createDraftRevision(id, draft.title, draft.content, user.username, draft.hero_image || undefined, draft.hero_alt || undefined, draft.category, draft.country, draft.content_html);

  const heroImage = resolveMediaAssetUrl(asset);
  db.prepare(`
    UPDATE drafts SET hero_image = ?, hero_alt = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?
  `).run(heroImage, asset.name, id);

  createAssetRelation('draft', id, 'media_asset', asset.id, 'used_in');
  audit(c, 'update', 'drafts', id, `Asset #${asset.id} adjuntado como hero image`);
  return c.redirect(`/admin/review/${id}?message=${encodeURIComponent('Asset adjuntado')}&error=0`);
}, 'posts.edit'));

// === Audio configs ===

app.get('/admin/audio-configs', requireAuth(async (c, user) => {
  const configs = getAllAudioConfigs();
  const editId = c.req.query('edit');
  const editing = editId ? getAudioConfigById(parseInt(editId)) : undefined;
  const { message, isError } = readFlash(c);
  return renderHtml(c, views.audioConfigsPage(user, configs, editing, message, isError));
}, 'audio.edit'));

app.post('/admin/audio-configs/save', requireAuth(async (c, user) => {
  const body = await c.req.parseBody();
  const parsed = parseFormBody(body as Record<string, unknown>, audioConfigSchema);
  if (!parsed.success) {
    const configs = getAllAudioConfigs();
    return renderHtml(c, views.audioConfigsPage(user, configs, undefined, parsed.errors.join('; '), true));
  }

  const { id, provider, name, model, endpoint, api_key: apiKey } = parsed.data;
  const isDefault = String(body.is_default || '') === 'on';
  const isActive = String(body.is_active || '') === 'on';

  if (id) {
    updateAudioConfig(id, { provider, name, model, endpoint, api_key: apiKey, is_default: isDefault ? 1 : 0, is_active: isActive ? 1 : 0 });
    audit(c, 'update', 'audio_configs', id, `Audio config ${name} actualizada`);
  } else {
    const cfg = createAudioConfig(provider, name, model, endpoint, apiKey, isDefault, isActive);
    audit(c, 'create', 'audio_configs', cfg.id, `Audio config ${name} creada`);
  }

  return c.redirect('/admin/audio-configs');
}, 'audio.edit'));

app.post('/admin/audio-configs/:id/default', requireAuth(async (c, _user) => {
  const id = idParam(c);
  updateAudioConfig(id, { is_default: 1 });
  audit(c, 'update', 'audio_configs', id, 'Audio config marcada como default');
  return c.redirect('/admin/audio-configs');
}, 'audio.edit'));

app.post('/admin/audio-configs/:id/toggle', requireAuth(async (c, _user) => {
  const id = idParam(c);
  const cfg = getAudioConfigById(id);
  if (cfg) {
    updateAudioConfig(id, { is_active: cfg.is_active ? 0 : 1 });
    audit(c, 'update', 'audio_configs', id, `Audio config ${cfg.is_active ? 'desactivada' : 'activada'}`);
  }
  return c.redirect('/admin/audio-configs');
}, 'audio.edit'));

app.post('/admin/audio-configs/:id/delete', requireAuth(async (c, _user) => {
  const id = idParam(c);
  deleteAudioConfig(id);
  audit(c, 'delete', 'audio_configs', id, 'Audio config eliminada');
  return c.redirect('/admin/audio-configs');
}, 'audio.edit'));

app.post('/admin/audio-configs/:id/test', requireAuth(async (c, _user) => {
  const id = idParam(c);
  const result = await testAudioConfig(id);
  const message = result.success
    ? formatTestResult(true, 'Test OK · conexión de audio verificada')
    : formatTestResult(false, 'Error de test de configuración de audio', result.error);
  return c.redirect(`/admin/audio-configs?message=${encodeURIComponent(message)}&error=${result.success ? '0' : '1'}`);
}, 'audio.edit'));

// === Audio jobs ===

app.get('/admin/audio-jobs', requireAuth(async (c, user) => {
  const jobs = listAudioJobs();
  const { message, isError } = readFlash(c);
  const drafts = db.prepare('SELECT id, title FROM drafts ORDER BY updated_at DESC LIMIT 200').all() as { id: number; title: string }[];
  const posts = db.prepare('SELECT p.id, d.title FROM publications p LEFT JOIN drafts d ON p.draft_id = d.id ORDER BY p.created_at DESC LIMIT 200').all() as { id: number; title: string | null }[];
  const videoProjects = db.prepare('SELECT id, name FROM video_projects ORDER BY updated_at DESC LIMIT 200').all() as { id: number; name: string }[];
  return renderHtml(c, views.audioJobsPage(user, jobs, drafts, posts, videoProjects, message, isError));
}));

app.get('/admin/audio-jobs/new', requireAuth(async (c, user) => {
  const configs = getAllAudioConfigs();
  const draftId = c.req.query('draft_id');
  const videoProjectId = c.req.query('video_project_id');
  const draft = draftId ? (db.prepare('SELECT id, title, content FROM drafts WHERE id = ?').get(Number(draftId)) as any) : undefined;
  const videoProject = videoProjectId ? (db.prepare('SELECT id, name FROM video_projects WHERE id = ?').get(Number(videoProjectId)) as any) : undefined;
  const drafts = db.prepare('SELECT id, title FROM drafts ORDER BY updated_at DESC LIMIT 200').all() as { id: number; title: string }[];
  const posts = db.prepare('SELECT p.id, d.title FROM publications p LEFT JOIN drafts d ON p.draft_id = d.id ORDER BY p.created_at DESC LIMIT 200').all() as { id: number; title: string | null }[];
  const videoProjects = db.prepare('SELECT id, name FROM video_projects ORDER BY updated_at DESC LIMIT 200').all() as { id: number; name: string }[];
  const { message, isError } = readFlash(c);
  return renderHtml(c, views.audioJobNewPage(user, configs, draft, videoProject, drafts, posts, videoProjects, message, isError));
}));

app.post('/admin/audio-jobs/create', requireAuth(async (c, user) => {
  const body = await c.req.parseBody();
  const configId = body.config_id ? parseInt(String(body.config_id)) : undefined;
  const draftId = body.draft_id ? parseInt(String(body.draft_id)) : null;
  const postId = body.post_id ? parseInt(String(body.post_id)) : null;
  const audioType = String(body.audio_type || 'music');
  const prompt = String(body.prompt || '').trim();
  const duration = parseInt(String(body.duration || '10'), 10);

  const cfg = configId ? getAudioConfigById(configId) : undefined;
  if (!cfg) {
    return c.redirect('/admin/audio-jobs/new?message=Configuración de audio no válida&error=1');
  }

  const useMock = process.env.NODE_ENV === 'test' && String(body.mock || '') === '1';
  const draft = draftId ? (db.prepare('SELECT title, content FROM drafts WHERE id = ?').get(draftId) as any) : undefined;
  const finalPrompt = prompt || `Generar audio tipo ${audioType}`;

  const videoProjectId = body.video_project_id ? parseInt(String(body.video_project_id)) : null;
  const job = createAudioJob(
    draftId,
    postId,
    videoProjectId,
    cfg.id,
    cfg.provider,
    finalPrompt,
    { audio_type: audioType, duration, created_by: user.username }
  );

  (async () => {
    try {
      updateAudioJob(job.id, { status: 'processing' });
      const result = await generateAudio({
        prompt: finalPrompt,
        postTitle: draft?.title,
        postContent: draft?.content,
        duration: Number.isFinite(duration) ? duration : 10,
        jobId: job.id,
        slug: draft?.title || audioType,
        mock: useMock,
      }, cfg);

      if (result.success) {
        if (result.url) {
          const audioAsset = registerGeneratedMediaAsset(result.url, 'sound', `Audio generado: ${draft?.title || audioType}`, 'generated');
          if (audioAsset) {
            createAssetRelation('audio_job', job.id, 'media_asset', audioAsset.id, 'generated_from');
            if (draftId) createAssetRelation('draft', draftId, 'media_asset', audioAsset.id, 'generated_from');
            if (postId) createAssetRelation('publication', postId, 'media_asset', audioAsset.id, 'used_in');
            if (videoProjectId) createAssetRelation('video_project', videoProjectId, 'media_asset', audioAsset.id, 'used_in');
          }
        }
        notifyExternal({
          event: 'generation_completed',
          type: 'success',
          title: 'Audio generado',
          message: `El audio #${job.id} se generó correctamente.`,
          link: '/admin/audio-jobs',
        });
      } else {
        notifyExternal({
          event: 'generation_failed',
          type: 'error',
          title: 'Generación de audio fallida',
          message: `El audio #${job.id} falló: ${result.error}`,
          link: '/admin/audio-jobs',
        });
      }
    } catch (err: any) {
      updateAudioJob(job.id, { status: 'failed', error: err.message });
      notifyExternal({
        event: 'generation_failed',
        type: 'error',
        title: 'Generación de audio fallida',
        message: `El audio #${job.id} falló: ${err.message}`,
        link: '/admin/audio-jobs',
      });
    }
  })();

  return c.redirect(`/admin/audio-jobs?message=${encodeURIComponent(`Audio #${job.id} encolado. Se notificará al finalizar.`)}&error=0`);
}));

app.get('/admin/audio-jobs/:id/sse', requireAuth(async (c, _user) => {
  const id = idParam(c);
  const job = getAudioJob(id);
  if (!job) return c.notFound();

  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(`data: ${JSON.stringify({ status: job.status, audio_url: job.audio_url, error: job.error })}
\n`);
      if (job.status === 'succeeded' || job.status === 'failed' || job.status === 'canceled') {
        controller.enqueue('event: close\ndata: {}\n\n');
        controller.close();
        return;
      }

      const interval = setInterval(() => {
        const current = getAudioJob(id);
        if (!current) {
          clearInterval(interval);
          controller.close();
          return;
        }
        controller.enqueue(`data: ${JSON.stringify({ status: current.status, audio_url: current.audio_url, error: current.error })}
\n`);
        if (current.status === 'succeeded' || current.status === 'failed' || current.status === 'canceled') {
          controller.enqueue('event: close\ndata: {}\n\n');
          clearInterval(interval);
          controller.close();
        }
      }, 2000);

      c.req.raw.signal.addEventListener('abort', () => {
        clearInterval(interval);
        controller.close();
      });
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive',
    },
  });
}));

app.post('/admin/audio-jobs/:id/retry', requireAuth(async (c, _user) => {
  const id = idParam(c);
  const job = getAudioJob(id);
  if (!job) return c.notFound();

  const cfg = getAudioConfigById(job.config_id);
  if (!cfg) {
    return c.redirect('/admin/audio-jobs?message=Configuración+de+audio+no+disponible&error=1');
  }

  updateAudioJob(job.id, { status: 'pending', error: null, audioUrl: null, localPath: null });

  const metadata = (() => {
    try { return JSON.parse(job.metadata || '{}'); } catch { return {}; }
  })();
  const draft = job.draft_id ? (db.prepare('SELECT title, content FROM drafts WHERE id = ?').get(job.draft_id) as any) : undefined;

  (async () => {
    try {
      updateAudioJob(job.id, { status: 'processing' });
      const result = await generateAudio({
        prompt: job.prompt,
        postTitle: draft?.title,
        postContent: draft?.content,
        duration: job.duration ?? metadata.duration ?? 10,
        jobId: job.id,
        slug: draft?.title || metadata.audio_type || 'audio',
      }, cfg);

      if (!result.success) {
        notifyExternal({
          event: 'generation_failed',
          type: 'error',
          title: 'Reintento de audio fallido',
          message: `El audio #${job.id} sigue fallando: ${result.error}`,
          link: '/admin/audio-jobs',
        });
      } else {
        if (result.url) {
          const audioAsset = registerGeneratedMediaAsset(result.url, 'sound', `Audio regenerado: ${draft?.title || metadata.audio_type || 'audio'}`, 'generated');
          if (audioAsset) {
            createAssetRelation('audio_job', job.id, 'media_asset', audioAsset.id, 'generated_from');
            if (job.draft_id) createAssetRelation('draft', job.draft_id, 'media_asset', audioAsset.id, 'generated_from');
            if (job.post_id) createAssetRelation('publication', job.post_id, 'media_asset', audioAsset.id, 'used_in');
            if (job.video_project_id) createAssetRelation('video_project', job.video_project_id, 'media_asset', audioAsset.id, 'used_in');
          }
        }
        notifyExternal({
          event: 'generation_completed',
          type: 'success',
          title: 'Audio regenerado',
          message: `El audio #${job.id} se regeneró correctamente.`,
          link: '/admin/audio-jobs',
        });
      }
    } catch (err: any) {
      updateAudioJob(job.id, { status: 'failed', error: err.message });
      notifyExternal({
        event: 'generation_failed',
        type: 'error',
        title: 'Reintento de audio fallido',
        message: `El audio #${job.id} sigue fallando: ${err.message}`,
        link: '/admin/audio-jobs',
      });
    }
  })();

  return c.redirect(`/admin/audio-jobs?message=${encodeURIComponent(`Audio #${job.id} reencolado.`)}&error=0`);
}));

app.post('/admin/audio-jobs/:id/attach-project', requireAuth(async (c, _user) => {
  const id = idParam(c);
  const body = await c.req.parseBody();
  const videoProjectId = body.video_project_id ? parseInt(String(body.video_project_id)) : null;
  const job = getAudioJob(id);
  if (!job || !videoProjectId) {
    return c.redirect('/admin/audio-jobs?message=Proyecto+no+válido&error=1');
  }
  const project = getVideoProject(videoProjectId);
  if (!project) {
    return c.redirect('/admin/audio-jobs?message=Proyecto+no+encontrado&error=1');
  }
  updateAudioJob(id, { videoProjectId });
  updateVideoProject(videoProjectId, { audioJobId: id });
  return c.redirect(`/admin/video-projects/${videoProjectId}?message=${encodeURIComponent('Audio vinculado al proyecto.')}&error=0`);
}));

app.post('/admin/audio-jobs/:id/delete', requireAuth(async (c, _user) => {
  const id = idParam(c);
  const job = getAudioJob(id);
  if (job?.local_path) {
    try {
      const filePath = resolve(config.siteRoot, 'public', job.local_path.replace(/^\//, ''));
      if (existsSync(filePath)) unlinkSync(filePath);
    } catch (err: any) {
      logger.error('[audio-jobs] delete file error:', err.message);
    }
  }
  deleteAudioJob(id);
  return c.redirect('/admin/audio-jobs?message=Audio+eliminado&error=0');
}));

function sanitizeVideoSlug(prompt: string): string {
  return prompt
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40);
}

async function uploadVideoReferenceImage(file: File, prefix: string): Promise<{ success: boolean; path?: string; error?: string }> {
  const { processUploadedImage } = await import('./image');
  const buffer = Buffer.from(await file.arrayBuffer());
  const result = processUploadedImage(buffer, file.type, `${prefix}-${Date.now()}`, undefined, {
    targetDir: 'generated',
    width: 1024,
    height: 576,
    resize: true,
    quality: 90,
  });
  return result.success ? { success: true, path: result.url! } : { success: false, error: result.error };
}

// === Backup routes ===

app.get('/admin/backups', requireAuth(async (c, user) => {
  const configs = getAllBackupConfigs();
  const editId = c.req.query('edit');
  const editing = editId ? getBackupConfigById(parseInt(editId)) : undefined;
  const { message, isError } = readFlash(c);
  return renderHtml(c, views.backupsPage(user, configs, editing, message, isError));
}, 'backups.manage'));

app.post('/admin/backups/save', requireAuth(async (c, user) => {
  const body = await c.req.parseBody();
  const id = body.id ? parseInt(String(body.id)) : undefined;
  const provider = String(body.provider || 'sftp').trim() as 'sftp' | 's3';
  const name = String(body.name || '').trim();
  const host = String(body.host || '').trim();
  const port = parseInt(String(body.port || '22'), 10);
  const username = String(body.username || '').trim();
  const password = String(body.password || '').trim();
  const privateKey = String(body.private_key || '').trim();
  const bucket = String(body.bucket || '').trim();
  const path = String(body.path || '').trim();
  const region = String(body.region || '').trim();
  const enabled = String(body.enabled || '') === 'on';

  if (!name || !provider) {
    const configs = getAllBackupConfigs();
    const editing = id ? getBackupConfigById(id) : undefined;
    return renderHtml(c, views.backupsPage(user, configs, editing, 'Nombre y proveedor son obligatorios.', true));
  }

  if (id) {
    updateBackupConfig(id, { provider, name, host, port: Number.isFinite(port) ? port : null, username, password, private_key: privateKey, bucket, path, region, enabled: enabled ? 1 : 0 });
  } else {
    createBackupConfig({ provider, name, host, port: Number.isFinite(port) ? port : undefined, username, password, privateKey, bucket, path, region, enabled });
  }

  return c.redirect('/admin/backups');
}, 'backups.manage'));

app.post('/admin/backups/:id/delete', requireAuth(async (c, _user) => {
  const id = idParam(c);
  deleteBackupConfig(id);
  return c.redirect('/admin/backups');
}, 'backups.manage'));

app.post('/admin/backups/:id/toggle', requireAuth(async (c, _user) => {
  const id = idParam(c);
  const cfg = getBackupConfigById(id);
  if (cfg) updateBackupConfig(id, { enabled: cfg.enabled ? 0 : 1 });
  return c.redirect('/admin/backups');
}, 'backups.manage'));

app.post('/admin/backups/:id/run', requireAuth(async (c, _user) => {
  const id = idParam(c);
  const cfg = getBackupConfigById(id);
  if (!cfg) return c.redirect('/admin/backups');
  const result = await backup.runBackup(cfg);
  const { notifySlackBackupCompleted } = await import('./slack-notify');
  await notifySlackBackupCompleted(result.success, result.success ? (result.path || '') : (result.error || ''));
  const message = result.success ? `Backup OK: ${result.path}` : `Backup fallido: ${result.error}`;
  return c.redirect(`/admin/backups?message=${encodeURIComponent(message)}&error=${result.success ? '0' : '1'}`);
}, 'backups.manage'));

app.post('/admin/backups/:id/test', requireAuth(async (c, _user) => {
  const id = idParam(c);
  const cfg = getBackupConfigById(id);
  if (!cfg) return c.redirect('/admin/backups');
  const result = await backup.testBackupConnection(cfg);
  audit(c, 'test_connection', 'backup', id, result.success ? `OK (${cfg.provider})` : `Falló: ${result.error}`);
  const message = result.success
    ? `Conexión OK (${cfg.provider}): ${result.path}`
    : `Test de conexión fallido (${cfg.provider}): ${result.error}`;
  return c.redirect(`/admin/backups?message=${encodeURIComponent(message)}&error=${result.success ? '0' : '1'}`);
}, 'backups.manage'));

// === Social intelligence routes ===

app.get('/admin/social/intel', requireAuth(async (c, user) => {
  const insights = listSocialInsights({ limit: 50 });
  const networkPerformance = getNetworkPerformance(30);
  const creativeRanking = rankCreatives(90);
  return renderHtml(c, views.socialIntelPage(user, insights, networkPerformance, creativeRanking));
}, 'social_intel.view'));

app.get('/admin/api/social-intel/insights', requireAuth(async (c, _user) => {
  const channel = c.req.query('channel') || undefined;
  const type = c.req.query('type') || undefined;
  const limit = parseInt(c.req.query('limit') || '20');
  const insights = listSocialInsights({ channel, type, limit });
  return c.json({ insights });
}, 'social_intel.view'));

app.post('/admin/api/social-intel/insights/:id/dismiss', requireAuth(async (c, _user) => {
  const id = idParam(c);
  dismissSocialInsight(id);
  return c.json({ ok: true });
}, 'social_intel.view'));

app.post('/admin/api/social-intel/refresh', requireAuth(async (c, user) => {
  // Respond quickly and run the heavy work in the background.
  Promise.resolve().then(async () => {
    try {
      const weeklySummary = generateWeeklySummary();
      createSocialInsight({
        insightType: 'weekly_summary',
        title: 'Resumen semanal',
        description: weeklySummary,
        dataJson: { generated_at: new Date().toISOString() },
        generatedBy: 'ai',
      });
      void triggerWebhook('insight.generated', { type: 'weekly_summary', title: 'Resumen semanal' });

      const trends = buildTrendInsights(30);
      for (const insight of trends.slice(0, 5)) {
        createSocialInsight({
          insightType: 'trend',
          channel: insight.channel,
          title: insight.title,
          description: insight.description,
          dataJson: insight.data_json ? JSON.parse(insight.data_json) : undefined,
          generatedBy: 'ai',
        });
        void triggerWebhook('insight.generated', { type: 'trend', title: insight.title });
      }

      const recs = await getRecommendations(undefined, undefined, 5);
      for (const rec of recs) {
        createSocialInsight({
          insightType: 'recommendation',
          channel: rec.channel,
          title: rec.title,
          description: rec.description + (rec.example ? ` Ejemplo: ${rec.example}` : ''),
          dataJson: { action: rec.action, type: rec.type, example: rec.example },
          generatedBy: 'ai',
        });
        void triggerWebhook('insight.generated', { type: 'recommendation', title: rec.title });
      }

      const creatives = rankCreatives(90);
      if (creatives.length) {
        const top = creatives[0];
        createSocialInsight({
          insightType: 'creative_rank',
          channel: top.network,
          title: 'Creativo mejor rankeado',
          description: `El creativo con mejor score (${top.score}) fue en ${top.network}.`,
          dataJson: { path: top.path, score: top.score, network: top.network },
          generatedBy: 'ai',
        });
        void triggerWebhook('insight.generated', { type: 'creative_rank', title: 'Creativo mejor rankeado' });
      }
    } catch (err: any) {
      logger.error('[social-intel refresh]', err.message);
    }
  });
  audit(c, 'refresh', 'social_intel', undefined, `Usuario ${user.username}`);
  return c.json({ ok: true, message: 'Actualización en progreso.' });
}, 'social_intel.refresh'));

app.get('/admin/api/social-intel/networks', requireAuth(async (c, _user) => {
  return c.json({ performance: getNetworkPerformance(30) });
}, 'social_intel.view'));

app.get('/admin/api/social-intel/creatives', requireAuth(async (c, _user) => {
  const ranking = rankCreatives(90);
  const byStyle = rankCreativesByStyle(90);
  const byRatio = rankCreativesByRatio(90);
  return c.json({ ranking, byStyle, byRatio });
}, 'social_intel.view'));

app.post('/admin/api/social-intel/predict', requireAuth(async (c, _user) => {
  const draftId = parseInt(c.req.query('draft_id') || '');
  const channel = c.req.query('channel') || '';
  if (!draftId || !channel) {
    return c.json({ error: 'draft_id y channel son requeridos.' }, 400);
  }
  const draft = db.prepare('SELECT id, title, content, keywords, target, hero_image, content_type, tone, network FROM drafts WHERE id = ?').get(draftId) as Draft | undefined;
  if (!draft) {
    return c.json({ error: 'Borrador no encontrado.' }, 404);
  }
  const prediction = predictPerformance(draft, channel);
  createSocialContentScore({
    publicationId: draft.id,
    channel,
    score: prediction.score,
    factors: prediction.factors,
  });
  createSocialInsight({
    insightType: 'prediction',
    channel,
    title: `Predicción para ${draft.title.slice(0, 40)}`,
    description: prediction.justification,
    dataJson: { draft_id: draft.id, channel, score: prediction.score, factors: prediction.factors },
    generatedBy: 'ai',
  });
  return c.json({ prediction });
}, 'social_intel.view'));

app.get('/admin/api/social-intel/best-times', requireAuth(async (c, _user) => {
  const channel = c.req.query('channel') || undefined;
  return c.json({ slots: getBestPostingTimes(channel) });
}, 'social_intel.view'));

// === Fase 2: Social unified routes ===

app.get('/admin/social', requireAuth(async (c, user) => {
  const accounts = listAllAccounts();
  const health = accounts.map(a => ({
    ...getAccountHealth(a.channel, a.account_id),
    account_name: a.name,
  }));
  const recentPubs = db.prepare(`
    SELECT p.*, d.title as draft_title
    FROM publications p
    LEFT JOIN drafts d ON d.id = p.draft_id
    ORDER BY COALESCE(p.published_at, p.scheduled_at, p.created_at) DESC
    LIMIT 10
  `).all();
  const metrics = getDashboardMetrics();
  return renderHtml(c, views.socialDashboardPage(user, accounts, health, recentPubs as any[], metrics));
}, 'social.view'));

app.get('/admin/api/social/accounts', requireAuth(async (c, _user) => {
  return c.json({ accounts: listAllAccounts() });
}, 'social.view'));

app.get('/admin/social/inbox', requireAuth(async (c, user) => {
  const status = c.req.query('status') || undefined;
  const channel = c.req.query('channel') || undefined;
  const type = c.req.query('type') || undefined;
  const items = getSocialInboxItems({ status, channel, limit: 200 });
  const filtered = type ? items.filter(i => i.item_type === type) : items;
  const savedReplies = getSavedReplies(channel ? { network: channel } : undefined);
  return renderHtml(c, views.socialInboxPage(user, filtered, { status, channel, type }, savedReplies));
}, 'social.view'));

app.post('/admin/api/social/inbox/fetch', requireAuth(async (c, user) => {
  try {
    const results = await fetchAllInboxes();
    void triggerWebhook('comment.received', { results });
    audit(c, 'fetch_inbox', 'social_inbox', undefined, `Usuario ${user.username}`);
    return c.json({ ok: true, results, message: 'Inbox refrescado. Las redes marcadas como "no soportado" no exponen mensajes por API.' });
  } catch (err: any) {
    logger.error('[social inbox fetch]', err.message);
    return c.json({ ok: false, error: err.message }, 500);
  }
}, 'social.edit'));

app.get('/admin/api/social/inbox', requireAuth(async (c, _user) => {
  const status = c.req.query('status') || undefined;
  const channel = c.req.query('channel') || undefined;
  const type = c.req.query('type') || undefined;
  const items = getSocialInboxItems({ status, channel, limit: 200 });
  const filtered = type ? items.filter(i => i.item_type === type) : items;
  return c.json({ items: filtered, unread: countUnreadSocialInboxItems(channel) });
}, 'social.view'));

app.post('/admin/api/social/inbox/:id/status', requireAuth(async (c, _user) => {
  const id = idParam(c);
  const body = await c.req.json().catch(() => ({}));
  const status = body.status;
  if (!['unread', 'read', 'replied', 'archived'].includes(status)) {
    return c.json({ error: 'Estado inválido' }, 400);
  }
  if (status === 'archived') {
    archiveSocialInboxItem(id);
  } else {
    markSocialInboxItemStatus(id, status, body.replied_with_publication_id);
  }
  return c.json({ ok: true });
}, 'social.edit'));

app.post('/admin/api/social/inbox/:id/suggest-reply', requireAuth(async (c, _user) => {
  const id = idParam(c);
  const body = await c.req.json().catch(() => ({}));
  const llmConfigId = body.llmConfigId ? Number(body.llmConfigId) : undefined;
  const result = await generateReplySuggestion(id, llmConfigId);
  if (!result.success) {
    return c.json({ error: result.error }, 500);
  }
  return c.json({ ok: true, reply: result.reply });
}, 'social.edit'));

app.post('/admin/api/social/inbox/:id/reply', requireAuth(async (c, user) => {
  const id = idParam(c);
  const body = await c.req.json().catch(() => ({}));
  const text = String(body.text || '').trim();
  const savedReplyId = body.saved_reply_id ? Number(body.saved_reply_id) : undefined;
  if (!text) {
    return c.json({ error: 'El texto de respuesta es obligatorio' }, 400);
  }
  const item = getSocialInboxItemById(id);
  if (!item) {
    return c.json({ error: 'Item no encontrado' }, 404);
  }
  const reply = createSocialReply({
    inbox_item_id: id,
    platform: item.channel,
    text,
    status: 'pending_approval',
  });
  if (savedReplyId) {
    incrementSavedReplyUsage(savedReplyId);
  }
  updateSocialInboxItem(id, { status: 'pending_approval' });
  audit(c, 'reply', 'social_inbox', id, `Usuario ${user.username} preparó respuesta #${reply.id}`);
  return c.json({ ok: true, reply });
}, 'social.edit'));

app.get('/admin/saved-replies', requireAuth(async (c, user) => {
  const network = c.req.query('network') || undefined;
  const message = c.req.query('message') || undefined;
  const isError = c.req.query('error') === '1';
  const editingId = parseInt(c.req.query('edit') || '');
  const templates = getSavedReplies(network ? { network } : undefined);
  const editing = isNaN(editingId) ? undefined : getSavedReplyById(editingId);
  return renderHtml(c, views.savedRepliesPage(user, templates, { network, message, isError, editing }));
}, 'social.view'));

app.post('/admin/saved-replies', requireAuth(async (c, user) => {
  const body = await c.req.parseBody();
  const id = body.id ? Number(body.id) : undefined;
  const name = String(body.name || '').trim();
  const network = String(body.network || 'all').trim() || 'all';
  const content = String(body.content || '').trim();
  const placeholders = String(body.placeholders || '')
    .split(',')
    .map(s => s.trim())
    .filter(Boolean);
  const tags = String(body.tags || '')
    .split(',')
    .map(s => s.trim())
    .filter(Boolean);
  if (!name || !content) {
    return c.redirect('/admin/saved-replies?message=' + encodeURIComponent('Nombre y contenido son obligatorios') + '&error=1');
  }
  if (id) {
    updateSavedReply(id, { name, network, content, placeholders, tags });
    audit(c, 'update', 'saved_reply', id, `Usuario ${user.username}`);
  } else {
    createSavedReply({ name, network, content, placeholders, tags, createdBy: user.id });
    audit(c, 'create', 'saved_reply', undefined, `Usuario ${user.username}`);
  }
  return c.redirect('/admin/saved-replies?message=' + encodeURIComponent('Plantilla guardada') + '&error=0');
}, 'social.edit'));

app.post('/admin/saved-replies/:id/delete', requireAuth(async (c, user) => {
  const id = idParam(c);
  deleteSavedReply(id);
  audit(c, 'delete', 'saved_reply', id, `Usuario ${user.username}`);
  return c.redirect('/admin/saved-replies?message=' + encodeURIComponent('Plantilla eliminada') + '&error=0');
}, 'social.edit'));

app.get('/admin/api/saved-replies', requireAuth(async (c, _user) => {
  const network = c.req.query('network') || undefined;
  return c.json({ replies: getSavedReplies(network ? { network } : undefined) });
}, 'social.view'));

app.get('/admin/social/calendar', requireAuth(async (c, user) => {
  const start = c.req.query('start') || undefined;
  const end = c.req.query('end') || undefined;
  const campaignFilter = parseInt(c.req.query('campaign') || '', 10);
  const campaignId = !isNaN(campaignFilter) && campaignFilter > 0 ? campaignFilter : undefined;
  const items = getCalendarItems(start, end, campaignId);
  const campaigns = getAllCampaigns();
  return renderHtml(c, views.socialCalendarPage(user, items, start, end, campaigns, campaignId));
}, 'social.view'));

app.get('/admin/api/social/calendar', requireAuth(async (c, _user) => {
  const start = c.req.query('start') || undefined;
  const end = c.req.query('end') || undefined;
  const campaignFilter = parseInt(c.req.query('campaign') || '', 10);
  const campaignId = !isNaN(campaignFilter) && campaignFilter > 0 ? campaignFilter : undefined;
  return c.json({ items: getCalendarItems(start, end, campaignId) });
}, 'social.view'));

app.get('/admin/social/health', requireAuth(async (c, user) => {
  const logs = getAccountHealthLogs(undefined, undefined, 200);
  return renderHtml(c, views.socialHealthPage(user, logs));
}, 'social.view'));

app.post('/admin/api/social/health/check', requireAuth(async (c, user) => {
  try {
    const result = await checkAllAccountsHealth();
    audit(c, 'health_check', 'account_health', undefined, `Usuario ${user.username}`);
    return c.json({ ok: true, result });
  } catch (err: any) {
    logger.error('[social health check]', err.message);
    return c.json({ ok: false, error: err.message }, 500);
  }
}, 'social.edit'));

// === Social listening routes ===

app.get('/admin/listening', requireAuth(async (c, user) => {
  const queryIdParam = c.req.query('query');
  const queryId = queryIdParam ? parseInt(queryIdParam) : undefined;
  const queries = getListeningQueries();
  const mentions = getListeningMentions({ queryId, limit: 200 });
  const stats = getListeningSentimentStats(queryId);
  const trend = getListeningMentionsTrend(queryId);
  return renderHtml(c, views.socialListeningPage(user, queries, mentions, stats, trend, queryId));
}, 'listening.view'));

app.post('/admin/listening/queries', requireAuth(async (c, user) => {
  const body = await c.req.parseBody();
  const name = String(body.name || '').trim();
  const query = String(body.query || '').trim();
  const networks = String(body.networks || '')
    .split(',')
    .map(s => s.trim())
    .filter(Boolean);
  if (!name || !query) {
    return c.redirect('/admin/listening?message=Nombre+y+consulta+son+obligatorios&error=1');
  }
  createListeningQuery({ name, query, networks, status: 'paused', createdBy: user.id });
  audit(c, 'create', 'listening_query', undefined, `Usuario ${user.username}`);
  return c.redirect('/admin/listening?message=Consulta+creada&error=0');
}, 'listening.manage'));

app.post('/admin/listening/queries/:id', requireAuth(async (c, user) => {
  const id = idParam(c);
  const body = await c.req.parseBody();
  const name = String(body.name || '').trim() || undefined;
  const query = String(body.query || '').trim() || undefined;
  const networksRaw = String(body.networks || '').trim();
  const networksArr = networksRaw ? networksRaw.split(',').map(s => s.trim()).filter(Boolean) : undefined;
  const networks = networksArr ? JSON.stringify(networksArr) : undefined;
  updateListeningQuery(id, { name, query, networks });
  audit(c, 'update', 'listening_query', id, `Usuario ${user.username}`);
  return c.redirect('/admin/listening?message=Consulta+actualizada&error=0');
}, 'listening.manage'));

app.post('/admin/listening/queries/:id/delete', requireAuth(async (c, user) => {
  const id = idParam(c);
  deleteListeningQuery(id);
  audit(c, 'delete', 'listening_query', id, `Usuario ${user.username}`);
  return c.redirect('/admin/listening?message=Consulta+eliminada&error=0');
}, 'listening.manage'));

app.post('/admin/listening/queries/:id/toggle', requireAuth(async (c, user) => {
  const id = idParam(c);
  const query = getListeningQueryById(id);
  if (!query) return c.notFound();
  const nextStatus = query.status === 'active' ? 'paused' : 'active';
  updateListeningQuery(id, { status: nextStatus });
  audit(c, 'toggle', 'listening_query', id, `Usuario ${user.username}: ${nextStatus}`);
  return c.redirect('/admin/listening?message=Consulta+' + (nextStatus === 'active' ? 'activada' : 'pausada') + '&error=0');
}, 'listening.manage'));

app.post('/admin/api/listening/sync', requireAuth(async (c, user) => {
  try {
    const result = await syncActiveListeningQueries();
    audit(c, 'sync', 'listening', undefined, `Usuario ${user.username}`);
    return c.json({ ok: true, result });
  } catch (err: any) {
    logger.error('[listening sync]', err.message);
    return c.json({ ok: false, error: err.message }, 500);
  }
}, 'listening.manage'));

app.post('/admin/api/listening/mentions/:id/sentiment', requireAuth(async (c, _user) => {
  const id = idParam(c);
  const body = await c.req.json().catch(() => ({}));
  const sentiment = body.sentiment;
  const sentimentScore = body.sentiment_score !== undefined ? Number(body.sentiment_score) : undefined;
  if (!['positive', 'neutral', 'negative', 'unknown'].includes(sentiment)) {
    return c.json({ error: 'Sentimiento inválido' }, 400);
  }
  updateListeningMentionSentiment(id, sentiment, sentimentScore);
  return c.json({ ok: true });
}, 'listening.manage'));

app.post('/admin/api/listening/import', requireAuth(async (c, user) => {
  try {
    const body = await c.req.json().catch(() => ({}));
    const queryId = Number(body.query_id);
    const network = String(body.network || 'manual');
    const items = Array.isArray(body.items) ? body.items : [];
    if (!queryId || !items.length) {
      return c.json({ error: 'query_id e items son requeridos' }, 400);
    }
    const result = importListeningMentions(queryId, network, items);
    audit(c, 'import', 'listening', queryId, `Usuario ${user.username}: ${result.saved} importados`);
    return c.json({ ok: true, ...result });
  } catch (err: any) {
    logger.error('[listening import]', err.message);
    return c.json({ ok: false, error: err.message }, 500);
  }
}, 'listening.manage'));

app.post('/admin/listening/queries/:id/import-csv', requireAuth(async (c, user) => {
  try {
    const id = idParam(c);
    const body = await c.req.parseBody();
    const file = body.csv;
    if (!file || !(file instanceof File)) {
      return c.redirect('/admin/listening?message=Debe+subir+un+archivo+CSV&error=1');
    }
    const text = await file.text();
    const items = parseCsvMentions(text);
    if (!items.length) {
      return c.redirect('/admin/listening?message=CSV+vac%C3%ADo+o+sin+IDs+v%C3%A1lidos&error=1');
    }
    const result = importListeningMentions(id, 'manual', items);
    audit(c, 'import', 'listening', id, `Usuario ${user.username}: ${result.saved} CSV importados`);
    const warn = result.errors.length ? ` (${result.errors.length} errores)` : '';
    return c.redirect(`/admin/listening?message=CSV+importado:+${result.saved}+menciones${encodeURIComponent(warn)}&error=0`);
  } catch (err: any) {
    return c.redirect(`/admin/listening?message=${encodeURIComponent('No se pudo completar la acción. Probá de nuevo en unos minutos.')}&error=1`);
  }
}, 'listening.manage'));

// === RSS auto-posting routes ===

app.get('/admin/rss', requireAuth(async (c, user) => {
  const { message, isError } = readFlash(c);
  const editId = c.req.query('edit');
  const editing = editId ? getRssFeedById(parseInt(String(editId))) : undefined;
  return renderHtml(c, views.rssFeedsPage(user, listRssFeeds(), { message: message || undefined, isError, editing }));
}, 'rss.view'));

app.post('/admin/rss/create', requireAuth(async (c, user) => {
  const body = await c.req.parseBody();
  const parsed = parseFormBody(body as Record<string, unknown>, rssFeedSchema);
  if (!parsed.success) {
    return renderHtml(c, views.rssFeedsPage(user, listRssFeeds(), { message: parsed.errors.join('; '), isError: true }));
  }
  const data = parsed.data;
  createRssFeed({
    name: data.name,
    url: data.url,
    category: data.category,
    keywordsFilter: data.keywords_filter,
    isActive: data.is_active,
    checkIntervalMinutes: data.check_interval_minutes,
    defaultChannel: data.default_channel,
    defaultTone: data.default_tone,
    createdBy: user.id,
  });
  audit(c, 'create', 'rss_feeds', undefined, `Feed RSS creado: ${data.name}`);
  return c.redirect('/admin/rss?message=' + encodeURIComponent('Feed creado') + '&error=0');
}, 'rss.manage'));

app.post('/admin/rss/:id/edit', requireAuth(async (c, user) => {
  const id = idParam(c);
  const feed = getRssFeedById(id);
  if (!feed) return c.notFound();
  const body = await c.req.parseBody();
  const parsed = parseFormBody(body as Record<string, unknown>, rssFeedSchema);
  if (!parsed.success) {
    return renderHtml(c, views.rssFeedsPage(user, listRssFeeds(), { message: parsed.errors.join('; '), isError: true, editing: feed }));
  }
  const data = parsed.data;
  updateRssFeed(id, {
    name: data.name,
    url: data.url,
    category: data.category,
    keywordsFilter: data.keywords_filter,
    isActive: data.is_active,
    checkIntervalMinutes: data.check_interval_minutes,
    defaultChannel: data.default_channel,
    defaultTone: data.default_tone,
  });
  audit(c, 'update', 'rss_feeds', id, `Feed RSS editado: ${data.name}`);
  return c.redirect('/admin/rss?message=' + encodeURIComponent('Feed actualizado') + '&error=0');
}, 'rss.manage'));

app.post('/admin/rss/:id/delete', requireAuth(async (c, user) => {
  const id = idParam(c);
  const feed = getRssFeedById(id);
  if (!feed) return c.notFound();
  deleteRssFeed(id);
  audit(c, 'delete', 'rss_feeds', id, `Feed RSS eliminado: ${feed.name}`);
  return c.redirect('/admin/rss?message=' + encodeURIComponent('Feed eliminado') + '&error=0');
}, 'rss.manage'));

app.post('/admin/rss/:id/test', requireAuth(async (c, user) => {
  const id = idParam(c);
  const feed = getRssFeedById(id);
  if (!feed) return c.notFound();
  try {
    const articles = await fetchRssFeed(feed.url);
    audit(c, 'test', 'rss_feeds', id, `Test fetch: ${articles.length} artículos`);
    return c.redirect(`/admin/rss?message=${encodeURIComponent(`Test OK: ${articles.length} artículos detectados`)}&error=0`);
  } catch (err: any) {
    return c.redirect(`/admin/rss?message=${encodeURIComponent('Error leyendo feed: ' + err.message)}&error=1`);
  }
}, 'rss.manage'));

app.post('/admin/rss/:id/process', requireAuth(async (c, user) => {
  const id = idParam(c);
  const feed = getRssFeedById(id);
  if (!feed) return c.notFound();
  try {
    const result = await processRssFeedById(id);
    audit(c, 'process', 'rss_feeds', id, `Procesamiento manual: ${result.articlesFound} artículos, ${result.draftsCreated} borradores`);
    return c.redirect(`/admin/rss?message=${encodeURIComponent(`Procesado: ${result.articlesFound} nuevos, ${result.draftsCreated} borradores`)}&error=0`);
  } catch (err: any) {
    return c.redirect(`/admin/rss?message=${encodeURIComponent('Error procesando feed: ' + err.message)}&error=1`);
  }
}, 'rss.manage'));

app.get('/admin/rss/items', requireAuth(async (c, user) => {
  const feedIdParam = c.req.query('feed');
  const statusParam = c.req.query('status');
  const feedId = feedIdParam ? parseInt(String(feedIdParam)) : undefined;
  const status: RssItemStatus | undefined = statusParam && ['new', 'processed', 'ignored', 'error'].includes(String(statusParam))
    ? String(statusParam) as RssItemStatus
    : undefined;
  const filters: { feedId?: number; status?: RssItemStatus; limit?: number } = {};
  if (feedId !== undefined && !isNaN(feedId)) filters.feedId = feedId;
  if (status) filters.status = status;
  filters.limit = 200;
  return renderHtml(c, views.rssItemsPage(user, listRssItems(filters), listRssFeeds(), {
    feedId,
    status,
    message: c.req.query('message') || undefined,
    isError: c.req.query('error') === '1',
  }));
}, 'rss.view'));

// === Billing routes ===

app.get('/admin/billing', requireAuth(async (c, user) => {
  const accounts = getAllBillingAccounts();
  const payments = getPayments();
  const tiers = getAllBillingPricingTiers();
  const providerStatuses = listProviderCreditStatuses();
  return renderHtml(c, views.billingDashboardPage(user, accounts, payments, tiers, providerStatuses));
}, 'billing.view'));

app.get('/admin/billing/accounts', requireAuth(async (c, user) => {
  const accounts = getAllBillingAccounts();
  const editId = parseInt(c.req.query('edit') || '0');
  const editing = editId ? getBillingAccountById(editId) : undefined;
  const { message, isError } = readFlash(c);
  return renderHtml(c, views.billingAccountsPage(user, accounts, editing, message, isError));
}, 'billing.view'));

app.post('/admin/api/billing/accounts', requireAuth(async (c, user) => {
  const body = await c.req.parseBody();
  try {
    createBillingAccount({
      name: String(body.name || ''),
      email: String(body.email || '') || null,
      planName: String(body.plan_name || '') || null,
      monthlyAmount: body.monthly_amount ? parseFloat(String(body.monthly_amount)) : null,
      currency: String(body.currency || 'USD'),
      status: (body.status as any) || 'active',
      nextBillingDate: String(body.next_billing_date || '') || null,
      externalBillingId: String(body.external_billing_id || '') || null,
    });
    audit(c, 'create', 'billing_account', undefined, `Usuario ${user.username}`);
    return c.redirect('/admin/billing/accounts?message=Cuenta+creada&error=0');
  } catch (err: any) {
    return c.redirect(`/admin/billing/accounts?message=${encodeURIComponent('No se pudo guardar la cuenta. Revisá los datos e intentá de nuevo.')}&error=1`);
  }
}, 'billing.edit'));

app.post('/admin/api/billing/accounts/:id', requireAuth(async (c, user) => {
  const id = idParam(c);
  const body = await c.req.parseBody();
  try {
    updateBillingAccount(id, {
      name: String(body.name || ''),
      email: String(body.email || '') || null,
      planName: String(body.plan_name || '') || null,
      monthlyAmount: body.monthly_amount ? parseFloat(String(body.monthly_amount)) : null,
      currency: String(body.currency || 'USD'),
      status: (body.status as any) || undefined,
      nextBillingDate: String(body.next_billing_date || '') || null,
      externalBillingId: String(body.external_billing_id || '') || null,
    });
    audit(c, 'update', 'billing_account', id, `Usuario ${user.username}`);
    return c.redirect('/admin/billing/accounts?message=Cuenta+actualizada&error=0');
  } catch (err: any) {
    return c.redirect(`/admin/billing/accounts?message=${encodeURIComponent('No se pudo guardar la cuenta. Revisá los datos e intentá de nuevo.')}&error=1`);
  }
}, 'billing.edit'));

app.post('/admin/api/billing/accounts/:id/delete', requireAuth(async (c, user) => {
  const id = idParam(c);
  deleteBillingAccount(id);
  audit(c, 'delete', 'billing_account', id, `Usuario ${user.username}`);
  return c.redirect('/admin/billing/accounts?message=Cuenta+eliminada&error=0');
}, 'billing.edit'));

app.get('/admin/billing/pricing', requireAuth(async (c, user) => {
  const tiers = getAllBillingPricingTiers();
  const editId = parseInt(c.req.query('edit') || '0');
  const editing = editId ? getBillingPricingTierById(editId) : undefined;
  const { message, isError } = readFlash(c);
  return renderHtml(c, views.billingPricingPage(user, tiers, editing, message, isError));
}, 'billing.view'));

app.post('/admin/api/billing/pricing', requireAuth(async (c, user) => {
  const body = await c.req.parseBody();
  try {
    createBillingPricingTier({
      minAccounts: parseInt(String(body.min_accounts || '0')),
      maxAccounts: body.max_accounts ? parseInt(String(body.max_accounts)) : null,
      monthlyPrice: parseFloat(String(body.monthly_price || '0')),
      currency: String(body.currency || 'USD'),
      description: String(body.description || '') || null,
      isActive: body.is_active !== undefined,
    });
    audit(c, 'create', 'billing_pricing_tier', undefined, `Usuario ${user.username}`);
    return c.redirect('/admin/billing/pricing?message=Tier+creado&error=0');
  } catch (err: any) {
    return c.redirect(`/admin/billing/pricing?message=${encodeURIComponent('No se pudo guardar el plan. Revisá los datos e intentá de nuevo.')}&error=1`);
  }
}, 'billing.edit'));

app.post('/admin/api/billing/pricing/:id', requireAuth(async (c, user) => {
  const id = idParam(c);
  const body = await c.req.parseBody();
  try {
    updateBillingPricingTier(id, {
      min_accounts: body.min_accounts ? parseInt(String(body.min_accounts)) : undefined,
      max_accounts: body.max_accounts ? parseInt(String(body.max_accounts)) : null,
      monthly_price: body.monthly_price ? parseFloat(String(body.monthly_price)) : undefined,
      currency: String(body.currency || 'USD'),
      description: String(body.description || '') || null,
      is_active: body.is_active !== undefined ? 1 : 0,
    });
    audit(c, 'update', 'billing_pricing_tier', id, `Usuario ${user.username}`);
    return c.redirect('/admin/billing/pricing?message=Tier+actualizado&error=0');
  } catch (err: any) {
    return c.redirect(`/admin/billing/pricing?message=${encodeURIComponent('No se pudo guardar el plan. Revisá los datos e intentá de nuevo.')}&error=1`);
  }
}, 'billing.edit'));

app.post('/admin/api/billing/pricing/:id/delete', requireAuth(async (c, user) => {
  const id = idParam(c);
  deleteBillingPricingTier(id);
  audit(c, 'delete', 'billing_pricing_tier', id, `Usuario ${user.username}`);
  return c.redirect('/admin/billing/pricing?message=Tier+eliminado&error=0');
}, 'billing.edit'));

app.get('/admin/billing/payments', requireAuth(async (c, user) => {
  const payments = getPayments();
  const accounts = getAllBillingAccounts();
  const enriched = payments.map(p => {
    const account = accounts.find(a => a.id === p.billing_account_id);
    return { ...p, billing_account_name: account?.name };
  });
  const { message, isError } = readFlash(c);
  return renderHtml(c, views.billingPaymentsPage(user, enriched, accounts, message, isError));
}, 'billing.view'));

app.post('/admin/api/billing/payments', requireAuth(async (c, user) => {
  const body = await c.req.parseBody();
  try {
    createPayment({
      billingAccountId: parseInt(String(body.billing_account_id || '0')),
      amount: parseFloat(String(body.amount || '0')),
      currency: String(body.currency || 'USD'),
      provider: (body.provider as any) || 'manual',
      providerPaymentId: String(body.provider_payment_id || '') || null,
      notes: String(body.notes || '') || null,
    });
    audit(c, 'create', 'payment', undefined, `Usuario ${user.username}`);
    return c.redirect('/admin/billing/payments?message=Pago+registrado&error=0');
  } catch (err: any) {
    return c.redirect(`/admin/billing/payments?message=${encodeURIComponent('No se pudo registrar el pago. Revisá los datos e intentá de nuevo.')}&error=1`);
  }
}, 'billing.edit'));

app.post('/admin/api/billing/payments/:id/status', requireAuth(async (c, user) => {
  const id = idParam(c);
  const body = await c.req.parseBody();
  const status = String(body.status || '');
  if (!['pending', 'completed', 'failed', 'refunded'].includes(status)) {
    return c.redirect('/admin/billing/payments?message=Estado+inválido&error=1');
  }
  updatePaymentStatus(id, status as any);
  audit(c, 'update', 'payment', id, `Usuario ${user.username}`);
  return c.redirect('/admin/billing/payments?message=Estado+actualizado&error=0');
}, 'billing.edit'));

app.post('/admin/api/billing/payments/:id/delete', requireAuth(async (c, user) => {
  const id = idParam(c);
  deletePayment(id);
  audit(c, 'delete', 'payment', id, `Usuario ${user.username}`);
  return c.redirect('/admin/billing/payments?message=Pago+eliminado&error=0');
}, 'billing.edit'));

app.get('/admin/billing/provider-credits', requireAuth(async (c, user) => {
  const statuses = listProviderCreditStatuses();
  const { message, isError } = readFlash(c);
  return renderHtml(c, views.providerCreditsPage(user, statuses, message, isError));
}, 'billing.view'));

app.get('/admin/api/billing/provider-credits', requireAuth(async (c, _user) => {
  return c.json({ providers: listProviderCreditStatuses() });
}, 'billing.view'));

app.post('/admin/api/billing/provider-credits/:provider/refresh', requireAuth(async (c, user) => {
  const provider = c.req.param('provider');
  const result = await refreshProviderCredit(provider);
  if (result.balance !== null && result.balance !== undefined && result.balance < 10) {
    void triggerWebhook('credit.low', { provider, balance: result.balance });
  }
  audit(c, 'refresh', 'provider_credit', provider, `Usuario ${user.username}`);
  return c.json({ ok: !result.errorMessage, provider, result });
}, 'billing.edit'));

app.post('/admin/api/billing/provider-credits/manual', requireAuth(async (c, user) => {
  const body = await c.req.parseBody();
  const provider = String(body.provider || '');
  const updated = setManualProviderCredit(provider, {
    balance: body.balance ? parseFloat(String(body.balance)) : null,
    balanceCurrency: String(body.balance_currency || 'USD'),
    usageToday: body.usage_today ? parseFloat(String(body.usage_today)) : null,
    usageMonth: body.usage_month ? parseFloat(String(body.usage_month)) : null,
    limitAmount: body.limit_amount ? parseFloat(String(body.limit_amount)) : null,
  });
  if (!updated) {
    return c.redirect('/admin/billing/provider-credits?message=Proveedor+no+encontrado&error=1');
  }
  audit(c, 'manual_update', 'provider_credit', provider, `Usuario ${user.username}`);
  return c.redirect('/admin/billing/provider-credits?message=Saldo+actualizado&error=0');
}, 'billing.edit'));

app.get('/admin/api/billing/price-for-accounts', requireAuth(async (c, _user) => {
  const count = parseInt(c.req.query('count') || '0');
  return c.json(calculateMonthlyPrice(count));
}, 'billing.view'));

app.post('/admin/api/billing/usage-log', requireAuth(async (c, user) => {
  try {
    const body = await c.req.json();
    const log = createUsageLog({
      billingAccountId: body.billing_account_id ?? null,
      userId: user.id,
      action: String(body.action || ''),
      creditsDebited: body.credits_debited ?? null,
      details: body.details ? JSON.stringify(body.details) : null,
    });
    return c.json({ ok: true, log });
  } catch (err: any) {
    return c.json({ ok: false, error: err.message }, 400);
  }
}, 'billing.edit'));

// === App settings route ===

app.get('/admin/app-settings', requireAuth(async (c) => {
  return c.redirect('/admin/settings-panel#hub-app-settings');
}, 'settings.edit'));

app.post('/admin/app-settings/save', requireAuth(async (c, user) => {
  if (user.role !== 'admin') return c.redirect('/admin');
  const body = await c.req.parseBody();
  const settingsBody: Record<string, unknown> = {};
  const keys = ['panel_url', 'site_root', 'notification_email_to', 'notification_email_from', 'slack_webhook_url', 'ollama_url', 'ollama_api_key', 'ollama_model', 'ollama_embed_model'];
  for (const key of keys) {
    settingsBody[key] = body[key];
  }
  const parsed = parseFormBody(settingsBody, appSettingsSchema);
  if (!parsed.success) {
    return c.redirect(`/admin/settings-panel?message=${encodeURIComponent(parsed.errors.join('; '))}&error=1#hub-app-settings`);
  }

  for (const key of keys) {
    const value = String(body[key] || '').trim();
    setAppSetting(key, key === 'slack_webhook_url' || key === 'ollama_api_key' ? encryptSecretSafe(value) : value);
  }
  audit(c, 'update', 'app_settings', undefined, 'Configuración general guardada');
  return c.redirect('/admin/settings-panel?message=Configuración guardada.#hub-app-settings');
}, 'settings.edit'));

/**
 * app - Configured Hono application instance.
 *
 * Exported so tests and tooling can mount or inspect the route tree without
 * starting the HTTP server. Use `import.meta.main` to actually listen.
 */
export { app };

if (import.meta.main) {
  serve({
    fetch: app.fetch,
    port: config.port,
    hostname: config.hostname,
  });

  logger.info(`Panel IA running at ${config.panelUrl}`);

  // Gate anti-procesos-sueltos: un `bun run src/index.ts` lanzado por error
  // (one-shots de agentes, health checks) llega hasta acá porque Bun falla el
  // bind de forma ASINCRONA: sin este gate ejecutaba el recovery contra la DB
  // de producción (matando jobs en vuelo del servidor real) y registraba los
  // intervalos (doble publicación de posts). Verificamos por /proc que uno de
  // NUESTROS sockets está escuchando en el puerto configurado; si no lo
  // logramos en ~3s, salimos sin tocar la DB ni registrar timers.
  const ownsPanelPort = (): boolean => {
    const hexPort = config.port.toString(16).padStart(4, '0').toUpperCase();
    let ownInodes: string[] = [];
    try {
      ownInodes = readdirSync('/proc/self/fd')
        .map((fd) => {
          try {
            const link = readlinkSync(`/proc/self/fd/${fd}`);
            const m = link.match(/^socket:\[(\d+)\]$/);
            return m ? m[1] : '';
          } catch {
            return '';
          }
        })
        .filter(Boolean);
    } catch {
      return false;
    }
    if (ownInodes.length === 0) return false;
    for (const table of ['/proc/net/tcp', '/proc/net/tcp6']) {
      try {
        for (const line of readFileSync(table, 'utf8').split('\n').slice(1)) {
          const cols = line.trim().split(/\s+/);
          if (cols.length < 10 || cols[3] !== '0A') continue; // 0A = LISTEN
          if (!cols[1].endsWith(`:${hexPort}`)) continue;
          if (ownInodes.includes(cols[9])) return true;
        }
      } catch {
        // tcp6 puede no existir; seguir con la siguiente tabla.
      }
    }
    return false;
  };
  let ownsPort = ownsPanelPort();
  const gateDeadline = Date.now() + 3000;
  while (!ownsPort && Date.now() < gateDeadline) {
    await new Promise((r) => setTimeout(r, 200));
    ownsPort = ownsPanelPort();
  }
  if (!ownsPort) {
    logger.error(`[Startup] PID ${process.pid}: el puerto ${config.port} no nos pertenece (otro servidor ya está activo). Abortando SIN tocar la base de datos.`);
    process.exit(1);
  }

  // Recovery: mark in-flight jobs as failed if the server restarted while they
  // were running. Corre SOLO en el proceso verificado como dueño del puerto
  // (gate de arriba): nunca en tests, one-shots ni procesos sueltos.
  try {
    db.prepare("UPDATE generation_jobs SET status = 'error', error_message = 'El servidor se reinició durante la generación.' WHERE status = 'running'").run();
    db.prepare("UPDATE research_jobs SET status = 'error', error_message = 'El servidor se reinició durante la investigación.' WHERE status = 'running'").run();
    logger.info(`[Startup] Recovery done. PID=${process.pid} at ${new Date().toISOString()}`);
  } catch {
    // Tables do not exist yet (empty DB before migration). Safe to ignore.
  }

  // GNORM CW1 (exam rehearsal r3): every background job below is SKIPPED while the agent is off, so no
  // scheduled publication, report email or sync can run behind a stopped agent (block-scoped shadow).
  const setInterval = (fn: () => void, ms?: number) => globalThis.setInterval(() => { if (isAgentEnabled()) fn(); }, ms);

  // Check scheduled posts every 60 seconds.
  setInterval(() => {
    publishScheduledPosts().catch(err => logger.error('Error en publishScheduledPosts:', err));
  }, 60 * 1000);

  // CW-172: enviar campañas de email programadas ya vencidas (mismo patrón
  // que publishScheduledPosts para redes; antes quedaban guardadas y nunca se enviaban).
  setInterval(() => {
    processDueEmailCampaigns().catch(err => logger.error('Error en processDueEmailCampaigns:', err));
  }, 60 * 1000);

  // Check evergreen recycling queue every 60 seconds.
  setInterval(() => {
    processDueRecyclingItems().catch(err => logger.error('Error en processDueRecyclingItems:', err));
  }, 60 * 1000);

  // Check RSS feeds every 60 seconds (only those whose interval is due).
  // Skipped silently when the rss_feeds module is disabled.
  setInterval(() => {
    if (!hasFeatureSync('rss_feeds')) return;
    processRssFeeds().catch(err => logger.error('Error en processRssFeeds:', err));
  }, 60 * 1000);

  // Drenar la cola de sync del CRM genérico (CW-81): leads encolados por el
  // ingest M2M o la captura web salen solos, sin depender del botón manual.
  // Fail-closed: sin el flag del tenant no hace nada (cada ítem re-chequea el
  // flag y el mapeo confirmado). Solo el tenant owner: la captura web y el
  // ingest M2M del dueño viven en 'default'.
  setInterval(() => {
    const crmCtx: TenantContext = { tenantId: 'default', partnerId: null, isOwner: false };
    if (!isCrmGenericEnabled(crmCtx)) return;
    processQueue(crmCtx, 20).catch(err => logger.error('Error en processQueue CRM:', err));
  }, 60 * 1000);

  // Triggers agenticos (CW-93): el motor suscrito al bus y el tick que emite
  // schedule.due / rss.items por los triggers vencidos. Sin daemon: corre en
  // el request loop del proceso dueño del puerto. Fail-closed: con el runtime
  // agentico apagado el tick no hace nada (los flags por tipo se re-chequean
  // en el pipeline de cada evento).
  registerTriggerEngine();
  setInterval(() => {
    if (!isAgenticRuntimeEnabled()) return;
    processDueAgenticTriggers().catch(err => logger.error('Error en processDueAgenticTriggers:', err));
  }, 60 * 1000);

  // Brief proactivo del home agéntico (CW-138, H4): el MISMO scheduler del
  // trigger-engine (no hay cron paralelo). Independiente del runtime agéntico:
  // solo pide el flag home_agentico del tenant y el setting home_brief_enabled
  // (OFF por default). Fail-closed: con lo settings apagados el tick no hace nada.
  setInterval(() => {
    try {
      processDueHomeBriefs();
    } catch (err) {
      logger.error('Error en processDueHomeBriefs:', err);
    }
  }, 60 * 1000);

  // Check scheduled reports every hour.
  // Skipped silently when the reports module is disabled.
  setInterval(() => {
    if (!hasFeatureSync('reports')) return;
    sendScheduledReports().catch(err => logger.error('Error en sendScheduledReports:', err));
  }, 60 * 60 * 1000);

  // Run once at startup.
  if (isAgentEnabled() && hasFeatureSync('reports')) {
    sendScheduledReports().catch(err => logger.error('Error en sendScheduledReports inicial:', err));
  }

  // Collect metrics every 6 hours.
  setInterval(() => {
    collectAllMetrics().catch(err => logger.error('Error en collectAllMetrics:', err));
  }, 6 * 60 * 60 * 1000);

  // Automatic remote backup every 6 hours.
  setInterval(() => {
    backup.runAllBackups().then(async (results) => {
      const { notifySlackBackupCompleted } = await import('./slack-notify');
      const failed = results.filter(r => !r.success);
      if (failed.length) {
        logger.error('[Backup] Fallaron backups:', failed.map(f => f.error).join('; '));
        for (const f of failed) {
          await notifySlackBackupCompleted(false, f.error || '');
        }
      } else if (results.length) {
        logger.info('[Backup] Backups automáticos OK:', results.map(r => r.path).join(', '));
        for (const r of results) {
          await notifySlackBackupCompleted(true, r.path || '');
        }
      }
    }).catch(err => logger.error('Error en backup automático:', err));
  }, 6 * 60 * 60 * 1000);

  // Persistent development memory refresh every 24 hours.
  setInterval(() => {
    refreshDevMemoryIfNeeded(async (prompt) => {
      const res = await generateContent({ prompt, maxTokens: 1500 });
      return { success: res.success, text: res.text, error: res.error };
    }).then(result => {
      if (result.success && !result.skipped) {
        logger.info('[DevMemory] Memoria de desarrollo actualizada:', result.id);
      }
    }).catch(err => logger.error('Error en dev memory:', err));
  }, 24 * 60 * 60 * 1000);

  // Social listening every hour (active queries only).
  // Skipped silently when the social_listening module is disabled.
  setInterval(() => {
    if (!hasFeatureSync('social_listening')) return;
    syncActiveListeningQueries().catch(err => logger.error('Error en syncActiveListeningQueries:', err));
  }, 60 * 60 * 1000);

  // Daily competitor post fetch (OFF by default; requires COMPETITOR_FETCH_ENABLED=true).
  // Also skipped when the competitor_benchmark module is disabled.
  if (process.env.COMPETITOR_FETCH_ENABLED === 'true') {
    async function runCompetitorFetch() {
      if (!hasFeatureSync('competitor_benchmark')) return;
      const results = await fetchAllActiveCompetitors();
      const total = results.reduce((sum, r) => sum + r.count, 0);
      const failed = results.filter(r => !r.success);
      logger.info(`[Competitors] Fetch automático: ${total} posts en ${results.length} competidores`);
      if (failed.length) {
        logger.warn('[Competitors] Fetch falló en:', failed.map(f => `${f.name} (${f.error})`).join('; '));
      }
    }
    setInterval(() => {
      runCompetitorFetch().catch(err => logger.error('Error en runCompetitorFetch:', err));
    }, 24 * 60 * 60 * 1000);
  }

  // Daily Google Business review sync (active accounts only).
  async function runDailyReviewSync() {
    const accounts = getAllGoogleBusinessAccounts().filter(a => a.status === 'active' && a.location_id);
    for (const account of accounts) {
      try {
        const result = await fetchAndSyncGoogleBusinessReviews(account.id);
        if (result.success) {
          logger.info(`[Reviews] Sync OK cuenta ${account.id}: +${result.created} ~${result.updated}`);
        } else {
          logger.warn(`[Reviews] Sync falló cuenta ${account.id}: ${result.error}`);
        }
      } catch (err: any) {
        logger.error(`[Reviews] Sync error cuenta ${account.id}:`, err.message);
      }
    }
  }
  setInterval(() => {
    runDailyReviewSync().catch(err => logger.error('Error en runDailyReviewSync:', err));
  }, 24 * 60 * 60 * 1000);
  // Run once at startup (in the background).
  if (isAgentEnabled()) runDailyReviewSync().catch(err => logger.error('Error en runDailyReviewSync inicial:', err));

  // Ad Comments Sync (OFF by default; requires AD_COMMENTS_SYNC_ENABLED=true).
  // Also skipped when the ads module is disabled.
  if (process.env.AD_COMMENTS_SYNC_ENABLED === 'true') {
    async function runAdCommentsSync() {
      if (!hasFeatureSync('ads')) return;
      try {
        const results = await syncAdComments();
        const totalSaved = results.reduce((sum, r) => sum + r.saved, 0);
        const failed = results.filter(r => r.error);
        logger.info(`[AdComments] Sync automático: ${totalSaved} comentarios guardados`);
        if (failed.length) {
          logger.warn('[AdComments] Sync falló en:', failed.map(f => `${f.channel}:${f.accountId} (${f.error})`).join('; '));
        }
      } catch (err: any) {
        logger.error('[AdComments] Sync error:', err.message);
      }
    }
    setInterval(() => {
      runAdCommentsSync().catch(err => logger.error('Error en runAdCommentsSync:', err));
    }, 24 * 60 * 60 * 1000);
    // Run once at startup (in the background).
    if (isAgentEnabled()) runAdCommentsSync().catch(err => logger.error('Error en runAdCommentsSync inicial:', err));
  }

  // Employee Advocacy: publish scheduled shares every 5 minutes.
  // Skipped silently when the employee_advocacy module is disabled.
  setInterval(() => {
    if (!hasFeatureSync('employee_advocacy')) return;
    advocacy.publishDueAdvocacyShares().catch(err => logger.error('Error en publishDueAdvocacyShares:', err));
  }, 5 * 60 * 1000);

  // Ads: enqueue metrics sync every 6 hours and process jobs every 5 minutes.
  // Skipped silently when the ads module is disabled.
  setInterval(() => {
    if (!hasFeatureSync('ads')) return;
    try {
      enqueueSyncMetricsJobs();
    } catch (err: any) {
      logger.error('Error en enqueueSyncMetricsJobs:', err.message);
    }
  }, 6 * 60 * 60 * 1000);
  setInterval(() => {
    if (!hasFeatureSync('ads')) return;
    processAdsJobs().catch(err => logger.error('Error en processAdsJobs:', err));
  }, 5 * 60 * 1000);
  // Run once at startup (in the background).
  if (isAgentEnabled() && hasFeatureSync('ads')) {
    try {
      enqueueSyncMetricsJobs();
    } catch (err: any) {
      logger.error('Error en enqueueSyncMetricsJobs inicial:', err.message);
    }
    processAdsJobs().catch(err => logger.error('Error en processAdsJobs inicial:', err));
  }

  // Automatic ads optimization every hour.
  // Skipped silently when the ads module is disabled.
  setInterval(() => {
    if (!hasFeatureSync('ads')) return;
    runAdsOptimization().catch(err => logger.error('Error en runAdsOptimization:', err));
  }, 60 * 60 * 1000);
  if (hasFeatureSync('ads')) {
    runAdsOptimization().catch(err => logger.error('Error en runAdsOptimization inicial:', err));
  }

  // Unified social account health check every 6 hours.
  scheduleHealthCheck();
}
