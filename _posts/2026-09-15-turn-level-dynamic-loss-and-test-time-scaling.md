---
layout: post
title: "Training vs. Test-Time Optimization for Conversational Agents: Turn-Level Dynamic Loss, DPO Compliance, and Mistake Notebook Learning"
home_title:
  en: "When to fine-tune a voice agent and when to change how it reasons"
  zh: "对话模型该微调，还是在推理时改进？"
subtitle: "Comparing weight-space post-training (MoE SFT + Dynamic Loss + DPO) with training-free test-time scaling (MNL) and directed-graph state reasoning."
date: 2026-09-15
category: "LLM Optimization"
tags: [MoE, Dynamic-Loss, DPO, Test-Time-Scaling, MNL]
math: true
---

When optimizing conversational LLM agents in real business environments—such as million-scale outbound telemarketing, collections, or multi-turn customer support—engineers constantly face a strategic choice: **should we update model weights (SFT / DPO / RL), or improve behavior at inference time (Test-Time Scaling / Memory / Structured State)?**

In practice, these two paradigms solve fundamentally different bottlenecks. This note contrasts three concrete techniques from production work: **Turn-Level Dynamic Loss + DPO** for high-traffic outbound voice platforms, **Mistake Notebook Learning (MNL)** for training-free adaptation, and **Directed-Graph State Reasoning** for long-context persuasion.

## 1. Turn-Level Dynamic Loss Weighting for Multi-Turn Outbound Calls

In real 10–20 turn outbound sales calls, utterance quality varies dramatically *within the same dialogue*: some turns demonstrate strong opening hooks or objection handling, while other turns are mundane filler (*"okay"*, *"got it"*) or mildly suboptimal phrasing.

Standard multi-turn SFT weights every assistant token equally. Discarding entire dialogues with one imperfect turn wastes valuable conversational context; keeping them uniformly dilutes gradients with mediocre phrasing.

**Solution:** Preserve the full multi-turn dialogue for context continuity, while applying a quality-aware weight $w_t$ to each assistant turn's cross-entropy loss $\mathcal{L}_t$:

$$\mathcal{L} = \frac{\sum_{t=1}^{T} w_t \cdot \mathcal{L}_t}{\sum_{t=1}^{T} w_t}$$

- **High-value persuasion / objection-handling turns:** up-weighted ($w_t > 1$).
- **Routine filler turns:** down-weighted ($0 < w_t < 1$).
- **Suboptimal or borderline turns:** masked out ($w_t = 0$)—retained purely as dialogue history without backpropagating gradients.

On a 50K semantically stratified outbound training set using a sparse MoE backbone (`Qwen3.5-35B-A3B`, activating only 3B parameters per token to preserve real-time voice TTFT), turn-level dynamic loss lifted high-quality pitch scores by **+5%** while nudging violation rates down from **3.2% to 2.6%**.

## 2. DPO Compliance Alignment Without Capability Collapse

SFT alone rarely drives regulatory violations below strict enterprise launch thresholds (< 1%). We follow dynamic-loss SFT with **DPO compliance alignment**:

- **Rejected:** On-policy SFT outputs triggering compliance red lines (exaggerated promises, missing fee disclosures, aggressive pressure).
- **Chosen:** Compliant, high-persuasion responses conditioned on the exact same dialogue prefix.

This reduced the compliance violation rate from **2.6% down to 0.9%**. To ensure the model did not achieve low violation rates merely by becoming overly timid or forgetting general instruction following, we continuously tracked:

1. **Simulated multi-turn sparring** (LLM opponent constrained by real customer objection personas + human-weighted QA voting calibration);
2. **IFEval anti-forgetting checks** (Prompt-level `89.65% → 89.57%`, Instruction-level `93.16% → 93.02%`), confirming near-zero degradation in general instruction following.

## 3. Training-Free Adaptation: Mistake Notebook Learning (MNL)

Updating model weights is powerful, but expensive and slow during early POCs or fast-changing business rules. **Test-Time Scaling (TTS)** keeps model weights frozen and invests inference-time structure instead.

Inspired by **Mistake Notebook Learning** (batch-clustered failures for training-free agent adaptation), we decouple an execution agent (**Tuning Model**) from a reflective supervisor (**Tuner Model**):

1. **Batch Subject Clustering:** Instead of overreacting to every isolated single failure (like `batch_size = 1` SGD), aggregate failures across a mini-batch and cluster them by semantic error **Subject**.
2. **Guidance Synthesis & RAG-Based Merging:** Distill each failure cluster into concise, generalizable `(Subject, Guidance)` notes—stripping away surface instance noise—and merge overlapping subjects via embedding similarity (`bge-m3`).
3. **Validation-Gated Rollback (`Accept-if-Improves`):** Re-evaluate the batch before committing any update; commit only if overall batch accuracy improves, otherwise roll back to prevent regressions on previously solved cases.
4. **Decoupled Top-K Retrieval & Soft Filtering:** At inference time, embed the incoming query, match against stored Subject embeddings via cosine similarity, inject Top-K guidance into the System Prompt, and instruct the model to verify applicability before following a note—remaining orthogonal to `Think-enabled` CoT and multi-path sampling (`Pass@k`).

Without modifying a single weight of `Qwen3-8B`, this lifted performance across four diverse benchmarks: **KaggleDBQA EA (+9.0%)**, **Mind2Web Step Acc (+4.1%)**, **AIME 2024 Pass@32 (+3.0%)**, and **AppWorld Task Success (+1.8%)**.

## 4. When Linear Long Context Fails: Directed-Graph State Reasoning

In complex persuasion workflows (collections, insurance, multi-step sales), dumping a multi-thousand-token SOP into a single linear prompt causes severe attention dilution (*lost-in-the-middle*)—even frontier reasoning models miss mandatory compliance steps or jump states prematurely.

Evaluating on **BR-Bench** (380 long-prompt persuasion tasks with 3D weighted rubrics covering logical process, mandatory outcomes, and instruction following), compiling the SOP into an explicit **directed-graph state structure**—where each node holds only local state context and transitions follow explicit intent edges (plus global interrupt edges for unexpected customer questions)—boosted `Qwen3.5-122B-A10B` to **0.56**, outperforming linear inference on frontier models (`0.40` / `0.38`).

## 5. Decision Matrix: When to Train vs. When to Scale at Test Time

| Scenario | Recommended Lever | Why |
| --- | --- | --- |
| Early POC, sparse data, fast-changing rules | **MNL / Test-Time Scaling** | Zero training cost; validation-gated rollback enables safe rapid iteration |
| Complex multi-stage SOP with strict transitions | **Directed-Graph State** | Eliminates long-prompt attention dilution & enforces step discipline |
| High-QPS low-latency production, strict tone/format/compliance | **SFT + Dynamic Loss + DPO** | Compresses guidance into weights, cuts prompt token cost & TTFT, enforces hard compliance (< 1%) |
| Long-term flywheel | **Combine Both** | Use Test-Time Scaling & Hybrid Verifiers to harvest clean trajectories, then distill/SFT/GRPO/OPD into fast production models |
