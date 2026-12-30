# Splash Manager design system ("A2")

The single source of truth for how every screen looks and behaves. The three files in
`docs/design/reference/` are the approved mockups (Today, Members, Settings > Pricing). They are
static HTML with inline styles: read them for exact structure, spacing and copy tone. Do not
copy their markup into the app; rebuild with our React components and the tokens below.

Character: calm, precise, trustworthy. Closer to Mercury or Stripe than to a consumer app.
Quiet surfaces, one accent, numbers that always carry context.

## 1. Color tokens

| Token | Hex | Use |
|---|---|---|
| `ground` | `#F7F9FA` | Page background |
| `surface` | `#FFFFFF` | Cards, inputs, sidebar search |
| `ink` | `#0E2233` | Primary text, headings, numbers |
| `ink-2` | `#33485A` | Secondary text, nav labels |
| `muted` | `#55697A` | Captions, table headers, hints (lowest text contrast allowed) |
| `border` | `#E3E9ED` | Card and layout borders |
| `border-strong` | `#CBD6DD` | Input and secondary-button borders |
| `hairline` | `#EEF2F4` | Table row dividers, nav hover |
| `accent` | `#0B5F63` | Primary button, links, active tab, progress |
| `accent-hover` | `#083F42` | Hover and active-nav text |
| `accent-soft` | `#E6F1F1` | Active nav background |
| `accent-row` | `#F1F7F7` | Selected table row, info callout |
| `accent-chart` | `#B9D6D8` | Past bars in charts |
| `success` | fg `#1F6B45` on bg `#E3F4EA` | Paid, open |
| `warning` | fg `#7A4F00` on bg `#FDF3DC` | Installments in progress, unsaved changes, counts |
| `danger` | fg `#9A2E1B` on bg `#FCE9E4` | Overdue, failed, destructive |
| `neutral` | fg `#33485A` on bg `#EEF2F4` | Inactive, not renewed |

Rules:
- Color carries status only. Never decorate with it. One accent per screen.
- Every text/background pair must meet WCAG AA (4.5:1; 3:1 for text 24px and up).
- Status is never color alone: always a text label beside or inside the badge.
- Light theme only for now. Keep the existing `.dark` variables compiling; do not design for dark yet.

## 2. Typography

- Headings and all large numbers: **Manrope** 600.
- Everything else: **Inter** 400 / 500 / 600.
- Self-host both with `@fontsource` packages. No requests to Google Fonts at runtime.
- All numbers use `font-variant-numeric: tabular-nums` (utility class `tabular-nums`).

| Role | Size / weight |
|---|---|
| Hero number (pool count) | 56 / Manrope 600, letter-spacing -0.03em |
| KPI number | 28 / Manrope 600 |
| Page title (`h1`) | 24 / Manrope 600, letter-spacing -0.01em |
| Section title (`h2`) | 16 / Manrope 600 (18 in a detail panel) |
| Body, table cells, buttons | 14 |
| Supporting text, table headers | 13 |
| Captions, counts, badges | 12 (never smaller) |

Sentence case everywhere. No all caps.

## 3. Space, shape, elevation

- 4px base. Common steps: 8, 12, 16, 20, 24, 40.
- Page padding: 28px top, 40px sides (16px on phones). Gap between cards: 20px.
- Card padding: 24px (20px for KPI cards).
- Radius: 8px controls and nav rows, 12px cards, 10px badges.
- No shadows on cards. Depth comes from a 1px `border` on `surface` over `ground`.
  Shadows are reserved for things that float: menus, dialogs, toasts.

## 4. Layout: the app shell

**Two workspaces, never mixed.** The product has two signed-in places, and each has its own
shell, header and menu:

| Workspace | Who | Header shows | Address |
|---|---|---|---|
| Venderly admin | Venderly staff only | "Venderly" | `/platform/...` |
| Club dashboard | A club's admins and staff | That club's name | everything else |

A page belongs to exactly one of them. A club name never appears on a Venderly page, and a club
admin never sees a link, label or menu item from the Venderly workspace. The rules below
describe the club dashboard's shell; the Venderly shell uses the same frame with its own menu.

- Left sidebar, 232 to 256px: club and season switcher, search (opens the command palette,
  shortcut Cmd/Ctrl+K), grouped navigation with counts, signed-in user and role pinned to the bottom.
- Navigation groups, in order: **Pool** (Today, Check-in, Members, Guest passes),
  **Money** (Payments, Installments, Parties), **Club** (Reports, Staff, Settings).
  Hide items the role cannot use. Nothing from the Venderly workspace appears in this menu; a
  Venderly admin reaches it from their user menu.
- Main column: page header (title on the left, at most two actions on the right), then content.
- Below 900px the sidebar collapses to a menu button and a slide-over. Everything works at 375px:
  toolbars wrap, tables scroll sideways inside their card, side panels become full-screen sheets.

## 5. Components

- **Buttons**: height 44px. Primary = `accent` fill, white text, 600. Secondary = `surface` with
  `border-strong`. One primary action per view. Labels start with a verb ("Check in a member",
  "Save changes"); never "OK" or "Submit".
- **Filter chips**: height 36px, secondary style.
- **Inputs**: height 44px, visible label above, hint below in 12px `muted`. Placeholders are for
  format hints only. Validate on blur, clear the error as soon as the user types.
- **Badges**: 12px / 500, status fg on status bg, 10px radius.
- **Tabs (saved views)**: text tabs with counts; active = `accent-hover` text, 600, 2px `accent` underline.
- **Tables**: header 13px / 500 `muted`; rows 14px with `hairline` dividers and 13px vertical
  padding; money and counts right-aligned or in a tabular column; row hover `hairline`, selected
  `accent-row`; first column is the record name and opens it. Selecting rows reveals bulk actions.
- **Detail panel**: clicking a row opens the record beside the list (sheet on small screens)
  with its key facts and the one action most likely needed. The list stays visible.
- **KPI card**: label, number, then one line of context (a comparison, a breakdown or a progress
  bar). A number without context is not allowed.
- **Work queue ("Needs review")**: each item = what it is, one line of detail, one action link.
- **Settings pages**: grouped cards; where a setting changes what members pay, show a live worked
  example beside the form; a sticky footer shows unsaved-change count, who last saved and when,
  a history link, then Discard and Save changes.
- **Charts**: Recharts, `accent` for now, `accent-chart` for past, dashed outline for expected.
  Always a one-line plain-language caption and an accessible text summary.

## 6. States every screen must have

- **Loading**: nothing under 100ms, inline spinner up to 1s, skeletons shaped like the content beyond.
- **Empty**: say what will appear here and offer the action that creates the first item.
- **Filtered to zero**: say no results match and offer "Clear filters".
- **Error**: what happened, in plain words, never blaming the user, with a Retry or next step.
- **Success**: a quiet toast; never a blocking dialog.
- **Destructive actions**: confirm in a dialog that names the thing being removed.

## 7. Accessibility and interaction

- Everything reachable and operable by keyboard; visible focus ring (2px `accent`, 2px offset).
- Dialogs and sheets trap focus and return it on close.
- Real elements: `button`, `a`, `label` + `input`, `table` with `th scope`. No click handlers on divs.
- Icon-only buttons have an `aria-label` and a tooltip.
- Touch targets at least 44px.
- Motion: 150 to 200ms ease-out, opacity and transform only. Honor `prefers-reduced-motion`.

## 8. Voice

Plain, short, specific. "4 installments overdue", not "Attention required". Dates as "Jun 12",
times as "1:42 pm", money as "$1,240" (cents only when they matter).
