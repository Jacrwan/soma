# Soma product design principles

Saved 2026-12-06 from the Stage 4A brief, word for word. Every stage follows
these. Referenced from docs/CLAUDE.md (Design).

Soma exists to reduce cognitive load, not increase it.

1. Silent intelligence. Perform estimation, forecasting, conflict detection, and scheduling calculations in the background. Do not expose every internal calculation to the student.
2. Minimal default presentation. Display only information necessary for the user's immediate decision.
3. Progressive disclosure. Detailed explanations, diagnostic information, task breakdowns, and calculations should be available on demand rather than displayed by default.
4. Visual-first analytics. Prefer meaningful charts, compact indicators, trends, and graphical summaries over large tables and repetitive text.
5. Actionable information. Prioritize information that helps students decide what to do next. Avoid displaying information simply because it is available.
6. Context-aware alerts. Avoid repetitive warnings, stale tasks, and low-priority issues. Distinguish actionable deadline risks from historical backlog.
7. Non-intrusive Canvas integration. Soma must complement Canvas rather than dominate its interface.
8. Separation of intelligence and presentation. The amount of information available to an engine must not determine how much information is rendered.
9. User control. Preserve explicit approval for consequential scheduling changes, even when recommendations are generated silently.
10. Deferred visual redesign. During functional implementation stages, preserve existing layouts unless a minimal correction is necessary. Stage 5 will establish precise visual specifications, component layouts, interaction requirements, and a unified design system.

## Stage 4A presentation restrictions

Content-aware estimation (Stage 4A) adds no:

- separate content panel
- complexity scores
- per-feature badges
- large explanation sections
- new dashboard widgets
- Insights tables
- repetitive notifications
- promotional messages on individual assignments

The estimate range stays the primary presentation. Reasoning reaches the
student only through the existing explanation interaction (the card's basis
line, a chip's "Show why", Plan it's guess line).
