# KPI Framework — AI Panel

> KPIs are the success of the system. This document defines what is measured, how it is calculated and what actions it triggers.

## 1. Production KPIs

| KPI | Formula | Suggested goal | Source |
|---|---|---|---|
| Content generated | count(generation_jobs completed) | — | System |
| Approval rate | approved / generated × 100 | > 80% | System |
| Generation→publish time | avg(publication_date - generation_date) | < 24h | System |
| Scheduled posts | count(publications scheduled) | — | System |
| Published posts | count(publications published) | — | System |
| Posts per network | count(publications group by network) | — | System |
| A/B variants created | count(ab_test_id) | — | System |

## 2. Reach KPIs

| KPI | Formula | Suggested goal | Source |
|---|---|---|---|
| Total impressions | sum(impressions) | grow 10% monthly | Network APIs |
| Unique reach | sum(reach) | grow 10% monthly | Network APIs |
| Net followers | current - previous | > 0 | Network APIs |
| Follower growth | (current - previous) / previous × 100 | > 5% monthly | Network APIs |
| Blog traffic | sessions (GA4) | grow 10% monthly | GA4 |

## 3. Engagement KPIs

| KPI | Formula | Suggested goal | Source |
|---|---|---|---|
| Engagement rate | (reactions + comments + shares + clicks) / impressions × 100 | > 4% | Network APIs |
| Reactions | sum(reactions/likes) | — | Network APIs |
| Comments | sum(comments) | — | Network APIs |
| Shares | sum(shares/retweets/reposts) | — | Network APIs |
| CTR | clicks / impressions × 100 | > 2% | Network APIs |
| Saves | sum(saves) | — | Instagram/Pinterest |
| Avg. blog read time | avg(engagement_time) | > 2 min | GA4 |

## 4. Business KPIs

| KPI | Formula | Suggested goal | Source |
|---|---|---|---|
| Attributable leads | count(form submissions from social UTM) | grow 5% monthly | CRM / GA4 |
| Website clicks | sum(outbound_clicks + link_clicks) | grow 10% monthly | APIs + GA4 |
| Conversions | count(goals completed from social traffic) | — | GA4 |
| Cost per published post | LLM + image + video cost / publications | minimize | System |

## 5. AI and operations KPIs

| KPI | Formula | Suggested goal | Source |
|---|---|---|---|
| Content quality (human) | avg(feedback.rating) | > 4/5 | System |
| LLM fallback rate | failures / total requests × 100 | < 10% | System |
| Token/credit usage | sum(tokens/credits used) | — | Providers |
| Avg. generation time | avg(job duration) | minimize | System |
| Publication error rate | errors / total × 100 | < 2% | System |
| Panel uptime | % time active | > 99.5% | Watchdog |

## 6. Analysis dimensions

- By social network.
- By content type (post, article, image, video, carousel).
- By topic/category.
- By author/editor.
- By publish hour/day.
- By A/B variant.
- By campaign (when implemented).

## 7. Alerts and actions

- KPI below goal for 3+ days → email/Slack alert.
- Post with unusual engagement (+/- 2σ) → notification to analyze/replicate.
- Follower drop > 5% in 7 days → alert.
- Publication error rate > 5% → technical alert.
- LLM fallback > 20% in 1h → review configs.

## 8. Visualization

- Scorecard: 6-9 main KPIs with goal, current value and trend.
- Line charts for temporal evolution.
- Comparative bars by network.
- Day/hour heatmap.
- Drill-down tables.
- CSV/PDF export.
