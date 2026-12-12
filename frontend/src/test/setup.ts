import '@testing-library/jest-dom/vitest'
import { beforeEach } from 'vitest'

// The signed-in session is kept in sessionStorage, so clear it between tests.
beforeEach(() => sessionStorage.clear())
