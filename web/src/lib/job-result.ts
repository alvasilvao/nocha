import type { AgentJob } from '#/functions/agents'

/** How a job's last run went: its dot's color, and in words. */
export const JOB_RESULT: Record<AgentJob['result'], { dot: string; text: string }> = {
  success: { dot: 'bg-success', text: 'OK' },
  failed: { dot: 'bg-destructive', text: 'Failed' },
  running: { dot: 'bg-warning animate-pulse', text: 'Running' },
  limit: { dot: 'bg-warning', text: 'Waiting for usage limit' },
  never: { dot: 'bg-muted-foreground/40', text: 'Not run yet' },
}
