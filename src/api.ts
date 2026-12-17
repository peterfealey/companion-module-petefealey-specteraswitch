export const ACTIONS = [
  'refresh', 'connect', 'disconnect', 'tool.select',
  'pfl.enable', 'pfl.select', 'pfl.clear', 'pfl.offset', 'pfl.clearMode', 'pfl.configure',
  'midi.start', 'midi.stop', 'midi.source', 'midi.refresh', 'osc.start', 'osc.stop', 'osc.port',
  'guitar.select', 'guitar.gain', 'rig.save', 'rig.add', 'rig.remove', 'preset.apply', 'preset.save', 'pack.gain',
  'guitar.midi.start', 'guitar.midi.stop', 'guitar.midi.source', 'guitar.midi.learn', 'guitar.midi.cancelLearn', 'guitar.midi.assign',
  'web.start', 'web.stop', 'web.gainEditing', 'web.port',
  'spare.prepare', 'spare.confirm', 'spare.retry', 'spare.cancel', 'spare.acknowledge', 'spare.naming', 'spare.restoreNames', 'spare.return.prepare', 'spare.return.confirm', 'spare.return.retry', 'spare.return.cancel', 'spare.return.acknowledge', 'tour.merge', 'tour.replace',
] as const
export type Action = typeof ACTIONS[number]
export type Command = { action: Action; [key: string]: unknown }
export type Result = { success: boolean; message: string }
export type Pack = { mtUid: number; name: string; state?: string; batteryFillLevel?: number; headphoneVolume?: number; micPreampGain?: number }
export type Guitar = { id: string; name: string; active: boolean; canSelect: boolean; gainDB: number }
export type Rig = { id: string; name: string; guitars: Guitar[] }
export type Monitor = { id: string; name: string; packID?: number; offsetDB: number }
export type Mix = { id: string; number: number; name: string; packID?: number }
export type State = {
  apiVersion: number; connected: boolean; busy: boolean; status: string; activeTool: string;
  packs: Pack[]; rigs: Rig[]; pflEnabled: boolean; pflMatched: boolean; selectedMix?: number; pflStatus: string;
  monitorStatuses: Record<string, string>; originalVolumes: Record<string, number>;
  midiListening: boolean; midiStatus: string; midiSources: { id: number; name: string }[];
  guitarMIDIListening?: boolean; guitarMIDIStatus?: string; guitarMIDILastMessage?: string;
  oscListening: boolean; webRunning: boolean; replacementStatus: string;
  spareNamingMode?: string; nameRestoreStatus?: string;
  nameRestores?: { id: string; sourceName: string; destinationName: string; available: boolean; changes: { packID: number; before: string; after: string }[] }[];
  replacement?: { id: string; sourceID: number; sourceName: string; destinationID: number; destinationName: string; pending: boolean; namingMode?: string; sourceFinalName?: string; destinationFinalName?: string };
  packReturns?: { id: string; originalID: number; originalName: string; spareID: number; spareName: string; available: boolean }[];
  packReturn?: { id: string; recordID: string; originalID: number; originalName: string; spareID: number; spareName: string; pending: boolean; originalVolume: number; spareVolume: number };
  packReturnStatus?: string;
  configuration: {
    pflConfiguration?: { monitors: Monitor[]; mixes: Mix[]; clearMode: string; clearVolume: number };
    [key: string]: unknown;
  };
}

export class SpecteraTransport {
  private readonly origin: string
  constructor(host: string, port: number, private readonly token: string, private readonly timeout = 65_000) {
    const normalized = host.trim()
    if (!/^[a-zA-Z0-9.:[\]-]+$/.test(normalized) || !Number.isInteger(port) || port < 1 || port > 65535) {
      throw new Error('Enter a Mac hostname or IP address and a port from 1–65535.')
    }
    if (token.length < 32) throw new Error('Copy the Companion access token from the Mac app; the Web Remote key cannot be used.')
    const address = normalized.includes(':') && !normalized.startsWith('[') ? `[${normalized}]` : normalized
    this.origin = new URL(`http://${address}:${port}`).origin
  }

  async state(): Promise<State> {
    const data = await this.request('/api/v1/state') as State
    if (!data || data.apiVersion !== 1 || !Array.isArray(data.packs) || !Array.isArray(data.rigs) || !data.configuration) {
      throw new Error('Unsupported Spectera Switch control API. Update the app and module together.')
    }
    return data
  }

  async command(command: Command): Promise<Result> {
    if (!ACTIONS.includes(command.action)) throw new Error('Unknown Spectera Switch action.')
    return await this.request('/api/v1/action', command) as Result
  }

  private async request(path: string, command?: Command): Promise<unknown> {
    let response: Response
    try {
      response = await fetch(this.origin + path, {
        method: command ? 'POST' : 'GET', redirect: 'error',
        headers: { Authorization: `Bearer ${this.token}`, 'Content-Type': 'application/json' },
        body: command ? JSON.stringify(command) : undefined,
        signal: AbortSignal.timeout(command ? this.timeout : Math.min(this.timeout, 5000)),
      })
    } catch {
      // Never include the token, command body (which can contain a password), or
      // retry an uncertain hardware command automatically.
      throw new Error('No response from Spectera Switch. Check the app before repeating a command.')
    }
    if (response.status === 403) throw new Error('Companion token rejected. Copy the current token from the Mac app.')
    const setupHint = 'Check the Mac address and Spectera Switch Companion Control port. Use a different port from Companion’s web interface, then start Companion Control in Spectera Switch.'
    const uncertain = command ? ' Command outcome unknown; check the app before repeating it.' : ''
    let body: string
    try { body = await response.text() } catch {
      throw new Error(`Incomplete response (HTTP ${response.status}). ${setupHint}${uncertain}`)
    }
    let result: Result
    try {
      if (!body.trim()) throw new Error('empty')
      result = JSON.parse(body) as Result
    } catch {
      // Never echo an unexpected server's body: it may contain private data.
      throw new Error(`${body.trim() ? 'Invalid JSON' : 'Empty'} response (HTTP ${response.status}). ${setupHint}${uncertain}`)
    }
    if (!result || typeof result !== 'object' || (command && (typeof result.success !== 'boolean' || typeof result.message !== 'string'))) {
      throw new Error(`Unexpected control response (HTTP ${response.status}). ${setupHint}${uncertain}`)
    }
    if (!response.ok && response.status !== 409) throw new Error(result.message || `App returned HTTP ${response.status}.`)
    return result
  }
}

export function confirmationCommand(state: State | undefined, sourceID: number, destinationID: number, retry = false): Command {
  const plan = state?.replacement
  if (!plan || plan.sourceID !== sourceID || plan.destinationID !== destinationID || plan.pending !== retry) {
    throw new Error('No matching prepared replacement. Prepare and review this exact source and spare first.')
  }
  return { action: retry ? 'spare.retry' : 'spare.confirm', planID: plan.id, confirmed: true }
}

export function returnConfirmationCommand(state: State | undefined, originalID: number, spareID: number, retry = false): Command {
  const plan = state?.packReturn
  if (!state?.connected || state.busy || !plan || plan.originalID !== originalID || plan.spareID !== spareID || plan.pending !== retry) {
    throw new Error('No matching return plan. Prepare and review this exact original pack and spare first.')
  }
  return { action: retry ? 'spare.return.retry' : 'spare.return.confirm', planID: plan.id, confirmed: true }
}
