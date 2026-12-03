import { getAgentWorkflow, getCampaignById, getDraftsByCampaign } from '../db';
import {
  StrategistAgent,
  WriterAgent,
  DesignerAgent,
  CommunityManagerAgent,
  AnalystAgent,
} from './roles';
import { advanceWorkflow } from './workflows';
import { logger } from '../logger';

export class Orchestrator {
  constructor(
    private readonly userId: number,
    private readonly campaignId: number
  ) {}

  async runStep(workflowId: number, llmConfigId?: number): Promise<{ success: boolean; result?: any; error?: string }> {
    const workflow = getAgentWorkflow(workflowId);
    if (!workflow) {
      logger.warn(`[agents/orchestrator] Workflow no encontrado: ${workflowId}`);
      return { success: false, error: 'Workflow no encontrado' };
    }

    if (workflow.campaign_id !== this.campaignId) {
      logger.warn(`[agents/orchestrator] Workflow ${workflowId} no pertenece a la campaña ${this.campaignId}`);
      return { success: false, error: 'El workflow no pertenece a la campaña indicada' };
    }

    const campaign = getCampaignById(this.campaignId);
    if (!campaign) {
      logger.warn(`[agents/orchestrator] Campaña no encontrada: ${this.campaignId}`);
      return { success: false, error: 'Campaña no encontrada' };
    }

    const drafts = getDraftsByCampaign(this.campaignId);
    const context: Record<string, any> = {
      user_id: this.userId,
      campaign_id: this.campaignId,
      campaign: {
        id: campaign.id,
        name: campaign.name,
        description: campaign.description,
        objective: campaign.objective,
        target_audience: campaign.target_audience,
        keywords: campaign.keywords,
        status: campaign.status,
        desired_posts: campaign.desired_posts,
        posts_created: campaign.posts_created,
      },
      drafts: drafts.map(d => ({
        id: d.id,
        title: d.title,
        content: d.content,
        content_type: d.content_type,
        tone: d.tone,
        category: d.category,
        status: d.status,
        network: d.network,
      })),
      current_step: workflow.current_step,
    };

    let result: any;
    switch (workflow.current_step) {
      case 'pending_approval_strategy':
        result = await StrategistAgent(context, llmConfigId);
        break;
      case 'pending_approval_content':
        result = await WriterAgent(context, llmConfigId);
        break;
      case 'pending_approval_media':
        result = await DesignerAgent(context, llmConfigId);
        break;
      case 'scheduled':
        result = await CommunityManagerAgent(context, llmConfigId);
        break;
      case 'published':
        result = await AnalystAgent(context, llmConfigId);
        break;
      case 'reporting':
        result = { message: 'Workflow finalizado; no se requiere agente.' };
        break;
      default:
        logger.warn(`[agents/orchestrator] Paso no manejado: ${workflow.current_step}`);
        return { success: false, error: `Paso no manejado: ${workflow.current_step}` };
    }

    const advance = advanceWorkflow(workflowId, `user:${this.userId}`, result);
    if (!advance.success) {
      return { success: false, error: advance.error };
    }

    return { success: true, result };
  }
}
