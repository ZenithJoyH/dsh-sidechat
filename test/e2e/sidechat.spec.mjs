import { expect, test as base } from "@playwright/test";
import { answers, prompts, startHarness } from "./dsh-fixture.mjs";

const test = base.extend({
	autoReview: [false, { option: true }],
	ptc: [false, { option: true }],
	freshTimeContext: [false, { option: true }],
	dsh: async ({ autoReview, ptc, freshTimeContext }, use) => {
		const harness = await startHarness({ autoReview, ptc, freshTimeContext });
		try {
			await use(harness);
			expect(harness.llm.failures).toEqual([]);
		} finally {
			await harness.close();
		}
	},
});

function ui(page) {
	const panel = page.locator("[data-dsh-sidechat]");
	const mainInput = page.getByRole("textbox", { name: /Describe what you want|Message or run a task/ });
	return {
		panel,
		sideInput: panel.getByRole("textbox", { name: "Ask about the current conversation…" }),
		mainInput,
		openSide: page.getByRole("button", { name: "Open side chat", exact: true }),
		headerMenu: page.locator(".dsh-sidechat-header-menu"),
		more: panel.getByRole("button", { name: "More actions", exact: true }),
		transcript: panel.locator(".dsh-sidechat-transcript"),
		mainTranscript: page.locator("[data-conversation-session]").first(),
		stopSide: panel.getByRole("button", { name: "Stop", exact: true }),
		sendSide: panel.getByRole("button", { name: "Send", exact: true }),
	};
}

async function beginMain(page, dsh) {
	await page.addLocatorHandler(page.getByRole("dialog", { name: "Preview Notice" }), async (notice) => {
		await notice.getByRole("button", { name: "Continue", exact: true }).click();
	});
	await page.goto(dsh.url);
	// Never send if the isolated profile has failed to select the fixture model.
	await expect(page.getByRole("button", { name: "Select model, current Fixture Chat" })).toBeVisible();
	const { mainTranscript } = ui(page);
	await sendMain(page, prompts.main);
	await expect(mainTranscript.getByText(answers.main, { exact: true })).toBeVisible();
	await expect(mainTranscript.getByRole("button", { name: /Completed in/ })).toBeVisible();
}

async function sendMain(page, prompt) {
	await ui(page).mainInput.click();
	await page.keyboard.type(prompt);
	await page.getByRole("button", { name: "Send message", exact: true }).click();
}

async function sendSide(page, prompt) {
	const { sideInput } = ui(page);
	await sideInput.fill(prompt);
	await sideInput.press("Enter");
}

async function openSideMenu(page) {
	const { openSide, headerMenu } = ui(page);
	await openSide.click();
	await expect(headerMenu).toBeVisible();
	return headerMenu;
}

async function startSide(page) {
	const menu = await openSideMenu(page);
	await menu.getByRole("menuitem", { name: "New side chat", exact: true }).click();
}

async function closeSide(page) {
	await page.getByRole("tab", { name: /Close/ }).getByRole("button", { name: "Close", exact: true }).click();
	await expect(ui(page).panel).toBeHidden();
}

async function selectText(element) {
	await element.scrollIntoViewIfNeeded();
	await element.evaluate((node) => {
		const document = node.ownerDocument;
		const range = document.createRange();
		range.selectNodeContents(node);
		const selection = document.getSelection();
		selection.removeAllRanges();
		selection.addRange(range);
	});
}

test("forks completed context while the parent runs, streams and stops the child independently", async ({ page, dsh }) => {
	const releaseMain = dsh.llm.hold(prompts.mainRunning);
	const releaseSide = dsh.llm.hold(prompts.side);
	dsh.llm.hold(prompts.stop);
	await beginMain(page, dsh);
	const side = ui(page);
	await sendMain(page, prompts.mainRunning);
	await expect(side.mainTranscript.getByText(answers.mainPartial, { exact: true })).toBeVisible();

	await startSide(page);
	await expect(side.panel.getByText("Main is running", { exact: true })).toBeVisible();
	await expect(side.transcript).not.toContainText(answers.main);
	await sendSide(page, prompts.side);
	await expect(side.transcript.getByText(answers.sidePartial, { exact: true })).toBeVisible();
	await expect(side.stopSide).toBeVisible();
	await expect(side.mainTranscript).not.toContainText(prompts.side);
	const request = dsh.llm.requests.find(({ last }) => last === prompts.side);
	expect(request?.user.some((message) => message.includes(prompts.main))).toBe(true);
	expect(request?.user.some((message) => message.includes(prompts.mainRunning))).toBe(false);

	releaseSide();
	await expect(side.transcript).toContainText(answers.sideInherited);
	await expect(side.transcript.getByText("Markdown", { exact: true }).first()).toBeVisible();
	await expect(side.transcript.getByRole("button", { name: /^Process/ })).toHaveCount(0);
	await expect(side.sendSide).toBeVisible();

	await sendSide(page, prompts.stop);
	await expect(side.transcript).toContainText("Side reply can be stopped.");
	await side.stopSide.click();
	await expect(side.transcript.getByText("Stopped", { exact: true })).toBeVisible();
	await expect(side.panel.getByText("Main is running", { exact: true })).toBeVisible();
	await expect(side.mainTranscript).not.toContainText(answers.mainDone);

	releaseMain();
	await expect(side.mainTranscript).toContainText(answers.mainDone);
	await expect(side.panel.getByText("Main is running", { exact: true })).toBeHidden();
});

test("a new side chat answers its own prompt while the parent handles its queued question", async ({ page, dsh }) => {
	const releaseParent = dsh.llm.hold(prompts.mainRunning);
	const releaseQueued = dsh.llm.hold(prompts.mainQueued);
	await beginMain(page, dsh);
	const side = ui(page);
	await sendMain(page, prompts.mainRunning);
	await expect(side.mainTranscript.getByText(answers.mainPartial, { exact: true })).toBeVisible();

	await side.mainInput.click();
	await page.keyboard.type(prompts.mainQueued);
	await side.mainInput.press("Enter");
	await expect(page.getByRole("button", { name: "Remove queued message", exact: true })).toBeVisible();
	expect(dsh.llm.requests.filter(({ last }) => last === prompts.mainQueued)).toHaveLength(0);
	releaseParent();
	await expect.poll(() => dsh.llm.requests.filter(({ last }) => last === prompts.mainQueued).length).toBe(1);

	await startSide(page);
	await sendSide(page, prompts.hello);
	await expect(side.transcript.getByText(prompts.hello, { exact: true })).toBeVisible();
	await expect(side.transcript.getByText(answers.hello, { exact: true })).toBeVisible();
	await expect(side.transcript.locator(".dsh-sidechat-row-user")).toHaveText([prompts.hello]);
	await expect(side.panel.getByText("Main is running", { exact: true })).toBeVisible();
	const request = dsh.llm.requests.find(({ last }) => last === prompts.hello);
	expect(request?.user.some((message) => message.includes(prompts.mainRunning))).toBe(true);
	expect(request?.user.some((message) => message.includes(prompts.mainQueued))).toBe(false);
	expect(dsh.llm.requests.filter(({ last }) => last === prompts.mainQueued)).toHaveLength(1);

	releaseQueued();
	await expect(side.mainTranscript).toContainText(answers.mainQueued);
	await expect(side.panel.getByText("Main is running", { exact: true })).toBeHidden();
	await expect(side.mainTranscript).not.toContainText(prompts.hello);
});

test("uploads files and images to the side chat, shows waiting and queued messages, and resumes streaming", async ({ page, dsh }) => {
	const release = dsh.llm.holdBeforeReply(prompts.side);
	await beginMain(page, dsh);
	const side = ui(page);
	await startSide(page);

	const picker = page.waitForEvent("filechooser");
	await side.panel.getByRole("button", { name: "Add attachments", exact: true }).click();
	await (await picker).setFiles([
		{ name: "cache-notes.txt", mimeType: "text/plain", buffer: Buffer.from("Side chat attachment fixture") },
		{ name: "remove-me.txt", mimeType: "text/plain", buffer: Buffer.from("Should not be uploaded") },
		{
			name: "cache-preview.png", mimeType: "image/png",
			buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAIAAACQkWg2AAAAFklEQVR4nGMwyZtNEmIY1TCqYfhqAAAgez0Qup6LmAAAAABJRU5ErkJggg==", "base64"),
		},
	]);
	await side.panel.getByRole("button", { name: "Remove remove-me.txt", exact: true }).click();
	await expect(side.panel.getByText("cache-notes.txt", { exact: true })).toBeVisible();
	await sendSide(page, prompts.side);
	await expect(side.transcript.getByText("Analyzing the request", { exact: true }).first()).toBeVisible();
	await expect(side.transcript.getByText("cache-notes.txt", { exact: true })).toBeVisible();
	await expect(side.transcript.getByText("cache-preview.png", { exact: true })).toBeVisible();
	await expect(side.transcript.getByText("remove-me.txt", { exact: true })).toHaveCount(0);
	await expect.poll(() => dsh.llm.requests.find(({ last }) => last === prompts.side)?.imageCount).toBe(1);

	await sendSide(page, prompts.second);
	await expect(side.transcript.getByText("Queued", { exact: true })).toBeVisible();
	await expect(side.transcript.getByText(prompts.second, { exact: true })).toBeVisible();
	await expect(side.stopSide).toBeVisible();
	release();
	await expect(side.transcript).toContainText(answers.sideInherited);
	await expect(side.transcript).toContainText(answers.second);
	await expect(side.transcript.getByText("Queued", { exact: true })).toBeHidden();
	await expect(side.transcript.getByText(prompts.second, { exact: true })).toHaveCount(1);
	await expect(side.mainTranscript).not.toContainText("cache-notes.txt");
	expect(dsh.llm.requests.find(({ last }) => last === prompts.main)?.imageCount).toBe(0);
});

test("keeps the draft and attachment when the host refuses an upload", async ({ page, dsh }) => {
	await beginMain(page, dsh);
	const side = ui(page);
	await startSide(page);
	const picker = page.waitForEvent("filechooser");
	await side.panel.getByRole("button", { name: "Add attachments", exact: true }).click();
	await (await picker).setFiles({ name: "broken.png", mimeType: "image/png", buffer: Buffer.from("not a PNG") });

	await sendSide(page, prompts.second);
	await expect(side.panel.getByRole("alert")).toContainText("Could not upload broken.png");
	await expect(side.sideInput).toHaveValue(prompts.second);
	await expect(side.panel.getByRole("button", { name: "Remove broken.png", exact: true })).toBeVisible();
	expect(dsh.llm.requests.some(({ last }) => last === prompts.second)).toBe(false);

	await side.panel.getByRole("button", { name: "Remove broken.png", exact: true }).click();
	await side.sendSide.click();
	await expect(side.transcript).toContainText(answers.second);
});

const standardProcessTest = test.extend({ freshTimeContext: true });
standardProcessTest("shows side analysis, context and completion using the same labels as main chat", async ({ page, dsh }) => {
	await beginMain(page, dsh);
	await page.getByRole("button", { name: "Account menu", exact: true }).click();
	await page.getByRole("menuitem", { name: "Settings", exact: true }).click();
	const settings = page.getByRole("dialog", { name: "Settings", exact: true });
	const workDetails = settings.getByText("Work details", { exact: true }).locator("../..").getByRole("button");
	await workDetails.click();
	await page.getByRole("menuitem", { name: "Standard", exact: true }).click();
	await expect(workDetails).toHaveText("Standard");
	await settings.getByRole("button", { name: "Close", exact: true }).click();

	const side = ui(page);
	await sendMain(page, prompts.analysis);
	await expect(side.mainTranscript.getByText(answers.analysis, { exact: true })).toBeVisible();
	const mainComplete = side.mainTranscript.getByRole("button", { name: /^Completed in/ }).last();
	await mainComplete.click();
	await side.mainTranscript.getByRole("button", { name: "Analysis completed", exact: true }).last().click();
	await expect(side.mainTranscript.getByRole("button", { name: /Think.*Comparing the fixture values/ }).last()).toBeVisible();
	await expect(side.mainTranscript.getByRole("button", { name: /Context injection.*time-context/ }).last()).toBeVisible();

	const releaseReply = dsh.llm.holdBeforeReply(prompts.analysis);
	const releaseAnalysis = dsh.llm.hold(prompts.analysis);
	await startSide(page);
	await sendSide(page, prompts.analysis);
	const analyzing = side.transcript.getByRole("button", { name: /Analyzing the request/ });
	await expect(analyzing).toHaveAttribute("aria-expanded", "false");
	await analyzing.click();
	await expect(side.transcript.getByRole("button", { name: /Context injection.*time-context/ })).toBeVisible();

	releaseReply();
	await expect(analyzing).toHaveAccessibleName(/Analyzing the request.*Comparing the fixture values/);
	const reasoning = side.transcript.getByRole("button", { name: /Think.*Comparing the fixture values/ });
	await expect(reasoning).toBeVisible();
	await reasoning.click();
	await expect(side.transcript.getByText("Checking both values.", { exact: true })).toBeVisible();
	await expect(side.transcript.getByText(answers.analysis, { exact: true })).toBeHidden();

	releaseAnalysis();
	const complete = side.transcript.getByRole("button", { name: /^Completed in/ });
	const answer = side.transcript.getByText(answers.analysis, { exact: true });
	await expect(complete).toHaveAttribute("aria-expanded", "false");
	await expect(answer).toBeVisible();
	await complete.click();
	await side.transcript.getByRole("button", { name: "Analysis completed", exact: true }).click();
	await expect(reasoning).toBeVisible();
	await expect(side.transcript.getByRole("button", { name: /Context injection.*time-context/ })).toBeVisible();
	await expect(side.transcript.locator(".dsh-sidechat-row-user")).toHaveText([prompts.analysis]);
	await expect(answer).toBeVisible();
});

test("shows the side session's metrics without changing the parent metrics", async ({ page, dsh }) => {
	const release = dsh.llm.hold(prompts.side);
	await beginMain(page, dsh);
	const side = ui(page);
	const mainUsage = side.mainTranscript.locator('[data-composer-stat="usage"]');
	await expect(mainUsage).toContainText("1.1K tok");
	const mainBefore = await mainUsage.innerText();

	await startSide(page);
	const status = side.panel.getByRole("group", { name: "Side chat status" });
	const stat = (name) => status.locator('[data-dsh-sidechat-stat="' + name + '"]');
	await expect(stat("mode")).toHaveText(/^(Standard|Legacy) mode$/);
	await sendSide(page, prompts.side);
	await expect(side.transcript).toContainText(answers.sidePartial);
	release();
	await expect(side.transcript).toContainText(answers.sideInherited);
	await expect(stat("activity")).toHaveText(/\d+ turns \d+ steps · [\d.]+ tok\/s/);
	await expect(stat("usage")).toContainText("Cache hit 50%");
	await expect(stat("usage")).toContainText(/[34]\.1K tok/);
	const childUsage = await stat("usage").innerText();
	await expect(stat("context")).toHaveText(/^\d+%$/);
	await expect(mainUsage).toHaveText(mainBefore);

	await startSide(page);
	await expect(side.transcript).not.toContainText(answers.sideInherited);
	await expect(stat("usage")).not.toHaveText(childUsage);
});

test("counts background jobs only for the side chat that started them", async ({ page, dsh }) => {
	test.skip(process.platform === "win32", "The fixture starts a Unix shell job");
	await beginMain(page, dsh);
	const side = ui(page);
	await sendMain(page, prompts.background);
	await expect(side.mainTranscript.getByText(answers.background, { exact: true }).first()).toBeVisible();
	// DSH 0.4 moved the background-job list from a composer badge to the Session panel.
	await page.getByRole("button", { name: "Session panel" }).click();
	await expect(page.getByRole("button", { name: /Background jobs/ })).toBeVisible();
	await expect(page.getByText("1 total", { exact: true })).toBeVisible();
	await page.getByRole("button", { name: "Session panel" }).click();

	await startSide(page);
	const jobs = side.panel.locator('[data-dsh-sidechat-stat="jobs"]');
	await expect(jobs).toHaveCount(0);
	await sendSide(page, prompts.background);
	await expect(side.transcript.getByText(answers.background, { exact: true }).first()).toBeVisible();
	await expect(jobs).toHaveText("Background jobs running: 1");
	await expect(jobs).toHaveText("Background jobs: 1");

	await startSide(page);
	await expect(jobs).toHaveCount(0);
	await (await openSideMenu(page)).getByRole("menuitem", { name: /^DSH-QA-JOB/ }).click();
	await expect(jobs).toHaveText("Background jobs: 1");
});

test.describe("with PTC tools", () => {
	test.use({ ptc: true });
	test("groups a side turn's tool activity and keeps its completed answer outside the disclosure", async ({ page, dsh }) => {
		const releaseReply = dsh.llm.holdBeforeReply(prompts.process);
		await beginMain(page, dsh);
		const side = ui(page);
		await startSide(page);
		await sendSide(page, prompts.process);
		await expect(side.transcript.getByText(/Ran code.*thinking about the next step/).first()).toBeVisible();
		await expect.poll(() => dsh.llm.requests.filter(({ last }) => last === prompts.process).length).toBe(2);
		await expect(side.stopSide).toBeVisible();
		await expect(side.transcript).not.toContainText("return 2 + 2");

		releaseReply();
		const complete = side.transcript.getByRole("button", { name: /^Completed in/ });
		const answer = side.transcript.getByText(answers.process, { exact: true });
		const activity = side.transcript.getByText("Ran code", { exact: true });
		const detail = side.transcript.getByText("Compute the fixture value", { exact: true });
		await expect(complete).toHaveAttribute("aria-expanded", "false");
		await expect(answer).toBeVisible();
		await expect(activity).toBeHidden();

		await complete.click();
		await expect(complete).toHaveAttribute("aria-expanded", "true");
		await expect(activity).toBeVisible();
		await expect(detail).toBeHidden();
		await activity.click();
		await expect(detail).toBeVisible();
		await expect(side.transcript).not.toContainText("return 2 + 2");
		await expect(answer).toBeVisible();
		await complete.click();
		await expect(activity).toBeHidden();
		await expect(answer).toBeVisible();
		await expect(side.transcript).not.toContainText(prompts.main);
	});
});

test("New side chat focuses and reuses an empty side chat", async ({ page, dsh }) => {
	await beginMain(page, dsh);
	const side = ui(page);
	await startSide(page);
	await expect(side.sideInput).toBeVisible();
	await expect(side.panel.getByRole("button", { name: /Side chats|New side chat/ })).toHaveCount(0);
	const original = await side.sideInput.elementHandle();

	await startSide(page);
	await expect(side.sideInput).toBeFocused();
	const ready = side.transcript.getByText("New side chat ready. Type your question below.", { exact: true });
	await expect(ready).toBeVisible();
	expect(await side.sideInput.evaluate((input, initial) => input === initial, original)).toBe(true);
	await expect(side.sideInput).toHaveValue("");
	await sendSide(page, prompts.side);
	await expect(side.transcript).toContainText(answers.sideInherited);
	await expect(ready).toBeHidden();
});

test("the main header menu opens without the panel and only lists the current conversation's side chats", async ({ page, dsh }) => {
	await beginMain(page, dsh);
	const side = ui(page);
	await side.openSide.press("Enter");
	await expect(side.headerMenu.getByText("No side chats yet", { exact: true })).toBeVisible();
	await expect(side.headerMenu.getByRole("menuitem", { name: "New side chat", exact: true })).toBeFocused();
	await expect(side.panel).toBeHidden();
	await page.keyboard.press("Escape");
	await expect(side.headerMenu).toBeHidden();
	await expect(side.openSide).toBeFocused();

	await startSide(page);
	await sendSide(page, prompts.side);
	await expect(side.transcript).toContainText(answers.sideInherited);
	await closeSide(page);
	await page.reload();
	const history = await openSideMenu(page);
	await expect(history.getByRole("menuitem", { name: /Explain the cache/ })).toBeVisible();
	await expect(side.panel).toBeHidden();
	await history.getByRole("menuitem", { name: /Explain the cache/ }).click();
	await expect(side.transcript).toContainText(answers.sideInherited);

	await page.getByRole("button", { name: "New session", exact: true }).filter({ hasText: "New Session" }).click();
	await sendMain(page, prompts.main);
	await expect(side.mainTranscript.getByText(answers.main, { exact: true })).toBeVisible();
	const other = await openSideMenu(page);
	await expect(other.getByText("No side chats yet", { exact: true })).toBeVisible();
	await expect(other.getByRole("menuitem")).toHaveCount(1);
});

test("switches two branches and restores the selected thread and each draft on close and reload", async ({ page, dsh }) => {
	await beginMain(page, dsh);
	const side = ui(page);
	await startSide(page);
	await sendSide(page, prompts.side);
	await expect(side.transcript).toContainText(answers.sideInherited);
	await side.sideInput.fill("First branch draft");

	await startSide(page);
	await expect(side.sideInput).toBeFocused();
	await expect(side.sideInput).toHaveValue("");
	await expect(side.transcript).not.toContainText(prompts.side);
	await sendSide(page, prompts.second);
	await expect(side.transcript).toContainText(answers.second);
	await side.sideInput.fill("Second branch draft");

	const history = await openSideMenu(page);
	await expect(history.getByRole("menuitem")).toHaveCount(3);
	await history.getByRole("menuitem", { name: /Explain the cache/ }).click();
	await expect(side.sideInput).toHaveValue("First branch draft");
	await expect(side.transcript).toContainText(answers.sideInherited);
	await expect(side.transcript).not.toContainText(answers.second);

	await closeSide(page);
	const menu = await openSideMenu(page);
	await expect(menu.getByRole("menuitem")).toHaveCount(3);
	await menu.getByRole("menuitem", { name: /Explain the cache/ }).click();
	await expect(side.sideInput).toHaveValue("First branch draft");
	await page.reload();
	await expect(side.sideInput).toHaveValue("First branch draft");
	await expect(side.transcript).toContainText(answers.sideInherited);
	await (await openSideMenu(page)).getByRole("menuitem", { name: /DSH-QA-SECOND/ }).click();
	await expect(side.sideInput).toHaveValue("Second branch draft");
	await expect(side.transcript).toContainText(answers.second);
	await expect(side.transcript).not.toContainText(prompts.side);
});

test("a long side-chat history keeps every label at full height and scrolls to the oldest entry", async ({ page, dsh }) => {
	test.setTimeout(90_000);
	await page.setViewportSize({ width: 1280, height: 640 });
	await beginMain(page, dsh);
	const side = ui(page);
	await startSide(page);
	const count = 24;
	const historyPrompt = (index) => "历史侧聊 " + String(index).padStart(2, "0") + " ｜ 核对缓存配置和推理参数（DSH-QA-HISTORY）";
	for (let index = 1; index <= count; index += 1) {
		await sendSide(page, historyPrompt(index));
		await expect(side.transcript.getByText("Fixture conversation", { exact: true })).toBeVisible();
		await expect(side.sendSide).toBeVisible();
		if (index < count) {
			await startSide(page);
			await expect(side.sideInput).toBeVisible();
			await expect(side.transcript).not.toContainText(historyPrompt(index));
		}
	}

	const menu = await openSideMenu(page);
	const rows = menu.getByRole("menuitem", { name: /历史侧聊/ });
	await expect(rows).toHaveCount(count);
	const heights = await rows.evaluateAll((elements) => elements.map((row) => row.getBoundingClientRect().height));
	expect(Math.min(...heights), "history rows must fit a full line with padding").toBeGreaterThanOrEqual(28);

	const oldest = rows.filter({ hasText: /历史侧聊 01/ });
	await expect(oldest).not.toBeInViewport();
	await oldest.scrollIntoViewIfNeeded();
	await expect(oldest).toBeInViewport();
	await oldest.click();
	await expect(menu).toBeHidden();
	await expect(side.transcript.getByText(historyPrompt(1), { exact: true })).toBeVisible();

	await closeSide(page);
	const headerMenu = await openSideMenu(page);
	await expect(headerMenu.getByRole("menuitem")).toHaveCount(count + 1);
	await headerMenu.getByRole("menuitem", { name: /历史侧聊 02/ }).click();
	await expect(side.transcript.getByText(historyPrompt(2), { exact: true })).toBeVisible();
});

test("keeps native quoting, forwards with provenance, and promotes the original side chat", async ({ page, dsh }) => {
	await beginMain(page, dsh);
	const side = ui(page);
	await startSide(page);
	await sendSide(page, prompts.side);
	await expect(side.transcript).toContainText(answers.sideInherited);
	await expect(side.sendSide).toBeVisible();
	await side.more.click();
	await side.panel.getByRole("menuitem", { name: "Bring back", exact: true }).click();
	await expect(side.mainInput).toContainText(answers.sideInherited);

	await side.more.click();
	await side.panel.getByRole("menuitem", { name: "Sync to main and continue", exact: true }).click();
	const forwarded = side.mainTranscript.locator("[data-dsh-sidechat-forward]");
	await expect(forwarded).toHaveCount(1);
	await expect(forwarded).toContainText("Sent from side chat");
	await expect(side.mainTranscript).toContainText(answers.forward);
	await expect(side.mainInput).toContainText(answers.sideInherited);

	await side.mainInput.press("ControlOrMeta+a");
	await side.mainInput.press("Backspace");
	await expect(side.mainInput).not.toContainText(answers.sideInherited);
	await selectText(side.mainTranscript.getByText(answers.main, { exact: true }));
	const gesture = page.locator("[data-text-interaction-surface]").filter({ has: page.getByRole("button", { name: "Ask in side chat" }) });
	await expect(gesture.getByRole("button", { name: "Quote text", exact: true })).toBeVisible();
	await gesture.getByRole("button", { name: "Ask in side chat" }).click();
	await expect(side.panel.locator("blockquote")).toContainText(answers.main);
	await expect(side.transcript).not.toContainText(prompts.side);
	await side.sideInput.fill(prompts.quote);
	await side.sideInput.press("Enter");
	await expect(side.transcript).toContainText(answers.quote);
	await expect(side.panel.locator(".dsh-sidechat-import")).toHaveCount(0);

	await (await openSideMenu(page)).getByRole("menuitem", { name: /Explain the cache/ }).click();
	await expect(side.transcript).toContainText(answers.sideInherited);
	await side.more.click();
	await side.panel.getByRole("menuitem", { name: "Open as chat", exact: true }).click();
	await expect(side.mainTranscript.getByText(prompts.side, { exact: true })).toBeVisible();
});

test("opens the panel from the slash and shortcut registries, and scopes permission changes to the child", async ({ page, dsh }) => {
	// Chromium on a Linux CI runner can exercise the supported Windows Web binding.
	await page.addInitScript(() => Object.defineProperty(navigator, "platform", { value: "Win32" }));
	const errors = [];
	page.on("pageerror", (error) => errors.push(error.message));
	await beginMain(page, dsh);
	const side = ui(page);

	await side.openSide.focus();
	await page.keyboard.press("Control+Alt+KeyS");
	await expect(side.sideInput).toBeVisible();
	const permission = side.panel.getByTitle("Permission level for this side chat");
	await permission.click();
	await expect(side.panel.getByRole("menuitem", { name: "Full Access", exact: true })).toBeDisabled();
	await expect(side.panel.getByRole("menuitem", { name: "Auto Review", exact: true })).toHaveCount(0);
	await side.panel.getByRole("menuitem", { name: "Read Only", exact: true }).click();
	await expect(side.panel.getByRole("button", { name: "Read Only", exact: true })).toBeVisible();
	await expect(page.getByRole("button", { name: "Access mode, current: Workspace Write" })).toBeVisible();

	await side.more.click();
	await expect(side.panel.getByRole("menu")).toBeVisible();
	await page.keyboard.press("Escape");
	await expect(side.panel.getByRole("menu")).toBeHidden();
	await side.more.click();
	await side.sideInput.click();
	await expect(side.panel.getByRole("menu")).toBeHidden();

	await closeSide(page);
	await side.mainInput.click();
	await page.keyboard.type("/side");
	await page.keyboard.press("Enter");
	await expect(side.sideInput).toBeVisible();
	await expect(side.panel.getByRole("button", { name: "Read Only", exact: true })).toBeVisible();
	expect(errors).toEqual([]);
});

test.describe("with the DSH auto-review integration", () => {
	test.use({ autoReview: true });

	test("enables Auto Review in one side chat only after native confirmation", async ({ page, dsh }) => {
		await beginMain(page, dsh);
		const side = ui(page);
		await startSide(page);
		await side.sideInput.fill("Keep this draft during confirmation");
		const parentPermission = page.getByRole("button", { name: "Access mode, current: Workspace Write" });
		const permission = side.panel.getByTitle("Permission level for this side chat");
		const option = side.panel.getByRole("menuitem", { name: "Auto Review", exact: true });
		const dialog = page.getByRole("dialog", { name: "Enable Auto Review (experimental)?" });
		const confirm = dialog.getByRole("button", { name: "Enable Auto Review", exact: true });

		await permission.click();
		await expect(option).toBeEnabled();
		await option.click();
		await expect(dialog).toBeVisible();
		await expect(confirm).toBeDisabled();
		await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
		await expect(dialog).toBeHidden();
		await expect(permission).toHaveText(/Workspace Write/);
		await expect(side.sideInput).toHaveValue("Keep this draft during confirmation");

		await permission.click();
		await option.click();
		await expect(confirm).toBeDisabled();
		await dialog.getByRole("checkbox").check();
		await expect(confirm).toBeEnabled();
		await confirm.click();
		await expect(dialog).toBeHidden();
		await expect(permission).toHaveText(/Auto Review/);
		await expect(parentPermission).toBeVisible();

		await sendSide(page, prompts.side);
		await expect(side.transcript).toContainText(answers.sideInherited);
		await page.reload();
		await expect(permission).toHaveText(/Auto Review/);
		await expect(parentPermission).toBeVisible();
	});
});

test("selecting a second model changes only the side conversation", async ({ page, dsh }) => {
	await beginMain(page, dsh);
	await startSide(page);
	const { panel } = ui(page);
	const picker = panel.locator(".dsh-sidechat-chip-model");
	await picker.click();
	await panel.getByText("Second Choice", { exact: true }).click();
	await expect(picker).toContainText(/Second Choice|qa-second/);
	await expect(page.getByRole("button", { name: "Select model, current Fixture Chat" })).toBeVisible();
});
