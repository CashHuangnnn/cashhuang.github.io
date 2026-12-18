---
layout: post
title: "Closed-Loop Data Flywheels for Production LLM Post-Training: From Fallback Taxonomies to DPO & Curriculum Learning"
home_title:
  en: "Training ticket models on noisy call transcripts"
  zh: "如何用带有转写错误的通话记录训练工单模型"
subtitle: "Practical lessons from building multichannel banking ticket classification and summarization models under noisy real-world ASR."
date: 2026-11-20
category: "Post-Training"
tags: [Post-Training, Data-Flywheel, DPO, Curriculum-Learning, ASR]
math: true
---

In enterprise LLM post-training, architecture choices rarely move the needle as much as **data governance and closed-loop error attribution**. When deploying a single 8B-class model to handle multichannel customer-service conversations—spanning noisy phone ASR, chat, email, and messaging across 100+ ticket categories and 400+ product combinations—naive scaling of synthetic paraphrases quickly hits a ceiling or even introduces new hallucinations.

Here are the five concrete engineering practices that consistently drove production gains from early baselines (~40%+ summarization accuracy) to production delivery (**88.9%** classification, **81.9%** summarization, **100%** JSON validity at 16 concurrency).

## 1. Granular Fallback Governance Before Relabeling (T1–T6)

Real-world datasets always accumulate thousands of samples labeled with generic "fallback / general" categories. Treating them uniformly is a classic trap:

- **Deleting all fallbacks** destroys the model's ability to abstain when evidence is genuinely missing.
- **Force-relabeling all fallbacks into specific products** teaches the model to hallucinate specific products whenever familiar keywords appear.

Auditing **3,297 historical fallback samples** into a six-way taxonomy (`T1`–`T6`) transformed blind cleaning into targeted surgery:

| Bucket | Count | Root Cause | Action |
| --- | ---: | --- | --- |
| **T1** | 266 | Clear business & product evidence, mislabeled as fallback | Targeted relabeling |
| **T2** | 789 | Clear business category, **insufficient product evidence** | Boundary training (pick specific only with evidence) |
| **T3** | 695 | Ambiguous business branch or target entity | Keep cautious boundary |
| **T4** | 1,296 | Clear intent, but **no valid mapping combination** (~39%) | **Never force-relabel** (prevents label corruption) |
| **T5** | 53 | Multi-intent / multi-ticket conversation | Split into single-ticket windows |
| **T6** | 198 | Severely missing context (195) or invalid (3) | Drop invalid; retain low-info abstention |

**Key takeaway:** Almost 40% of fallback rows (`T4`) had no valid target in the mapping schema, and ~24% (`T2`) lacked product evidence. Focusing fixes strictly on `T1` errors and `T2` evidence boundaries raised precision without teaching over-confident guessing.

## 2. An 8-Step Closed-Loop Synthesis Flywheel

When addressing long-tail product combinations or stubborn confusion pairs (e.g., two products mentioned in the same call, or *freeze vs. reset vs. unlock* state transitions), simple synonym rewrites fail because the model memorizes surface phrasing rather than decision boundaries.

Our closed-loop pipeline enforces strict separation between **ground-truth anchoring** and **surface generation**:

1. **Error Attribution & Quota Planning:** Align real failures, competing combinations, and frozen taxonomy mappings.
2. **Business Skeleton Extraction:** Extract core intent, target entity, action, initial/final states, and lock three invariants: `must_keep` (decisive facts), `forbidden_drift` (non-negotiable boundaries), and `mutable_slots`. Ground truth comes strictly from source evidence and confirmed rules—never from model guesses.
3. **Diverse Case Cards:** Vary customer persona, opening style, evidence placement, and clarification paths per sample rather than just swapping names/amounts.
4. **Clean Dialogue Generation:** Expand natural target-language dialogue windows from skeleton + Case Card + frozen mapping.
5. **Plan/Exec Interaction Post-Processing:** Inject realistic conversational texture (short acknowledgments, multi-turn disclosure, self-corrections) without mutating the core business facts.
6. **Item-by-Item Audit (`Judge → Repair → Review`):** Verify entity, action, state, and turn-level evidence; locally repair and re-audit before approval.
7. **Multi-Checkpoint Failure Reproduction:** With GT already frozen, evaluate synthetic candidates on multiple prior checkpoints and bucket them into *consistent failures* (true reproduced blind spots), *unstable boundary cases*, and *consistent passes* (kept as positive boundary controls to prevent overfitting).
8. **Versioned Release & Full-Channel Regression:** Freeze approved increments with SHA-256 manifests and verify regressions across **all** channels (Voice, Text, Email) simultaneously.

## 3. Group-Level Deduplication & Paired ASR Attribution

Voice training hides a notorious leakage path: the same phone call often exists in both a clean human transcript and a noisy ASR transcript. Text-level deduplication misses these pairs, leaking evaluation calls into training. Deduplicating strictly by **original call ID** across all channels eliminates this subtle contamination.

Similarly, when Voice accuracy lags Text accuracy, blaming the LLM blindly wastes weeks. Running **118 paired ASR vs. human-transcript comparisons** cleanly separated four buckets:

1. Upstream ASR destroyed decisive facts (model cannot recover);
2. Input retained sufficient facts, yet the LLM still failed (true model error);
3. Input was partial and the LLM hallucinated missing details (hallucination amplification);
4. Reference pairing/facts were ambiguous.

Splitting ASR liability from model liability immediately clarified which errors required upstream speech fixes versus post-training data work.

## 4. Decoupling "Service Closure" from "Underlying Action Completion"

In structured ticket summarization (`ringkasan` $\le$ 180 chars + `catatan`), the #1 hallucination mode is **state fabrication**—writing *"password successfully reset"* when the agent only provided self-service instructions and the customer agreed to try them later.

Explicitly decoupling **service closure** (no further agent action needed in this session) from **underlying business action completion** (whether the database/customer action already occurred), and pairing that contract with targeted training optimizations, eliminated most severe hallucinations:

- **DPO Preference Alignment:** Audited ground truth as *Chosen*; prior-checkpoint misclassifications, high-confusion competing categories, and state-fabrication / entity-confusion hallucinations as *Rejected* (~+1.5pp classification boundary gain).
- **Generalized Factual MCQ Joint Training:** Reinforces strict grounding to observed dialogue facts over parametric priors.
- **Curriculum Learning:** Progressively schedules exposure from clean text dialogues to noisy real ASR transcripts and hardcases (~+2.0pp combined hardcase gain; +6.8pp on real Huawei ASR channel).

## 5. Serving Verification Is Part of the Algorithm

A model that hits high offline accuracy but emits malformed JSON or blows P95 latency under load cannot ship. Binding every frozen checkpoint to its exact prompt template, decoding config (`temperature=0`, `thinking=off`), and single-GPU A100 16-concurrency load test (**100% JSON validity**, **4.52 QPS**, **4.38s P95** for summarization; **10.9 req/s** for classification) turns research iteration into predictable production delivery.
