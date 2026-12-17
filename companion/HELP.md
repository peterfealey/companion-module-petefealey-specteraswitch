# Spectera Switch

Control the Mac app from Bitfocus Companion and a Stream Deck. Requires **Companion 5.1+** (API 2.2) and Spectera Switch with **Companion** in its sidebar. The earlier 1.6.2 app does not expose this API. Module 0.1.5 requires app 1.10.0 for full pack returns. Naming preferences and name restoration require app 1.8.0; earlier controls also work with app 1.7.2.

## Connect

1. In Spectera Switch, choose **Companion → Start Companion Control**, then **Copy Token**.
2. Install the module through Companion's Modules page and add **Pete Fealey: Spectera Switch**. If it is not listed in the catalogue yet, import the `.tgz` package from the module's [GitHub releases](https://github.com/peterfealey/companion-module-petefealey-specteraswitch/releases).
3. Enter the Mac's control-network address (or `127.0.0.1` on the same Mac), port `8091` or your chosen port, and the copied token.
4. Connect the Mac app to Spectera. Configure rigs, PFL monitor packs and mixes.
5. Drag generated mix/guitar/spare buttons from **Presets** onto your Stream Deck layout, or add actions manually.

The separately purchased [Spectera Switch Mac app](https://petefealey.gumroad.com/l/hlitnrh) must stay open. The module itself is free and MIT licensed. A healthy module connection does not imply the Base Station is connected: use the separate hardware connection feedback. Companion Control starts off each app session. The token and optional Base Station password use Companion's secret storage. The six-digit Guitar Web Remote key cannot be used here. **New Token** revokes the old token.

Use HTTP only on a trusted local network; do not forward the port to the internet. The optional Base Station password is used only by **Connection: configure and connect**; leave it blank to use the app's saved password.

## Controls

- App: connect/configure/disconnect, refresh and select a tool.
- PFL: enable/stop, select mapped mix, Clear, monitor offsets and Clear behaviour.
- Guitar MIDI (app 1.7.1+): start/stop, choose input, learn or remove each guitar’s selection message. Use Advanced JSON for manual Note On, CC or Program Change assignments.
- PFL MIDI/OSC: start/stop, choose/refresh MIDI inputs, set OSC port.
- Guitars: select guitar, save/apply gain, create/remove rigs, apply pack presets, set microphone gain.
- Guitar Web Remote: start/stop, set port, allow gain editing.
- Spares: select source then press a destination to replace; browse sources with keys/dials; clear selection; explicit prepare, confirm, cancel or retry replacement.
- Advanced JSON: every API action, including complete rigs, presets, PFL mappings and tour import/merge/replace. See API.md in the source package.

Stop PFL Follow before editing its configuration; use Clear first to return listening levels. Clear restores each monitor's own captured level, or the same configured absolute level to all monitors. Offsets affect following only. Stop does not automatically restore levels. Selection is acknowledged before all packs necessarily match; use confirmed levels and **Every PFL monitor is matched** feedback.

## Spare replacement

In **Presets**, put **Spares — Source row** buttons on the top row(s), then drag the intended spare packs from **Spares — Destination row** to the bottom row. The module lists every pack so you can choose your own layout; it does not assume every pack is an unused spare.

1. Press a source. It shows **SELECTED**, and destination keys show **REPLACE**, the source name and their destination name.
2. Press the desired destination. **This press confirms the replacement.** The module reads current state, asks the app to validate and prepare that exact pair, then confirms the same plan. The app performs and reads back the transfer.

Source selection alone never changes hardware. A spare key without a selected source does nothing. **Selected source / clear** or **Clear source** disarms the selection. An attempted transfer consumes the selection; repeated presses cannot queue replacements. Losing the app/Base Station connection clears it too. A changed plan, busy app, disconnected destination or incomplete earlier replacement prevents a new transfer. Clear cannot cancel a transfer already underway.

For Mini, Neo, + and other small layouts, use **Spares — Compact controls**: Previous source, Selected source / clear, Next source, plus the destination keys you need. Selected source has optional rotate-left/right actions for dials; enable rotary actions on that control in Companion. Turning only selects; it never replaces a pack. Additional sources or spares can go on other Companion pages; selection persists between pages. Keep the selected-source display visible or read both names on the armed destination key.

The selection is shared by buttons using the same Companion connection. For independent operators/decks, add a separate Spectera Switch connection for each and use its own presets. Both still share the Mac app's hardware busy guard. The bundled **STREAM-DECK-LAYOUTS.md** includes layouts and surface-specific notes.

The existing separate **Prepare replacement** and **Confirm prepared replacement** actions remain available for a review-first workflow. Give both the same explicit source/destination. Prepare reads state without writing hardware. Inspect `replacement_source`, `replacement_destination` and the app's review before Confirm. Confirm checks the prepared plan ID. Use the new source/destination workflow for two-press operation, rather than chaining those legacy actions yourself.

The spare must be connected and unused. The source may be offline but must remain paired and report its settings. The app copies writable SEK settings, transfers existing audio link IDs, preserves Base Station routing and updates guitar/PFL assignments. It detaches the old source.

After an interruption, inspect the app and use **Retry incomplete replacement** with the same pair. A saved recovery plan survives app restart. Other hardware changes stay blocked until resolved. Failed or uncertain commands are never automatically replayed.

## Feedback and variables

Feedback includes app/Base Station connected, busy, PFL enabled/matched/selected mix, guitar live, pack connected, MIDI/OSC/Web Remote running, replacement prepared/pending, selected spare source, armed destination and replacement working. Lost app connections clear live feedback. An armed destination means a source is selected; the app still checks whether the destination is unused and compatible.

Variables: `status`, `active_tool`, `pfl_mix`, `pfl_status`, `last_result`, `replacement_source`, `replacement_destination`, `replacement_plan_id`, `replacement_status`; per pack UID, `pack_UID_name`, `_connected`, `_volume`, `_gain`, `_battery`, `_pfl_status`, `_return_volume`. Rig/guitar variables use stable UUIDs. `tour_json` is the portable setup without passwords or tokens.

Spare-selection variables: `spare_source`, `spare_source_id`, `spare_destination`, `spare_destination_id`, `spare_working`, `spare_status`, `spare_source_button`; per pack `pack_UID_spare_source_button` and `pack_UID_spare_destination_button` provide labels that identify the selection and pair in text as well as colour. Destination variables identify the current operation and clear when it ends; use `replacement_status` for the app's outcome/recovery details.

Button text example: `$(spectera:pack_2_volume) dB` — substitute your connection label and actual pack UID. If refused, check `last_result` and the Mac's Activity screen. After a timeout, read the app's current state before manually repeating a command.

Guitar MIDI has separate listening feedback and `guitar_midi_listening`, `guitar_midi_status`, `guitar_midi_last_message` variables. Select different messages when sharing an input with PFL. Learn does not switch hardware. MIDI must be restarted after connection loss, tour import or spare replacement.

## Connection failure or unexpected JSON

The module connects to **Spectera Switch's Companion Control server**, not Companion's own web interface. Its default port is **8091** and must be free on that Mac. App 1.7.2 and module 0.1.2 use this default for new setups; existing saved connections retain their port, so check both settings after an upgrade. If the Companion browser URL already uses `127.0.0.1:8090`, set Control Port to **8091 in Spectera Switch**, click **Start Companion Control**, then set this module's Control port to **8091** and save. The Mac app should report Listening. Use `127.0.0.1` only when both apps run on the same Mac; otherwise enter the Mac running Spectera Switch. Copy the Companion token from that app.

An empty/non-JSON response usually means the wrong service answered. The module reports the HTTP status with setup guidance. It never retries a failed or uncertain hardware command automatically.

## Pack names (Spectera Switch 1.8.0 or later)

Choose **Pack Names** in the Mac app’s Pack Spares tool, or use **Spares: set pack naming preference**. The choice is saved and applies to replacements from both the app and Companion:

- **Copy Source Name** (default): the spare takes the source name.
- **Keep Spare Name**: both names stay unchanged.
- **Source Name with `*`**: the spare takes the source name with a trailing `*`; long names are shortened to fit 16 characters. An existing trailing `*` is not repeated.
- **Swap Pack Names**: the spare takes the source name; the source takes the spare’s old name.

The Mac preview shows both resulting names. **Previous Pack Names → Restore Names** restores names only, leaving routing, levels and app assignments in place. Records survive an app restart. Resolve an incomplete replacement before restoring names, and restore newer changes to the same packs first. A newer name entered outside the app is never overwritten.

Companion’s **Spares: restore previous names** action targets a specific saved record; select that record and enable its confirmation checkbox. It does not automatically target a different replacement later. State variables expose `spare_naming_mode`, `spare_name_restore_status`, `spare_name_restores_json` and the prepared replacement’s final names. Existing source/destination presets continue to work.


## Put a spare back (Spectera Switch 1.10.0 / module 0.1.5)

With Spectera Switch 1.10.0 or later, use **Spares: prepare return to original pack** and select the completed replacement. Show `return_original`, `return_spare`, their `_volume` variables and `return_status` on display keys, or review the Mac preview. Put **Spares: confirm return to original pack** on a separate button with the expected original/spare pair and its confirmation checkbox enabled. The first press prepares; the separate confirmation transfers current settings and assignments back and restores the spare’s saved settings. Both packs must be connected and the original unused.

After interruption, inspect the app and use **Spares: retry incomplete return** for that same pair. `return_prepared` and `return_pending` feedback distinguish review from recovery. Existing source/destination rows still perform replacement, not return. These ordinary actions can be placed on any deck size or Companion page. Older app releases and older names-only records cannot provide a full return.

Base Station, OSC and both MIDI inputs now live in **Connection** in Spectera Switch 1.10.0 or later. MIDI Learn stays with guitar and PFL assignments.
