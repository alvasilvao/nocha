// Vitest run from the repo's root would skip web/tests/setup.ts, which gives each test temporary
// folders, and the tests delete what's in their folders. So it stops here.
throw new Error('Run the tests from web/: cd web && npm test')
