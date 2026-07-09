# Fluffy Planet Quest

A relaxed, mobile-first 3D browser adventure built with React, Three.js, WebGL, and Font Awesome. Guide a fluffy little explorer across tiny pastel worlds, perform five tactile rituals, awaken each planet's Memory Seed, and carry its memory into a new constellation.

## What makes each journey different

- Eight planet archetypes—garden, ocean, crystal, cloud, autumn, moon, candy, and aurora—with their own palettes, names, quest language, scenery, and deterministic layouts.
- A discovery-first generator that remembers completed archetypes, avoids consecutive repeats, and shows every world family before cycling.
- Five distinct ritual mechanics on every planet: grow a blossom, polish a crystal, gather roaming star motes, ring a timed chime, and wake a lantern with two nearby hops.
- A deliberate finale: completing the rituals reveals a signature 3D Memory Seed at the portal, but the player must travel back and choose to depart.
- A Constellation Journal, persistent Memory Seeds, autosave, checksum-protected transfer codes, and migration from the original save format.
- An authored fluffy hero, layered ethereal sky, readable navigation cues, responsive ritual HUD, procedural spatial sound, and gentle game-feel feedback.

## Controls

Desktop:

- `WASD` or arrow keys — wander
- Mouse drag — look around
- `Space` — hop
- `E` — perform a ritual or enter the Memory Gate
- `Shift` — boost while exploring
- `F` — toggle fullscreen

Touch:

- Press and hold anywhere in the world — wander toward that screen direction
- Double-tap — hop
- Action button — boost, perform the nearby ritual, or enter the Memory Gate

## Development

```bash
npm install
npm run dev
```

Verification and production preview:

```bash
npm test
npm run build
npm run preview
```

## Generated signature assets

- `public/assets/images/fluffy-memory-sky.webp` — generated sky plate, optimized for the web.
- `public/assets/models/memory-seed/memory-seed.glb` — generated Memory Seed relic, mesh/texture optimized and loaded only when a planet is complete.

Both assets are bundled locally; the shipped game makes no runtime generation or external asset API calls. Sound is synthesized at runtime with the Web Audio API.

## Acknowledgment

This project was created and iterated with Codex and GPT-5.5 x-high from an original prompt for a relaxed, anime-inspired procedural planet game with five quests per world, mobile and desktop controls, and transferable local progression.
