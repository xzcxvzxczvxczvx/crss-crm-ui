# CRSS CRM UI — Design Tokens (measured from Twenty CRM)

Every value below was **measured** from the Twenty CRM source so this app's appearance can be
re-implemented 1:1 **without copying any Twenty code, CSS, or components** (Twenty is AGPL). Only the
numbers/look were measured; the implementation in `src/styles/theme.css` is original.

- **Reference source:** `crss-twenty`
- **Reference commit:** `c7cd7b78f7852574bea4ca7ff3b29dd0bb1713a5`
  (`c7cd7b78 Add campaign, message list, suppression and unsubscribe topic tools (#33179)`)
- **Font (used directly, MIT):** Inter (`@fontsource/inter`), DM Mono for code.
- **Icons (used directly, MIT):** `@tabler/icons-react`.

Twenty expresses nearly all colors in `color(display-p3 r g b [/ a])` form (P3 gamut). We keep the
exact P3 values so the rendered color matches on a P3 display; where Twenty used hex/rgba (shadows,
some transparents) we keep those literally.

Paths below are relative to the Twenty repo root.

---

## 1. Colors — theme tokens (light / dark)

Source: `packages/twenty-ui/src/theme/constants/ThemeLight.ts`, `ThemeDark.ts`.

### Backgrounds (`background.*`)
| token | light | dark |
|---|---|---|
| primary | `color(display-p3 1 1 1)` | `color(display-p3 0.09 0.09 0.09)` |
| secondary | `color(display-p3 0.988 0.988 0.988)` | `color(display-p3 0.106 0.106 0.106)` |
| tertiary | `color(display-p3 0.945 0.945 0.945)` | `color(display-p3 0.114 0.114 0.114)` |
| quaternary | `color(display-p3 0.922 0.922 0.922)` | `color(display-p3 0.133 0.133 0.133)` |
| primaryInverted | `color(display-p3 0.2 0.2 0.2)` | `color(display-p3 0.922 0.922 0.922)` |
| primaryInvertedHover | `color(display-p3 0.4 0.4 0.4)` | `color(display-p3 0.702 0.702 0.702)` |
| danger | `color(display-p3 0.985 0.925 0.925)` | `color(display-p3 0.211 0.081 0.099)` |
| transparent.strong | `color(display-p3 0 0 0 / 0.161)` | `color(display-p3 1 1 1 / 0.141)` |
| transparent.medium | `color(display-p3 0 0 0 / 0.078)` | `color(display-p3 1 1 1 / 0.102)` |
| transparent.light | `color(display-p3 0 0 0 / 0.039)` | `color(display-p3 1 1 1 / 0.059)` |
| transparent.lighter | `color(display-p3 0 0 0 / 0.02)` | `color(display-p3 1 1 1 / 0.031)` |
| transparent.primary | `color(display-p3 1 1 1 / 0.5)` | `color(display-p3 0 0 0 / 0.5)` |
| overlayPrimary (backdrop) | `color(display-p3 0 0 0 / 0.722)` | `rgba(0,0,0,0.72)` |

### Font colors (`font.color.*`)
| token | light | dark |
|---|---|---|
| primary | `color(display-p3 0.2 0.2 0.2)` | `color(display-p3 0.922 0.922 0.922)` |
| secondary | `color(display-p3 0.4 0.4 0.4)` | `color(display-p3 0.702 0.702 0.702)` |
| tertiary | `color(display-p3 0.6 0.6 0.6)` | `color(display-p3 0.506 0.506 0.506)` |
| light | `color(display-p3 0.702 0.702 0.702)` | `color(display-p3 0.4 0.4 0.4)` |
| extraLight | `color(display-p3 0.8 0.8 0.8)` | `color(display-p3 0.298 0.298 0.298)` |
| inverted | `color(display-p3 1 1 1)` | `color(display-p3 0.09 0.09 0.09)` |
| danger | `color(display-p3 0.83 0.329 0.324)` | same |

### Border colors (`border.color.*`)
| token | light | dark |
|---|---|---|
| strong | `color(display-p3 0.839 0.839 0.839)` | `color(display-p3 0.282 0.282 0.282)` |
| medium | `color(display-p3 0.922 0.922 0.922)` | `color(display-p3 0.133 0.133 0.133)` |
| light | `color(display-p3 0.945 0.945 0.945)` | `color(display-p3 0.114 0.114 0.114)` |
| blue | `color(display-p3 0.685 0.74 0.957)` | `color(display-p3 0.245 0.309 0.575)` |
| danger | `color(display-p3 0.984 0.812 0.811)` | `color(display-p3 0.348 0.11 0.142)` |

### Accent / blue (`accent.*`)
| token | light | dark |
|---|---|---|
| primary | `color(display-p3 0.831 0.87 1)` | `color(display-p3 0.163 0.22 0.439)` |
| secondary | `color(display-p3 0.831 0.87 1)` | `color(display-p3 0.163 0.22 0.439)` |
| tertiary | `color(display-p3 0.933 0.948 0.992)` | `color(display-p3 0.105 0.141 0.275)` |
| quaternary | `color(display-p3 0.971 0.977 0.998)` | `color(display-p3 0.081 0.089 0.144)` |
| accent9 (base blue) | `color(display-p3 0.276 0.384 0.837)` | `color(display-p3 0.276 0.384 0.837)` |
| accent10 (hover) | `color(display-p3 0.234 0.343 0.801)` | `color(display-p3 0.354 0.445 0.866)` |
| accent11 (link text) | `color(display-p3 0.256 0.354 0.755)` | `color(display-p3 0.63 0.69 1)` |

### Named solids (`color.<hue>`) — subset used for status chips
`blue 0.276 0.384 0.837`, `green 0.332 0.634 0.442`, `red 0.83 0.329 0.324`,
`orange 0.9 0.45 0.2`, `yellow 1 0.92 0.22`, `gray 0.6 0.6 0.6` (dark gray `0.298 0.298 0.298`).

### Tag palette (`tag.text.*` / `tag.background.*`) — source lines ThemeLight.ts:226–291 / ThemeDark.ts:227–292
e.g. light `tag.text.blue 0.256 0.354 0.755` / `tag.background.blue 0.933 0.948 0.992`;
`tag.text.red 0.744 0.234 0.222` / `tag.background.red 0.985 0.925 0.925`.

---

## 2. Typography

Source: `packages/twenty-ui/src/theme/constants/ThemeLight.ts` (`font`, lines 176–202).

- **family:** `'Inter, sans-serif'`; monospace (`code.font.family`): `'DM Mono'`.
- **size (rem → px @16):** xxs `0.625rem` (10px), xs `0.85rem` (13.6px), sm `0.92rem` (14.72px),
  md `1rem` (16px), lg `1.23rem` (19.68px), xl `1.54rem` (24.64px), xxl `1.85rem` (29.6px).
- **weight:** regular `400`, medium `500`, semiBold `600`.
- **lineHeight (`text.lineHeight`):** lg `1.5`, md `1.1`.

---

## 3. Spacing

Source: `packages/twenty-ui/src/theme/internal/themeSpacing.ts`; base unit
`spacingMultiplicator: 4` (`ThemeCommon.ts:67`). `spacing(n) = n × 4px`.
Used: 0.5=2px, 1=4px, 1.5=6px, 2=8px, 3=12px, 4=16px, 6=24px, 7=28px, 8=32px.
`betweenSiblingsGap: 2px` (`ThemeCommon.ts:69`).

---

## 4. Border radius

Source: `ThemeLight.ts:150–162` (`border.radius`).
xs `2px`, sm `4px`, md `8px`, lg `16px`, xl `20px`, xxl `40px`, pill `999px`, rounded `100%`.

---

## 5. Shadows

Source: `ThemeLight.ts:164–175` / `ThemeDark.ts:165–176` (`boxShadow`).
- **light:** `0px 2px 4px 0px color(display-p3 0 0 0 / 0.039), 0px 0px 4px 0px color(display-p3 0 0 0 / 0.078)`
  (dark: `rgba(0,0,0,0.04)` / `rgba(0,0,0,0.08)`)
- **strong:** `2px 4px 16px 0px color(display-p3 0 0 0 / 0.161), 0px 2px 4px 0px color(display-p3 0 0 0 / 0.078)`
  (dark rgba equivalents)
- **sidebar:** `-4px 4px 4px 0px rgba(0,0,0,0.005)` (dark `0.03`).

---

## 6. Layout dimensions

| dimension | value | source |
|---|---|---|
| left nav sidebar width (default) | `220px` (min 180 / max 350) | `.../navigation-drawer/constants/NavigationDrawerConstraints.ts` |
| nav collapsed width | `48px` | `NavigationDrawerCollapsedWidth.ts` |
| record table row height | `32px` (renders at +1px border = 33px) | `.../record-table/constants/RecordTableRowHeight.ts` |
| record show side panel width | `500px` (`sidePanelWidth`) | `ThemeCommon.ts:75` |
| icon sizes | sm `14`, md `16`, lg `20`, xl `24`; stroke sm 1.6 / md 2 / lg 2.5 | `ThemeLight.ts:6–17` |
| table cell padding & margin | `8px` each; checkbox col `32px` | `ThemeLight.ts:70–74` (`table`) |
| button height | default `32px` (spacing 8); sm `24px` (spacing 6) | `Button.module.scss` |
| dropdown items max-height | `176px` | `DropdownMenuItemsContainerMaxHeight.ts` |

---

## 7. Component states (re-implemented in `src/styles/app.css`)

### Left nav item — `.../navigation-drawer/components/NavigationDrawerItem.tsx` (StyledItem 55–129)
- bg: default transparent; hover & active `background.transparent.light`.
- text: default `font.color.secondary`; hover/active `font.color.primary`.
- icon: `font.color.tertiary` default, `font.color.primary` active.
- border `1px solid transparent`; radius `md` (8px); height expanded `spacing(7)` = 28px;
  padding `spacing(1)` (4px); font-size md, weight medium. Focus `outline 2px solid accent9, offset -2px`.

### Table row / cell — `RecordTableRowHeight.ts`, `table` tokens
- row height 32px (+1px border); hover row bg `background.transparent.light`;
  cell horizontal padding `8px`; checkbox column `32px`.

### Buttons — `packages/twenty-ui/src/primitives/input/Button/Button.module.scss`
- default: bg `background.transparent.lighter`, border `background.transparent.light`,
  color `font.color.secondary`, hover `background.tertiary`, active `background.quaternary`;
  height 32px, radius md, padding-inline `spacing(2)`, weight medium.
- solid: bg `background.primaryInverted`, border `background.transparent.strong`,
  color `font.color.inverted`, hover `background.primaryInvertedHover`.
- disabled `opacity 0.5`; transition `background 0.1s ease`.

### Dropdown / overlay — `.../overlay/components/OverlayContainer.tsx`
- bg `background.transparent.primary` + `backdrop-filter: blur.medium`; border `1px solid border.color.medium`;
  radius md; box-shadow `strong`; `overflow hidden`.

### Chips / tags — `packages/twenty-ui/src/primitives/data-display/Chip/Chip.module.scss`
- padding start/end `spacing(1)` (4px); height sm `20px`, md `24px`; gap `spacing(1)`;
  radius `sm-round` (4px), round shape → `pill` (999px); soft variant bg `background.transparent.light`.
- status tags use `tag.text.<hue>` / `tag.background.<hue>`.

---

## Mapping to our CSS variables

All tokens live as `--t-*` CSS custom properties in `src/styles/theme.css`, split into
`:root[data-theme='light']` and `:root[data-theme='dark']`. Component rules in `src/styles/app.css`
consume only these variables, mirroring Twenty's own `--t-*` generated-variable approach (names chosen
to parallel Twenty's token paths; the definitions are our own re-implementation).
