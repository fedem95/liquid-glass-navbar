<p align="center"><img src="images/icon.png" width="128" alt=""></p>

# Liquid Glass Navbar

> An iOS 26 style tab bar for Home Assistant dashboards: a frosted glass bar with a glass lens that lifts off
> the selected tab, runs to the new one and sinks back into a pill.

Plain JavaScript in a single file, no build step, no external libraries. The visual editor is in Italian when the
Home Assistant frontend language is Italian, English otherwise. Reads the same route format as
[navbar-card](https://github.com/joseluis9595/lovelace-navbar-card), so an existing navbar-card configuration can be
moved over as it is.

<p align="center">
  <img src="images/bar-light.png" width="390" alt="The bar in light mode">
  <img src="images/bar-dark.png" width="390" alt="The bar in dark mode">
</p>

## What it does

- **The lens.** Touch a tab and the grey pill lifts into a clear glass lens, a little wider than the tab and taller
  than the bar. It runs to the new tab (farther tabs take longer), the icon and name inside it turn blue and are
  magnified, soft yellow and magenta fringes appear towards its rim, and it sinks back into a pill. The bar swells
  slightly while the lens is up.
- **Drag.** Hold and drag: the lens follows the finger, stretches past the ends of the bar like rubber and settles on
  the nearest tab when you let go.
- **Badges.** A number or a dot on a tab, counted from entities in a given state (for example the lights that are
  on), updated without redrawing the bar.
- **Menus.** A tab can open a glass menu that blooms out of it (for example a "More" tab with Settings, Energy…). A
  page opened from a menu keeps that tab selected.
- **Popups.** A tab can open a popup by hash (`#alex`, as Bubble Card uses); it stays selected while the popup is open.
- **People.** A person's picture instead of the icon, and items shown only to some users or only on phones or
  computers.
- **Computers.** On wide screens the bar can stay at the bottom or move to the left, vertical, with the lens running
  up and down; the dashboard makes room for it.
- **Same bar in every view.** One view holds the configuration, the others point at it with `from_view`. The lens is
  handed over between views, so it keeps running when the page changes.
- **Measured on iOS.** Height, distance from the bottom and side margins match the App Store tab bar on an iPhone
  (62 pt tall, 21 pt from the bottom, about 20 pt from the sides); the selected colour is the iOS system blue.

<p align="center">
  <img src="images/lens.png" width="390" alt="The lens lifted over a tab">
  <img src="images/menu.png" width="300" alt="The More menu">
</p>
<p align="center"><img src="images/desktop-left.png" width="700" alt="The bar on the left on a computer"></p>

## Installation

### HACS

1. HACS → ⋮ → **Custom repositories** → `https://github.com/fedem95/liquid-glass-navbar`, type **Dashboard**.
2. Install **Liquid Glass Navbar** and reload the browser (on the Home Assistant app: Settings → Companion app →
   Debugging → Reset frontend cache).

### Manual

Copy `liquid-glass-navbar.js` to `/config/www/liquid-glass-navbar/` and add it as a dashboard resource
(Settings → Dashboards → ⋮ → Resources), type **JavaScript module**:
`/local/liquid-glass-navbar/liquid-glass-navbar.js`.

## Setup

The bar belongs in the **footer** of a sections view (Edit dashboard → the footer area at the bottom of the view).
Put the full configuration in the footer of one view, for example `home`:

```yaml
type: custom:liquid-glass-navbar
routes:
  - icon: mdi:home-outline
    label: Home
    url: /lovelace/home
  - icon: mdi:floor-plan
    label: Rooms
    url: /lovelace/rooms
    badge:
      entities: [light.kitchen, light.living_room, light.bedroom]
      state: "on"
      mode: count
      color: var(--yellow-color)
  - icon: mdi:shield-outline
    label: Security
    url: /lovelace/security
    badge:
      entities: [binary_sensor.front_door, binary_sensor.garage_door]
      state: "on"
      mode: count
      color: var(--red-color)
  - label: Alex
    icon: mdi:account
    person: person.alex
    url: "#alex"
    visible_to: [Alex]
  - icon: mdi:dots-horizontal
    label: More
    tap_action:
      action: open-popup
    popup:
      - { icon: mdi:lightning-bolt, label: Energy, url: /lovelace/energy, show_on: mobile }
      - { icon: mdi:cog, label: Settings, url: /config/dashboard, visible_to: [Alex] }
      - { icon: mdi:pencil, label: Edit dashboard, tap_action: { action: open-edit-mode } }
desktop:
  position: left
```

and in the footer of every other view:

```yaml
type: custom:liquid-glass-navbar
from_view: home
```

Everything above can also be set from the **visual editor** (open the footer card of the view that holds the
configuration): look, computer layout, and a list of tabs with arrows to reorder them, each with its menu items. The
editor of a linked bar points you to the view that holds the configuration, and can make it independent.

## Options

| Option | Default | |
|---|---|---|
| `routes` | | The tabs (see below). Required unless `from_view` or `template` is set. |
| `from_view` | | Path of the view whose footer bar holds the configuration. Updated as soon as that view is saved. |
| `template` | | Name of a navbar-card template in the dashboard's `navbar-templates`. |
| `transparency` | `75` | Glass from 0 (frosted, almost opaque) to 100 (clear). |
| `speed` | `1` | Animation duration factor: higher is slower. |
| `selected_color` | iOS blue | Colour of the selected tab (`#007AFF` light, `#0A84FF` dark). |
| `max_width` | `420` | Largest width of the bottom bar, in px. |
| `mobile.show_labels` | `true` | Names under the icons on phones. |
| `desktop.position` | `bottom` | `bottom` or `left` on computers. |
| `desktop.min_width` | `768` | Screen width (px) from which the computer layout is used. |
| `desktop.show_labels` | `true` | Names under the icons on computers. |

### Now playing

With `now_playing` a mini player like the one of Apple Music slides in above the bar while music is playing at home:
cover, title, artist, play / pause and next. Set in YAML, in the view that holds the configuration:

```yaml
now_playing:
  tap_action: { action: navigate, navigation_path: /lovelace/music }
  players:
    - entity: media_player.living_room          # its Music Assistant player
      direct: media_player.soundbar             # the speaker itself, for music sent from a phone
      name: Soundbar
    - entity: media_player.bedroom
      name: Bedroom
```

| Key | Default | |
|---|---|---|
| `players` | | The speakers. `entity` is the Music Assistant player (or any media player), `name` is shown when more than one is playing. |
| `players[].direct` | | The speaker's own media player. Used, for title and buttons, when a phone plays on it directly. |
| `players[].direct_sources` | `[AirPlay]` | Values of its `source` attribute that mean "music from a phone". |
| `keep_minutes` | `5` | How long a paused song stays after Music Assistant goes idle. |
| `tap_action` | more info | What a tap on the song does. |

The buttons always reach whoever is sending the music: Music Assistant if it is playing, the speaker otherwise. When
several speakers play, the one started last is shown. While paused, it can be swiped away to either side; it comes back
when music plays again.

### Tabs and menu items

| Key | |
|---|---|
| `icon`, `label` | Icon and name. |
| `url` | Page to open (`/lovelace/home`), a popup hash (`#alex`) or an external address (`https://…`). |
| `tap_action` | `open-popup` (the tab's menu), `toggle-menu` (HA sidebar), `open-edit-mode`, `navigate`, `url`, `more-info`, `perform-action`. |
| `hold_action` | Same actions, on long press (for example `open-popup`). |
| `popup` | The items of the tab's menu, with the same keys. |
| `person` | A `person.` entity whose picture replaces the icon (tabs and menu items). |
| `visible_to` | User names that see the item (empty: everyone). |
| `show_on` | `mobile` or `desktop` (default: both). |
| `badge.entities` | Entities counted by the badge. |
| `badge.state` | State that counts, or several separated by commas (default `on`). |
| `badge.mode` | `count` (a number) or `dot`. |
| `badge.color` | Badge colour, e.g. `var(--red-color)`; the number is dark or white depending on it. |

A tab is selected when the current page is its `url` or a page below it, when its popup hash is open, or when the page
or popup was opened from its menu (a profile in a "More" menu keeps "More" selected while the profile is open).

## Coming from navbar-card

Change `type: custom:navbar-card` into `type: custom:liquid-glass-navbar`: routes, badges (`show`, `count`,
`color`), `hidden`, `selected`, `image`, popups, `tap_action`/`hold_action` and `[[[ JavaScript ]]]` templates (with
`states`, `user`, `hass`, `navbar`) keep working. `template: name` reads navbar-card's `navbar-templates`.

The visual editor of a bar that uses `template` has a button that imports it and turns the usual templates into plain
fields: lists of entities in a state become badges, `user.name != "X"` becomes `visible_to`, `navbar.isDesktop`
becomes `show_on`, a person's `entity_picture` becomes `person`, and `selected` templates on hashes or path prefixes
are no longer needed. Anything else is left as it is.

## Notes

- The glass is drawn with CSS `backdrop-filter`. Apple's lens also bends the content behind it; browsers can only do
  that in Chromium, not in Safari or the Home Assistant iPhone app, so the card does not try.
- In edit mode the bar is drawn inside the footer area instead of being pinned to the screen, so the edit overlay can
  be tapped.
- Needs a sections view, whose footer holds the bar. Tested on the Home Assistant iPhone app and in desktop browsers.

## License

MIT
