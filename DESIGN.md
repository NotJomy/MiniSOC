---
name: MiniSOC
description: A sober control room that tells one attack at a time
colors:
  background: "#211d19"
  sidebar: "#191613"
  surface: "#2b2621"
  foreground: "#f1ebe0"
  muted-foreground: "#bdb2a2"
  border: "#443d35"
  input: "#857a6c"
  primary: "#ece3d3"
  primary-foreground: "#1d1916"
  destructive: "#ff8577"
  severity-critical: "#f0483e"
  severity-high: "#f9a65a"
  severity-medium: "#f5e08c"
  severity-low: "#5f9fd0"
  severity-info: "#b3aca2"
typography:
  body:
    fontFamily: "Atkinson Hyperlegible Next, sans-serif"
  data:
    fontFamily: "Atkinson Hyperlegible Mono, monospace"
rounded:
  lg: "4px"
components:
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.primary-foreground}"
    rounded: "{rounded.lg}"
---

# Design System: MiniSOC

What to respect when adding or changing a screen. The values live in `src/app/globals.css`; product constraints are in PRODUCT.md.

## Overview

**Creative North Star: "The sober control room"**

A quiet, warm and dark room where the only bright things are the ones that need attention. The centre is the attack, told in order (scan, failed logins, access), not a wall of counters.

## Colors

- **Neutrals** are warm browns and creams. The main action is cream (`primary`), never a hue.
- **Severity** colors are the only saturated ones, and mean nothing else. They were chosen to stay apart with color blindness.
- `border` separates. `input` outlines controls, because it needs 3:1 against the background.

**The Severity Rule.** A saturated color on screen is a severity (`destructive`, for errors, is the only exception), and its name is always written beside it.

**The Critical Rule.** Only critical is a filled chip. The other levels are a small mark and a word.

## Typography

- **Atkinson Hyperlegible Next** for everything that is read. It was designed to tell similar characters apart (0/O, 1/l/I).
- **Atkinson Hyperlegible Mono** for what is compared character by character: addresses, times, ports, tokens.
- Labels are written like sentences: no capitals, no letter spacing, no small text above titles.

## Layout

- Side navigation from 768 px; above the content on phones.
- What needs attention first, totals after.
- Sections are separated by space and a title, and rows by a line. No cards around sections.

**The Own Width Rule.** A table follows its own width, not that of the screen: its rows stack below 46rem (`stacked:` and `tabular:` variants). A control must never end up out of sight on the side.

## Elevation & Depth

Flat. Only the menu, which floats over the page, has a shadow. No gradients, glows or transparency effects.

## Shapes

One radius, 4 px. Dashed outlines mean "not yet": the attack a first visit is about to run.

## Components

- **Attack strip** (`attack-strip.tsx`): one cell per event, grouped by step. A large attack uses one cell per interval, and says how long it is.
- **Table** (`data-table.tsx`): the only table for data. Keeps its roles when its rows stack.
- **Run menu** (`simulate-menu.tsx`): each attack says what to expect before it is run.
- **Buttons**: one primary per screen; the rest are outlined.
- **Focus**: a 2 px cream outline on everything that can be focused.

## Do's and Don'ts

- **Do** say the real state: loading, live, not updating since, empty and failed are different texts.
- **Do** link the numbers and addresses of the Overview to the rows behind them.
- **Do** write times with `src/lib/time.ts`: 24 hours, and the day when it may not be today.
- **Do** give the main controls 44 px on phones, and never less than 24 px anywhere.
- **Don't** add a second accent color, or use a severity color for decoration.
- **Don't** claim more than the data proves: "signed in after failed logins" is not "got in".
- **Don't** use a grid of equal number cards.
- **Don't** animate anything but the arrival of a new attack, and not with reduced motion.
