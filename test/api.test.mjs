import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import { once } from 'node:events'
import { SpecteraTransport, confirmationCommand, returnConfirmationCommand } from '../dist/api.js'
const { default: Module } = await import(process.env.TEST_PACKAGED_MODULE === '1'
  ? '../pkg/petefealey-specteraswitch/main.js' : '../dist/main.js')

const token = 'TEST-ONLY-' + 'x'.repeat(64)
const snapshot = () => ({
  apiVersion: 1, connected: true, busy: false, status: 'Connected', activeTool: 'pfl',
  packs: [{ mtUid: 1, name: 'Vocal', state: 'Connected', headphoneVolume: -30, micPreampGain: 6, batteryFillLevel: 90 }, { mtUid: 2, name: 'Engineer', state: 'Connected', headphoneVolume: -33 }],
  rigs: [{ id: 'rig-one', name: 'Guitars', guitars: [{ id: 'guitar-one', name: 'Electric', active: true, canSelect: true, gainDB: 6 }] }],
  pflEnabled: true, pflMatched: true, selectedMix: 1, pflStatus: 'Matched', monitorStatuses: { 2: 'Matched' }, originalVolumes: { 2: -40 },
  midiListening: false, midiStatus: 'Stopped', midiSources: [], oscListening: false, webRunning: false, replacementStatus: '',
  guitarMIDIListening: true, guitarMIDIStatus: 'Listening for guitar selections', guitarMIDILastMessage: 'Ch 1 · Program 1 (raw 0)',
  configuration: { pflConfiguration: { monitors: [{ id: 'monitor-one', name: 'Engineer', packID: 2, offsetDB: -3 }], mixes: [{ id: 'mix-one', number: 1, name: 'Vocal', packID: 1 }], clearMode: 'previousVolume', clearVolume: -40 } },
})
const plan = (pending = false) => ({ id: 'plan-one', sourceID: 1, sourceName: 'Vocal', destinationID: 3, destinationName: 'Spare', pending })

async function fixture(t, handler, timeout = 500) {
  const server = http.createServer(handler)
  server.listen(0, '127.0.0.1'); await once(server, 'listening')
  t.after(() => { server.closeAllConnections(); server.close() })
  return { server, port: server.address().port, api: new SpecteraTransport('127.0.0.1', server.address().port, token, timeout) }
}
function json(res, value, status = 200) { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(value)) }
async function payload(req) { let text = ''; for await (const part of req) text += part; return JSON.parse(text) }
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

function host(label = 'Spectera') {
  const result = { actions: {}, feedbacks: {}, variables: {}, presets: {}, definitions: {}, sections: [], definitionCalls: 0 }
  const context = {
    _isInstanceContext: true, id: 'spectera-test', label, upgradeScripts: [],
    setActionDefinitions: x => { result.actions = x }, setFeedbackDefinitions: x => { result.feedbacks = x },
    setVariableDefinitions: x => { result.definitions = x; result.definitionCalls++ },
    setVariableValues: x => Object.assign(result.variables, x),
    setPresetDefinitions: (sections, presets) => { result.sections = sections; result.presets = presets },
    checkAllFeedbacks() {}, updateStatus: (status, message) => { result.status = status; result.message = message },
  }
  const instance = new Module(context)
  return { result, instance, action: async (id, options = {}) => {
    assert.ok(result.actions[id], `Missing action ${id}`)
    await result.actions[id].callback({ options }, { type: 'action', signal: new AbortController().signal })
  } }
}

test('transport authenticates via header, validates state and sends typed actions', async t => {
  const seen = []
  const { api } = await fixture(t, async (req, res) => {
    seen.push([req.url, req.headers.authorization])
    if (req.method === 'GET') return json(res, snapshot())
    const body = await payload(req)
    assert.deepEqual(body, { action: 'pfl.select', mixNumber: 2 })
    json(res, { success: true, message: 'Selected' })
  })
  assert.equal((await api.state()).apiVersion, 1)
  assert.equal((await api.command({ action: 'pfl.select', mixNumber: 2 })).success, true)
  assert.deepEqual(seen, [['/api/v1/state', `Bearer ${token}`], ['/api/v1/action', `Bearer ${token}`]])
})

test('bad token, incompatible state and unknown command are rejected', async t => {
  let mode = 'auth'
  const { api } = await fixture(t, (_, res) => mode === 'auth' ? json(res, {}, 403) : json(res, { ...snapshot(), apiVersion: 99 }))
  await assert.rejects(api.state(), /token rejected/)
  mode = 'version'; await assert.rejects(api.state(), /Unsupported/)
  await assert.rejects(api.command({ action: 'not-an-action' }), /Unknown/)
  assert.throws(() => new SpecteraTransport('127.0.0.1', 8090, '123456'), /Web Remote/)
  assert.throws(() => new SpecteraTransport('127.0.0.1/path', 8090, token), /hostname/)
})

test('hardware refusal is returned without automatic retry', async t => {
  let commands = 0
  const { api } = await fixture(t, (_, res) => { commands++; json(res, { success: false, message: 'Busy' }, 409) })
  assert.deepEqual(await api.command({ action: 'pack.gain', packID: 1, gainDB: 9 }), { success: false, message: 'Busy' })
  assert.equal(commands, 1)
})

test('uncertain POST is never retried and its password/token do not enter errors', async t => {
  let commands = 0
  const { api } = await fixture(t, async req => { await payload(req); commands++; /* timeout after receiving request */ }, 80)
  await assert.rejects(api.command({ action: 'connect', password: 'TEST-SECRET' }), error => {
    assert.doesNotMatch(error.message, /TEST-SECRET|TEST-ONLY/)
    return /Check the app/.test(error.message)
  })
  await sleep(100)
  assert.equal(commands, 1)
})

test('redirects cannot forward the control token', async t => {
  let targetCalls = 0
  const target = await fixture(t, (_, res) => { targetCalls++; json(res, snapshot()) })
  const { api } = await fixture(t, (_, res) => { res.writeHead(302, { Location: `http://127.0.0.1:${target.port}/api/v1/state` }); res.end() })
  await assert.rejects(api.state(), /No response/)
  assert.equal(targetCalls, 0)
})

test('empty or non-JSON endpoints explain the port collision without leaking their response', async t => {
  let mode = 'empty'
  const { api } = await fixture(t, (_, res) => {
    if (mode === 'empty') { res.writeHead(204); res.end(); return }
    res.writeHead(200, { 'Content-Type': 'text/html' }); res.end('<html>PRIVATE-SERVER-DATA</html>')
  })
  await assert.rejects(api.state(), /Empty response \(HTTP 204\).*different port from Companion/)
  mode = 'html'
  await assert.rejects(api.state(), error => {
    assert.doesNotMatch(error.message, /PRIVATE-SERVER-DATA|TEST-ONLY/)
    return /Invalid JSON response.*start Companion Control/.test(error.message)
  })
})

test('malformed command responses report uncertain outcome without retrying', async t => {
  let commands = 0
  const { api } = await fixture(t, async (req, res) => {
    await payload(req); commands++; res.writeHead(200); res.end('')
  })
  await assert.rejects(api.command({ action: 'guitar.select', rigID: 'rig-one', guitarID: 'guitar-one' }), /Command outcome unknown/)
  assert.equal(commands, 1)
})

test('spare confirmation requires exact pack IDs and recovery phase', () => {
  const state = { ...snapshot(), replacement: plan() }
  assert.equal(confirmationCommand(state, 1, 3).planID, 'plan-one')
  for (const args of [[state, 1, 4], [state, 2, 3], [undefined, 1, 3], [state, 1, 3, true]]) assert.throws(() => confirmationCommand(...args), /matching prepared/)
  state.replacement.pending = true
  assert.throws(() => confirmationCommand(state, 1, 3), /matching prepared/)
  assert.equal(confirmationCommand(state, 1, 3, true).action, 'spare.retry')
})

test('real SDK module publishes actions, feedback, variables and usable presets', async t => {
  const commands = []; const state = snapshot()
  const { port } = await fixture(t, async (req, res) => {
    if (req.method === 'GET') return json(res, state)
    commands.push(await payload(req)); json(res, { success: true, message: 'Done' })
  })
  const { instance, result, action } = host(); t.after(() => instance.destroy())
  await instance.init({ host: '127.0.0.1', port, pollInterval: 5000 }, true, { token })
  assert.equal(result.feedbacks.pfl_matched.callback(), true)
  assert.equal(result.variables.pack_2_volume, -33)
  assert.equal(result.variables.pack_2_return_volume, -40)
  assert.ok(result.sections.every(s => s.definitions.every(id => result.presets[id])))
  assert.equal(result.presets['mix_mix-one'].type, 'simple')
  assert.equal(result.presets['mix_mix-one'].steps[0].down[0].actionId, 'pfl.select')
  await action('pfl.select', { mixNumber: 1 })
  await action('guitar.select', { guitar: 'rig-one/guitar-one' })
  await action('advanced', { json: '{"action":"tool.select","tool":"spares"}' })
  assert.deepEqual(commands, [{ action: 'pfl.select', mixNumber: 1 }, { action: 'guitar.select', rigID: 'rig-one', guitarID: 'guitar-one' }, { action: 'tool.select', tool: 'spares' }])
  assert.equal(result.variables.last_result, 'Done')
  assert.equal(result.definitionCalls, 2, 'definitions only change when dynamic variables change')
  assert.equal(instance.getConfigFields().find(f => f.id === 'token').type, 'secret-text')
})

test('Guitar MIDI actions and feedback remain separate from PFL MIDI', async t => {
  const commands = []; const state = snapshot()
  state.midiSources = [{ id: 1234, name: 'Test MIDI' }]
  const { port } = await fixture(t, async (req, res) => {
    if (req.method === 'GET') return json(res, state)
    commands.push(await payload(req)); json(res, { success: true, message: 'Done' })
  })
  const { instance, result, action } = host(); t.after(() => instance.destroy())
  await instance.init({ host: '127.0.0.1', port, pollInterval: 5000 }, true, { token })
  assert.equal(result.feedbacks.guitar_midi.callback(), true)
  assert.equal(result.feedbacks.midi.callback(), false)
  assert.equal(result.variables.guitar_midi_last_message, 'Ch 1 · Program 1 (raw 0)')
  await action('guitar.midi.source', { midiSourceID: 1234 })
  await action('guitar.midi.start')
  await action('guitar.midi.learn', { guitar: 'rig-one/guitar-one' })
  await action('guitar.midi.cancelLearn')
  await action('guitar.midi.remove', { guitar: 'rig-one/guitar-one' })
  await action('advanced', { json: JSON.stringify({ action: 'guitar.midi.assign', rigID: 'rig-one', guitarID: 'guitar-one', midi: { kind: 'programChange', channel: 1, number: 0 } }) })
  await action('guitar.midi.stop')
  assert.deepEqual(commands, [
    { action: 'guitar.midi.source', midiSourceID: 1234 }, { action: 'guitar.midi.start' },
    { action: 'guitar.midi.learn', rigID: 'rig-one', guitarID: 'guitar-one' },
    { action: 'guitar.midi.cancelLearn' }, { action: 'guitar.midi.assign', rigID: 'rig-one', guitarID: 'guitar-one' },
    { action: 'guitar.midi.assign', rigID: 'rig-one', guitarID: 'guitar-one', midi: { kind: 'programChange', channel: 1, number: 0 } },
    { action: 'guitar.midi.stop' },
  ])
})

test('spare naming preference and restore target the exact saved record and expose final names', async t => {
  const state = snapshot(); const commands = []
  state.spareNamingMode = 'swapNames'; state.nameRestoreStatus = 'Ready'
  state.nameRestores = [{ id: 'record-123', sourceName: 'Vocal', destinationName: 'Spare', available: true,
    changes: [{ packID: 3, before: 'Spare', after: 'Vocal' }] }]
  state.replacement = { ...plan(), namingMode: 'swapNames', sourceFinalName: 'Spare', destinationFinalName: 'Vocal' }
  const { port } = await fixture(t, async (req, res) => {
    if (req.method === 'GET') return json(res, state)
    commands.push(await payload(req)); json(res, { success: true, message: 'Done' })
  })
  const { instance, result, action } = host(); t.after(() => instance.destroy())
  await instance.init({ host: '127.0.0.1', port, pollInterval: 5000 }, true, { token })
  assert.equal(result.variables.spare_naming_mode, 'swapNames')
  assert.equal(result.variables.replacement_source_final_name, 'Spare')
  assert.equal(result.variables.replacement_destination_final_name, 'Vocal')
  assert.equal(result.actions['spare.restoreNames'].options.find(o => o.id === 'confirmed').default, false)
  assert.equal(result.actions['spare.restoreNames'].options.find(o => o.id === 'planID').choices[0].id, 'record-123')
  await action('spare.naming', { namingMode: 'keepDestination' })
  await action('spare.restoreNames', { planID: 'record-123', confirmed: true })
  assert.deepEqual(commands, [
    { action: 'spare.naming', namingMode: 'keepDestination' },
    { action: 'spare.restoreNames', planID: 'record-123', confirmed: true },
  ])
  state.nameRestores = []
  await action('refresh')
  assert.equal(result.actions['spare.restoreNames'].options.find(o => o.id === 'planID').choices.length, 0)
})

test('module prevents confirming another client’s replacement plan', async t => {
  const state = snapshot(); const commands = []
  const { port } = await fixture(t, async (req, res) => {
    if (req.method === 'GET') return json(res, state)
    const command = await payload(req); commands.push(command)
    if (command.action === 'spare.prepare') state.replacement = plan()
    json(res, { success: true, message: 'Done' })
  })
  const { instance, action } = host(); t.after(() => instance.destroy())
  await instance.init({ host: '127.0.0.1', port, pollInterval: 5000 }, true, { token })
  await action('spare.prepare', { sourceID: 1, destinationID: 3 })
  state.replacement.id = 'other-client-plan'
  await action('spare.confirm', { sourceID: 1, destinationID: 3 })
  assert.equal(commands.length, 1)
  await action('spare.prepare', { sourceID: 1, destinationID: 3 })
  await action('spare.confirm', { sourceID: 1, destinationID: 3 })
  assert.deepEqual(commands.at(-1), { action: 'spare.confirm', planID: 'plan-one', confirmed: true })
})

test('loss of app connection clears live feedback and dynamic values', async t => {
  let offline = false
  const { port } = await fixture(t, (req, res) => { if (offline) req.socket.destroy(); else json(res, snapshot()) })
  const { instance, result } = host(); t.after(() => instance.destroy())
  await instance.init({ host: '127.0.0.1', port, pollInterval: 250 }, true, { token })
  assert.equal(result.feedbacks.connected.callback(), true)
  offline = true
  for (let i = 0; i < 20 && result.variables.app_connected; i++) await sleep(50)
  assert.equal(result.feedbacks.connected.callback(), false)
  assert.equal(result.feedbacks.pfl_matched.callback(), false)
  assert.equal(result.variables.pack_2_volume, undefined)
  assert.equal(result.variables.app_connected, false)
  assert.equal(result.feedbacks.guitar_midi.callback(), false)
  assert.equal(result.variables.guitar_midi_last_message, '')
})

test('older HTTP readback cannot replace a newer command’s feedback', async t => {
  let block = false; let held; const state = snapshot()
  const { port } = await fixture(t, async (req, res) => {
    if (req.method === 'POST') { await payload(req); state.packs[1].headphoneVolume = -20; return json(res, { success: true, message: 'Done' }) }
    if (block && !held) { held = res; block = false; return }
    json(res, state)
  })
  const { instance, result, action } = host(); t.after(() => instance.destroy())
  await instance.init({ host: '127.0.0.1', port, pollInterval: 250 }, true, { token })
  block = true
  for (let i = 0; i < 20 && !held; i++) await sleep(25)
  assert.ok(held)
  await action('refresh')
  assert.equal(result.variables.pack_2_volume, -20)
  json(held, snapshot())
  await sleep(30)
  assert.equal(result.variables.pack_2_volume, -20)
})

async function spareFixture(t, hooks = {}) {
  const state = snapshot(); state.packs.push({ mtUid: 3, name: 'Spare', state: 'Connected' })
  const commands = []; let serial = 0
  const { port } = await fixture(t, async (req, res) => {
    if (req.method === 'GET') {
      if (hooks.read && await hooks.read(state, req, res)) return
      return json(res, state)
    }
    const command = await payload(req); commands.push(command)
    if (hooks.command && await hooks.command(command, state, req, res)) return
    if (command.action === 'spare.prepare') state.replacement = {
      ...plan(), id: `plan-${++serial}`, sourceID: command.sourceID, destinationID: command.destinationID,
      sourceName: state.packs.find(p => p.mtUid === command.sourceID)?.name,
      destinationName: state.packs.find(p => p.mtUid === command.destinationID)?.name,
    }
    if (command.action === 'spare.confirm') state.replacement = undefined
    json(res, { success: true, message: 'Done' })
  })
  const module = host(); t.after(() => module.instance.destroy())
  await module.instance.init({ host: '127.0.0.1', port, pollInterval: 5000 }, true, { token })
  return { ...module, state, commands, port }
}

test('source then spare performs one exact replacement and consumes the source selection', async t => {
  const { action, result, state, commands } = await spareFixture(t)
  // A failed source is still a valid source if paired and readable by the app.
  state.packs[0].state = 'Disconnected'
  await action('spare.selectSource', { packID: 1 })
  assert.equal(commands.length, 0, 'source selection cannot change hardware')
  assert.equal(result.variables.spare_source, 'Vocal')
  assert.match(result.variables.pack_1_spare_source_button, /SELECTED/)
  assert.match(result.variables.pack_3_spare_destination_button, /REPLACE/)
  assert.match(result.variables.pack_3_spare_destination_button, /Vocal\n→ Spare/)
  assert.equal(result.feedbacks.spare_source_selected.callback({ options: { packID: 1 } }), true)
  await action('spare.replaceSelected', { destinationID: 3 })
  assert.deepEqual(commands, [
    { action: 'spare.prepare', sourceID: 1, destinationID: 3 },
    { action: 'spare.confirm', planID: 'plan-1', confirmed: true },
  ])
  assert.equal(result.variables.spare_source, '')
  assert.equal(result.variables.spare_working, false)
  assert.equal(result.variables.spare_status, 'Done')
  await action('spare.replaceSelected', { destinationID: 3 })
  assert.equal(commands.length, 2)
  assert.match(result.variables.last_result, /Select a source/)
})

test('compact keys and dial presets browse all sources, wrap and clear without hardware writes', async t => {
  const { action, result, commands } = await spareFixture(t)
  await action('spare.stepSource', { direction: -1 })
  assert.equal(result.variables.spare_source_id, 3)
  await action('spare.stepSource', { direction: 1 })
  assert.equal(result.variables.spare_source_id, 1)
  await action('spare.stepSource', { direction: 1 })
  assert.equal(result.variables.spare_source_id, 2)
  const preset = result.presets.spare_selected_source
  assert.equal(preset.steps[0].down[0].actionId, 'spare.clearSelection')
  assert.equal(preset.steps[0].rotate_left[0].options.direction, -1)
  assert.equal(preset.steps[0].rotate_right[0].options.direction, 1)
  assert.equal(result.presets.spare_destination_3.steps[0].down[0].actionId, 'spare.replaceSelected')
  assert.equal(result.presets.spare_source_1.style.text, '$(Spectera:pack_1_spare_source_button)')
  assert.deepEqual(result.presets.spare_status.steps[0].down, [])
  await action('spare.clearSelection')
  assert.equal(result.variables.spare_source_id, '')
  assert.deepEqual(commands, [])
})

test('invalid or stale source/destination, busy and pending states cannot start replacement', async t => {
  const { action, result, state, commands } = await spareFixture(t)
  await action('spare.selectSource', { packID: 999 })
  assert.equal(result.variables.spare_source_id, '')
  await action('spare.selectSource', { packID: 1 })
  await action('spare.replaceSelected', { destinationID: 1 })
  assert.match(result.variables.last_result, /different pack/)
  state.packs[2].state = 'Disconnected'
  await action('spare.replaceSelected', { destinationID: 3 })
  assert.match(result.variables.last_result, /must be connected/)
  assert.equal(result.variables.spare_source_id, '')
  state.packs[2].state = 'Connected'
  await action('spare.selectSource', { packID: 1 })
  state.packs = state.packs.filter(p => p.mtUid !== 1)
  await action('spare.replaceSelected', { destinationID: 3 })
  assert.match(result.variables.last_result, /no longer available/)
  await action('spare.selectSource', { packID: 2 })
  state.busy = true
  await action('spare.replaceSelected', { destinationID: 3 })
  assert.match(result.variables.last_result, /already in progress/)
  state.busy = false
  // Refresh through a rejected destination so the newest mock state is seen.
  await action('refresh')
  state.replacement = plan(true)
  await action('spare.selectSource', { packID: 2 })
  await action('spare.replaceSelected', { destinationID: 3 })
  assert.match(result.variables.last_result, /incomplete replacement/)
  assert.deepEqual(commands, [{ action: 'refresh' }])
})

test('concurrent spare presses and source changes cannot queue or redirect a replacement', async t => {
  let release; let entered
  const blocked = new Promise(resolve => { entered = resolve })
  const held = new Promise(resolve => { release = resolve })
  const { action, result, commands } = await spareFixture(t, { command: async command => {
    if (command.action === 'spare.prepare') { entered(); await held }
  } })
  await action('spare.selectSource', { packID: 1 })
  const replacing = action('spare.replaceSelected', { destinationID: 3 })
  await blocked
  assert.equal(result.variables.spare_working, true)
  await action('spare.replaceSelected', { destinationID: 2 })
  await action('spare.selectSource', { packID: 2 })
  await action('spare.clearSelection')
  await action('spare.prepare', { sourceID: 2, destinationID: 3 })
  release(); await replacing
  assert.deepEqual(commands, [
    { action: 'spare.prepare', sourceID: 1, destinationID: 3 },
    { action: 'spare.confirm', planID: 'plan-1', confirmed: true },
  ])
})

test('replacement refuses a substituted plan between preparation and confirmation', async t => {
  let reads = 0
  const { action, result, commands } = await spareFixture(t, { read: state => {
    if (state.replacement && ++reads === 2) state.replacement.id = 'another-client-plan'
  } })
  await action('spare.selectSource', { packID: 1 })
  await action('spare.replaceSelected', { destinationID: 3 })
  assert.equal(commands.length, 1)
  assert.match(result.variables.last_result, /plan changed/)
  assert.equal(result.variables.spare_source_id, '')
})

test('failed preparation and uncertain confirmation are not replayed', async t => {
  let failPrepare = true
  const { action, result, commands } = await spareFixture(t, { command: (command, state, req, res) => {
    if (command.action === 'spare.prepare' && failPrepare) { json(res, { success: false, message: 'Spare is in use' }, 409); return true }
    if (command.action === 'spare.confirm') { state.replacement.pending = true; req.socket.destroy(); return true }
  } })
  await action('spare.selectSource', { packID: 1 })
  await action('spare.replaceSelected', { destinationID: 3 })
  assert.deepEqual(commands.map(c => c.action), ['spare.prepare'])
  assert.match(result.variables.spare_status, /in use/)
  failPrepare = false
  await action('spare.selectSource', { packID: 1 })
  await action('spare.replaceSelected', { destinationID: 3 })
  assert.match(result.variables.spare_status, /No response.*Check the app/)
  assert.equal(result.variables.spare_source_id, '')
  await action('spare.replaceSelected', { destinationID: 3 })
  assert.deepEqual(commands.map(c => c.action), ['spare.prepare', 'spare.prepare', 'spare.confirm'])
})

test('connection loss while preparing disarms and prevents the confirmation', async t => {
  const { action, result, state, commands } = await spareFixture(t, { read: state => {
    if (state.replacement) state.connected = false
  } })
  await action('spare.selectSource', { packID: 1 })
  await action('spare.replaceSelected', { destinationID: 3 })
  assert.equal(commands.length, 1)
  assert.equal(result.variables.spare_source_id, '')
  assert.equal(result.variables.spare_working, false)
  state.connected = true
  await action('refresh')
  await action('spare.replaceSelected', { destinationID: 3 })
  assert.equal(commands.length, 2, 'reconnection must not restore an armed source')
})

test('reconfiguring the module during preparation cannot confirm against the new connection', async t => {
  let release; let entered
  const blocked = new Promise(resolve => { entered = resolve })
  const held = new Promise(resolve => { release = resolve })
  const { instance, action, result, commands, port } = await spareFixture(t, { command: async command => {
    if (command.action === 'spare.prepare') { entered(); await held }
  } })
  await action('spare.selectSource', { packID: 1 })
  const replacing = action('spare.replaceSelected', { destinationID: 3 })
  await blocked
  await instance.configUpdated({ host: '127.0.0.1', port, pollInterval: 5000 }, { token })
  release(); await replacing
  assert.equal(commands.length, 1)
  assert.equal(result.variables.spare_source_id, '')
  assert.equal(result.variables.spare_working, false)
})

test('independent Companion connections retain separate source selections', async t => {
  const first = await spareFixture(t)
  const second = host('OtherSpectera'); t.after(() => second.instance.destroy())
  await second.instance.init({ host: '127.0.0.1', port: first.port, pollInterval: 5000 }, true, { token })
  await first.action('spare.selectSource', { packID: 1 })
  await second.action('spare.selectSource', { packID: 2 })
  await first.action('tool.select', { tool: 'spares' })
  assert.equal(first.result.variables.spare_source_id, 1, 'refresh/navigation does not clear the selection')
  assert.equal(second.result.variables.spare_source_id, 2)
  assert.equal(second.result.presets.spare_selected_source.style.text, '$(OtherSpectera:spare_source_button)')
  await second.action('spare.replaceSelected', { destinationID: 3 })
  assert.deepEqual(first.commands.slice(1), [
    { action: 'spare.prepare', sourceID: 2, destinationID: 3 },
    { action: 'spare.confirm', planID: 'plan-1', confirmed: true },
  ])
})


test('return confirmation matches original, spare and pending state exactly', () => {
  const state = { ...snapshot(), packReturn: { id: 'return-one', recordID: 'record-one', originalID: 1, spareID: 3, pending: false } }
  assert.deepEqual(returnConfirmationCommand(state, 1, 3), { action: 'spare.return.confirm', planID: 'return-one', confirmed: true })
  for (const args of [[undefined, 1, 3], [state, 3, 1], [state, 1, 4], [state, 1, 3, true], [{ ...state, busy: true }, 1, 3], [{ ...state, connected: false }, 1, 3]]) {
    assert.throws(() => returnConfirmationCommand(...args), /No matching return/)
  }
  assert.deepEqual(returnConfirmationCommand({ ...state, packReturn: { ...state.packReturn, pending: true } }, 1, 3, true),
    { action: 'spare.return.retry', planID: 'return-one', confirmed: true })
})

test('return buttons require their own prepared plan and expose recovery feedback', async t => {
  let state = { ...snapshot(), packReturns: [{ id: 'record-one', originalID: 1, originalName: 'Vocal', spareID: 3, spareName: 'Spare', available: true }], packReturnStatus: 'Ready' }
  const seen = []
  const { port } = await fixture(t, async (req, res) => {
    if (req.method === 'GET') return json(res, state)
    const command = await payload(req); seen.push(command)
    if (command.action === 'spare.return.prepare') state.packReturn = { id: 'return-one', recordID: 'record-one', originalID: 1, originalName: 'Vocal', spareID: 3, spareName: 'Spare', originalVolume: -18, spareVolume: -40, pending: false }
    if (command.action === 'spare.return.confirm') state.packReturn.pending = true
    json(res, { success: true, message: 'Return updated' })
  })
  const { instance, result, action } = host()
  t.after(() => instance.destroy())
  await instance.init({ host: '127.0.0.1', port, pollInterval: 60_000 }, false, { token })
  assert.equal(result.actions['spare.return.prepare'].options[0].choices[0].id, 'record-one')
  assert.equal(result.actions['spare.return.confirm'].options.find(o => o.id === 'confirmed').default, false)
  const options = { originalID: 1, spareID: 3, confirmed: true }
  await action('spare.return.confirm', options)
  assert.equal(seen.length, 0)
  await action('spare.return.prepare', { planID: 'record-one' })
  assert.equal(result.feedbacks.return_prepared.callback(), true)
  assert.equal(result.variables.return_original_volume, -18)
  assert.equal(result.variables.return_spare_volume, -40)
  await action('spare.return.confirm', { ...options, confirmed: false })
  await action('spare.return.confirm', { ...options, originalID: 3 })
  assert.equal(seen.length, 1)
  state.packReturn.id = 'someone-elses-plan'
  await action('spare.return.confirm', options)
  assert.equal(seen.length, 1)
  state.packReturn.id = 'return-one'
  await action('spare.return.confirm', options)
  assert.deepEqual(seen[1], { action: 'spare.return.confirm', planID: 'return-one', confirmed: true })
  assert.equal(result.feedbacks.return_pending.callback(), true)
  await action('spare.return.retry', options)
  assert.deepEqual(seen[2], { action: 'spare.return.retry', planID: 'return-one', confirmed: true })
  await action('spare.selectSource', { packID: 1 })
  assert.equal(result.variables.spare_source_id, '')
  assert.match(result.variables.last_result, /incomplete replacement or return/)
})
