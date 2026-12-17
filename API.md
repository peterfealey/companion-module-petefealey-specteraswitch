# Spectera Switch API v1

Opt in using **Companion → Start Companion Control**. Default `http://MAC_ADDRESS:8091`. All requests require `Authorization: Bearer YOUR_COMPANION_TOKEN`; query keys and the Web Remote key are rejected. Never put actual tokens/passwords in source or exported actions.

- `GET /api/v1/state`: hardware/app status, active tool, selected mix, monitor levels, replacement plan and portable `configuration`.
- `GET /api/v1/actions`: supported action names.
- `POST /api/v1/action`: JSON `action` and parameters; response `{ "success": true|false, "message": "…" }`.

HTTP 400: invalid request; 403: bad token; 409: refused/failed action. Timeout: outcome unknown; inspect state before manually retrying. Hardware actions share the app's connection/busy guards and mandatory readback. PFL selection/Clear use latest-selection-wins behaviour and feedback reports completion. Pending replacements block unrelated hardware/configuration actions.

| Action | Parameters |
| --- | --- |
| `refresh`, `connect`, `disconnect` | None; connect optionally accepts `address`, `username`, `password`, `allowUntrustedCertificate` |
| `tool.select` | `tool`: guitars, pfl, spares |
| `pfl.enable` | `enabled`: boolean |
| `pfl.select` | `mixNumber`: mapped 1–128; Follow enabled |
| `pfl.clear` | None; Follow enabled |
| `pfl.offset` | `packID`, `offsetDB`: −24…24 in 0.5 dB steps; Follow stopped |
| `pfl.clearMode` | `clearMode`: previousVolume/fixedVolume; optional `volumeDB`: −100…27.5 in 0.5 steps; Follow stopped |
| `pfl.configure` | `pfl`: full configuration; Follow stopped |
| `midi.start`, `midi.stop`, `midi.refresh` | Start/stop PFL MIDI; refresh enumerates both tools’ inputs |
| `midi.source` | `midiSourceID`: local endpoint ID; omit to clear; Follow stopped |
| `osc.start`, `osc.stop`, `web.start`, `web.stop` | None |
| `osc.port`, `web.port` | `port`: 1–65535; listener stopped |
| `web.gainEditing` | `enabled`: boolean |
| `guitar.midi.start`, `guitar.midi.stop`, `guitar.midi.cancelLearn` | None; requires app 1.7.1+ |
| `guitar.midi.source` | `midiSourceID`: local endpoint ID; omit to clear; changing it stops guitar MIDI |
| `guitar.midi.learn` | `rigID`, `guitarID`: UUIDs; guitar MIDI listening |
| `guitar.midi.assign` | `rigID`, `guitarID`, optional `midi`: trigger; omit/null to remove |
| `guitar.select` | `rigID`, `guitarID`: UUIDs |
| `guitar.gain` | `rigID`, `guitarID`, `gainDB`: integer −6…42; saves inactive guitar, applies if live |
| `pack.gain` | `packID`, `gainDB`: integer −6…42 |
| `rig.add` | None |
| `rig.save` | `rig`: complete rig; update/add by UUID |
| `rig.remove` | `rigID`, `confirmed`: true |
| `preset.apply` | `packID`, `slot`: a/b |
| `preset.save` | `packID`, `presets`: complete pack preset configuration |
| `spare.prepare` | `sourceID`, `destinationID`; reads only |
| `spare.confirm`, `spare.retry` | exact `planID`, `confirmed`: true |
| `spare.cancel` | None; preview only |
| `spare.acknowledge` | exact `planID`, `confirmed`: true; only after external recovery |
| `tour.merge`, `tour.replace` | `tour`: full export; replace also requires `confirmed`: true |

The state `configuration` is the editable rig/preset/tour schema, identical to tour export JSON (schema 6). Start with exported objects and keep their stable IDs. Passwords, tokens, live flags and local MIDI source IDs are omitted from tours. Device identity and telemetry are read-only. OS file pickers, app launch/quit and starting the API listener remain local operations.

## Companion-local spare selection (module 0.1.3)

These are module actions, not HTTP API endpoints or Advanced JSON actions:

| Module action | Options | Behaviour |
| --- | --- | --- |
| `spare.selectSource` | `packID` | Select a source without hardware changes |
| `spare.stepSource` | `direction`: −1 or 1 | Previous/next source by stable pack UID, wrapping |
| `spare.replaceSelected` | `destinationID` | Destination press confirms replacing the selected source; validates/prepares the pair, verifies its plan and confirms it |
| `spare.clearSelection` | None | Clear selection; cannot interrupt an active transfer |

Selection belongs to a Companion connection, survives page changes and is consumed by each attempted transfer. Disconnecting, reconfiguring or losing a selected pack clears it. Destination operations are serialized and never automatically retried. The Mac app retains all existing hardware guards, validation, routing transfer and recovery behaviour. No API or Mac app update is required for these module actions.

## Advanced JSON action examples

Substitute actual pack UIDs/UUIDs. Companion resolves variables/expressions before dispatch.

```json
{"action":"pfl.offset","packID":2,"offsetDB":-3}
```

```json
{"action":"pfl.clearMode","clearMode":"fixedVolume","volumeDB":-40}
```

```json
{
  "action":"pfl.configure",
  "pfl":{
    "monitors":[
      {"id":"825F2F01-7D46-4BB3-9000-000000000001","packID":2,"name":"Engineer","offsetDB":0},
      {"id":"825F2F01-7D46-4BB3-9000-000000000002","packID":3,"name":"Monitor tech","offsetDB":-3}
    ],
    "mixes":[
      {"id":"825F2F01-7D46-4BB3-9000-000000000003","number":1,"name":"Vocal","packID":1,
       "midi":{"kind":"controlChange","channel":16,"number":32,"value":1}}
    ],
    "clearMode":"previousVolume","clearVolume":-40,"acceptsOSC":true,
    "clearMIDI":{"kind":"controlChange","channel":16,"number":32,"value":0}
  }
}
```

## Guitar MIDI (app 1.7.1+)

A trigger has `kind` (`note`, `controlChange`, `programChange`), `channel` (1–16), and `number` (0–127). Control Change also requires `value` (0–127); omit it for notes/programs. Duplicate guitar messages or PFL conflicts on the same local input are refused. Learn captures one message without switching hardware. Unmapped messages are ignored; busy guitar switches are refused without replay.

```json
{"action":"guitar.midi.assign","rigID":"YOUR-RIG-UUID","guitarID":"YOUR-GUITAR-UUID","midi":{"kind":"programChange","channel":1,"number":0}}
```

State includes `guitarMIDIListening`, `guitarMIDIStatus` and `guitarMIDILastMessage`. Existing `midiListening`/`midiStatus` fields refer to PFL. Mappings appear as optional `midi` on guitars in `configuration`; local input IDs remain excluded from tours. Input loss, reconnect, import and spare replacement stop guitar MIDI.

## Pack naming and name restoration (Mac app 1.8.0 / module 0.1.4)

- `spare.naming`: `namingMode` is `copySource` (default), `keepDestination`, `markSpare`, or `swapNames`. Saves the app preference and invalidates any unstarted preview. Refused during a change or pending replacement.
- `spare.restoreNames`: exact saved record UUID in `planID`, plus `confirmed: true`. Changes only names, with busy/connection guards and readback. Refuses other Base Stations, missing/replaced identities, externally renamed packs and older overlapping name records. Partial restores retain their record for explicit retry.

State adds `spareNamingMode`, `nameRestoreStatus` and `nameRestores` (newest first, current Base Station only; records include `id`, original source/destination labels, `changes` and `available`). Prepared/pending `replacement` adds `namingMode`, `sourceFinalName` and `destinationFinalName`. Old recovery plans still copy the source name.


## Return to Original Pack (app 1.10.0 / module 0.1.5)

These actions require Spectera Switch 1.10.0 or later. API version remains 1; new snapshot fields are additive and older modules keep working.

| Action | Parameters |
| --- | --- |
| `spare.return.prepare` | `planID`: completed replacement record UUID from `packReturns`; reads only |
| `spare.return.confirm`, `spare.return.retry` | `planID`: exact reviewed/pending **return** UUID from `packReturn`; `confirmed: true` |
| `spare.return.cancel` | None; dismisses unstarted preview only |
| `spare.return.acknowledge` | Exact pending return `planID`, `confirmed: true`; only after external repair |

`packReturns` lists outstanding recorded replacements on this Base Station, newest first, with `id`, `originalID`, `originalName`, `spareID`, `spareName` and `available`. `packReturn` is the prepared/pending return (`id`, `recordID`, the same pair fields, `pending`, `originalVolume`, `spareVolume`). `packReturnStatus` explains progress or refusal. Availability is provisional; confirmation rechecks identity, routing, settings and assignments.

Return transfers the spare’s current settings/routing/app assignments back to the original, restores its original name, then restores the spare’s pre-replacement settings/name/RF with no links or assignments. Both packs must be connected, the original unused, and the saved Base Station product/serial must match. Writes use the shared busy guard and readback; interrupted returns block unrelated hardware/configuration actions and survive restart. Newer overlapping replacements must return first. Names-only records from older app versions cannot recover missing spare settings.

The module’s confirm/retry buttons take `originalID`, `spareID` and an explicit `confirmed` checkbox. A new confirmation must match a plan prepared by that Companion connection; retry accepts only the exact pending pair. No uncertain command is replayed automatically. Use separate prepare and confirm presses, never chain them into one button. Return controls are ordinary actions usable on every supported Stream Deck layout; they do not alter the existing source/destination replacement rows.

Feedback: `return_prepared`, `return_pending`. Variables: `return_plan_id`, `return_original`, `return_spare`, `return_original_volume`, `return_spare_volume`, `return_pending`, `return_status`, `return_records_json`.
