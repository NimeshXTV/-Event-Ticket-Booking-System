# Phase 12 execution evidence

Raw, unedited logs, copied byte for byte from the temporary directories where they were written (`/tmp/phase12a-corrective`, `/tmp/phase12b-evidence`, `/tmp/phase12c-evidence`). File names are unique, and no run overwrote another. The temporary commit message files are not included; the commits themselves hold those messages.

- [12a-corrective](12a-corrective): Phase 12A regression, mutation and corrective-cycle runs. See [../../phase-12a-tdd-audit.md](../../phase-12a-tdd-audit.md).
- [12b](12b): Phase 12B RED, GREEN, full-suite, flaky-test investigation and correction runs, plus the live verification logs. See [../../phase-12b-admin-ui.md](../../phase-12b-admin-ui.md). The failing run behind the 120/120 correction is `cycle3-fullsuite-investigation-run13.log`.
- [12c](12c): Phase 12C landing-page RED and GREEN runs, end-to-end workflow logs (backend, Vite, Mailpit, final server state) and final regression. See [../../phase-12-checkpoint.md](../../phase-12-checkpoint.md). `e2e-final-state-run1.log` ends in a script error from my own key-name mistake; `run2` is the corrected check.

Logs contain local file paths and disposable test email addresses. They contain no passwords or secrets.
