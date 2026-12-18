# Xining Huang (Cash) — Personal Homepage & Technical Blog

A clean, modern Jekyll homepage and Markdown technical blog built for GitHub Pages (zero custom plugins, bilingual `EN / 中文`, Light / Dark mode, KaTeX math support, tag filtering, and sticky table of contents).

## Live URL

- Current project-site URL: `https://cashhuangnnn.github.io/cashhuang.github.io/`
- **Tip for root URL (`https://cashhuangnnn.github.io/`)**: In GitHub Repository **Settings → General → Repository name**, rename this repository from `cashhuang.github.io` to `CashHuangnnn.github.io`. Because `_config.yml` omits `baseurl` and all links use Jekyll's `relative_url` filter, the site automatically adapts with zero code changes.

## How to Publish a New Blog Post

Create a Markdown file inside `_posts/` following `YYYY-MM-DD-your-slug.md`:

```markdown
---
layout: post
title: "Your Post Title"
subtitle: "One-sentence summary shown on cards and post header."
date: 2026-12-20
category: "Post-Training"
tags: [LLM, Agent, Evaluation]
math: true
---

Write your post in standard GitHub-Flavored Markdown (supports tables, fenced code blocks, and KaTeX `$inline$` / `$$display$$` math).
```

Commit and push to `master` — GitHub Pages automatically builds and deploys within ~30 seconds.
