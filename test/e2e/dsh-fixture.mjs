import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";

const repo = fileURLToPath(new URL("../../", import.meta.url));
const provider = "sidechat-fixture";
const model = "fixture-chat";
const localKey = "local-sidechat-test-key";

export const prompts = {
	main: "DSH-QA-MAIN Establish cache eviction rules",
	mainRunning: "DSH-QA-PARENT-RUNNING Wait for the second main result",
	mainQueued: "DSH-QA-PARENT-QUEUED Handle this in the main chat",
	side: "DSH-QA-SIDE Explain the cache",
	hello: "你好",
	stop: "DSH-QA-STOP Wait in this side chat",
	second: "DSH-QA-SECOND Check another detail",
	quote: "DSH-QA-QUOTE Explain the selected sentence",
	process: "DSH-QA-PROCESS Calculate a fixture value with a tool",
	analysis: "DSH-QA-ANALYSIS Compare the two fixture values",
	background: "DSH-QA-JOB Start a fixture background job",
};

export const answers = {
	main: "Main fixture states the cache eviction rule.",
	mainPartial: "Main reply is streaming.",
	mainDone: "Main reply finished.",
	mainQueued: "Main chat is answering the queued question.",
	hello: "Side chat received the greeting.",
	sidePartial: "Side reply is streaming.",
	sideInherited: "Side reply inherited the completed main turn.",
	sideNoInheritance: "Side reply has no inherited main turn.",
	second: "Second side chat finished.",
	quote: "Side reply received the quoted main answer.",
	noQuote: "Side reply did not receive the quoted main answer.",
	forward: "Main reply received the forwarded side chat.",
	process: "The fixture value is four.",
	analysis: "The fixture values match.",
	analysisPreview: "Comparing the fixture values.",
	background: "The fixture job started.",
};

function messageText(content) {
	return typeof content === "string" ? content : (content ?? []).map((block) => block.text ?? "").join("");
}

function deferred() {
	let resolve;
	const promise = new Promise((done) => { resolve = done; });
	return { promise, resolve };
}

async function createProvider() {
	const requests = [];
	const gates = new Map();
	const replyGates = new Map();
	const failures = [];
	const server = createServer(async (request, response) => {
		try {
			if (request.method !== "POST" || request.url !== "/v1/chat/completions") {
				response.writeHead(404).end();
				return;
			}
			if (request.headers.authorization !== "Bearer " + localKey) {
				response.writeHead(401).end();
				return;
			}

			const chunks = [];
			for await (const chunk of request) chunks.push(chunk);
			const body = JSON.parse(Buffer.concat(chunks));
			const userMessages = body.messages.filter((message) => message.role === "user");
			const user = userMessages.map((message) => messageText(message.content));
			const text = user.findLast((message) => message.includes("DSH-QA-")
				|| message.includes("<side-chat source=") || message.trim() === prompts.hello) ?? "";
			const forwarded = text.includes("<side-chat source=");
			const last = forwarded ? "" : Object.values(prompts).find((prompt) => text.includes(prompt)) ?? "";
			const imageCount = userMessages.reduce((count, message) => count + (Array.isArray(message.content)
				? message.content.filter((block) => block.type === "image_url").length : 0), 0);
			requests.push({ user, last, imageCount });
			const has = (prompt) => user.some((message) => message.includes(prompt));
			const inherited = has(prompts.main) && !has(prompts.mainRunning);

			let first;
			let rest = "";
			if (forwarded && text.includes(answers.sideInherited)) first = answers.forward;
			else if (last === prompts.main) first = answers.main;
			else if (last === prompts.mainRunning) {
				first = answers.mainPartial;
				rest = " " + answers.mainDone;
			} else if (last === prompts.mainQueued) first = answers.mainQueued;
			else if (last === prompts.hello) first = answers.hello;
			else if (last === prompts.side) {
				first = answers.sidePartial;
				rest = " " + (inherited ? answers.sideInherited : answers.sideNoInheritance)
					+ "\n\n" + "The **Markdown** answer remains visible in the transcript. ".repeat(14).trim();
			} else if (last === prompts.second) first = answers.second;
			else if (last === prompts.stop) first = "Side reply can be stopped.";
			else if (last === prompts.quote) first = text.includes("> " + answers.main) ? answers.quote : answers.noQuote;
			else if (last === prompts.process) first = answers.process;
			else if (last === prompts.analysis) first = answers.analysis;
			else if (last === prompts.background) first = answers.background;
			else first = "Fixture conversation";

			const toolTurn = last === prompts.process && !body.messages.some((message) => message.role === "tool");
			const jobPromptAt = body.messages.findLastIndex((message) => message.role === "user" && messageText(message.content).includes(prompts.background));
			const jobTurn = last === prompts.background && !body.messages.slice(jobPromptAt + 1).some((message) => message.role === "tool");
			const beforeReply = toolTurn || jobTurn ? undefined : replyGates.get(last);
			if (beforeReply) await Promise.race([beforeReply.promise, once(response, "close")]);
			if (response.destroyed) return;
			const envelope = { id: "chatcmpl-sidechat-fixture", model, created: 1 };
			if (!body.stream) {
				response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({
					...envelope, object: "chat.completion",
					choices: [{ index: 0, message: { role: "assistant", content: first + rest }, finish_reason: "stop" }],
				}));
				return;
			}
			response.writeHead(200, { "content-type": "text/event-stream" });
			const send = (delta, finishReason = null) => {
				response.write("data: " + JSON.stringify({
					...envelope,
					object: "chat.completion.chunk",
					choices: [{ index: 0, delta, finish_reason: finishReason }],
				}) + "\n\n");
			};
			if (toolTurn) {
				if (!body.tools?.some((tool) => tool.function?.name === "run_code")) throw new Error("Fixture requires the DSH run_code tool");
				send({ role: "assistant", content: "Calculating the fixture value." });
				send({ tool_calls: [{
					index: 0, id: "call_sidechat_process", type: "function",
					function: { name: "run_code", arguments: JSON.stringify({ description: "Compute the fixture value", code: "return 2 + 2" }) }
				}] });
				send({}, "tool_calls");
				response.end("data: [DONE]\n\n");
				return;
			}
			if (jobTurn) {
				if (!body.tools?.some((tool) => tool.function?.name === "bash")) throw new Error("Fixture requires the DSH bash tool");
				send({ tool_calls: [{
					index: 0, id: "call_sidechat_job", type: "function",
					function: { name: "bash", arguments: JSON.stringify({
						description: "Start fixture job", command: "sleep 5 && printf 'fixture job done\\n'", run_in_background: true
					}) }
				}] });
				send({}, "tool_calls");
				response.end("data: [DONE]\n\n");
				return;
			}
			const gate = gates.get(last);
			if (last === prompts.analysis) {
				send({ role: "assistant", reasoning_content: "**" + answers.analysisPreview + "**\n\nChecking both values." });
			} else {
				send({ role: "assistant", content: first });
			}
			if (gate) await Promise.race([gate.promise, once(response, "close")]);
			if (response.destroyed) return;
			if (last === prompts.analysis) send({ content: first });
			if (rest) send({ content: rest });
			send({}, "stop");
			if (last === prompts.main || last === prompts.side) {
				const input = last === prompts.main ? 1000 : 3000;
				response.write("data: " + JSON.stringify({
					...envelope,
					object: "chat.completion.chunk",
					choices: [],
					usage: { prompt_tokens: input, completion_tokens: 50, total_tokens: input + 50, prompt_tokens_details: { cached_tokens: input / 2 } },
				}) + "\n\n");
			}
			response.end("data: [DONE]\n\n");
		} catch (error) {
			if (response.destroyed) return;
			failures.push(error.message);
			if (response.headersSent) response.destroy();
			else response.writeHead(500).end();
		}
	});

	server.listen(0, "127.0.0.1");
	await once(server, "listening");
	return {
		url: "http://127.0.0.1:" + server.address().port + "/v1",
		requests,
		failures,
		hold(prompt) {
			const gate = deferred();
			gates.set(prompt, gate);
			return gate.resolve;
		},
		holdBeforeReply(prompt) {
			const gate = deferred();
			replyGates.set(prompt, gate);
			return gate.resolve;
		},
		close() {
			for (const gate of gates.values()) gate.resolve();
			for (const gate of replyGates.values()) gate.resolve();
			return new Promise((resolve) => {
				server.close(resolve);
				server.closeAllConnections();
			});
		},
	};
}

function bootUrl(child, getOutput) {
	return new Promise((resolve, reject) => {
		const timer = setTimeout(() => complete(new Error("DSH did not start")), 30_000);
		const read = () => {
			const url = getOutput().match(/http:\/\/127\.0\.0\.1:\d+\/\?token=[\w-]+/u)?.[0];
			if (url) complete(null, url);
		};
		const exit = (code, signal) => complete(new Error("DSH exited before startup (" + (signal ?? code) + ")"));
		function complete(error, url) {
			clearTimeout(timer);
			child.stdout.off("data", read);
			child.stderr.off("data", read);
			child.off("error", complete);
			child.off("exit", exit);
			if (error) reject(new Error(error.message + "\n" + getOutput().replace(/token=[\w-]+/gu, "token=<redacted>").slice(-5000)));
			else resolve(url);
		}
		child.stdout.on("data", read);
		child.stderr.on("data", read);
		child.once("error", complete);
		child.once("exit", exit);
		read();
	});
}

async function stop(child) {
	if (!child?.pid || child.exitCode !== null || child.signalCode !== null) return;
	const exited = once(child, "exit");
	child.kill("SIGTERM");
	const forced = await Promise.race([exited.then(() => false), delay(2500, true, { ref: false })]);
	if (forced) {
		child.kill("SIGKILL");
		await exited;
	}
}

export async function startHarness({ autoReview = false, ptc = false, freshTimeContext = false } = {}) {
	const directory = await mkdtemp(join(tmpdir(), "dsh-sidechat-test-"));
	let llm;
	let child;

	async function close() {
		try {
			await stop(child);
		} finally {
			try {
				await llm?.close();
			} finally {
				await rm(directory, { recursive: true, force: true, maxRetries: 2 });
			}
		}
	}

	try {
		llm = await createProvider();
		const home = join(directory, "dsh-home");
		const documentsDirectory = join(directory, "documents");
		const workspace = join(documentsDirectory, "deepseek-harness", "default-workspace");
		const profile = join(home, "profiles", "web");
		await mkdir(workspace, { recursive: true });
		await mkdir(join(profile, "node_modules"), { recursive: true });
		await symlink(repo, join(profile, "node_modules", "dsh-sidechat"), "junction");
		await Promise.all([
			writeFile(join(profile, "package.json"), JSON.stringify({
				name: "dsh-sidechat-test",
				private: true,
				dependencies: { "dsh-sidechat": "link:" + repo },
				dsh: { profile: { bundles: [
					"@deepseek-ai/dsh-base", "@deepseek-ai/dsh-web-app", "dsh-sidechat",
					...(autoReview ? ["@deepseek-ai/dsh-experimental-auto-review"] : []),
				] } },
			})),
			writeFile(join(profile, "cordis.yml"), "[]\n"),
			// JSON is valid YAML and keeps dynamic values out of YAML interpolation.
			writeFile(join(profile, "cordis.patch.yml"), JSON.stringify([
				{ id: "workspace-controller", config: { documentsDirectory } },
				{ id: "agent-default-model", config: { provider, model } },
				...(freshTimeContext ? [{ insert: [{
					id: "sidechat-test-time-context", name: "@deepseek-ai/dsh-time-context", config: { refreshIntervalMs: 0 }
				}] }] : []),
				// DSH 0.4.1 defaults new sessions to PTC; standard-mode cases must say so.
				{ id: "agent-preset-registry", config: { default: ptc ? "ptc" : "standard", legacyEnabled: true } },
				{ id: "llm-pi-ai", config: { providers: {
					[provider]: { apiKeyEnv: "SIDECHAT_TEST_PROVIDER_KEY", api: "openai-completions",
						baseURL: llm.url, models: [
							{ id: model, name: "Fixture Chat", input: ["text", "image"] },
							{ id: "qa-second", name: "Second Choice", input: ["text"] },
						] },
				} } },
			])),
		]);
		const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/(?:API_KEY|ACCESS_TOKEN|AUTH_TOKEN)/iu.test(key)));
		child = spawn(process.env.DSH_BIN || "dsh", ["web", "--host", "127.0.0.1", "--port", "0", "--no-open"], {
			cwd: workspace,
			env: { ...env, DSH_HOME: home, SIDECHAT_TEST_PROVIDER_KEY: localKey },
			stdio: ["ignore", "pipe", "pipe"],
		});
		let output = "";
		const append = (chunk) => { output = (output + chunk).slice(-15000); };
		child.stdout.on("data", append);
		child.stderr.on("data", append);
		const url = await bootUrl(child, () => output);
		return { url, llm, close };
	} catch (error) {
		await close();
		throw error;
	}
}
