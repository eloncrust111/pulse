# Pulse design

Pulse is a phone app for one college basketball player (#11, Portland) who has celiac. She logs food, water, sleep, training and how her body feels, and sees whether she is fueled for practice and games. She opens it many times a day, often in a hurry between class and practice.

Character: warm, quick, a little playful. It feels like a teammate who keeps track for you, not a medical chart.

## Rules that do not change
- Keep the confetti, the food emoji in fun spots, the face-emoji rating pickers and the Brick line icon.
- Wording, features and layout change only when she asks. Bug fixes don't restyle anything.
- The app icon stays as it is.
- Her number (from her profile) appears on the welcome intro.
- A refresh or fresh open starts every screen at the top. Normal use keeps each screen's scroll spot.

## Color
- Two modes, dark and light, plus System. Every color comes from CSS variables in `look.css`; never hard-code a color in a screen.
- Surfaces: `--bg` page, `--card` cards, `--lav-3` raised controls, `--lav-2` tracks and dividers, `--line` hairlines.
- Text: `--text`, `--text-2` (secondary), `--muted`.
- Accent: `--purple-3` fills with white text (contrast 4.5:1 or more), `--accent-ink` for accent text, icons and rings on the page.
- Categories have fixed colors (`--k-food`, `--k-water`, `--k-sleep` ...) and macros use `--p`, `--c`, `--f`. Category colors mean the same thing on every screen.
- Customize can change accent, dark tone, light tint, category and calendar colors. Anything new must read those variables so her choices carry through.

## Styles
A style restyles the whole app: colors, cards, tabs, the + button and the intro. Set with `data-style` on `<html>`.
- Default: the current Portland purple look.
- Courtside (`court`) is the default: court touches in her theme colors (purple by default). Arena (`arena`) and Jersey (`jersey`) bring their own colors. Plain (`plain`) has no court touches. Picked in Customize > Theme > Style; compare at `dev/theme-options.html`.
- The Jersey color theme (Portland purple background, white in light mode) works with Courtside or Plain.
A new style must cover dark and light, keep 4.5:1 text contrast, and leave category colors alone.

## Type
- Geist, weights 400 and 500 (600 for rare emphasis). Sentence case. Numbers use tabular figures.
- Sizes: page title 28, card title 16, body 15, secondary 13, smallest 11. Nothing below 11px.
- Text size setting (Smaller to Largest) zooms the app, capped so a 320px phone never overflows.

## Spacing and shape
- 4px grid. Cards: 20px padding, 12px apart, 16px side margin.
- Corners: `--r-card` (Sharp 3, Soft 16, Round 22). Inner corners are smaller than outer ones.
- Tap targets aim for 44px; nothing under 32px. The floating tab bar and + button never cover something you can't scroll clear of.

## Motion
- Things you press give a little (scale .97 to .98, 120ms). Tabs slide; cards grow in once.
- The welcome intro (Court): court lines draw in around her greeting, which is the focus; her number sits faint behind it. No ball, no logo before it. 1.7s (2.4s the first time), tap to skip.
- Under reduced motion: no confetti, no bouncing, no scaling; everything still shows.

## Checking
- Check every change at 375x667 dark and 320x568 light.
- `tools/design-check.js` flags tap targets under 32px, text under 11px, low contrast and sideways overflow. Paste it into the console on any screen.
