# Prism Breaker

![Make the best arcade game](https://make.fun/badge/best-arcade-game-20261201-2000.svg)
![rank](https://make.fun/badge/best-arcade-game-20261201-2000/myayun/best-arcade-game-20261201-2000/rank.svg)
![reward](https://make.fun/badge/best-arcade-game-20261201-2000/myayun/best-arcade-game-20261201-2000/reward.svg)

Entry for the [Make the best arcade game](https://make.fun/c/best-arcade-game-20261201-2000) competition on make.fun.

Prism Breaker is an original neon arena shooter: steer the prism ship, shatter waves of geometric invaders, chain combos, collect power-ups and break the Dreadnought every fifth wave. Score at the top, lives in the corner, wave number at the top-left, game over with the final score.

The game is plain static files under `game/` with no build step and no network requests. Serve it locally with `node serve.ts`, then open http://localhost:8080. `main.ts` hands the game in: it copies `game/` and `screenshots/` to `/output` and writes `/output/dossier.json`.

License: MIT (see LICENSE).
