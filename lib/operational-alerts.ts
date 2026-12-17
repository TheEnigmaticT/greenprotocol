export const GREEN_CHEM_BOTS_CHANNEL = 'C0BV0TM30H2'

export type AnalysisAlert = {
  status: 'completed' | 'failed'
  analysisName: string | null
  analysisId: string | null
  analysisRunId: string
  userEmail: string | null
  protocolInputTokens: number | null
  processingMilliseconds: number
  generatedOutputTokens: number
  errorMessages: string[]
  chemistryCoverage?: {
    status: 'complete' | 'incomplete' | 'unavailable'
    unresolvedCount: number | null
    indefiniteCount: number | null
    assessedPrinciples: number | null
    totalPrinciples: number | null
    unavailablePrinciples: number | null
  }
  inputWarningCount?: number
}

type SlackResponse = {
  ok: boolean
  channel?: string
  ts?: string
  error?: string
}

type FetchFn = typeof fetch

function display(value: string | number | null | undefined): string {
  return value === null || value === undefined || value === '' ? 'Unavailable' : String(value)
}

function duration(milliseconds: number): string {
  return `${(milliseconds / 1000).toFixed(1)}s`
}

export type SignupAlert = {
  name: string | null
  email: string
  timestamp: string
  ipLocation: string | null
}

export type SentinelError = {
  runId: string
  errorMessage: string
}

export function formatSignupAlert(alert: SignupAlert): string {
  return [
    '*New user signup*',
    `• Name: ${display(alert.name)}`,
    `• Email: ${alert.email}`,
    `• Timestamp: ${alert.timestamp}`,
    `• IP location: ${display(alert.ipLocation)}`,
  ].join('\n')
}

export function formatSentinelErrorDigest(date: string, errors: SentinelError[]): string {
  const details = errors.length > 0
    ? errors.map(error => `• Run ${error.runId}: ${error.errorMessage}`).join('\n')
    : 'None'
  return [
    '*Daily Sentinel errors*',
    `• Window ending: ${date}`,
    `• Errors:\n${details}`,
  ].join('\n')
}

/** Formats only operational metadata. Protocol text and LLM payloads never leave GC.ai. */
export function formatAnalysisAlert(alert: AnalysisAlert): string {
  const title = alert.status === 'completed' ? 'Analysis complete' : 'Analysis failed'
  const errors = alert.errorMessages.length > 0
    ? alert.errorMessages.map(error => `• ${error}`).join('\n')
    : 'None'

  return [
    `*${title}*`,
    `• Name: ${display(alert.analysisName)}`,
    `• Analysis ID: ${display(alert.analysisId)}`,
    `• Run ID: ${alert.analysisRunId}`,
    `• User: ${display(alert.userEmail)}`,
    `• Protocol input tokens: ${display(alert.protocolInputTokens)}`,
    `• Time to process: ${duration(alert.processingMilliseconds)}`,
    `• Generated output tokens: ${alert.generatedOutputTokens}`,
    ...(alert.chemistryCoverage ? [
      `• Chemistry coverage: ${alert.chemistryCoverage.status}`,
      `• Unresolved materials: ${display(alert.chemistryCoverage.unresolvedCount)}`,
      `• Indefinite materials: ${display(alert.chemistryCoverage.indefiniteCount)}`,
      `• Assessed principles: ${display(alert.chemistryCoverage.assessedPrinciples)}/${display(alert.chemistryCoverage.totalPrinciples)}`,
      `• Unavailable principles: ${display(alert.chemistryCoverage.unavailablePrinciples)}`,
    ] : []),
    ...(alert.inputWarningCount ? [`• Input warnings: ${alert.inputWarningCount}`] : []),
    `• Errors:\n${errors}`,
  ].join('\n')
}

/** Posts a top-level message. No thread_ts is ever supplied. */
export async function postOperationalAlert(
  text: string,
  token = process.env.SLACK_ALERT_BOT_TOKEN,
  fetchFn: FetchFn = fetch,
  webhookUrl = process.env.SLACK_ALERT_WEBHOOK_URL,
): Promise<SlackResponse> {
  if (webhookUrl) {
    const response = await fetchFn(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body: JSON.stringify({ text, unfurl_links: false, unfurl_media: false }),
    })
    const body = await response.text()
    return response.ok && body === 'ok'
      ? { ok: true }
      : { ok: false, error: `Slack webhook returned HTTP ${response.status}` }
  }

  if (!token) {
    return { ok: false, error: 'SLACK_ALERT_BOT_TOKEN or SLACK_ALERT_WEBHOOK_URL is not configured' }
  }

  const response = await fetchFn('https://slack.com/api/chat.postMessage', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json; charset=utf-8',
    },
    body: JSON.stringify({
      channel: GREEN_CHEM_BOTS_CHANNEL,
      text,
      unfurl_links: false,
      unfurl_media: false,
    }),
  })

  let payload: SlackResponse
  try {
    payload = await response.json() as SlackResponse
  } catch {
    return { ok: false, error: `Slack returned HTTP ${response.status}` }
  }

  if (!response.ok || !payload.ok) {
    return { ok: false, error: payload.error || `Slack returned HTTP ${response.status}` }
  }

  return { ok: true, channel: payload.channel, ts: payload.ts }
}

export async function notifyAnalysis(alert: AnalysisAlert): Promise<void> {
  const result = await postOperationalAlert(formatAnalysisAlert(alert))
  if (!result.ok) {
    console.error('[operational-alert] analysis alert failed:', result.error)
  }
}

export async function notifySignup(alert: SignupAlert): Promise<void> {
  const result = await postOperationalAlert(formatSignupAlert(alert))
  if (!result.ok) {
    console.error('[operational-alert] signup alert failed:', result.error)
  }
}

export async function notifySentinelErrors(date: string, errors: SentinelError[]): Promise<boolean> {
  const result = await postOperationalAlert(formatSentinelErrorDigest(date, errors))
  if (!result.ok) {
    console.error('[operational-alert] Sentinel error digest failed:', result.error)
  }
  return result.ok
}
