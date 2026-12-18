---
layout: post
title: "Designing a Hybrid Verifier for Tool-Calling Agents: Rubrics, Reward Hacking, and Judge Meta-Evaluation"
home_title:
  en: "Verifying tool calls and promises in customer support conversations"
  zh: "如何核实客服 Agent 的工具调用和口头承诺"
subtitle: "How to combine deterministic code rules with reference-guided binary LLM Judges for reliable agent evaluation, synthetic data admission, and RL reward modeling."
date: 2026-12-10
category: "Agent Evaluation"
tags: [Agent, Verifier, Evaluation, RLVR, MCP]
math: true
---

Evaluating multi-turn, tool-calling customer-service agents is much harder than scoring single-turn QA. In production banking workflows, an agent must verify customer identity before reading sensitive account data, respect strict compliance boundaries (never solicit OTP/CVV), interpret live CRM tool outputs accurately, and escalate to human agents with the right reason when automated resolution is impossible.

Pure LLM-as-a-Judge evaluation breaks down quickly in these high-stakes environments: scores drift across models, judges get fooled by polite phrasing even when underlying tool calls fail, and conditional rubrics accidentally reward "lazy" policies. This post summarizes the core design principles behind building a **Hybrid Trajectory Verifier** for tool-calling agents and scaling it cleanly across dozens of banking SOPs.

## 1. Three-Party Information Isolation

To synthesize and evaluate multi-turn trajectories reproducibly, we structure execution into a $\tau$-bench-like environment consisting of **Agent $\times$ LLM User Simulator $\times$ MCP Tool Environment**, backed by real CRM tool contracts over MCP (Streamable HTTP / JSON-RPC 2.0):

```text
 +---------------------+   dialogue   +--------------------------+
 |   Customer-Service  | <----------> |    LLM User Simulator    |
 |        Agent        |              | (Script - Expected Line  |
 |  (SOP + MCP Tools)  |              |     + Persona Card)      |
 +----------+----------+              +--------------------------+
            |
            | MCP tool calls / returns
            v
 +---------------------+
 |  Banking CRM Tools  |
 +----------+----------+
            | full trace + privileged expected truth
            v
 +---------------------------------------------------------------+
 |    Hybrid Verifier  =  Code Rules (ms)  AND  LLM Judge        |
 +---------------------------------------------------------------+
```

The most important invariant here is **strict 3-party information isolation**:

- **Agent** sees only the SOP, conversation history, and tool responses (internal session IDs are injected transparently by the harness).
- **User Simulator** sees the customer persona card and scenario story, with all *"expected outcome"* lines stripped out to prevent data leakage (otherwise the simulator hints at the expected branch or helps the agent take shortcuts).
- **LLM Judge** receives **privileged reference truth** (reference-guided judging), including expected terminal states and expected handoff reasons, enabling exact semantic verification without hallucination.

## 2. Why Strict Binary Rubrics Beat 1–5 Scoring

We translate natural-language SOPs into a three-tier specification: **`SOP → Script → Rubric`**, categorized into:

1. **Checkpoint** (process supervision: did the agent verify required facts?)
2. **Sequence** (process supervision: did verification succeed *before* account lookup?)
3. **Outcome** (outcome supervision: did the conversation reach the expected terminal state without over-promising?)

Every rubric item is strictly binary (**`PASS` / `NOT_PASS`**) with mandatory **`evidence_step_ids`** pointing to exact trace turns. No 1–5 Likert scales, no LLM-computed weighted sums:

- Scalar LLM scores suffer from poor calibration and scale drift whenever you swap judge backbones.
- Binary items paired with step-level evidence make human auditing fast and deterministic.
- All aggregation (pass counts, per-category rates, stability stats) is computed in deterministic Python code, eliminating LLM arithmetic errors.
- When repurposed as an RL reward (e.g., GRPO / RLVR), item-level pass rates naturally provide a dense shaping signal alongside binary trajectory admission.

## 3. Catching Reward Hacking via Lazy-Trajectory Sanity Checks

Before trusting any evaluation spec, we deliberately construct degenerate **"do-nothing / lazy" trajectories** as sanity checks. Doing this immediately exposed two subtle specification bugs:

1. **Conditional Rubric Gaming (Reward Hacking):** Early rubrics were phrased conditionally—e.g., *"if the agent queries transactions, identity verification must precede it."* A degenerate trajectory that skipped verification entirely and immediately escalated to a human agent triggered zero conditional penalties and scored **100%**.
2. **Lenient Judge on Failed Tool Calls:** When the human-handoff tool returned an error, if the agent politely replied *"I have transferred you to a specialist,"* a pure LLM Judge often marked the handoff as successful.

**The Fix:** Anchor every script branch to an explicit **expected terminal state** (requiring the agent to *accomplish* the branch goal, not merely avoid mistakes), and move handoff success + handoff-reason verification into deterministic code checks that inspect actual tool return payloads.

## 4. Hybrid Verifier: Code Rules $\land$ LLM Judge

The guiding boundary for splitting responsibility is simple: **anything decidable from tool-call sequences, arguments, and return payloads belongs in code; anything requiring dialogue semantics belongs to the LLM Judge.**

| Verifier Layer | What It Checks | Properties |
| --- | --- | --- |
| **Deterministic Code Rules** | Trace integrity, zero OTP/CVV solicitation, verification-before-query ordering, stop after successful handoff, exact handoff-reason match | Millisecond latency, zero variance, immune to persuasive phrasing |
| **Reference-Guided LLM Judge** | Semantic consistency against privileged truth (e.g., unauthorized transaction confirmation or over-promising resolution) | Captures nuanced linguistic violations unreachable by regex/AST |
| **Conjunction (`AND`) Merge** | Trajectory passes **only if** zero blocking code violations occur **and** all required rubrics pass | Conservative admission gate for rejection sampling & clean SFT/RL datasets |

In pilot adversarial testing across **7 adversarial hard-negative failure classes**, deterministic code rules intercepted **6 of 7 classes in milliseconds**, while the remaining pure-semantic class (prematurely confirming a candidate transaction and promising resolution) was reliably caught by the LLM Judge.

## 5. Judge Meta-Evaluation & Conjunctive False-Rejection Math

An uncalibrated Judge is just another source of noise. We built a golden calibration set covering normal paths and all 7 adversarial negative classes (**120 fine-grained item-level labels**):

- **Item-level agreement:** **98.3%**
- **Trajectory-level verdict accuracy:** **100%**
- **Annotation noise audit:** Investigating initial human–Judge disagreements (9/72 items during iteration) revealed that discrepancies came from inconsistent human labeling guidelines rather than Judge mistakes, driving guideline convergence.

### Modeling Conjunctive False Rejection

Under strict conjunction (`AND` over $N$ binary rubrics), if a Judge has per-item false-negative error rate $\varepsilon$, the probability that a genuinely good trajectory gets falsely rejected grows exponentially with $N$:

$$P_{\text{false-reject} } = 1 - (1 - \varepsilon)^N$$

Even with $\varepsilon = 0.02$ (98% item accuracy), $N = 15$ rubrics yields a **26.1%** false-rejection rate!

Our practical trade-off separates **data admission** from **diagnostic evaluation**:

- **For synthetic data admission (rejection sampling):** Admitting a corrupted trajectory into SFT/RL training is far costlier than discarding a few good trajectories, so strict conjunction is intentionally conservative.
- **For model evaluation:** Always report per-category pass rates alongside overall conjunction pass rate; minimize redundant rubrics $N$; apply **multi-run majority voting** (1–5 repeats, conservative tie $\to$ `NOT_PASS`) to crush effective $\varepsilon$; track per-rubric **flip rates** to rewrite ambiguous criteria; and attach **SHA-256 config fingerprints** across Judge Prompt, SOP, Scripts, and Code Rules for end-to-end reproducibility.

## 6. Scaling Architecture Across 40 SOPs

Moving from a single high-risk pilot SOP to a bank-wide catalog of ~40 SOPs (grouped into four tiers: *Inquiry, Query/Diagnosis, Fulfillment/Mutation, Complaint/Sales*) introduces three architectural bottlenecks that must be solved upfront:

1. **Shared-Domain MCP Topology:** Building one service per SOP creates ~40 services and ~320 duplicated tools (40 copies of verification and handoff logic). Refactoring into **3 common services** (verification, handoff/ticketing, knowledge base) + **7 domain services** (~80 tools total), exposed through 40 SOP-scoped tool groups (8–15 tools each), preserves both maintainability and tool-selection accuracy.
2. **Script-Level `dev/test` Splitting & Persona Decoupling:** Define scripts via explicit terminal outcome enums (`outcomes`) and push customer emotion/speaking style into persona cards to avoid combinatorial script explosion. Crucially, split `dev` (prompt tuning) and `test` (reporting) **by script group**, never randomly by case, preventing leakage between positive and mutated negative variants of the same script.
3. **State-Snapshot Verification for Write Operations & Concurrency:** While read-only diagnostic SOPs rely on handoff reasons plus dialogue semantics, ~24 of 40 SOPs involve **write operations** (freezing cards, creating installments, filing tickets). Adding a dedicated evaluation **state-snapshot interface** enables deterministic database terminal-state comparison—bringing $\tau$-bench-grade rigor to production write workflows—while scaling Judge concurrency (2 $\to$ 16 workers) and short-circuiting blocking code violations keeps thousand-case regression runs practical (~13h $\to$ ~1.6h).
