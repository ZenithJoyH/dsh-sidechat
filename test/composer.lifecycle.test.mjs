import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { randomUUID } from "node:crypto";

const source = readFileSync(new URL("../lib/client.js", import.meta.url), "utf8");

// Render one actual component at a time. Keep each render's event handlers so
// tests can dispatch two UI actions before React would commit the next render.
function fixture({ quote = "", draft = "", handoffId, values = new Map(), modelViews = {}, fresh = false, fork, create, permissionCatalog, modelCatalog, riskConfirmation } = {}) {
	let definition;
	let active;
	let storageBlocked = false;
	const native = { draft: "", quotes: [] };
	const hostInput = {
		state: { getSnapshot: () => native },
		setDraft(value) { native.draft = value; },
		insertQuote(value) { native.quotes.push(value); return true; }
	};
	const createElement = (type, props, ...children) => ({ type, props: props ?? {}, children });
	const react = {
		createElement,
		Component: class {},
		createContext: (value) => ({ value }),
		useState(initial) {
			const cell = active.cell(() => ({
				value: typeof initial === "function" ? initial() : initial
			}));
			return [cell.value, (next) => {
				cell.value = typeof next === "function" ? next(cell.value) : next;
			}];
		},
		useRef(value) { return active.cell(() => ({ current: value })); },
		useEffect(effect, deps) {
			const frame = active;
			const cell = frame.cell(() => ({}));
			if (!cell.deps || !deps || deps.some((dep, i) => !Object.is(dep, cell.deps[i]))) {
				frame.effects.push(() => {
					cell.cleanup?.();
					cell.deps = deps;
					cell.cleanup = effect();
				});
			}
		},
		useSyncExternalStore(subscribe, getSnapshot) {
			const frame = active;
			react.useEffect(() => subscribe(() => { frame.storeUpdates += 1; }), [subscribe]);
			return getSnapshot();
		},
		useMemo: (fn) => fn(),
		useCallback: (fn) => fn
	};
	runInNewContext(source, {
		crypto: { randomUUID },
		window: { __ModuleLoader__: { load(value) { definition = value; } } },
		localStorage: {
			get length() { return values.size; },
			getItem: (key) => values.get(key) ?? null,
			setItem: (key, value) => {
				if (storageBlocked && key.includes(".composer.")) throw new Error("injected storage failure");
				values.set(key, value);
			},
			removeItem: (key) => { values.delete(key); },
			key: (i) => [...values.keys()][i] ?? null,
		},
		console,
		setTimeout,
		clearTimeout,
		requestAnimationFrame: (callback) => callback(),
	});
	const mod = definition.factory((id) => id === "react" ? react : { RiskConfirmation: riskConfirmation });
	const registrations = new Map();
	let current = "parent";
	const listSnapshot = { byId: {}, ids: [] };
	const mounted = { id: "parent" };
	const sidebar = { mounted: { getSnapshot: () => mounted.id }, focus() {}, active: () => ({ id: "tab" }), openTab() { assert.fail("live panel must be reused"); } };
	let open;
	const modelCalls = [];
	const calls = { uploads: [] };
	const modelRpc = { selectModel: async (request) => { modelCalls.push(request); return { ok: true }; } };
	const ctx = {
		get: (name) => ({
			conversation: { input: { for: () => hostInput } },
			fileUpload: {
				upload: async (id, file, name) => { calls.uploads.push(["file", id, file, name]); return { ok: true, value: { receiptId: "notes-receipt", file: { attachmentId: "notes-id", name, bytes: file.size } } }; },
				uploadImage: async (id, file, mime, name) => { calls.uploads.push(["image", id, file, mime, name]); return { ok: true, value: { receiptId: "image-receipt", image: { attachmentId: "image-id", mediaType: mime, bytes: file.size, width: 1, height: 1 } } }; }
			},
			sidebarRight: sidebar,
			"remote.session": modelRpc,
			"remote.models": modelCatalog && { catalog: async () => ({ ok: true, value: { groups: modelCatalog } }) },
			"remote.permissionPresets": permissionCatalog && { catalog: async () => ({ ok: true, value: { options: permissionCatalog } }) }
		})[name],
		provide: (_name, service) => { open = service.open; return () => {}; },
		sessions: {
			binding: () => undefined,
			list: {
				getSnapshot: () => Object.assign(listSnapshot, { current }),
				subscribe: () => () => {},
			}
		},
		effect: (fn) => fn(),
		slots: {
			inject: (_name, fn) => fn(),
			register: (opts, component) => {
				registrations.set(opts.name, component);
				return () => {};
			}
		}
	};
	mod.apply(ctx);
	const panel = registrations.get("sidebar.right.pane.tab")({}).children[0].type;

	function renderComponent(Component, props) {
		const hooks = [];
		let index;
		const frame = {
			effects: [],
			storeUpdates: 0,
			cell(make) {
				const i = index++;
				return hooks[i] ?? (hooks[i] = make());
			},
			render() {
				index = 0;
				active = frame;
				try { return Component(props); }
				finally {
					active = undefined;
					frame.effects.splice(0).forEach((effect) => effect());
				}
			},
			unmount() { for (const hook of hooks) hook.cleanup?.(); },
		};
		return frame;
	}
	const session = { prompt: async () => ({ ok: true }) };
	const sideB = { prompt: async () => ({ ok: true }) };
	const parent = { getSnapshot: () => ({ nodes: [{ seq: 1 }] }) };
	const bindings = { parent: { session: parent, ctx: {} }, "side-a": { session, ctx: {} }, "side-b": { session: sideB, ctx: {} } };
	const setModelViews = {};
	for (const [id, binding] of Object.entries(bindings)) {
		let value = modelViews[id];
		const listeners = new Set();
		const face = {
			getSnapshot: () => value,
			subscribe(listener) { listeners.add(listener); return () => { listeners.delete(listener); }; }
		};
		binding.session.projections = { faceOf: (name) => name === "modelSelection" ? face : undefined };
		setModelViews[id] = (next) => {
			value = next;
			for (const listener of listeners) listener();
		};
	}
	ctx.sessions.fork = fork ?? (async ({ sessionId }) => {
		assert.equal(sessionId, "parent");
		return "side-a";
	});
	ctx.sessions.create = create;
	ctx.sessions.binding = (id) => bindings[id];
	const mountPanel = () => renderComponent(panel, {
		ctx, sessionId: "parent", useTabInfo: () => ({
			tab: { id: "tab", navigation: { params: { parentSessionId: "parent", childId: fresh ? undefined : "side-a", quote, draft, handoffId } } }
		})
	});
	let panelFrame = mountPanel();
	panelFrame.render();
	function panelBody() { return panelFrame.render(); }
	function findComposer(id) {
		for (let frame = 0; frame < 5; frame++) {
			const composer = find(panelBody(), (n) => n.props.childId === id && n.props.session === bindings[id].session);
			if (composer) return composer;
		}
		assert.fail("host slot should render the side composer for " + id);
	}
	return {
		native, values, session, sideB, panelBody, modelCalls, mounted, sidebar, ctx, calls, mod,
		button: (nodes, label) => find(nodes, (n) => n.type === "button" && n.props["aria-label"] === label),
		textField: field,
		setModelView: (id, value) => setModelViews[id](value),
		reopenPanel() {
			panelFrame.unmount();
			panelFrame = mountPanel();
			panelFrame.render();
		},
		get composer() { return findComposer("side-a"); },
		setCurrent: (id) => { current = id; mounted.id = id; },
		importDraft: (text) => open("parent", text),
		importQuote: (text) => mod.__test.openSideChat(ctx, "parent", "", text),
		newQuote: (text) => mod.__test.openSideChat(ctx, "parent", "", text, { childId: "" }),
		switchTo: (id) => mod.__test.openSideChat(ctx, "parent", "", "", { childId: id }),
		blockStorage: (value) => { storageBlocked = value; },
		render(opts = {}) {
			const composer = findComposer(opts.childId ?? "side-a");
			return renderComponent(composer.type, { ...composer.props, ...opts });
		},
		renderIsolated(opts) {
			const composer = findComposer("side-a");
			return renderComponent(composer.type, { ...composer.props, ...opts });
		}
	};
}

function find(node, predicate) {
	if (Array.isArray(node)) {
		for (const child of node) {
			const match = find(child, predicate);
			if (match) return match;
		}
		return null;
	}
	if (node === null || typeof node !== "object") return null;
	return predicate(node) ? node : find(node.children, predicate);
}
const modelLabel = (nodes) => find(nodes, (n) => n.props.className === "dsh-sidechat-model").children[0];
const field = (nodes) => find(nodes, (n) => n.type === "textarea");
const sendButton = (nodes) => find(nodes, (n) => n.props.className === "dsh-sidechat-send");
const enter = { key: "Enter", preventDefault() {} };
const flush = () => new Promise((resolve) => setImmediate(resolve));
function deferred() {
	let resolve;
	const promise = new Promise((r) => { resolve = r; });
	return { promise, resolve };
}
const storedText = (f, child) => JSON.parse(f.values.get("dsh.sidechat.v1.composer." + child)).text;

test("a rapid Enter and click before the next render queue one prompt", async () => {
	const f = fixture();
	const wait = deferred();
	const calls = [];
	f.session.prompt = async (...args) => { calls.push(args); return wait.promise; };
	const view = f.render();
	field(view.render()).props.onChange({ target: { value: "question" } });
	const nodes = view.render();
	field(nodes).props.onKeyDown(enter);
	sendButton(nodes).props.onClick();
	wait.resolve({ ok: true });
	await flush();
	assert.equal(calls.length, 1);
	assert.equal(calls[0][0][0].text, "question");
	assert.equal(calls[0][1], "queue");
	assert.equal(field(view.render()).props.value, "");
});

test("IME confirmation and Shift+Enter do not submit the draft", async () => {
	const f = fixture();
	const prompts = [];
	f.session.prompt = async (...args) => { prompts.push(args); return { ok: true }; };
	const view = f.render();
	field(view.render()).props.onChange({ target: { value: "侧聊问题" } });
	let prevented = 0;
	for (const keyboard of [{ nativeEvent: { isComposing: true } }, { keyCode: 229 }, { shiftKey: true }]) {
		field(view.render()).props.onKeyDown({ key: "Enter", ...keyboard, preventDefault: () => { prevented += 1; } });
	}
	assert.equal(prevented, 0);
	assert.deepEqual(prompts, []);
	assert.equal(field(view.render()).props.value, "侧聊问题");

	field(view.render()).props.onKeyDown(enter);
	await flush();
	assert.equal(prompts.length, 1);
	assert.equal(prompts[0][0][0].text, "侧聊问题");
});

test("a refused stop leaves the draft intact and can be retried in the same child", async () => {
	const f = fixture();
	let calls = 0;
	f.session.cancel = async () => ++calls === 1
		? { ok: false, error: { message: "try stopping again" } }
		: { ok: true };
	f.sideB.cancel = async () => { assert.fail("stop must target the displayed child"); };
	const view = f.render({ running: true });
	const stop = () => find(view.render(), (node) => node.props["aria-label"] === "Stop");
	const error = () => find(view.render(), (node) => node.children[0] === "try stopping again");
	field(view.render()).props.onChange({ target: { value: "next message" } });
	stop().props.onClick();
	await flush();
	assert.ok(error());
	assert.equal(storedText(f, "side-a"), "next message");
	stop().props.onClick();
	await flush();
	assert.equal(error(), null);
	assert.equal(calls, 2);
});

test("a successful send does not erase a newer draft typed while waiting", async () => {
	const f = fixture();
	const wait = deferred();
	f.session.prompt = () => wait.promise;
	const view = f.render();
	field(view.render()).props.onChange({ target: { value: "question" } });
	sendButton(view.render()).props.onClick();
	field(view.render()).props.onChange({ target: { value: "next draft" } });
	wait.resolve({ ok: true });
	await flush();
	assert.equal(field(view.render()).props.value, "next draft");
	assert.equal(storedText(f, "side-a"), "next draft");
});

test("a rejected send retains the draft and is retryable", async () => {
	const f = fixture();
	let calls = 0;
	f.session.prompt = async () => ++calls === 1 ? { ok: false, error: { message: "offline" } } : { ok: true };
	const view = f.render();
	field(view.render()).props.onChange({ target: { value: "retain me" } });
	sendButton(view.render()).props.onClick();
	await flush();
	assert.equal(field(view.render()).props.value, "retain me");
	assert.equal(storedText(f, "side-a"), "retain me");
	sendButton(view.render()).props.onClick();
	await flush();
	assert.equal(calls, 2);
	assert.equal(field(view.render()).props.value, "");
});

test("a late acknowledgment does not erase another child's draft after a switch", async () => {
	const f = fixture();
	assert.equal(f.composer.props.key, "side-a");
	const wait = deferred();
	f.session.prompt = () => wait.promise;
	const a = f.render();
	field(a.render()).props.onChange({ target: { value: "submit A" } });
	sendButton(a.render()).props.onClick();
	a.unmount();

	const b = f.renderIsolated({ childId: "side-b", session: { prompt: async () => ({ ok: true }) } });
	field(b.render()).props.onChange({ target: { value: "draft B" } });
	wait.resolve({ ok: true });
	await flush();
	assert.equal(storedText(f, "side-a"), "");
	assert.equal(storedText(f, "side-b"), "draft B");
	assert.equal(field(b.render()).props.value, "draft B");
});

test("the side composer disappears when the child becomes the main conversation", () => {
	const f = fixture();
	f.setCurrent("side-a");
	const body = f.panelBody();
	assert.ok(find(body, (n) => n.props.className === "dsh-sidechat-handoff"));
	assert.equal(find(body, (n) => n.props.session === f.session && n.props.childId === "side-a"), null);
});


function takePrompts(session, reply = async () => ({ ok: true })) {
	const prompts = [];
	session.prompt = async (parts, mode) => {
		prompts.push({ text: parts.map((part) => part.text).join(""), mode });
		return reply();
	};
	return prompts;
}
const twoCards = "> **引用 · 第一张**\n> A\n>\n> A2\n\n这里是随附文字\n\n> **Quoted · Second**\n> B";

test("selection opens a quote preview and goes to the child prompt with typed text", async () => {
	const f = fixture({ quote: "quoted selection\r\n\r\nsecond paragraph" });
	const prompts = takePrompts(f.session);
	const view = f.render();
	assert.ok(find(view.render(), (n) => n.type === "blockquote"));
	field(view.render()).props.onChange({ target: { value: "explain this" } });
	sendButton(view.render()).props.onClick();
	await flush();
	assert.deepEqual(prompts, [{ text: "> quoted selection\n>\n> second paragraph\n\nexplain this", mode: "queue" }]);
	assert.deepEqual(f.native, { draft: "", quotes: [] });
	assert.equal(find(view.render(), (n) => n.type === "blockquote"), null);
});

test("mixed cards and prose stay ordered, survive a refused send, and retry exactly once", async () => {
	const f = fixture({ draft: twoCards, handoffId: "mixed" });
	let attempts = 0;
	const prompts = takePrompts(f.session, async () => ++attempts === 1 ? { ok: false } : { ok: true });
	const view = f.render();
	assert.equal(sendButton(view.render()).props.disabled, false, "a quote-only or imported draft is sendable");
	sendButton(view.render()).props.onClick();
	await flush();
	assert.ok(find(view.render(), (n) => n.type === "blockquote"), "failure keeps the entire import");
	sendButton(view.render()).props.onClick();
	await flush();
	const text = "> A\n>\n> A2\n\n这里是随附文字\n\n> B";
	assert.deepEqual(prompts, [{ text, mode: "queue" }, { text, mode: "queue" }]);
	assert.equal(sendButton(view.render()).props.disabled, true);
});

test("later imports survive an earlier queued send and identical intentional imports are not deduped", async () => {
	const f = fixture();
	const wait = deferred();
	const prompts = takePrompts(f.session, () => wait.promise);
	const view = f.render();
	assert.equal(f.importQuote("same"), true);
	sendButton(view.render()).props.onClick();
	assert.equal(f.importQuote("same"), true);
	assert.equal(f.importQuote("same"), true);
	wait.resolve({ ok: true });
	await flush();
	sendButton(view.render()).props.onClick();
	await flush();
	assert.deepEqual(prompts.map((p) => p.text), ["> same", "> same\n\n> same"]);
});

test("refresh restores unsent handoffs, and sent or removed handoffs do not replay", async () => {
	const options = { quote: "one", handoffId: "route-one", values: new Map() };
	fixture(options).render().render();
	let f = fixture(options);
	let prompts = takePrompts(f.session);
	let view = f.render();
	sendButton(view.render()).props.onClick();
	await flush();
	assert.deepEqual(prompts.map((p) => p.text), ["> one"]);

	f = fixture(options);
	view = f.render();
	assert.equal(sendButton(view.render()).props.disabled, true);
	assert.equal(f.importQuote("remove me"), true);
	find(view.render(), (n) => n.type === "button" && n.props["aria-label"] === "Remove imported text").props.onClick();
	f = fixture(options);
	assert.equal(sendButton(f.render().render()).props.disabled, true);
});

test("switching the live panel and refreshing do not move A's handoff to B or the parent", async () => {
	const options = { quote: "belongs to A", handoffId: "route-a", values: new Map() };
	let f = fixture(options);
	const a = f.render();
	field(a.render()).props.onChange({ target: { value: "draft A" } });
	assert.equal(f.switchTo("side-b"), true);
	let b = f.render({ childId: "side-b" });
	assert.equal(sendButton(b.render()).props.disabled, true);
	assert.equal(f.importDraft("belongs to B"), true);

	f = fixture(options);
	b = f.render({ childId: "side-b" });
	const promptsB = takePrompts(f.sideB);
	sendButton(b.render()).props.onClick();
	await flush();
	assert.deepEqual(promptsB.map((p) => p.text), ["belongs to B"]);
	assert.equal(f.switchTo("side-a"), true);
	const promptsA = takePrompts(f.session);
	const restored = f.render();
	sendButton(restored.render()).props.onClick();
	await flush();
	assert.deepEqual(promptsA.map((p) => p.text), ["> belongs to A\n\ndraft A"]);
	assert.deepEqual(f.native, { draft: "", quotes: [] });
});

test("a storage refusal leaves a mixed handoff intact in memory", async () => {
	const f = fixture();
	const view = f.render();
	f.blockStorage(true);
	assert.equal(f.importDraft(twoCards), true);
	assert.ok(find(view.render(), (n) => n.type === "blockquote"));
	f.blockStorage(false);
	const prompts = takePrompts(f.session);
	sendButton(view.render()).props.onClick();
	await flush();
	assert.equal(prompts[0].text, "> A\n>\n> A2\n\n这里是随附文字\n\n> B");
});

test("reopening the same child while sending does not allow a second submit", async () => {
	const f = fixture();
	const wait = deferred();
	const prompts = takePrompts(f.session, () => wait.promise);
	const first = f.render();
	field(first.render()).props.onChange({ target: { value: "one submit" } });
	sendButton(first.render()).props.onClick();
	first.unmount();

	const reopened = f.render();
	assert.equal(sendButton(reopened.render()).props.disabled, true);
	field(reopened.render()).props.onKeyDown(enter);
	wait.resolve({ ok: true });
	await flush();
	assert.deepEqual(prompts.map((p) => p.text), ["one submit"]);
	assert.equal(field(reopened.render()).props.value, "", "the reopened editor observes the acknowledgment");
});

test("an existing plain-text draft migrates without losing new imports", async () => {
	const legacyKey = "dsh.sidechat.v1.draft.side-a";
	const values = new Map([[legacyKey, "existing draft"]]);
	const f = fixture({ values, quote: "quote", handoffId: "migration" });
	assert.equal(field(f.render().render()).props.value, "existing draft");
	assert.equal(values.has(legacyKey), false);
	const prompts = takePrompts(f.session);
	sendButton(f.render().render()).props.onClick();
	await flush();
	assert.deepEqual(prompts.map((p) => p.text), ["> quote\n\nexisting draft"]);
});

const modelChoice = (model) => ({ provider: "fixture", model });

test("switching or reopening a side thread shows its saved next model without rewriting it", async () => {
	const f = fixture({ modelViews: {
		parent: { next: modelChoice("parent-A") },
		"side-a": { next: modelChoice("side-B"), lastUsed: modelChoice("old-B") },
		"side-b": { next: null, lastUsed: modelChoice("side-C") },
	} });
	const a = f.render();
	assert.equal(modelLabel(a.render()), "side-B");
	await flush();
	a.unmount();
	assert.equal(f.switchTo("side-b"), true);
	const b = f.render({ childId: "side-b" });
	assert.equal(modelLabel(b.render()), "side-C");
	await flush();
	b.unmount();
	assert.equal(f.switchTo("side-a"), true);
	const returned = f.render();
	assert.equal(modelLabel(returned.render()), "side-B");
	returned.unmount();
	f.reopenPanel();
	const reopened = f.render();
	assert.equal(modelLabel(reopened.render()), "side-B");
	await flush();
	assert.deepEqual(f.modelCalls, [], "attaching to an existing child must not copy the parent model");
});

test("the chip follows projection updates and only falls back to the parent before a child choice", () => {
	const f = fixture({ modelViews: { parent: { next: modelChoice("parent-A") } } });
	const view = f.render();
	assert.equal(modelLabel(view.render()), "parent-A");
	f.setModelView("parent", { next: modelChoice("parent-B") });
	assert.equal(view.storeUpdates, 1);
	assert.equal(modelLabel(view.render()), "parent-B");
	f.setModelView("side-a", { next: modelChoice("side-C") });
	assert.equal(view.storeUpdates, 2);
	assert.equal(modelLabel(view.render()), "side-C");
	f.setModelView("parent", { next: modelChoice("parent-D") });
	assert.equal(modelLabel(view.render()), "side-C");
	view.unmount();
	const updatesBefore = view.storeUpdates;
	f.setModelView("side-a", { next: modelChoice("side-E") });
	assert.equal(view.storeUpdates, updatesBefore);
});

test("a new fork inherits the parent model and effort once", async () => {
	const f = fixture({ fresh: true, modelViews: {
		parent: { next: { ...modelChoice("parent-A"), reasoningEffort: "high" } },
	} });
	await flush();
	const view = f.render();
	assert.equal(modelLabel(view.render()), "parent-A");
	await flush();
	view.unmount();
	f.reopenPanel();
	f.render().render();
	await flush();
	assert.deepEqual(f.modelCalls.map((request) => ({ ...request })), [{
		sessionId: "side-a", provider: "fixture", model: "parent-A", reasoningEffort: "high"
	}]);
});

test("a rejected fork reports the host error, then Retry creates just one child", async () => {
	let forks = 0;
	let creates = 0;
	const f = fixture({
		fresh: true,
		fork: async () => {
			forks += 1;
			if (forks === 1) throw Object.assign(new Error("offline"), { rpcError: { code: "gateway/internal" } });
			return "side-a";
		},
		create: async () => { creates += 1; return "side-b"; }
	});
	await flush();
	const error = find(f.panelBody(), (node) => node.props.role === "alert");
	assert.ok(error);
	find(error, (node) => node.type === "button").props.onClick();
	f.panelBody();
	await flush();
	assert.equal(f.composer.props.childId, "side-a");
	assert.equal(forks, 2);
	assert.equal(creates, 0, "an arbitrary RPC failure must not silently drop context");
});

test("closing and restoring an in-flight fork reuses its child", async () => {
	const wait = deferred();
	let forks = 0;
	const f = fixture({ fresh: true, fork: () => { forks += 1; return wait.promise; } });
	f.reopenPanel();
	wait.resolve("side-a");
	await flush();
	assert.equal(f.composer.props.childId, "side-a");
	assert.equal(forks, 1);
});

test("a new selection in a used side chat is imported into the new fork", async () => {
	const f = fixture({ fork: async () => "side-b" });
	const first = f.render();
	field(first.render()).props.onChange({ target: { value: "first draft" } });
	f.newQuote("new selection");
	f.panelBody();
	f.panelBody();
	await flush();
	const second = f.render({ childId: "side-b" });
	assert.equal(field(second.render()).props.value, "");
	assert.ok(find(second.render(), (node) => node.type === "blockquote"));
	assert.equal(field(first.render()).props.value, "first draft");
	assert.equal(find(first.render(), (node) => node.type === "blockquote"), null);
});

test("the permission picker applies a normal preset once and preserves native confirmation", async () => {
	const f = fixture({ permissionCatalog: [
		{ value: "read-only", name: "Read Only" },
		{ value: "danger-full-access", name: "Full Access" }
	] });
	const commands = [];
	f.session.command = async (command) => { commands.push(command); return { ok: true, value: { matched: true } }; };
	const frame = f.render();
	const control = (tree) => find(tree, (node) => node.props.title === "Permission level for this side chat");
	control(frame.render()).props.onClick();
	await flush();
	const menu = frame.render();
	const readOnly = find(menu, (node) => node.props.role === "menuitem" && node.children[0] === "Read Only");
	const fullAccess = find(menu, (node) => node.props.role === "menuitem" && node.children[0] === "Full Access");
	assert.equal(fullAccess.props.disabled, true);
	readOnly.props.onClick();
	await flush();
	assert.deepEqual(commands, ["/permission read-only"]);
	assert.equal(control(frame.render()).children[0].children[0], "Read Only");
});

test("Auto Review requires acknowledgment before sending a single command to the displayed child", async () => {
	const RiskConfirmation = () => null;
	const f = fixture({ riskConfirmation: RiskConfirmation, permissionCatalog: [{ value: "auto", name: "auto" }] });
	const view = f.render();
	const wait = deferred();
	const commands = [];
	f.session.command = (line) => { commands.push(line); return wait.promise; };
	f.sideB.command = async () => assert.fail("a different child must not receive the permission command");
	const control = () => find(view.render(), (node) => node.props.title === "Permission level for this side chat");
	const dialog = () => find(view.render(), (node) => node.type === RiskConfirmation);

	control().props.onClick();
	await flush();
	const option = find(view.render(), (node) => node.props.role === "menuitem" && node.children[0] === "Auto Review");
	assert.equal(option.props.disabled, false);
	option.props.onClick();
	assert.equal(dialog().props.acknowledged, false);
	dialog().props.onConfirm();
	assert.deepEqual(commands, []);
	dialog().props.onCancel();
	assert.equal(dialog(), null);
	assert.deepEqual(commands, []);

	control().props.onClick();
	find(view.render(), (node) => node.props.role === "menuitem").props.onClick();
	dialog().props.onAcknowledgedChange(true);
	const { onConfirm } = dialog().props;
	onConfirm();
	onConfirm();
	assert.deepEqual(commands, ["/permission auto"]);
	wait.resolve({ ok: false, error: { message: "not available" } });
	await flush();
	assert.equal(control().children[0].children[0], "Permission");
	assert.ok(find(view.render(), (node) => node.props.role === "alert" && node.children[0] === "Could not switch the permission level"));
});

test("a host without a risk confirmation cannot apply Auto Review from the side picker", async () => {
	const f = fixture({ permissionCatalog: [{ value: "auto", name: "auto" }] });
	const view = f.render();
	const commands = [];
	f.session.command = async (line) => { commands.push(line); return { ok: true, value: { matched: true } }; };
	find(view.render(), (node) => node.props.title === "Permission level for this side chat").props.onClick();
	await flush();
	const option = find(view.render(), (node) => node.props.role === "menuitem" && node.children[0] === "Auto Review");
	assert.equal(option.props.disabled, true);
	option.props.onClick();
	await flush();
	assert.deepEqual(commands, []);
});

test("current shared model catalog feeds the picker and calls selectModel with the chosen group", async () => {
	const modelCatalog = [{ id: "baai", name: "Baai", models: [{ id: "m1", name: "Current model" }] }];
	const f = fixture({ modelCatalog });
	const renderer = f.render();
	const chip = find(renderer.render(), n => n.props.className?.includes("dsh-sidechat-chip-model"));
	chip.props.onClick();
	await flush();
	const view = renderer.render();
	const group = find(view.children.filter(Boolean), n => n.children?.includes("Baai"));
	assert.ok(group, "current models.catalog() response renders its group");
	const menu = find(view.children.filter(Boolean), n => n.props?.className === "dsh-sidechat-menu-panel");
	const option = find(menu, n => n.type === "button" && n.children?.includes("Current model"));
	assert.ok(option, "the group contains the current model choice");
	option.props.onClick();
	await flush();
	const requests = f.modelCalls.map((request) => ({ ...request }));
	assert.deepEqual(requests, [{ sessionId: "side-a", provider: "baai", model: "m1" }]);

});

test("unsupported image MIME types are rejected at intake and upload without demoting real files to generic upload", async () => {
	const f = fixture();
	const composer = f.render();
	const picker = find(composer.render(), (n) => n.type === "input" && n.props.type === "file");
	assert.ok(picker, "live file input exists");
	const unsupported = { name: "sticker.avif", type: "image/avif", size: 9 };
	const standardImage = { name: "preview.png", type: "image/png", size: 7 };
	const notes = { name: "notes.txt", type: "text/plain", size: 5 };
	picker.props.onChange({ currentTarget: { files: [unsupported, standardImage, notes], value: "C:\\fakepath\\mixed" } });
	const afterPick = composer.render();
	assert.match(find(afterPick, (n) => n.type === "div" && n.props.role === "alert").children.join(""), /sticker[.]avif/);
	const labels = [];
	const collect = (node) => {
		if (Array.isArray(node)) { node.forEach(collect); return; }
		if (!node || typeof node !== "object") return;
		if (node.props?.className === "dsh-sidechat-file") labels.push(node.children[0].children.join(""));
		collect(node.children);
	};
	collect(afterPick);
	assert.deepEqual(labels, [standardImage.name, notes.name], "a mixed selection retains supported files and rejects only the unsupported image");
	f.button(afterPick, "Send").props.onClick();
	await flush();
	const [imageCall, fileCall] = f.calls.uploads;
	assert.equal(imageCall[0], "image");
	assert.equal(imageCall[1], "side-a");
	assert.equal(imageCall[2], standardImage);
	assert.equal(imageCall[3], "image/png");
	assert.equal(fileCall[0], "file");
	assert.equal(fileCall[1], "side-a");
	assert.equal(fileCall[2], notes);
	assert.equal(fileCall[3], notes.name);
	const sent = composer.render();
	assert.equal(find(sent, (n) => n.type === "div" && n.props.role === "alert")?.children.join("") ?? "", "", "normal upload feedback clears the prior image warning");
	await assert.rejects(f.mod.__test.uploadSideFiles(f.ctx.get("fileUpload"), "side-a", [{ file: unsupported }]), /sticker[.]avif/);
	assert.equal(f.calls.uploads.length, 2, "neither intake nor fallback sends the unsupported image through upload()");
});
