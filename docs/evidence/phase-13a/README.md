# Phase 13A execution evidence

These are the raw logs from the Phase 13A audit and corrective work, copied byte for byte from `/tmp/phase13a-evidence` and `/tmp/phase13a-fix-evidence`. Each file name is unique, no run overwrote another, and every command's exit code was checked.

## Audit (read-only, on `main` at `76ab34b`)

[audit](audit):
- **Actuator and JWT probes:** `actuator-jwt-probe-run1.log` stops on my own script error: I cut off the login response before parsing it. `run2` is the corrected probe.
- **Other audit logs:** the CI annotations, the repository secret scan, the local test-data inventory, and the backend and Vite logs from the audit session.

## Corrective work (branch `chore/final-qa-documentation`)

[corrective](corrective):

**Evidence preservation**
- `relation-check-run1.log`, `log-outcomes-run1.log`, `evidence-secret-scan-run1.log`, `evidence-copy-checksums-run1.log` and `tmp-candidates-run2.log` record how the phases 01–11 evidence was selected, scanned and copied.
- Two raw `/tmp` directory listings are not committed, because they list unrelated local files.

**D1: dialog focus containment**
- RED: `d1-red-run1.log`. The 6 new tests fail and 47 pass.
- GREEN:
  - `d1-green-run1.log`: 53/53 focused tests
  - `d1-green-full-run1.log`: 137/137 tests
  - `d1-green-lint-run1.log`
  - `d1-green-build-run1.log`
- Chrome check, booking and cancellation dialogs: `d1-chrome-verify-run1.log`, plus the backend and Vite server logs from that session.
- Chrome check, admin deletion dialog: `d1-admin-chrome-verify-run1.log`, plus `d1-admin-chrome-backend-run1.log` and `d1-admin-chrome-vite-run1.log`. The user signed in to the admin account manually.
  - It covers the backdrop, keyboard and Escape checks, and a refused deletion (409 conflict).
  - `d1-admin-conflict-target-run1.log` and `d1-admin-after-state-run1.log` are read-only database checks before and after: nothing was deleted.
  - The pending-request state was not checked in Chrome; the existing tests cover it.

**D2: anonymous health endpoint**
- RED: `d2-red-run1.log`. The health request returns 401 instead of 200; the regression test passes.
- GREEN: `d2-green-run1.log`. `HealthEndpointTest` and `AuthorizationTest` pass 5/5.
- Live check: `d2-live-health-run1.log`. Anonymous `/actuator/health` returns 200 with only the status and group names; `/actuator`, `/actuator/health/db`, `/actuator/env` and `/api/events` return 401.

**CI actions**
- `ci-action-versions-run1.log`: latest releases and their runtime.
- `ci-action-breaking-changes-run1.log` and `ci-action-upload-artifact-notes-run1.log`: major-release notes.
- `ci-action-inputs-run1.log`: the inputs the workflow uses, checked against each new version.
- `ci-workflow-validate-run1.log`: YAML parse and step list.

**Frontend coverage**
- `coverage-install-run1.log`, `frontend-coverage-run1.log`, `coverage-build-run1.log` and `coverage-lint-run1.log`.

**Final verification**

| Log | Result |
|---|---|
| `final-backend-verify-run1.log` | `./mvnw -B verify`: 84 tests pass |
| `final-frontend-test-run1.log` | 137 tests pass |
| `final-frontend-lint-run1.log` | exit 0 |
| `final-frontend-typecheck-run1.log` | `tsc -b --force`, exit 0 |
| `final-frontend-build-run1.log` | exit 0 |
| `final-frontend-coverage-run1.log` | exit 0 |
| `final-commit-audit-run1.log` | AI trailer format of each corrective commit; RED commits contain only test files |

## Known gaps in the dialog correction

- **Screen readers:** no screen reader was tested. The dialogs rely on `role="dialog"`, `aria-modal="true"` and a labelled heading to tell assistive technology that the page behind is unavailable. Whether NVDA, JAWS, VoiceOver or TalkBack actually keep their reading cursor inside the dialog has not been verified.
- **Background not inert:** the page behind an open dialog has no `inert` or `aria-hidden` attribute, because the dialogs render inside the page content, not in a separate layer. Keyboard focus is contained by the focus hook, and pointer input is blocked because the backdrop covers the whole viewport; both were verified in Chrome. A screen reader's own browse mode may still reach background content, depending on how it handles `aria-modal`.
- **Background scrolling:** the page behind can still scroll while a dialog is open. This is cosmetic and does not let anyone activate background controls.
- **Browsers:** Chrome (Chromium) only. Other browsers were outside the agreed verification scope.

## Coverage reports

The reports come from the final verification run.

- [coverage-reports/frontend](coverage-reports/frontend): Vitest V8 HTML report and `coverage-summary.json`.

  | Metric | Coverage | Covered / total |
  |---|---|---|
  | Lines | 97.71% | 427 / 437 |
  | Statements | 96.16% | 502 / 522 |
  | Functions | 94.96% | 132 / 139 |
  | Branches | 92.76% | 372 / 401 |

  Every application file under `src` is measured, including `main.tsx` (0%). Only tests and test setup are excluded.

- [coverage-reports/backend](coverage-reports/backend): JaCoCo CSV and XML.

  | Metric | Coverage | Covered / total |
  |---|---|---|
  | Lines | 95.8% | 682 / 712 |
  | Branches | 81.0% | 171 / 211 |
  | Instructions | 96.4% | 3805 / 3946 |
  | Methods | 97.1% | 204 / 210 |

## Contents

The logs contain local file paths and disposable `example.com` and `example.test` addresses. They contain no passwords, tokens or secrets. The only password-like strings are the public `local_dev_password` default and the `AdminProvisioningTest` fixture.
