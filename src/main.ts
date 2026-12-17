import {
  InstanceBase, InstanceStatus,
  type SomeCompanionConfigField, type CompanionOptionValues, type CompanionVariableValues,
  type CompanionActionDefinitions, type CompanionFeedbackDefinitions, type SomeCompanionActionInputField,
  type CompanionPresetDefinitions, type CompanionPresetSection,
  type CompanionInputFieldDropdown, type CompanionInputFieldNumber, type CompanionInputFieldCheckbox, type CompanionInputFieldTextInput,
} from '@companion-module/base'
import { ACTIONS, SpecteraTransport, confirmationCommand, returnConfirmationCommand, type Command, type State, type Result } from './api.js'

type Config = { host: string; port: number; pollInterval: number }
type Secrets = { token?: string; devicePassword?: string }
type SpareOperation = { epoch: number; sourceID: number; destinationID: number; cancelled: boolean }
type Schema = {
  config: Config; secrets: Secrets;
  actions: Record<string, { options: CompanionOptionValues }>;
  feedbacks: Record<string, { type: 'boolean'; options: CompanionOptionValues }>;
  variables: CompanionVariableValues;
}
const dropdown = (id: string, label: string, choices: { id: string | number; label: string }[]): CompanionInputFieldDropdown =>
  ({ type: 'dropdown', id, label, choices, default: choices[0]?.id ?? '', allowCustom: true })
const number = (id: string, label: string, value: number, min: number, max: number): CompanionInputFieldNumber =>
  ({ type: 'number', id, label, default: value, min, max })
const checkbox = (id: string, label: string, value = true): CompanionInputFieldCheckbox =>
  ({ type: 'checkbox', id, label, default: value })
const text = (id: string, label: string, value = ''): CompanionInputFieldTextInput =>
  ({ type: 'textinput', id, label, default: value, useVariables: true })

export default class SpecteraSwitchInstance extends InstanceBase<Schema> {
  private config!: Config
  private secrets: Secrets = {}
  private transport?: SpecteraTransport
  private state?: State
  private timer?: ReturnType<typeof setTimeout>
  private epoch = 0
  private readRevision = 0
  private catalogSignature = ''
  private variableIDs = new Set<string>()
  private lastResult = ''
  private preparedPlanID?: string
  private preparedReturnID?: string
  private spareSourceID?: number
  private spareOperation?: SpareOperation
  private spareStatus = 'Select a source pack.'

  async init(config: Config, _isFirstInit: boolean, secrets: Secrets): Promise<void> { await this.configUpdated(config, secrets) }
  async destroy(): Promise<void> {
    this.epoch++; clearTimeout(this.timer); this.transport = undefined; this.state = undefined
    this.disarmSpares('App unavailable.')
  }

  async configUpdated(config: Config, secrets: Secrets): Promise<void> {
    this.epoch++; clearTimeout(this.timer)
    this.config = { host: config.host || '127.0.0.1', port: config.port || 8091, pollInterval: Math.max(250, config.pollInterval || 500) }
    this.secrets = secrets || {}; this.state = undefined; this.preparedPlanID = undefined; this.preparedReturnID = undefined
    this.disarmSpares('Select a source pack.'); this.spareOperation = undefined
    this.catalogSignature = ''; this.publish()
    try {
      this.transport = new SpecteraTransport(this.config.host, this.config.port, this.secrets.token || '')
      this.updateStatus(InstanceStatus.Connecting)
      await this.poll(this.epoch)
    } catch (error) { this.transport = undefined; this.updateStatus(InstanceStatus.BadConfig, this.message(error)) }
  }

  getConfigFields(): SomeCompanionConfigField[] {
    return [
      { type: 'static-text', id: 'help', label: 'Spectera Switch for macOS', value: 'Start Companion Control in the Mac app. Its default control port is 8091; enter the same port here. Use a different port from Companion’s web interface. This connection controls the app, not the Base Station directly.', width: 12 },
      { type: 'textinput', id: 'host', label: 'Mac IP address or hostname', default: '127.0.0.1', width: 8 },
      { type: 'number', id: 'port', label: 'Control port', default: 8091, min: 1, max: 65535, width: 4 },
      { type: 'secret-text', id: 'token', label: 'Companion access token (Copy Token in the app)', minLength: 32, width: 12 },
      { type: 'secret-text', id: 'devicePassword', label: 'Optional Base Station password for the Configure and connect action', width: 12 },
      { type: 'number', id: 'pollInterval', label: 'Feedback interval (milliseconds)', default: 500, min: 250, max: 5000, width: 6 },
    ]
  }

  private message(error: unknown): string { return error instanceof Error ? error.message : 'Control request failed.' }
  private async poll(epoch: number): Promise<void> {
    try { await this.refresh(epoch) } catch (error) {
      if (epoch !== this.epoch) return
      this.state = undefined; this.publish()
      this.updateStatus(InstanceStatus.ConnectionFailure, this.message(error))
    }
    if (epoch === this.epoch) this.timer = setTimeout(() => void this.poll(epoch), this.config.pollInterval)
  }
  private async refresh(epoch = this.epoch): Promise<State | undefined> {
    const revision = ++this.readRevision
    let result: State | undefined
    try { result = await this.transport?.state() } catch (error) {
      if (epoch !== this.epoch || revision !== this.readRevision) return this.state
      throw error
    }
    if (epoch !== this.epoch) return undefined
    if (revision !== this.readRevision) return this.state
    this.state = result; this.publish()
    if (result) this.updateStatus(InstanceStatus.Ok, result.connected ? 'Connected to Spectera' : 'App connected; Base Station disconnected')
    return result
  }
  private async send(command: Command, operation?: SpareOperation): Promise<{ result: Result; state?: State } | undefined> {
    const epoch = this.epoch
    try {
      if (!this.transport) throw new Error('Configure the module connection first.')
      if (this.spareOperation && operation !== this.spareOperation && command.action.startsWith('spare.')) {
        throw new Error('A spare replacement is already in progress.')
      }
      if (command.action === 'spare.return.prepare') this.preparedReturnID = undefined
      if (command.action === 'spare.prepare') this.preparedPlanID = undefined
      this.readRevision++
      const result = await this.transport.command(command)
      if (epoch !== this.epoch) return
      this.lastResult = result.message
      this.setVariableValues({ last_result: result.message })
      if (!result.success) this.log('warn', result.message)
      const state = await this.refresh(epoch)
      if (epoch !== this.epoch) return
      const plan = state?.replacement
      if (command.action === 'spare.prepare' && result.success && state?.connected && plan && !plan.pending &&
        plan.sourceID === command.sourceID && plan.destinationID === command.destinationID) {
        this.preparedPlanID = plan.id
      }
      if (command.action === 'spare.cancel' || command.action === 'spare.confirm' && result.success) this.preparedPlanID = undefined
      const returning = state?.packReturn
      if (command.action === 'spare.return.prepare' && result.success && returning && !returning.pending && returning.recordID === command.planID) {
        this.preparedReturnID = returning.id
      }
      if (command.action === 'spare.return.cancel' || command.action === 'spare.return.confirm' && result.success) this.preparedReturnID = undefined
      return { result, state }
    } catch (error) {
      if (epoch !== this.epoch) return
      this.lastResult = this.message(error); this.log('error', this.lastResult)
      this.setVariableValues({ last_result: this.lastResult })
      // A timeout does not mean a hardware command was rolled back. Poll state;
      // never resubmit the uncertain command.
    }
  }

  private disarmSpares(message: string): void {
    this.spareSourceID = undefined; this.preparedPlanID = undefined; this.spareStatus = message
    if (this.spareOperation) this.spareOperation.cancelled = true
  }

  private spareError(error: unknown): void {
    this.spareStatus = this.message(error); this.lastResult = this.spareStatus
    this.log('warn', this.lastResult); this.publish()
  }

  private requireSpareReady(state = this.state): State {
    if (!state?.connected) throw new Error('Connect the Mac app to Spectera first.')
    if (state.busy) throw new Error('A Spectera change is already in progress.')
    if (state.replacement?.pending || state.packReturn?.pending) throw new Error('Resolve the incomplete replacement or return in the Mac app first.')
    return state
  }

  private selectSpareSource(packID: number): void {
    try {
      if (this.spareOperation) throw new Error('A spare replacement is already in progress.')
      const state = this.requireSpareReady()
      const pack = state.packs.find(p => p.mtUid === packID)
      if (!pack) throw new Error('That source pack is no longer available. Refresh the pack list.')
      this.spareSourceID = packID; this.preparedPlanID = undefined
      this.spareStatus = `Source: ${pack.name}. Press a spare to replace it.`
      this.publish()
    } catch (error) { this.spareError(error) }
  }

  private stepSpareSource(direction: number): void {
    const packs = [...(this.state?.packs || [])].sort((a, b) => a.mtUid - b.mtUid)
    if (!packs.length) { this.spareError(new Error('No source packs available. Connect and refresh first.')); return }
    const current = packs.findIndex(p => p.mtUid === this.spareSourceID)
    const index = current < 0 ? (direction < 0 ? packs.length - 1 : 0) : (current + (direction < 0 ? -1 : 1) + packs.length) % packs.length
    this.selectSpareSource(packs[index]!.mtUid)
  }

  private async replaceSelectedSource(destinationID: number): Promise<void> {
    let operation: SpareOperation | undefined
    try {
      if (this.spareOperation) throw new Error('A spare replacement is already in progress.')
      const sourceID = this.spareSourceID
      if (sourceID === undefined) throw new Error('Select a source pack before pressing a spare.')
      if (sourceID === destinationID) throw new Error('Choose a different pack as the spare.')
      this.requireSpareReady()
      operation = { epoch: this.epoch, sourceID, destinationID, cancelled: false }
      this.spareOperation = operation
      // Consume the selection once, including failed/uncertain attempts. Repeated
      // key-downs and encoder events cannot queue additional replacements.
      this.spareSourceID = undefined
      this.spareStatus = 'Checking source and spare…'; this.publish()
      const state = await this.refresh(operation.epoch)
      const current = () => this.spareOperation === operation && operation!.epoch === this.epoch && !operation!.cancelled
      if (!current()) return
      this.requireSpareReady(state)
      if (!state?.packs.some(p => p.mtUid === sourceID)) throw new Error('The selected source pack is no longer available.')
      if (!state.packs.some(p => p.mtUid === destinationID && p.state === 'Connected')) throw new Error('The destination spare must be connected.')
      const previousPlanID = state.replacement?.id
      const prepared = await this.send({ action: 'spare.prepare', sourceID, destinationID }, operation)
      if (!current()) return
      if (!prepared?.result.success) throw new Error(this.lastResult || 'Replacement could not be prepared. Check the Mac app.')
      const preparedID = this.preparedPlanID
      if (!preparedID || preparedID === previousPlanID) throw new Error('A new replacement plan was not confirmed. Check the Mac app.')
      const reviewed = await this.refresh(operation.epoch)
      if (!current()) return
      this.requireSpareReady(reviewed)
      if (reviewed?.replacement?.id !== preparedID) throw new Error('The replacement plan changed. Select the source again.')
      const command = confirmationCommand(reviewed, sourceID, destinationID)
      this.spareStatus = 'Replacing pack…'; this.publish()
      // The destination key is the user's confirmation of this exact pair.
      // Hardware writes, shared busy protection and readback remain in the app.
      await this.send(command, operation)
      if (operation.epoch === this.epoch) this.spareStatus = this.lastResult
    } catch (error) {
      if (!operation || operation.epoch === this.epoch) this.spareError(error)
    } finally {
      if (operation && this.spareOperation === operation) {
        this.spareOperation = undefined; this.spareSourceID = undefined; this.preparedPlanID = undefined
        this.publish()
      }
    }
  }

  private actions(): CompanionActionDefinitions<Schema['actions']> {
    const definitions: CompanionActionDefinitions<Schema['actions']> = {}
    const packChoices = (this.state?.packs || []).map(p => ({ id: p.mtUid, label: `${p.name} (${p.mtUid})` }))
    const rigChoices = (this.state?.rigs || []).map(r => ({ id: r.id, label: r.name }))
    const guitarChoices = (this.state?.rigs || []).flatMap(r => r.guitars.map(g => ({ id: `${r.id}/${g.id}`, label: `${r.name}: ${g.name}` })))
    const pack = (id = 'packID', label = 'Pack') => dropdown(id, label, packChoices)
    const add = (id: string, name: string, options: SomeCompanionActionInputField[], build: (options: CompanionOptionValues) => Command) => {
      definitions[id] = { name, options, callback: async ({ options }) => { try { await this.send(build(options)) } catch (error) { this.log('warn', this.message(error)) } } }
    }
    for (const [action, name] of [
      ['refresh', 'App: refresh device state'], ['connect', 'Connection: connect using saved settings'], ['disconnect', 'Connection: disconnect'],
      ['pfl.clear', 'PFL: Clear and return monitor levels'], ['midi.start', 'PFL MIDI: start'], ['midi.stop', 'PFL MIDI: stop'], ['midi.refresh', 'MIDI: refresh inputs'],
      ['guitar.midi.start', 'Guitar MIDI: start'], ['guitar.midi.stop', 'Guitar MIDI: stop'], ['guitar.midi.cancelLearn', 'Guitar MIDI: cancel Learn'],
      ['osc.start', 'OSC: start'], ['osc.stop', 'OSC: stop'], ['web.start', 'Guitar Web Remote: start'], ['web.stop', 'Guitar Web Remote: stop'],
      ['spare.return.cancel', 'Spares: cancel prepared return'],
      ['rig.add', 'Guitars: create a rig'], ['spare.cancel', 'Spares: cancel prepared replacement'],
    ] as const) add(action, name, [], () => ({ action }))
    add('tool.select', 'App: show a tool', [dropdown('tool', 'Tool', ['guitars', 'pfl', 'spares'].map(id => ({ id, label: id })))], o => ({ action: 'tool.select', tool: o.tool }))
    add('connection.configure', 'Connection: configure and connect', [text('address', 'Base Station address'), text('username', 'Username', 'controlSennheiser'), checkbox('allowUntrustedCertificate', 'Allow local self-signed certificate')], o => ({ action: 'connect', address: o.address, username: o.username, allowUntrustedCertificate: o.allowUntrustedCertificate, ...(this.secrets.devicePassword ? { password: this.secrets.devicePassword } : {}) }))
    add('pfl.enable', 'PFL: enable or stop following', [checkbox('enabled', 'Enable following')], o => ({ action: 'pfl.enable', enabled: o.enabled }))
    add('pfl.select', 'PFL: select mix', [dropdown('mixNumber', 'Mix', (this.state?.configuration.pflConfiguration?.mixes || []).map(m => ({ id: m.number, label: `${m.number}: ${m.name}` })))], o => ({ action: 'pfl.select', mixNumber: Number(o.mixNumber) }))
    add('pfl.offset', 'PFL: set monitor offset (Follow must be stopped)', [pack(), number('offsetDB', 'Offset (dB, 0.5 dB steps)', 0, -24, 24)], o => ({ action: 'pfl.offset', packID: Number(o.packID), offsetDB: Number(o.offsetDB) }))
    add('pfl.clearMode', 'PFL: set Clear behaviour (Follow must be stopped)', [dropdown('clearMode', 'Clear returns to', [{ id: 'previousVolume', label: 'Each monitor’s level before PFL' }, { id: 'fixedVolume', label: 'Custom absolute level for all monitors' }]), number('volumeDB', 'Custom level (dB, 0.5 dB steps)', -40, -100, 27.5)], o => ({ action: 'pfl.clearMode', clearMode: o.clearMode, volumeDB: Number(o.volumeDB) }))
    add('midi.source', 'PFL MIDI: choose source (Follow must be stopped)', [dropdown('midiSourceID', 'MIDI source', this.state?.midiSources.map(s => ({ id: s.id, label: s.name })) || [])], o => ({ action: 'midi.source', midiSourceID: Number(o.midiSourceID) }))
    for (const action of ['osc.port', 'web.port'] as const) add(action, `${action === 'osc.port' ? 'OSC' : 'Guitar Web Remote'}: set port (listener must be stopped)`, [number('port', 'Port', action === 'osc.port' ? 9000 : 8080, 1, 65535)], o => ({ action, port: Number(o.port) }))
    add('web.gainEditing', 'Guitar Web Remote: allow gain editing', [checkbox('enabled', 'Allow gain editing')], o => ({ action: 'web.gainEditing', enabled: o.enabled }))
    const guitarTarget = (o: CompanionOptionValues) => { const [rigID, guitarID] = String(o.guitar).split('/'); return { rigID, guitarID } }
    add('guitar.midi.source', 'Guitar MIDI: choose source', [dropdown('midiSourceID', 'MIDI source', this.state?.midiSources.map(s => ({ id: s.id, label: s.name })) || [])], o => ({ action: 'guitar.midi.source', midiSourceID: Number(o.midiSourceID) }))
    add('guitar.midi.learn', 'Guitar MIDI: learn selection message', [dropdown('guitar', 'Guitar', guitarChoices)], o => ({ action: 'guitar.midi.learn', ...guitarTarget(o) }))
    add('guitar.midi.remove', 'Guitar MIDI: remove assignment', [dropdown('guitar', 'Guitar', guitarChoices)], o => ({ action: 'guitar.midi.assign', ...guitarTarget(o) }))
    add('guitar.select', 'Guitars: select guitar', [dropdown('guitar', 'Guitar', guitarChoices)], o => ({ action: 'guitar.select', ...guitarTarget(o) }))
    add('guitar.gain', 'Guitars: save gain / apply if live', [dropdown('guitar', 'Guitar', guitarChoices), number('gainDB', 'Gain (dB)', 0, -6, 42)], o => ({ action: 'guitar.gain', ...guitarTarget(o), gainDB: Number(o.gainDB) }))
    add('pack.gain', 'Pack: apply microphone gain', [pack(), number('gainDB', 'Gain (dB)', 0, -6, 42)], o => ({ action: 'pack.gain', packID: Number(o.packID), gainDB: Number(o.gainDB) }))
    add('preset.apply', 'Pack: apply preset A or B', [pack(), dropdown('slot', 'Preset', [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }])], o => ({ action: 'preset.apply', packID: Number(o.packID), slot: o.slot }))
    add('rig.remove', 'Guitars: remove rig', [dropdown('rigID', 'Rig', rigChoices), checkbox('confirmed', 'Confirm removal of this saved rig', false)], o => ({ action: 'rig.remove', rigID: o.rigID, confirmed: o.confirmed }))
    add('spare.prepare', 'Spares: prepare replacement (does not change hardware)', [pack('sourceID', 'Source / failed pack'), pack('destinationID', 'Unused spare')], o => ({ action: 'spare.prepare', sourceID: Number(o.sourceID), destinationID: Number(o.destinationID) }))
    add('spare.naming', 'Spares: set pack naming preference', [dropdown('namingMode', 'Pack names after replacement', [
      { id: 'copySource', label: 'Copy source name' }, { id: 'keepDestination', label: 'Keep spare name' },
      { id: 'markSpare', label: 'Source name with *' }, { id: 'swapNames', label: 'Swap pack names' },
    ])], o => ({ action: 'spare.naming', namingMode: o.namingMode }))
    add('spare.restoreNames', 'Spares: restore previous names (keeps audio routing)', [
      dropdown('planID', 'Saved name change', (this.state?.nameRestores || []).map(r => ({ id: r.id, label: `${r.sourceName} → ${r.destinationName} (${r.id})` }))),
      checkbox('confirmed', 'Restore this record’s names only; routing and levels stay as they are', false),
    ], o => ({ action: 'spare.restoreNames', planID: o.planID, confirmed: o.confirmed }))
    add('spare.return.prepare', 'Spares: prepare return to original pack (no hardware changes)', [
      dropdown('planID', 'Completed replacement', (this.state?.packReturns || []).map(r => ({ id: r.id, label: `${r.originalName} ← ${r.spareName} (${r.id})${r.available ? '' : ' — unavailable'}` }))),
    ], o => ({ action: 'spare.return.prepare', planID: o.planID }))
    for (const retry of [false, true]) {
      const id = retry ? 'spare.return.retry' : 'spare.return.confirm'
      definitions[id] = {
        name: retry ? 'Spares: retry incomplete return' : 'Spares: confirm return to original pack',
        options: [pack('originalID', 'Expected original pack'), pack('spareID', 'Expected active spare'),
          checkbox('confirmed', 'Enable this explicit return confirmation button after reviewing the workflow', false)],
        callback: async ({ options }) => {
          try {
            if (options.confirmed !== true) throw new Error('Enable the confirmation checkbox for this return button.')
            const state = await this.refresh()
            if (!retry && state?.packReturn?.id !== this.preparedReturnID) throw new Error('Prepare this return from this Companion connection before confirming.')
            await this.send(returnConfirmationCommand(state, Number(options.originalID), Number(options.spareID), retry))
          } catch (error) { this.lastResult = this.message(error); this.setVariableValues({ last_result: this.lastResult }); this.log('warn', this.lastResult) }
        },
      }
    }
    add('spare.return.acknowledge', 'Spares: dismiss return recovery resolved outside the app', [
      text('planID', 'Exact pending return plan UUID'), checkbox('confirmed', 'I checked both packs, routing and app assignments', false),
    ], o => ({ action: 'spare.return.acknowledge', planID: o.planID, confirmed: o.confirmed }))
    definitions['spare.selectSource'] = {
      name: 'Spares: select source pack (top row)', options: [pack('packID', 'Source / failed pack')],
      callback: ({ options }) => this.selectSpareSource(Number(options.packID)),
    }
    definitions['spare.stepSource'] = {
      name: 'Spares: previous / next source (compact decks or dials)',
      options: [dropdown('direction', 'Direction', [{ id: 1, label: 'Next source' }, { id: -1, label: 'Previous source' }])],
      callback: ({ options }) => this.stepSpareSource(Number(options.direction)),
    }
    definitions['spare.replaceSelected'] = {
      name: 'Spares: replace selected source with this spare (bottom row)', options: [pack('destinationID', 'Destination / unused spare')],
      callback: async ({ options }) => { await this.replaceSelectedSource(Number(options.destinationID)) },
    }
    definitions['spare.clearSelection'] = {
      name: 'Spares: clear source selection', options: [], callback: () => {
        if (this.spareOperation) { this.spareError(new Error('Replacement is in progress. Check the Mac app.')); return }
        this.disarmSpares('Selection cleared. Select a source pack.'); this.publish()
      },
    }
    for (const retry of [false, true]) {
      const id = retry ? 'spare.retry' : 'spare.confirm'
      definitions[id] = {
        name: retry ? 'Spares: retry incomplete replacement' : 'Spares: confirm prepared replacement',
        options: [pack('sourceID', 'Expected source / failed pack'), pack('destinationID', 'Expected unused spare')],
        callback: async ({ options }) => {
          try {
            const state = await this.refresh()
            if (!retry && state?.replacement?.id !== this.preparedPlanID) throw new Error('Prepare this replacement from this Companion connection before confirming.')
            await this.send(confirmationCommand(state, Number(options.sourceID), Number(options.destinationID), retry))
          } catch (error) { this.lastResult = this.message(error); this.setVariableValues({ last_result: this.lastResult }); this.log('warn', this.lastResult) }
        },
      }
    }
    definitions['advanced'] = {
      name: 'Advanced: any API action / configure rigs, presets, PFL or tours (JSON)',
      options: [text('json', `JSON action: ${ACTIONS.join(', ')}`, '{"action":"refresh"}')],
      callback: async ({ options }) => {
        try {
          // Companion 4.3+ resolves variables and expressions before the callback.
          const parsed = JSON.parse(String(options.json)) as Command
          if (!ACTIONS.includes(parsed.action)) throw new Error('Choose a documented action.')
          await this.send(parsed)
        } catch (error) { this.log('warn', this.message(error)) }
      },
    }
    return definitions
  }

  private feedbacks(): CompanionFeedbackDefinitions<Schema['feedbacks']> {
    const style = { bgcolor: 0x14803b, color: 0xffffff }
    const definitions: CompanionFeedbackDefinitions<Schema['feedbacks']> = {}
    for (const [id, name, key] of [
      ['connected', 'Base Station connected', 'connected'], ['busy', 'Hardware command in progress', 'busy'],
      ['pfl_enabled', 'PFL following enabled', 'pflEnabled'], ['pfl_matched', 'Every PFL monitor is matched', 'pflMatched'],
      ['midi', 'PFL MIDI listening', 'midiListening'], ['osc', 'OSC listening', 'oscListening'], ['web', 'Guitar Web Remote running', 'webRunning'],
      ['guitar_midi', 'Guitar MIDI listening', 'guitarMIDIListening'],
    ] as const) definitions[id] = { type: 'boolean', name, defaultStyle: style, options: [], callback: () => this.state?.[key] === true }
    definitions['app_connected'] = { type: 'boolean', name: 'Companion connected to the Mac app', defaultStyle: style, options: [], callback: () => this.state !== undefined }
    definitions['pfl_mix'] = { type: 'boolean', name: 'PFL mix selected', defaultStyle: style, options: [number('mixNumber', 'Mix', 1, 1, 128)], callback: ({ options }) => !!this.state?.pflEnabled && this.state.selectedMix === Number(options.mixNumber) }
    definitions['guitar_active'] = { type: 'boolean', name: 'Guitar confirmed live', defaultStyle: style, options: [text('guitarID', 'Guitar UUID')], callback: ({ options }) => this.state?.rigs.some(r => r.guitars.some(g => g.id === options.guitarID && g.active)) === true }
    definitions['pack_connected'] = { type: 'boolean', name: 'Pack connected', defaultStyle: style, options: [number('packID', 'Pack UID', 0, 0, 4294967295)], callback: ({ options }) => this.state?.packs.some(p => p.mtUid === Number(options.packID) && p.state === 'Connected') === true }
    definitions['return_prepared'] = { type: 'boolean', name: 'Spare return prepared', defaultStyle: { ...style, bgcolor: 0xb26a00 }, options: [], callback: () => !!this.state?.packReturn && !this.state.packReturn.pending }
    definitions['return_pending'] = { type: 'boolean', name: 'Spare return incomplete / in progress', defaultStyle: { ...style, bgcolor: 0xb00020 }, options: [], callback: () => this.state?.packReturn?.pending === true }
    definitions['replacement_prepared'] = { type: 'boolean', name: 'Spare replacement prepared', defaultStyle: { ...style, bgcolor: 0xb26a00 }, options: [], callback: () => !!this.state?.replacement && !this.state.replacement.pending }
    definitions['replacement_pending'] = { type: 'boolean', name: 'Spare replacement incomplete / in progress', defaultStyle: { ...style, bgcolor: 0xb00020 }, options: [], callback: () => this.state?.replacement?.pending === true }
    definitions['spare_source_selected'] = { type: 'boolean', name: 'Spares: source selected', defaultStyle: { bgcolor: 0xf5c400, color: 0x000000 }, options: [number('packID', 'Pack UID', 0, 0, 4294967295)], callback: ({ options }) => !!this.state?.connected && (this.spareOperation?.sourceID ?? this.spareSourceID) === Number(options.packID) }
    definitions['spare_destination_armed'] = { type: 'boolean', name: 'Spares: destination key armed (app validates spare)', defaultStyle: { bgcolor: 0xb26a00, color: 0xffffff }, options: [number('packID', 'Pack UID', 0, 0, 4294967295)], callback: ({ options }) => this.spareDestinationArmed(Number(options.packID)) }
    definitions['spare_working'] = { type: 'boolean', name: 'Spares: replacement command in progress', defaultStyle: { bgcolor: 0xb26a00, color: 0xffffff }, options: [], callback: () => !!this.spareOperation }
    return definitions
  }

  private spareDestinationArmed(packID: number): boolean {
    return !!this.state?.connected && !this.state.busy && !this.state.replacement?.pending && !this.state.packReturn?.pending && !this.spareOperation &&
      this.spareSourceID !== undefined && this.spareSourceID !== packID && this.state.packs.some(p => p.mtUid === packID && p.state === 'Connected')
  }

  private publish(): void {
    const state = this.state
    if (!state?.connected) this.disarmSpares('Connect the Mac app to Spectera first.')
    else if (this.spareSourceID !== undefined && (!state.packs.some(p => p.mtUid === this.spareSourceID) || state.replacement?.pending || state.packReturn?.pending)) {
      this.disarmSpares('Selection cleared. Check the pack list and any incomplete replacement.')
    }
    const source = state?.packs.find(p => p.mtUid === (this.spareOperation?.sourceID ?? this.spareSourceID))
    const destination = state?.packs.find(p => p.mtUid === this.spareOperation?.destinationID)
    // Dynamic options depend only on identities and setup, not live meter/knob values.
    const signature = JSON.stringify([state?.packs.map(p => [p.mtUid, p.name]), state?.rigs.map(r => [r.id, r.name, r.guitars.map(g => [g.id, g.name])]), state?.configuration.pflConfiguration, state?.midiSources, state?.nameRestores, state?.packReturns])
    if (signature !== this.catalogSignature) {
      this.catalogSignature = signature
      this.setActionDefinitions(this.actions()); this.setFeedbackDefinitions(this.feedbacks())
      const presets = this.presets()
      this.setPresetDefinitions(presets.structure, presets.definitions)
    }
    const values: CompanionVariableValues = {
      app_connected: !!state, connected: state?.connected ?? false, busy: state?.busy ?? false,
      status: state?.status ?? 'App unavailable', active_tool: state?.activeTool ?? '',
      pfl_enabled: state?.pflEnabled ?? false, pfl_matched: state?.pflMatched ?? false,
      pfl_mix: state?.selectedMix ?? '', pfl_status: state?.pflStatus ?? 'App unavailable',
      midi_listening: state?.midiListening ?? false, osc_listening: state?.oscListening ?? false, web_running: state?.webRunning ?? false,
      guitar_midi_listening: state?.guitarMIDIListening ?? false, guitar_midi_status: state?.guitarMIDIStatus ?? '', guitar_midi_last_message: state?.guitarMIDILastMessage ?? '',
      replacement_plan_id: state?.replacement?.id ?? '', replacement_source: state?.replacement?.sourceName ?? '',
      replacement_destination: state?.replacement?.destinationName ?? '', replacement_pending: state?.replacement?.pending ?? false,
      replacement_status: state?.replacementStatus ?? '', last_result: this.lastResult,
      return_plan_id: state?.packReturn?.id ?? '', return_original: state?.packReturn?.originalName ?? '',
      return_spare: state?.packReturn?.spareName ?? '', return_pending: state?.packReturn?.pending ?? false,
      return_original_volume: state?.packReturn?.originalVolume ?? '', return_spare_volume: state?.packReturn?.spareVolume ?? '',
      return_status: state?.packReturnStatus ?? '', return_records_json: JSON.stringify(state?.packReturns ?? []),
      spare_naming_mode: state?.spareNamingMode ?? 'copySource',
      spare_name_restore_status: state?.nameRestoreStatus ?? '',
      spare_name_restores_json: JSON.stringify(state?.nameRestores ?? []),
      replacement_source_final_name: state?.replacement?.sourceFinalName ?? '',
      replacement_destination_final_name: state?.replacement?.destinationFinalName ?? '',
      spare_source: source?.name ?? '', spare_source_id: source?.mtUid ?? '',
      spare_destination: destination?.name ?? '', spare_destination_id: destination?.mtUid ?? '',
      spare_working: !!this.spareOperation, spare_status: this.spareStatus,
      spare_source_button: this.spareOperation ? `WORKING\n${source?.name ?? ''}` : source ? `SELECTED\n${source.name}` : 'SELECT\nSOURCE',
      tour_json: state ? JSON.stringify(state.configuration) : '',
    }
    for (const pack of state?.packs || []) {
      const prefix = `pack_${pack.mtUid}`
      values[`${prefix}_name`] = pack.name; values[`${prefix}_connected`] = pack.state === 'Connected'
      values[`${prefix}_volume`] = pack.headphoneVolume ?? ''; values[`${prefix}_gain`] = pack.micPreampGain ?? ''
      values[`${prefix}_battery`] = pack.batteryFillLevel ?? ''; values[`${prefix}_pfl_status`] = state?.monitorStatuses[String(pack.mtUid)] ?? ''
      values[`${prefix}_return_volume`] = state?.originalVolumes[String(pack.mtUid)] ?? ''
      values[`${prefix}_spare_source_button`] = `${!state?.connected ? 'OFFLINE' : source?.mtUid === pack.mtUid ? (this.spareOperation ? 'WORKING' : 'SELECTED') : 'SOURCE'}\n${pack.name}`
      values[`${prefix}_spare_destination_button`] = this.spareDestinationArmed(pack.mtUid)
        ? `REPLACE\n${source?.name ?? ''}\n→ ${pack.name}`
        : `${!state?.connected || pack.state !== 'Connected' ? 'OFFLINE' : destination?.mtUid === pack.mtUid ? 'WORKING' : 'SPARE'}\n${pack.name}`
    }
    for (const rig of state?.rigs || []) {
      values[`rig_${rig.id}_active_guitar`] = rig.guitars.find(g => g.active)?.name ?? ''
      for (const guitar of rig.guitars) values[`guitar_${guitar.id}_active`] = guitar.active
    }
    const nextIDs = new Set(Object.keys(values))
    for (const id of this.variableIDs) if (!nextIDs.has(id)) values[id] = undefined
    if (nextIDs.size !== this.variableIDs.size || [...nextIDs].some(id => !this.variableIDs.has(id))) {
      this.setVariableDefinitions(Object.fromEntries([...nextIDs].map(id => [id, { name: id.replaceAll('_', ' ') }])))
    }
    this.variableIDs = nextIDs
    this.setVariableValues(values); this.checkAllFeedbacks()
  }

  private presets(): { structure: CompanionPresetSection<Schema>[]; definitions: CompanionPresetDefinitions<Schema> } {
    const result: CompanionPresetDefinitions<Schema> = {}
    const groups = new Map<string, string[]>()
    const button = (id: string, name: string, category: string, actionId: string, options: CompanionOptionValues, feedbackId?: string, feedbackOptions: CompanionOptionValues = {}) => {
      groups.set(category, [...(groups.get(category) || []), id])
      result[id] = {
        type: 'simple', name,
        style: { text: name, size: 'auto', color: 0xffffff, bgcolor: 0x1e1e1e },
        steps: [{ down: [{ actionId, options }], up: [] }],
        feedbacks: feedbackId ? [{ feedbackId, options: feedbackOptions, style: { bgcolor: 0x14803b, color: 0xffffff } }] : [],
      }
      return result[id]!
    }
    button('connect', 'CONNECT', 'Connection', 'connect', {}, 'connected')
    button('refresh', 'REFRESH', 'Connection', 'refresh', {})
    for (const tool of ['guitars', 'pfl', 'spares']) button(`tool_${tool}`, tool.toUpperCase(), 'Tools', 'tool.select', { tool })
    button('pfl_on', 'PFL ON', 'PFL Follow', 'pfl.enable', { enabled: true }, 'pfl_enabled')
    button('pfl_off', 'PFL OFF', 'PFL Follow', 'pfl.enable', { enabled: false })
    button('pfl_clear', 'CLEAR PFL', 'PFL Follow', 'pfl.clear', {})
    for (const mix of this.state?.configuration.pflConfiguration?.mixes || []) button(`mix_${mix.id}`, mix.name || `Mix ${mix.number}`, 'PFL Mixes', 'pfl.select', { mixNumber: mix.number }, 'pfl_mix', { mixNumber: mix.number })
    for (const rig of this.state?.rigs || []) for (const guitar of rig.guitars) button(`guitar_${guitar.id}`, guitar.name, rig.name, 'guitar.select', { guitar: `${rig.id}/${guitar.id}` }, 'guitar_active', { guitarID: guitar.id })
    for (const pack of [...(this.state?.packs || [])].sort((a, b) => a.mtUid - b.mtUid)) {
      const source = button(`spare_source_${pack.mtUid}`, `Source: ${pack.name}`, 'Spares — Source row', 'spare.selectSource', { packID: pack.mtUid }, 'spare_source_selected', { packID: pack.mtUid })
      source.style.text = `$(${this.label}:pack_${pack.mtUid}_spare_source_button)`
      source.feedbacks[0]!.style = { bgcolor: 0xf5c400, color: 0x000000 }
      source.notes = 'Selects this source without changing hardware. Then press a destination spare key. Selection belongs to this Companion connection and survives page changes.'
      const spare = button(`spare_destination_${pack.mtUid}`, `Spare: ${pack.name}`, 'Spares — Destination row', 'spare.replaceSelected', { destinationID: pack.mtUid }, 'spare_destination_armed', { packID: pack.mtUid })
      spare.style.text = `$(${this.label}:pack_${pack.mtUid}_spare_destination_button)`
      spare.feedbacks[0]!.style = { bgcolor: 0xb26a00, color: 0xffffff }
      spare.notes = 'Pressing this key replaces the selected source with this spare, including settings, routing and app assignments. No source selected = no change. The app must confirm this spare is connected and unused.'
    }
    button('spare_previous_source', 'PREVIOUS\nSOURCE', 'Spares — Compact controls', 'spare.stepSource', { direction: -1 })
    button('spare_next_source', 'NEXT\nSOURCE', 'Spares — Compact controls', 'spare.stepSource', { direction: 1 })
    const selected = button('spare_selected_source', 'Selected source / clear', 'Spares — Compact controls', 'spare.clearSelection', {})
    selected.style.text = `$(${this.label}:spare_source_button)`
    selected.notes = 'Shows the selected source. Press to clear. On a dial, enable rotary actions: turn to browse sources; press to clear. Rotation never replaces a pack.'
    selected.steps[0]!.rotate_left = [{ actionId: 'spare.stepSource', options: { direction: -1 } }]
    selected.steps[0]!.rotate_right = [{ actionId: 'spare.stepSource', options: { direction: 1 } }]
    button('spare_clear_source', 'CLEAR\nSOURCE', 'Spares — Compact controls', 'spare.clearSelection', {})
    const status = button('spare_status', 'Replacement status', 'Spares — Compact controls', 'spare.clearSelection', {}, 'spare_working')
    status.style.text = `$(${this.label}:spare_status)`; status.steps = [{ down: [], up: [] }]
    status.notes = 'Status display only. Use this on a Companion web button page when using controls without screens.'
    const descriptions: Record<string, string> = {
      'Spares — Source row': 'Place sources across the upper row(s). Press one, then a destination below. On small decks, use Compact controls or additional Companion pages.',
      'Spares — Destination row': 'Place only your intended spare packs on the lower row. Pressing an armed key performs the replacement. The app checks that the spare is connected and unused.',
      'Spares — Compact controls': 'Mini: Previous / Selected source / Next above spare keys. Neo and +: add Status in column four. On + or Studio, Selected source also supports dial rotation. Press it to clear.',
    }
    return { structure: [...groups].map(([name, definitions]) => ({ id: name, name, description: descriptions[name], definitions })), definitions: result }
  }
}
