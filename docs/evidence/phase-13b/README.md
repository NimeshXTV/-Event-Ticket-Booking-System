# Phase 13B execution evidence

These logs are copied unedited from `/tmp/phase13a-fix-evidence`, and each run has its own file name. They contain local file paths and demonstration email addresses, but no passwords, JWTs or secrets: before the logs were copied, a scan checked them for the local demo credentials and for JWT-like strings.

## Final verification at `8e53cd5`

The figures are summarised in [../../test-report.md](../../test-report.md).
- `p13b-backend-verify-run1.log`: `./mvnw -B verify`. 84 tests, BUILD SUCCESS, exit 0.
- `p13b-frontend-coverage-run1.log`: `npm run test:coverage`. 137 tests and the coverage table, exit 0.
- `p13b-frontend-lint-run1.log`, `p13b-frontend-build-run1.log`: exit 0.

## Setup and screenshots from a fresh clone

- `p13b-demo-npm-ci-run1.log`: `npm ci` in the fresh clone used to check the README setup.
- `p13b-admin-shots-run1.log`, `p13b-customer-shots-run1.log`: the scripted headless-Chrome runs that created the demonstration data through the UI and captured [../../screenshots](../../screenshots/README.md).
- `scripts/`: the capture scripts, a dependency-free Chrome DevTools Protocol driver for Node.js 22. They read the demo credentials from local files given as arguments and never print them.
