# Soma — agent instructions (repository root)

Claude Code loads this file when working from the repository root. The
project's real rules live in docs/; they are imported here so they load too.

@docs/CLAUDE.md
@docs/PRODUCT_DESIGN_PRINCIPLES.md

Every change is logged in `docs/CHANGES.md` with the test that guards it.

## Investigation-First Engineering Principles

Treat implementation briefs as statements of product intent and engineering direction, not unquestionable implementation instructions.

Before implementing a feature or architectural change:

1. Investigate whether equivalent or overlapping functionality already exists.
2. Identify existing modules, abstractions, components, database fields, and workflows that could be reused.
3. Challenge incorrect assumptions in the implementation brief using evidence from the repository.
4. Determine whether the requested change is necessary, partially necessary, or already implemented.
5. Identify potential regressions and affected dependencies.
6. Recommend the smallest effective solution.

### Preservation of existing functionality

* Do not rebuild functionality that already works.
* Do not replace an existing abstraction merely because the prompt proposes a different architecture.
* Do not introduce parallel systems with overlapping responsibilities.
* Do not remove working functionality without identifying its purpose and consumers.
* Do not introduce database migrations when existing persistence can reasonably satisfy the requirement.
* Do not refactor unrelated code solely for architectural elegance.
* Preserve established product behavior and user interactions unless a change is explicitly approved.

### Engineering judgment

If repository findings contradict the proposed implementation:

* Explain the contradiction.
* Identify the relevant source code.
* Recommend an alternative.
* Explain the tradeoffs.
* Request approval before consequential architectural, schema, or product changes.

For straightforward, low-risk corrections within the approved scope, proceed using existing abstractions.

### Verification

Before modifying code, establish the existing behavior and relevant test baseline.

After implementation, verify:

* The original product objective is satisfied.
* Existing functionality remains operational.
* No unnecessary duplicate systems were introduced.
* Changes are proportionate to the problem.
* Architectural complexity has not increased without justification.

Distinguish confirmed defects from hypothetical risks and optional improvements.

### Product philosophy

More code does not necessarily mean a better product.

Prefer extending, consolidating, simplifying, or reusing existing functionality over introducing new functionality.

If the best solution is to make no changes, report that conclusion.
