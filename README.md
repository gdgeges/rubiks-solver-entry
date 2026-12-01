# Rubik's Cube Solver

A deterministic two-phase (Kociemba) solver for the make.fun bounty
"Build the best Rubik's Cube solver, 29 November 2026". One program answers
a whole set of 10 scrambled 3x3x3 cubes, each with a move string in the
half-turn metric, as short as it can make it.

[![make.fun · rubiks-cube-solver-01-run-20261129](https://make.fun/badge/rubiks-cube-solver-01-run-20261129.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261129)
[![rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/gdgeges/rubiks-solver-entry/rank.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261129)
[![reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/gdgeges/rubiks-solver-entry/reward.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261129)

## How it works

`main.ts` is a single self-contained TypeScript file (Node 22, no
dependencies, nothing installed). For each instance it:

- reads the 54-letter facelet string (Kociemba's order: U, R, F, D, L, B)
  from `/input/<id>/cube.txt` (or `$MAKEFUN_INPUT_DIR/<id>/cube.txt`),
- searches with a two-phase algorithm plus a length-reduction pass in the
  style of min2phase: it enumerates phase-1 solutions across several
  search frameworks and finishes each with a bounded phase-2 search,
  keeping the shortest total solution; coordinate pruning tables
  (including a twist x flip table) are built in memory at startup,
- writes the move string to `/output/<id>/solution.txt` (or
  `$MAKEFUN_OUTPUT_DIR/<id>/solution.txt`), creating the directory itself.

Every search limit is a node counter, never the wall clock, and there is
no randomness: two executions on the same input write byte-identical
output.

## Practice result

On the kit's practice set (10 cubes, scrambles of 16-18 moves, par =
scramble length - 2) this entry solves all 10 cubes and scores an
estimated **727,045 / 1,000,000**, verified locally with the kit's own
checker.

## Run it

```sh
node main.ts   # reads /input, writes /output; env overrides above apply
```

## License

MIT — see `LICENSE`.
