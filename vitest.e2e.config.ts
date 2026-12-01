import base from "./vitest.config";

// The browser tests: the same isolated-server checks as every other test (tests/global-setup.ts, tests/setup-env.ts), a different set of files.
export default { ...base, test: { ...base.test, include: ["tests/e2e/**/*.e2e.ts"] } };
