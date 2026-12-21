# Canvas page fixtures (synthetic)

All files here are **synthetic**: hand-written from the class names and
structure of Canvas's public markup (canvas-lms on GitHub) and Canvas pages as
students see them, not saved from a live Canvas site. They cover what
extension/chips.js relies on: where assignment links sit on each surface.
Check them against a real Canvas page before trusting a selector change.

- `todo-newer.html`: Dashboard To Do sidebar, React version (`.Sidebar__TodoListContainer`).
- `todo-classic.html`: classic To Do sidebar (`ul.to-do-list`).
- `planner.html`: Dashboard List View / Planner (`#dashboard-planner`, `Day-styles__root` days).
- `assignments.html`: a course's Assignments page (`#ag-list`, `.ig-row a.ig-title`).
- `calendar.html`: Calendar with month-grid events (`a.fc-event`), the agenda list and an open event's details.
- `dashboard.html`: Dashboard Card View (`#dashboard`, `.ic-Dashboard-header`, `#DashboardCard_Container`), where the workload card (extension/forecast-card.js) goes.
