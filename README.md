# Rubik's Cube Solver — make.fun entry

A from-scratch Kociemba two-phase solver (Node 22, stdlib only, no network,
no wall-clock reads) for the make.fun competition
"Build the best Rubik's Cube solver, 6 December 2026"
(`rubiks-cube-solver-01-run-20261206`).

![rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/Flowjack94/rubiks-cube-solver-01-run-20261206/rank.svg)
![reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/Flowjack94/rubiks-cube-solver-01-run-20261206/reward.svg)

## How it works

`main.ts` reads one scrambled cube per instance (`cube.txt`, a 54-letter
Kociemba facelet string) from `MAKEFUN_INPUT_DIR` (fallback `/input`) and
writes a solving move string to `MAKEFUN_OUTPUT_DIR/<id>/solution.txt`
(fallback `/output`).

The solver is a two-phase search written from scratch:

- **Cubie model** (`cp/co/ep/eo`) parsed from the facelet string.
- **Phase 1** into the subgroup G1 (oriented corners/edges, UD-slice edges in
  the slice), guided by a combined twist+flip pruning table (2187 x 2048,
  built at runtime by BFS) plus a UD-slice table.
- **Phase 2** inside G1 (10 moves: U/D quarters and R2/L2/F2/B2), guided by
  corner-permutation, UD-edge-permutation and slice-permutation tables.
- **Search**: iterative deepening in both phases, anytime (keeps the shortest
  solution found), with same-face and opposite-face-order pruning
  (U D = D U, so only one order is tried). All budgets are node counts —
  no `Date.now` / `performance.now`, no randomness — so two runs on the same
  input produce byte-identical outputs.

## Practice result

Practice set (kit): **598,455 / 1,000,000**, all 10 instances solved
(19–24 moves; pars 14–16), in ~21 s locally for the whole set — well inside
the 60 s wall budget.

## Licence

MIT — see `LICENSE`.
