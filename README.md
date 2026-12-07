# Unsurveyed: The First Descent

A single-player 3D stylized fantasy dungeon crawler built with Three.js, Rapier3D, TypeScript, and Vite.

**Play online:** https://metazero-dev.github.io/unsurveyed/

## Features

- **4 Playable Classes:** Knight, Mage, Ranger, and Barbarian — each with class-scaled stats (`STR`, `INT`, `DEX`, `VIT`), unique weapon loadouts, and 8 unlockable skills across 4 active slots.
- **5 Procedural Floors + Town Hub:** Explore Lanternhearth and descend through five themed crypt floors with modular rooms, corridors, shrines, chests, quests, and boss encounters.
- **Action-RPG Combat:** Tab-targeting (`Tab`) with a target frame, swept projectiles, melee combos, AoE ground zones, dodge-rolling, and physical loot drops.
- **Progression & Gear:** Level up, allocate stat points, equip rarity-rolled gear, and upgrade items at the town blacksmith.

## Controls

| Key / Input | Action |
| :--- | :--- |
| `W A S D` or `LMB + RMB` | Move |
| `Shift` | Dodge roll |
| `Space` | Advance dialogue |
| `Tab` | Lock / cycle target (`Esc` to clear) |
| `1` / `J` | Primary attack (hold to repeat) |
| `2` – `4` | Class skills |
| `Q` / `R` | Use HP / MP potion |
| `E` | Interact (NPCs, chests, shrines, stairs) |
| `C` / `I` / `K` / `M` | Character / Inventory / Skill Book / Map |
| `T` | Channel Recall to return portal |

## Local Development

```bash
bun install
bun run dev
```

Other scripts:

- `bun run typecheck` — TypeScript check (`tsc --noEmit`)
- `bun test` — Run unit tests
- `bun run build` — Build static production bundle into `dist/`

## Tech Stack

- [Three.js](https://threejs.org/)
- [Rapier3D](https://rapier.rs/) (`@dimforge/rapier3d-compat`)
- TypeScript + Vite + Bun

## Credits & Assets

- **3D Environments, Heroes & Skeletons:** [KayKit](https://kaylousberg.com/) (Dungeon Remastered, Adventurers, Skeletons) — CC0
- **3D Monsters & Bosses:** [Quaternius](https://quaternius.com/) (Ultimate Monsters) — CC0
