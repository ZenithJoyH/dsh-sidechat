import { defineConfig } from "@playwright/test";

export default defineConfig({
	testDir: ".",
	testMatch: "*.spec.mjs",
	workers: 1,
	timeout: 65_000,
	expect: { timeout: 8000 },
	reporter: "list",
	use: {
		browserName: "chromium",
		actionTimeout: 10_000,
		navigationTimeout: 15_000,
		channel: process.env.PLAYWRIGHT_CHANNEL || undefined,
		locale: "en-US",
		viewport: { width: 1280, height: 850 },
		trace: "retain-on-failure",
	},
});
