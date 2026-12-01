# Mayan Office

A theme for Claude Code: a 16-bit Maya and Aztec office, lit by torchlight, that gets to work while Claude does.

![The office at work](art/preview-working.svg)

- **The staff work while Claude works.** A quetzal-feathered warrior takes calls and writes. A scribe types. Women in huipil and corte file papers, write on the whiteboard, carry cups from the water cooler and walk papers across the office. When Claude stops, the office settles down.
- **The office itself** has Kukulkan serpent pillars, carved glyph tablets, stone statues, a sun-dial clock and a pyramid under the stars in the window. Torchlight flickers over it all.
- **Messages appear on carved stone tablets**: your messages on cochineal red, Claude's replies on deep jade. Everything is in a dark earth-and-jade palette.
- **Sounds:** a short jaguar-flute call when you send a message, and a soft mystical chime when a long task (over a minute) finishes.

The animated office and lighting show in the Claude desktop app. In a terminal, you get the colors, message style and sounds.

## Install

At the prompt of a Claude Code terminal session:

```
/plugin install mayan-office --marketplace ProfessorAwe/mayan-office
```

Answer `y` to add the marketplace, then press Enter to install it for your user account. It's active right away, and in every session after that.

From a shell:

```
claude plugin install mayan-office --marketplace ProfessorAwe/mayan-office
```

In the desktop app, where `/plugin` doesn't run: click **+** next to the prompt box, then **Plugins**, **Add marketplace** with `ProfessorAwe/mayan-office`, then **Add plugin**.

To remove it:

```
claude plugin uninstall mayan-office
```

## Changing the art

All the pixel art comes from one script, `art/build-scene.mjs`. To change the art, edit that script, run `node art/build-scene.mjs` to rebuild `hooks/scene.ts` and the preview images, then run `/reload-plugins` in Claude Code. The scene has to stay under 131,072 characters; the script prints the size each time it runs.

## License

MIT. See [LICENSE](LICENSE).
