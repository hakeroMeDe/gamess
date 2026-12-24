# Источники и лицензии

Название «ВАНТ», герой, костюм, город и мосты придуманы для этой игры.

| Что | Где в проекте | Источник | Лицензия |
|---|---|---|---|
| Базовая сетка тела героя | `public/hero.glb` | [MakeHuman](https://static.makehumancommunity.org/), изменена в Blender скриптом `tools/build_hero.py` | CC0 1.0 |
| Костюм, волосы, шарф, скелет | `public/hero.glb` | собственные, `tools/build_hero.py` | — |
| Бег, прыжки, сальто, перекат, раскачка | `src/hero/clips.json` | [CMU Graphics Lab Motion Capture Database](http://mocap.cs.cmu.edu/), BVH-версия Брюса Хана, переведена скриптом `tools/build_clips.py` | свободно для любых целей, с указанием источника |
| Позы | `src/hero/poses.js` | собственные | — |
| Мазки кисти и облака | `public/tex/*.webp` | собственные, `tools/paint_textures.py` | — |
| Звук | `src/audio.js` | синтезируется в браузере | — |
| Three.js | зависимость | [mrdoob/three.js](https://github.com/mrdoob/three.js) | MIT |
| Скиллы Claude Code | `.claude/skills` | [majidmanzarpour/threejs-game-skills](https://github.com/majidmanzarpour/threejs-game-skills), [dgreenheck/webgpu-claude-skill](https://github.com/dgreenheck/webgpu-claude-skill) | см. репозитории; в сборку игры не входят |

The data used in this project was obtained from mocap.cs.cmu.edu. The database was created with funding from NSF EIA-0196217.
