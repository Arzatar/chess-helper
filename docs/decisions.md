# Technical decisions

Short records of why the project is built the way it is, so the reasons are not lost. Each entry: the decision, why, what was considered instead, and what would make us revisit it.

## 1. The engine runs on the CPU only (Stockfish), not on the GPU

**Decision.** All analysis, reviews and bots use Stockfish 19 on the CPU. The GPU is never used.

**Why.**

- **Stockfish is a CPU engine by design.** It searches millions of positions per second with alpha-beta pruning, which is branch-heavy sequential work that CPUs do well and GPUs do badly. Its neural network (NNUE, since 2020) was designed to be evaluated fast on the CPU with SIMD instructions. It is the strongest engine in the world this way.
- **Our review is calibrated against chess.com, which uses Stockfish.** The move categories (Brilliant … Blunder) and the accuracy formula were tuned on 150 real chess.com reviews (held-out mean error about 3.5 accuracy points). A different engine gives different evaluations and would need a full recalibration.
- **The PC is shared with games.** The owner plays demanding games (e.g. Final Fantasy XIV) on the same PC. A GPU engine would compete directly with the game for the graphics card. On the CPU the app only takes what is free: low process priority, a CPU cap (75% by default) and an adaptive governor (server/resources.js) that measures other programs' load every 1.5 s.
- **It works on any PC.** Stockfish ships inside the installer and runs on any x86-64 CPU (the setup script picks the best build for the CPU). A GPU engine needs a capable graphics card, specific drivers (CUDA/DirectX backends) and much larger network files — not guaranteed on a non-technical friend's PC.

**Considered instead.** Leela Chess Zero (lc0), a neural-network engine (MCTS) that runs on the GPU. It is a strong engine, but for reviewing many positions quickly it is not stronger than Stockfish on a modern CPU, it would break the chess.com calibration, it would compete with games for the GPU, and it complicates installation.

**Revisit if** chess.com moves its Game Review to a GPU engine, or a GPU engine becomes clearly better at fast multi-position analysis on ordinary hardware without heavy setup.
