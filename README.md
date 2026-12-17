# Spectera Switch Companion module

Control Guitar Switching, multi-pack PFL Follow and Pack Spares in
[Spectera Switch for macOS](https://petefealey.gumroad.com/l/hlitnrh) from
Bitfocus Companion. Requires **Companion 5.1+**
([API 2.2](https://companion.free/for-developers/module-development/api-changes/v2.2/)).
Spectera Switch **1.10.0+** is recommended for all controls, including full pack
returns. Guitar MIDI needs app 1.7.1+; the initial controls need app 1.7.0+.
Release 1.6.2 does not include the API.

The module is free and MIT licensed. The separately purchased Mac app must stay
open and performs the Spectera hardware operations. This module connects to the
app's local HTTP API, not directly to a Sennheiser Base Station.

## Installation

**Catalogue status: repository requested; awaiting Bitfocus review.** Until
Bitfocus approves a release, import `petefealey-specteraswitch-0.1.6.tgz` from
the module's [GitHub releases](https://github.com/peterfealey/companion-module-petefealey-specteraswitch/releases)
using Companion's **Modules** page, then add **Pete Fealey: Spectera Switch**
in Connections. See [Bitfocus's package installation guidance](https://companion.free/for-developers/module-development/module-lifecycle/module-packaging/).

For development, extract the package into a custom modules folder. In the
Companion launcher, open the cog → Advanced Settings → Developer, select the
parent folder and enable Developer Modules. Choose the dev version when adding
the connection. The generated `pkg` folder can be selected as the parent folder.

App 1.7.2 and module 0.1.2 default to control port **8091**. Existing saved ports are retained; when upgrading, check the port matches in both places. If an older connection uses 8090 and conflicts with Companion’s web interface, change both to 8091 and start Companion Control.

[Connection setup, controls and feedback](companion/HELP.md) · [Complete API](API.md)

## Stream Deck spare keys

Place **Spares — Source row** presets across the upper row(s) and your chosen **Spares — Destination row** presets below. Press a source, then a spare: the second press confirms replacement, including settings, routing and guitar/PFL assignments. No fixed source/spare pair is needed on each destination key. It works with the existing 1.7.2 Mac app.

For small decks, **Spares — Compact controls** provides Previous/Next source, a selected-source display that clears on press, and status. The selected-source preset also supplies dial rotation actions. Selection survives Companion page changes and clears after an attempted transfer or connection loss. Each Companion connection owns its selection; use separate connections for independent operators.

See the [layout guide](STREAM-DECK-LAYOUTS.md) for Mini, 15-key/MK.2, Neo, +, XL, Studio, Mobile/web and controls without displays. Presets are movable buttons, not a fixed-size page or an automatically detected surface layout. Existing explicit Prepare/Confirm buttons continue to work.

## Build

Use Node 22.22+ in the Node 22 series, or Node 26.13+ in the Node 26 series.
The standalone catalogue repository uses Yarn 4.18.1, as required by Bitfocus's
build workflow. Enable Corepack before using the pinned Yarn version.

```sh
corepack enable
yarn install --immutable
yarn test
yarn check
yarn package
TEST_PACKAGED_MODULE=1 yarn test
```

The `.tgz` includes bundled dependencies and notices. Both source and package
use MIT, and packaging enforces Bitfocus's dependency licence checks. See
[LICENSE](LICENSE). This licence covers the module and its documentation; it
does not change the separate Spectera Switch application's licence.

Tests use the real module class and SDK with an isolated host and mock HTTP app. They verify actions, presets, feedback, lost connections, stale readback, token handling and spare confirmation. No production hardware or Keychain is used. Physical Stream Deck/Spectera validation remains separate from these tests.

The pinned Bitfocus build tool needs a small tar 8 compatibility adjustment to
write the archive using its file option. `scripts/prepare-tools.mjs` applies this
during build, including in Bitfocus's workflow, and fails if its expected
implementation changes. The tar resolution avoids the older archive parser
advisories and is not included in the runtime module. No licence checks are bypassed.

## Support

Use [GitHub issues](https://github.com/peterfealey/companion-module-petefealey-specteraswitch/issues)
for module bugs and [Spectera Switch support](https://peterfealey.co.uk/support)
for the Mac app. Include app/module/Companion versions and reproduction steps;
remove tokens, passwords and private show data from reports.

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
