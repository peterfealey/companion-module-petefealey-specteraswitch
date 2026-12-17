# Stream Deck layouts for Pack Spares

Module **0.1.4**, Companion **5.1+**, Spectera Switch **1.8.0** (existing spare presets also work with 1.7.2). These are arrangements of the module's movable Companion presets, not Elgato `.streamDeckProfile` files. Companion owns the surface and page layout; the module does not detect or resize hardware automatically.

## Same operation on every layout

Select a source, then press a destination spare. **The destination press performs the replacement**, including settings, routing and guitar/PFL assignments, after the app checks the exact pair. The source shows SELECTED; armed destination keys show both pack names. A source can be a failed/offline pack if it is still paired and its settings remain readable. The destination must be connected, unused and compatible.

Drag the intended sources from **Spares — Source row**, and only the intended spares from **Spares — Destination row**. Every discovered pack has both presets; membership in the preset list does not imply that it is an unused spare.

For overflow, use additional Companion pages and its internal page-navigation actions. The chosen source survives page changes. Put **Selected source / clear** on each page, or read the source and destination names on an armed spare key. Pressing the selected-source display clears it. Keep short, distinct pack names for readable keys.

## Suggested arrangements

| Surface | Arrangement |
| --- | --- |
| Studio, two rows of 16 keys | Sources across the top, destination spares across the bottom. Reserve lower keys for selected-source/clear, status and page navigation if needed. Source browsing can use an encoder. |
| XL, four rows of eight keys | Sources across the upper rows, spares below, remaining keys for status, clear and pages. |
| Original / MK.2, three rows of five keys | Sources on top; additional sources and status/clear in the middle; destination spares below. |
| Mini, two rows of three keys | Top: Previous source / Selected source–clear / Next source. Bottom: Spare 1 / Spare 2 / Status or page navigation. This browses any number of sources using three keys. |
| Neo or +, two rows of four LCD keys | Top: Previous source / Selected source–clear / Next source / Status. Bottom: destination spares, reserving a key for pages if needed. The + can move source browsing to a dial. |
| Mobile, web buttons or another grid | Arrange the same presets to the actual grid exposed by Companion. Use compact browsing for small grids and multiple source rows for larger ones. Mobile's route into Companion depends on the host's Elgato/Companion setup. |
| Pedal / keys without displays | Use a visible Companion web button page for selected source and status. Previous / Next / a deliberately configured spare can fit three controls; the destination pedal performs replacement. A deck with displays is preferable for selecting between several spares. |

The core key counts/layouts are documented by [Elgato](https://docs.elgato.com/stream-deck/profiles/getting-started/); the module uses neither pixel coordinates nor a fixed key count. Newer models, including + XL, can use the same presets **when recognised by the installed Companion/Elgato integration**. Select the arrangement for the grid it exposes; recognition of new USB models belongs to Companion, not this module.

### Mini example

```text
┌────────────┬──────────────────┬────────────┐
│ PREVIOUS   │ SELECTED SOURCE  │ NEXT       │
│ SOURCE     │ press to clear   │ SOURCE     │
├────────────┼──────────────────┼────────────┤
│ SPARE 1    │ SPARE 2          │ STATUS     │
└────────────┴──────────────────┴────────────┘
```

Choosing a source does not start a transfer. After an attempt, including a failed or uncertain one, select a source again before another transfer. Incomplete changes use the existing recovery plan and **Retry incomplete replacement** after inspecting the app; they are not automatically replayed.

## Dials and special controls

The **Selected source / clear** preset contains rotate-left/right actions. On + or Studio, enable **Rotary Actions** in Companion, map the preset to an encoder control, and turn to browse sources. Press to clear. All replacement actions stay on explicit destination keys; rotation never writes hardware.

For Neo, use its eight LCD keys for pack controls; Companion exposes its extra controls separately and does not draw into the centre Infobar. On Studio, Companion's encoder positions occupy the outside columns, so put the pack row on the actual LCD keys. On +, touch-strip gestures have different press/rotation behaviour; use physical LCD keys for destination replacement. These distinctions are covered in [Bitfocus's surface guide](https://companion.free/user-guide/v4.2/surfaces/elgato-streamdeck/).

Direct USB control is Bitfocus's preferred setup. If using Elgato software, configure the [Companion plugin](https://companion.free/user-guide/v4.2/surfaces/elgato-plugin/) and map its buttons to the appropriate Companion page.

## More than one deck

Selection is per **Companion connection**, not per physical surface. Two decks using the same connection share a selection, which is useful when mirroring controls. For independent operators, add one Spectera Switch connection per operator and drag each connection's own presets. The Mac app still serializes all hardware changes, so simultaneous replacements cannot proceed together.

The module has automated tests with mock app responses. Physical device recognition, encoder mapping and the final chosen layout should be checked on the actual surface before use.

## Pack names (Spectera Switch 1.8.0 or later)

Choose **Pack Names** in the Mac app’s Pack Spares tool, or use **Spares: set pack naming preference**. The choice is saved and applies to replacements from both the app and Companion:

- **Copy Source Name** (default): the spare takes the source name.
- **Keep Spare Name**: both names stay unchanged.
- **Source Name with `*`**: the spare takes the source name with a trailing `*`; long names are shortened to fit 16 characters. An existing trailing `*` is not repeated.
- **Swap Pack Names**: the spare takes the source name; the source takes the spare’s old name.

The Mac preview shows both resulting names. **Previous Pack Names → Restore Names** restores names only, leaving routing, levels and app assignments in place. Records survive an app restart. Resolve an incomplete replacement before restoring names, and restore newer changes to the same packs first. A newer name entered outside the app is never overwritten.

Companion’s **Spares: restore previous names** action targets a specific saved record; select that record and enable its confirmation checkbox. It does not automatically target a different replacement later. State variables expose `spare_naming_mode`, `spare_name_restore_status`, `spare_name_restores_json` and the prepared replacement’s final names. Existing source/destination presets continue to work.
