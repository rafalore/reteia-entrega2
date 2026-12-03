import {
  AgentWorkflowStep,
  createAgentWorkflow,
  getAgentWorkflow,
  updateAgentWorkflow,
} from '../db';
import { logger } from '../logger';

export type { AgentWorkflowStep } from '../db';

const STEP_SEQUENCE = [
  'pending_approval_strategy',
  'pending_approval_content',
  'pending_approval_media',
  'scheduled',
  'published',
  'reporting',
] as string[];

const STEP_NAMES: Record<string, string> = {
  pending_approval_strategy: 'strategy',
  pending_approval_content: 'content',
  pending_approval_media: 'media',
  scheduled: 'community',
  published: 'analyst',
  reporting: 'reporting',
};

export function runFullCampaignWorkflow(
  campaignId: number,
  userId: number
): number {
  const workflow = createAgentWorkflow({
    userId,
    campaignId,
    currentStep: 'pending_approval_strategy',
    steps: [{ step: 'strategy', status: 'pending' }],
  });
  logger.info(`[agents/workflows] Workflow creado id=${workflow.id} para campaña ${campaignId}`);
  return workflow.id;
}

function loadSteps(workflow: { steps_json: string }): AgentWorkflowStep[] {
  try {
    return JSON.parse(workflow.steps_json || '[]') as AgentWorkflowStep[];
  } catch (e: any) {
    logger.warn('[agents/workflows] steps_json inválido:', e.message);
    return [];
  }
}

function persistWorkflowStep(
  workflowId: number,
  currentStep: string,
  steps: AgentWorkflowStep[],
  stepName: string,
  actor: string,
  result: any,
  rejected: boolean
): { currentStep: string; status: string } {
  const now = new Date().toISOString();
  const stepEntry = steps.find(s => s.step === stepName) || { step: stepName, status: 'pending' as const };
  if (!steps.includes(stepEntry)) {
    steps.push(stepEntry);
  }

  stepEntry.approved_at = now;
  stepEntry.approved_by = actor;
  stepEntry.result = result;

  if (rejected) {
    stepEntry.status = 'rejected';
    updateAgentWorkflow(workflowId, {
      status: 'cancelled',
      steps,
    });
    logger.info(`[agents/workflows] Workflow ${workflowId} cancelado por rechazo en ${stepName}`);
    return { currentStep, status: 'cancelled' };
  }

  stepEntry.status = 'approved';
  const currentIndex = STEP_SEQUENCE.indexOf(currentStep);
  const isFinalStep = currentIndex === STEP_SEQUENCE.length - 1;

  if (isFinalStep) {
    updateAgentWorkflow(workflowId, {
      status: 'completed',
      steps,
    });
    logger.info(`[agents/workflows] Workflow ${workflowId} completado`);
    return { currentStep, status: 'completed' };
  }

  const nextCurrentStep = STEP_SEQUENCE[currentIndex + 1];
  const nextStepName = STEP_NAMES[nextCurrentStep];
  const existingNext = steps.find(s => s.step === nextStepName);
  if (!existingNext) {
    steps.push({ step: nextStepName, status: 'pending' });
  }

  updateAgentWorkflow(workflowId, {
    currentStep: nextCurrentStep,
    steps,
  });

  logger.info(`[agents/workflows] Workflow ${workflowId} avanzó a ${nextCurrentStep}`);
  return { currentStep: nextCurrentStep, status: 'running' };
}

export function advanceWorkflow(
  workflowId: number,
  approvedBy?: string,
  result?: any
): { success: boolean; workflowId: number; currentStep: string; status: string; error?: string } {
  const workflow = getAgentWorkflow(workflowId);
  if (!workflow) {
    logger.warn(`[agents/workflows] Workflow no encontrado: ${workflowId}`);
    return { success: false, workflowId, currentStep: '', status: 'error', error: 'Workflow no encontrado' };
  }

  const currentStep = workflow.current_step;
  const stepName = STEP_NAMES[currentStep];
  if (!stepName) {
    logger.warn(`[agents/workflows] current_step desconocido: ${currentStep}`);
    return { success: false, workflowId, currentStep, status: workflow.status, error: 'current_step desconocido' };
  }

  const steps = loadSteps(workflow);
  const actor = approvedBy || 'system';
  const { currentStep: newCurrentStep, status } = persistWorkflowStep(
    workflowId,
    currentStep,
    steps,
    stepName,
    actor,
    result,
    false
  );

  return {
    success: true,
    workflowId,
    currentStep: newCurrentStep,
    status,
  };
}

export function rejectWorkflow(
  workflowId: number,
  rejectedBy: string,
  result?: any
): { success: boolean; workflowId: number; currentStep: string; status: string; error?: string } {
  const workflow = getAgentWorkflow(workflowId);
  if (!workflow) {
    logger.warn(`[agents/workflows] Workflow no encontrado: ${workflowId}`);
    return { success: false, workflowId, currentStep: '', status: 'error', error: 'Workflow no encontrado' };
  }

  const currentStep = workflow.current_step;
  const stepName = STEP_NAMES[currentStep];
  if (!stepName) {
    logger.warn(`[agents/workflows] current_step desconocido: ${currentStep}`);
    return { success: false, workflowId, currentStep, status: workflow.status, error: 'current_step desconocido' };
  }

  const steps = loadSteps(workflow);
  const { currentStep: newCurrentStep, status } = persistWorkflowStep(
    workflowId,
    currentStep,
    steps,
    stepName,
    rejectedBy,
    result,
    true
  );

  return {
    success: true,
    workflowId,
    currentStep: newCurrentStep,
    status,
  };
}

export { Orchestrator } from './orchestrator';
