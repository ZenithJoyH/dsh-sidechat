import { test } from "node:test";
import assert from "node:assert/strict";

let captured;
globalThis.window = { __ModuleLoader__: { load(definition) { captured = definition; } } };
await import("../lib/client.js");

const reactStub = {
	createElement: (type, props, ...children) => ({ type, props, children }),
	useState: (initial) => [initial, () => {}],
	useEffect: () => {},
	useRef: (value) => ({ current: value }),
	useCallback: (fn) => fn,
	useMemo: (fn) => fn(),
	useSyncExternalStore: (_subscribe, getSnapshot) => getSnapshot(),
	createContext: (value) => ({ value }),
	Component: class { constructor(props) { this.props = props; this.state = {}; } },
	useContext: () => null
};

function loadClient() {
	return captured.factory(() => reactStub);
}

const mod = loadClient();

function fakeContext(options = {}) {
	const calls = { effects: [], slotInjects: [], registers: [], tabTypes: [], localeRegistrations: [] };
	const listeners = new Set();
	const localeSnapshot = { active: options.locale ?? "en" };
	const ctx = {
		sessions: {
			list: { getSnapshot: () => ({ current: "s1", byId: {}, ids: [] }), subscribe: () => () => {} },
			fork: async () => "child",
			binding: () => undefined,
			scope: () => undefined,
			open: () => {}
		},
		get(name) {
			if (name === "locale" && options.withLocale !== false) {
				return {
					getSnapshot: () => localeSnapshot,
					subscribe: (listener) => { listeners.add(listener); return () => listeners.delete(listener); },
					register: (ns, locale, dict) => { calls.localeRegistrations.push({ ns, locale, dict }); return () => {}; }
				};
			}
			return undefined;
		},
		effect(fn) { calls.effects.push(fn); const dispose = fn(); return dispose ?? (() => {}); },
		inject(deps, callback) {
			const injected = {
				get: (name) => name === "sidebarRightTabs" ? {
					register(definition) { calls.tabTypes.push(definition); return () => {}; }
				} : ctx.get(name)
			};
			const dispose = callback(injected);
			return dispose ?? (() => {});
		},
		slots: {
			inject(name, factory) { calls.slotInjects.push(name); return factory(); },
			register(options, component) { calls.registers.push({ options, component }); return () => {}; }
		}
	};
	return { ctx, calls, localeSnapshot, listeners };
}

test("apply declares the plugin inject list and registers one tab type", () => {
	assert.deepEqual(mod.inject, ["slots", "sessions"]);
	const { ctx, calls } = fakeContext();
	mod.apply(ctx);
	assert.equal(calls.tabTypes.length, 1);
	const type = calls.tabTypes[0];
	assert.equal(type.kind, "side-chat");
	assert.equal(type.id, "dsh-sidechat:panel");
	assert.equal(type.multiple, true, "each side chat is its own tab");
	assert.equal(type.keepMounted, true, "hiding a tab must not stop its thread");
	assert.equal(type.priority, "extension");
	assert.equal(type.title("sidebar://side-chat"), "Side chat");
	assert.equal(type.guide.length, 1);
});

test("apply registers the panel, header, selection and conversation seats", () => {
	const { ctx, calls } = fakeContext();
	mod.apply(ctx);
	const names = calls.registers.map((entry) => entry.options.name).sort();
	assert.deepEqual(names, [
		"conversation.chat.text-interaction",
		"conversation.session.header.utilities",
		"conversation.user.text.node",
		"sidebar.right.pane.tab",
		"sidebar.right.pane.tab.title"
	]);
	const panel = calls.registers.find((entry) => entry.options.name === "sidebar.right.pane.tab");
	assert.equal(panel.options.key, "dsh-sidechat:panel");
	const injected = panel.options.inject("s1");
	assert.equal(injected.sessionId, "s1");
	assert.equal(injected.ctx, ctx);
});

test("the header entry renders nothing without a current session", () => {
	const { ctx, calls } = fakeContext();
	mod.apply(ctx);
	ctx.sessions.list.getSnapshot = () => ({ current: "", byId: {}, ids: [] });
	const header = calls.registers.find((entry) => entry.options.name === "conversation.session.header.utilities");
	assert.equal(header.component({ ctx }), null);
});

test("the header entry renders a button for a current session", () => {
	const { ctx, calls } = fakeContext();
	mod.apply(ctx);
	const header = calls.registers.find((entry) => entry.options.name === "conversation.session.header.utilities");
	const node = header.component({ ctx });
	assert.equal(node.type, "button");
	assert.equal(node.props.title, "Open side chat");
});

test("copy follows the host locale and registered dictionaries", () => {
	const { ctx, calls, localeSnapshot } = fakeContext({ locale: "en" });
	mod.apply(ctx);
	const registered = calls.localeRegistrations.map((entry) => entry.locale).sort();
	assert.deepEqual(registered, ["en", "zh"]);
	const type = calls.tabTypes[0];
	assert.equal(type.title("x"), "Side chat");
	localeSnapshot.active = "zh-CN";
	assert.equal(type.title("x"), "侧聊");
	const header = calls.registers.find((entry) => entry.options.name === "conversation.session.header.utilities");
	assert.equal(header.component({ ctx }).props.title, "打开侧聊");
});

test("without a locale service the browser language decides", () => {
	mod.__test.resetLocale();
	const { ctx, calls } = fakeContext({ withLocale: false });
	mod.apply(ctx);
	assert.equal(calls.localeRegistrations.length, 0);
	assert.equal(calls.tabTypes[0].title("x"), "Side chat");
});

test("topicOf flattens and bounds the first question", () => {
	assert.equal(mod.__test.topicOf("  如何  优化\n检索？ "), "如何 优化 检索？");
	const long = "字".repeat(80);
	assert.equal(mod.__test.topicOf(long).length, 33);
	assert.equal(mod.__test.topicOf(""), "");
});

test("sideTitleOf falls back to the tab label", () => {
	assert.equal(mod.__test.sideTitleOf("对比两种实现"), "对比两种实现");
	assert.equal(mod.__test.sideTitleOf(""), "Side chat");
});

test("visibleSessionList hides owned children and rows still being forked", () => {
	const visibility = mod.__test;
	visibility.resetVisibility();
	const list = {
		ids: ["a", "b", "c"],
		byId: { a: { id: "a" }, b: { id: "b" }, c: { id: "c" } }
	};
	assert.deepEqual(visibility.visibleSessionList(list, visibility.visibilitySnapshot()), list);
	visibility.hideSession("b");
	const hiddenOne = visibility.visibleSessionList(list, visibility.visibilitySnapshot());
	assert.deepEqual(hiddenOne.ids, ["a", "c"]);
	assert.deepEqual(Object.keys(hiddenOne.byId), ["a", "c"]);
	// A row minted after the fork started must stay out of the list until the
	// fork resolves, then be hidden by id.
	const release = visibility.beginListWindow({ ids: ["a", "b", "c"] });
	const during = visibility.visibleSessionList(
		{ ids: ["a", "b", "c", "d"], byId: { a: {}, b: {}, c: {}, d: {} } },
		visibility.visibilitySnapshot()
	);
	assert.deepEqual(during.ids, ["a", "c"]);
	release();
	visibility.showSession("b");
	assert.deepEqual(visibility.visibleSessionList(list, visibility.visibilitySnapshot()), list);
	visibility.resetVisibility();
});


function fakeStorage() {
	const data = new Map();
	return {
		get length() { return data.size; },
		key: (index) => [...data.keys()][index] ?? null,
		getItem: (key) => (data.has(key) ? data.get(key) : null),
		setItem: (key, value) => { data.set(key, String(value)); },
		removeItem: (key) => { data.delete(key); }
	};
}

test("the workspace list filter hides owned threads and keeps the rest", () => {
	globalThis.localStorage = fakeStorage();
	mod.__test.resetVisibility();
	mod.__test.hideSession("child-1");
	const entries = [];
	const listeners = new Set();
	const slots = {
		entries: () => entries,
		subscribe: (name, listener) => { listeners.add(listener); return () => listeners.delete(listener); },
		inject: (name, factory) => factory(),
		register: () => () => {}
	};
	const original = (props) => reactStub.createElement("list", props);
	const entry = { component: original, children: { "sidebar.workspaces.directoryFlow": { kind: "single", scope: "root" } } };
	entries.push(entry);
	const ctx = { slots };
	mod.__test.registerSessionListFilter(ctx);
	assert.notEqual(entry.component, original, "the entry is wrapped");
	const element = entry.component({ useSessions: (selector) => selector({ ids: ["main", "child-1"], byId: { main: {}, "child-1": {} } }) });
	// createElement returns the element for the original component; rendering it
	// is what proves the injected feed reaches the list.
	const node = element.type(element.props);
	assert.equal(node.type, "list");
	const projected = node.props.useSessions((state) => state.ids);
	assert.deepEqual(projected, ["main"]);
});

test("the tab title follows the thread's first question", () => {
	globalThis.localStorage = fakeStorage();
	const tabId = "tab-1";
	const parentId = "parent-1";
	const { ctx, calls } = fakeContext();
	mod.apply(ctx);
	const title = calls.registers.find((item) => item.options.name === "sidebar.right.pane.tab.title");
	const props = { ...title.options.inject(parentId), useTabInfo: () => ({ tab: { id: tabId, navigation: { params: { parentSessionId: parentId } } } }) };
	assert.equal(title.component(props), "Side chat");
	globalThis.localStorage.setItem(
		"dsh.sidechat.v1." + parentId + ":" + tabId,
		JSON.stringify({ childId: "child-1", topic: "如何优化检索" })
	);
	assert.equal(title.component(props), "如何优化检索");
});


test("the side session inherits the main model and effort", async () => {
	const calls = [];
	const ctx = {
		sessions: {
			binding: (id) => id === "parent-1"
				? { session: { projections: { faceOf: () => ({ getSnapshot: () => ({ next: { provider: "baai", model: "DeepSeek-V4.1-Flash-1017", reasoningEffort: "high" } }) }) } } }
				: undefined
		},
		get: (name) => name === "remote.session"
			? { selectModel: async (request) => { calls.push(request); return { ok: true }; } }
			: undefined
	};
	assert.equal(await mod.__test.syncModel(ctx, "parent-1", "child-1"), true);
	assert.deepEqual(calls, [{
		sessionId: "child-1",
		provider: "baai",
		model: "DeepSeek-V4.1-Flash-1017",
		reasoningEffort: "high"
	}]);
});

test("model sync stays silent when the host exposes no face", async () => {
	const ctx = { sessions: { binding: () => undefined }, get: () => undefined };
	assert.equal(await mod.__test.syncModel(ctx, "parent-1", "child-1"), false);
});


test("the inherited-history gate cuts exactly at the fork boundary", () => {
	assert.equal(mod.__test.isInheritedNode({ kind: "user", seq: 3 }, 5), true);
	assert.equal(mod.__test.isInheritedNode({ kind: "assistant", seq: 5 }, 5), true);
	assert.equal(mod.__test.isInheritedNode({ kind: "assistant", seq: 6 }, 5), false);
	assert.equal(mod.__test.isInheritedNode({ kind: "assistant", seq: 6 }, null), false);
	assert.equal(mod.__test.isInheritedNode({ kind: "assistant" }, 5), false);
});

test("session readings follow the host's four usage buckets and context-pressure projection", () => {
	const { sessionReadings } = mod.__test;
	assert.deepEqual(sessionReadings(), { speed: null, tokens: 0, cacheHit: null, context: null });
	assert.deepEqual(sessionReadings(
		{ decodeTokens: 120, decodeMs: 1500 },
		{ uncachedInputTokens: 100, cacheReadTokens: 300, cacheWriteTokens: 100, outputTokens: 50 },
		{ projectedTokens: 500, pressureTokens: 400, contextWindow: 1000 }
	), { speed: 80, tokens: 550, cacheHit: 60, context: 50 });
	assert.equal(sessionReadings(undefined, undefined, { pressureTokens: 1500, contextWindow: 1000 }).context, 100);
	assert.equal(sessionReadings(undefined, undefined, { pressureTokens: 100, contextWindow: 0 }).context, null);
});


test("quote-card Markdown is split into ordered quote segments", () => {
	const segments = mod.__test.parseQuoteCardDraft(
		"> **引用 · 选中文字**\n> 第一行\n> 第二行\n\n> **引用 · 助手 · 10:23**\n> 另一段"
	);
	assert.deepEqual(segments, [
		{ type: "quote", text: "第一行\n第二行" },
		{ type: "quote", text: "另一段" }
	]);
});

test("quote parsing accepts the English header and per-card replies", () => {
	const segments = mod.__test.parseQuoteCardDraft(
		"> **Quoted · Assistant · 10:23**\n> code\n\n为什么这样写？\n\n> **Quoted · Selection**\n> second"
	);
	assert.deepEqual(segments, [
		{ type: "quote", text: "code" },
		{ type: "text", text: "为什么这样写？" },
		{ type: "quote", text: "second" }
	]);
});

test("plain drafts stay plain", () => {
	assert.deepEqual(mod.__test.parseQuoteCardDraft("直接输入的问题"), [{ type: "text", text: "直接输入的问题" }]);
	assert.deepEqual(mod.__test.parseQuoteCardDraft(""), []);
});


test("the thread list keeps one entry per child, newest first", () => {
	const store = fakeStorage();
	globalThis.localStorage = store;
	assert.deepEqual(mod.__test.readThreadList("p1"), []);
	mod.__test.upsertThread("p1", { childId: "c1", topic: "第一个" });
	mod.__test.upsertThread("p1", { childId: "c2", topic: "第二个" });
	let list = mod.__test.readThreadList("p1");
	assert.deepEqual(list.map((item) => item.childId), ["c2", "c1"]);
	// Re-touching a thread moves it to the top without duplicating it.
	mod.__test.upsertThread("p1", { childId: "c1" });
	list = mod.__test.readThreadList("p1");
	assert.deepEqual(list.map((item) => item.childId), ["c1", "c2"]);
	assert.equal(mod.__test.threadTopic("p1", "c1"), "第一个");
	assert.deepEqual(mod.__test.readThreadList("p2"), []);
});


test("the fork cut is read from the inherited seed marker", () => {
	const session = {
		eventSource: {
			getSnapshot: () => ({ entries: [
				{ event: { type: "session/start", seq: 1 } },
				{ event: { type: "session/end-seed", seq: 42, data: { inherited: true } } },
				{ event: { type: "turn/end", seq: 43 } }
			] })
		}
	};
	assert.equal(mod.__test.forkBoundaryOf(session), 41);
});

test("a non-fork session has no cut, and a broken source is tolerated", () => {
	assert.equal(mod.__test.forkBoundaryOf({ eventSource: { getSnapshot: () => ({ entries: [{ event: { type: "session/start", seq: 1 } }] }) } }), null);
	assert.equal(mod.__test.forkBoundaryOf({}), null);
	assert.equal(mod.__test.forkBoundaryOf({ eventSource: { getSnapshot: () => { throw new Error("x"); } } }), null);
});

test("rows at or before the cut belong to the parent conversation", () => {
	const cut = 41;
	assert.equal(mod.__test.isInheritedNode({ seq: 12 }, cut), true);
	assert.equal(mod.__test.isInheritedNode({ seq: 41 }, cut), true);
	assert.equal(mod.__test.isInheritedNode({ seq: 42 }, cut), false);
	assert.equal(mod.__test.isInheritedNode({ seq: 12 }, null), false);
});

test("the newest row seq spans every kind of row", () => {
	assert.equal(mod.__test.lastSeqOf({ nodes: [{ seq: 3 }, { seq: 9 }, { seq: 5 }] }), 9);
	assert.equal(mod.__test.lastSeqOf(null), 0);
});


test("thread labels fall back to the thread's age, not an invented number", () => {
	mod.__test.resetLocale();
	const list = [{ childId: "a", topic: "如何优化检索" }];
	assert.equal(mod.__test.threadLabel(list[0], 0, 1), "如何优化检索");
	const aged = mod.__test.threadLabel({ childId: "b", createdAt: Date.now() - 3 * 86_400_000 }, 1, 3);
	assert.match(aged, /^Side chat · 3 d ago$/);
	// Without any timestamp the label stays free of numbers too.
	assert.equal(mod.__test.threadLabel({ childId: "c" }, 2, 3), "Side chat");
});

test("relative time degrades from minutes to days", () => {
	mod.__test.resetLocale();
	const now = Date.now();
	assert.equal(mod.__test.relativeTime(now - 5_000), "just now");
	assert.equal(mod.__test.relativeTime(now - 5 * 60_000), "5 min ago");
	assert.equal(mod.__test.relativeTime(now - 3 * 3_600_000), "3 h ago");
	assert.equal(mod.__test.relativeTime(now - 2 * 86_400_000), "2 d ago");
	assert.equal(mod.__test.relativeTime(undefined), "");
});

function sidebarDouble(options = {}) {
	const calls = { openTab: [], focus: [], toggleExpanded: 0 };
	return {
		calls,
		sidebar: {
			openTab: (kind, params) => { calls.openTab.push({ kind, params }); },
			focus: (id) => { calls.focus.push(id); if (options.focusThrows === true) throw new Error("gone"); },
			active: () => (options.activeId === undefined ? { id: options.focusResult ?? "tab-1" } : { id: options.activeId }),
			isExpanded: () => options.expanded !== false,
			toggleExpanded: () => { calls.toggleExpanded += 1; }
		}
	};
}

test("a second open reuses the open panel instead of forking another tab", () => {
	globalThis.localStorage = fakeStorage();
	globalThis.localStorage.setItem("dsh.sidechat.v1.open.parent-1", "tab-1");
	const { calls, sidebar } = sidebarDouble({ focusResult: "tab-1" });
	const ctx = { get: (name) => (name === "sidebarRight" ? sidebar : undefined) };
	assert.equal(mod.__test.openSideChat(ctx, "parent-1", "", "", { childId: "child-9" }), true);
	assert.deepEqual(calls.focus, ["tab-1"]);
	assert.equal(calls.openTab.length, 0, "no second tab");
	assert.equal(mod.__test.threadRequestFor("parent-1").childId, "child-9", "the live panel is told to switch");
});

test("a remembered tab that is gone falls back to opening a new one", () => {
	globalThis.localStorage = fakeStorage();
	globalThis.localStorage.setItem("dsh.sidechat.v1.open.parent-1", "tab-dead");
	const { calls, sidebar } = sidebarDouble({ focusResult: "other-tab" });
	const ctx = { get: (name) => (name === "sidebarRight" ? sidebar : undefined) };
	assert.equal(mod.__test.openSideChat(ctx, "parent-1", "", "", { childId: "child-2" }), true);
	assert.equal(calls.openTab.length, 1);
	assert.equal(calls.openTab[0].params.params.childId, "child-2");
});

test("a first open creates a tab for a brand-new thread", () => {
	globalThis.localStorage = fakeStorage();
	const { calls, sidebar } = sidebarDouble();
	const ctx = { get: (name) => (name === "sidebarRight" ? sidebar : undefined) };
	assert.equal(mod.__test.openSideChat(ctx, "parent-2"), true);
	assert.equal(calls.openTab.length, 1);
	assert.equal(calls.openTab[0].params.params.parentSessionId, "parent-2");
	assert.equal("childId" in calls.openTab[0].params.params, false);
});


test("the host session title outranks the first question", () => {
	const store = fakeStorage();
	globalThis.localStorage = store;
	const ctx = {
		sessions: {
			list: { getSnapshot: () => ({ ids: ["c1"], byId: { c1: { id: "c1", title: "优化 4K1K profiling" } } }), subscribe: () => () => {} }
		}
	};
	mod.__test.upsertThread("p9", { childId: "c1", topic: "第一个问题" });
	assert.equal(mod.__test.sessionTitleOf(ctx, "c1"), "优化 4K1K profiling");
	assert.equal(
		mod.__test.threadLabel({ childId: "c1", topic: "第一个问题" }, 0, 1, mod.__test.sessionTitleOf(ctx, "c1")),
		"优化 4K1K profiling"
	);
	// Without a host title the first question still wins over the ordinal.
	assert.equal(mod.__test.threadLabel({ childId: "c2", topic: "第二个问题" }, 1, 2, ""), "第二个问题");
	assert.equal(mod.__test.sessionTitleOf(ctx, "missing"), "");
});


function storageStub() {
	const data = new Map();
	return {
		getItem: (k) => (data.has(k) ? data.get(k) : null),
		setItem: (k, v) => { data.set(k, String(v)); },
		removeItem: (k) => { data.delete(k); }
	};
}

test("the side composer resolves through the retained binding when the scope is absent", () => {
	const shell = { setDraft() {}, state: { getSnapshot: () => ({ draft: "" }) } };
	const bindingCtx = { tag: "binding-ctx" };
	const ctx = {
		sessions: {
			scope: () => undefined,
			binding: () => ({ ctx: bindingCtx })
		},
		get: (name) => name === "conversation"
			? { input: { for: (address) => (address === bindingCtx ? shell : null) } }
			: undefined
	};
	assert.equal(mod.__test.sessionInput(ctx, "child-1"), shell);
});

test("a broken scope lookup does not stop the binding fallback", () => {
	const shell = { setDraft() {}, state: { getSnapshot: () => ({ draft: "" }) } };
	const ctx = {
		sessions: {
			scope: () => { throw new Error("no scope"); },
			binding: () => ({ ctx: { tag: "b" } })
		},
		get: () => ({ input: { for: () => shell } })
	};
	assert.equal(mod.__test.sessionInput(ctx, "child-1"), shell);
});

test("seed hashes identify content, so a new hand-off still lands", () => {
	const same = mod.__test.seedHashOf("同一段引用");
	assert.equal(mod.__test.seedHashOf("同一段引用"), same);
	assert.notEqual(mod.__test.seedHashOf("另一段引用"), same);
	assert.equal(mod.__test.seedHashOf(""), "");
});

test("the thread record remembers which hand-off was inserted", () => {
	globalThis.localStorage = storageStub();
	const parent = "parent-9";
	const tab = "tab-9";
	mod.__test.writeThread(parent, tab, { childId: "child-9" });
	assert.equal(mod.__test.readThread(parent, tab).seedHash, "");
	const hash = mod.__test.seedHashOf("> 引用内容");
	mod.__test.writeThread(parent, tab, { seeded: true, seedHash: hash });
	const record = mod.__test.readThread(parent, tab);
	assert.equal(record.seedHash, hash);
	assert.equal(record.seeded, true);
	assert.equal(record.childId, "child-9", "other fields survive the patch");
});


test("a forked title equal to the parent's is not a side chat name", () => {
	const ctx = {
		sessions: {
			list: {
				getSnapshot: () => ({ ids: ["p", "c"], byId: { p: { id: "p", title: "主对话标题" }, c: { id: "c", title: "主对话标题" } } }),
				subscribe: () => () => {}
			}
		}
	};
	assert.equal(mod.__test.sessionTitleOf(ctx, "c"), "主对话标题");
	assert.equal(mod.__test.effectiveHostTitle(ctx, "p", "c"), "");
	// Once the child earns its own title it is used again.
	const ctx2 = {
		sessions: {
			list: {
				getSnapshot: () => ({ ids: ["p", "c"], byId: { p: { id: "p", title: "主对话标题" }, c: { id: "c", title: "优化 4K1K profiling" } } }),
				subscribe: () => () => {}
			}
		}
	};
	assert.equal(mod.__test.effectiveHostTitle(ctx2, "p", "c"), "优化 4K1K profiling");
});

test("lastTurnOf reads the newest covered turn", () => {
	assert.equal(mod.__test.lastTurnOf({ nodes: [{ turn: 1 }, { turn: 4 }, { turn: 2 }] }), 4);
	assert.equal(mod.__test.lastTurnOf({ nodes: [], turnTimings: new Map([[3, {}], [7, {}]]) }), 7);
	assert.equal(mod.__test.lastTurnOf(null), null);
});


test("recovery rebuilds the thread list from durable tab records", () => {
	globalThis.localStorage = fakeStorage();
	// A tab record survives independently of the list projection.
	globalThis.localStorage.setItem(
		"dsh.sidechat.v1.parent-r:tab-1",
		JSON.stringify({ childId: "child-r", topic: "旧侧聊问题", boundary: 12, turn: 3 })
	);
	assert.deepEqual(mod.__test.readThreadList("parent-r"), []);
	assert.equal(mod.__test.recoverThreads("parent-r"), 1);
	const list = mod.__test.readThreadList("parent-r");
	assert.equal(list.length, 1);
	assert.equal(list[0].childId, "child-r");
	assert.equal(list[0].topic, "旧侧聊问题");
	assert.equal(list[0].boundary, 12);
	// Running it twice must not duplicate.
	assert.equal(mod.__test.recoverThreads("parent-r"), 0);
});


test("clearing side chats removes every key this plugin owns", () => {
	globalThis.localStorage = fakeStorage();
	globalThis.localStorage.setItem("dsh.sidechat.v1.threads.p", JSON.stringify([{ childId: "c1" }]));
	globalThis.localStorage.setItem("dsh.sidechat.v1.p:tab", JSON.stringify({ childId: "c1" }));
	globalThis.localStorage.setItem("dsh.sidechat.v1.hidden", JSON.stringify(["c1"]));
	globalThis.localStorage.setItem("unrelated.key", "keep");
	const removed = mod.__test.clearAllSideChatData();
	assert.equal(removed, 3);
	assert.equal(globalThis.localStorage.getItem("dsh.sidechat.v1.threads.p"), null);
	assert.equal(globalThis.localStorage.getItem("dsh.sidechat.v1.p:tab"), null);
	assert.equal(globalThis.localStorage.getItem("dsh.sidechat.v1.hidden"), null);
	assert.equal(globalThis.localStorage.getItem("unrelated.key"), "keep");
	assert.deepEqual(mod.__test.readThreadList("p"), []);
});


test("a running side thread stays hidden; progress shows on the tab chip", () => {
	globalThis.localStorage = fakeStorage();
	mod.__test.resetVisibility();
	const running = {
		ids: ["main", "child"],
		byId: { main: { id: "main" }, child: { id: "child", running: true } }
	};
	mod.__test.hideSession("child");
	assert.deepEqual(mod.__test.visibleSessionList(running, mod.__test.visibilitySnapshot()).ids, ["main"]);
	mod.__test.resetVisibility();
});


test("the fork cut is readable from every conversation snapshot shape", () => {
	assert.equal(mod.__test.lastSeqOf({ nodes: [{ seq: 3 }, { seq: 9 }] }), 9);
	assert.equal(mod.__test.lastSeqOf({ chat: { nodes: new Map([["a", { data: { finalNode: { seq: 21 } } }], ["b", { seq: 18 }]]) } }), 21);
	assert.equal(mod.__test.lastSeqOf({ turnEnds: new Map([[1, 12], [2, 34]]) }), 34);
	assert.equal(mod.__test.lastSeqOf({ nodes: [{ seq: 4 }], turnEnds: new Map([[1, 30]]) }), 30);
	assert.equal(mod.__test.lastSeqOf(null), 0);
});


test("the cut is read from the untouched fork child", async () => {
	let reads = 0;
	const ctx = {
		sessions: {
			binding: () => {
				reads += 1;
				// The binding appears only on the second poll; the child already holds
				// the inherited rows, so both the row count and the seq cut are known.
				return reads < 2 ? undefined : {
					session: {
						getSnapshot: () => ({ nodes: [{ seq: 12 }, { seq: 30 }, { seq: 41 }], turnEnds: new Map([[1, 41]]) })
					}
				};
			}
		}
	};
	const prefix = await mod.__test.forkPrefixOf(ctx, "child", 5);
	assert.equal(prefix.cut, 41);
	assert.equal(prefix.count, 3);
	assert.ok(reads >= 2);
	// Unreadable children report 0 so the caller can fall back safely.
	const empty = { sessions: { binding: () => undefined } };
	assert.equal(await mod.__test.forkCutOf(empty, "child", 2), 0);
});


test("rows are sliced by inherited count, independent of seq numbering", () => {
	const nodes = [{ seq: 401, kind: "user" }, { seq: 402, kind: "assistant" }, { seq: 1, kind: "user" }, { seq: 2, kind: "assistant" }];
	// A fork that renumbers its own events: only the count rule is correct.
	assert.deepEqual(mod.__test.sideRows({ nodes }, 500, 2).map((n) => n.seq), [1, 2]);
	assert.deepEqual(mod.__test.sideRows({ nodes }, 401, null).map((n) => n.seq), [402]);
	assert.deepEqual(mod.__test.sideRows({ nodes }, null, null), []);
	assert.equal(mod.__test.sideRows({ nodes }, null, null, true).length, 4);
	assert.deepEqual(mod.__test.sideRows({ nodes, hasMore: true }, 401, 2).map((n) => n.seq), [402]);
});


test("the inherited count is derived from the fork marker", () => {
	const snapshot = { nodes: [{ seq: 5 }, { seq: 9 }, { seq: 40 }, { seq: 41 }] };
	assert.equal(mod.__test.inheritedCountOf(snapshot, 9), 2);
	assert.equal(mod.__test.inheritedCountOf(snapshot, 0), 0);
	assert.equal(mod.__test.inheritedCountOf(snapshot, null), null);
	assert.equal(mod.__test.inheritedCountOf({ nodes: [] }, 9), null);
});


test("diagnostics report the numbers that decide the transcript", () => {
	const snapshot = { nodes: [{ seq: 1 }, { seq: 2 }, { seq: 3 }, { seq: 4 }], running: true };
	const info = mod.__test.diagnosticsOf({
		snapshot,
		cut: 2,
		inheritedCount: 2,
		boundarySource: "fork-count",
		childId: "abcdef123456"
	});
	assert.equal(info.summary, "Diagnostics · inherited 2 · visible 2/4");
	assert.match(info.detail, /child=abcdef12/);
	assert.match(info.detail, /source=fork-count/);
	assert.match(info.detail, /rows=2\/4/);
	assert.match(info.detail, /running=true/);
	// Unknown inputs stay explicit instead of reading as zero.
	const unknown = mod.__test.diagnosticsOf({ snapshot: null, cut: null, inheritedCount: null, boundarySource: "", childId: "" });
	assert.equal(unknown.summary, "Diagnostics · inherited ? · visible 0/0");
	assert.match(unknown.detail, /source=-/);
	assert.match(unknown.detail, /boundary=null/);
});


test("the durable event log renders messages and cuts at the inherited marker", () => {
	const events = [
		{ type: "user/message", data: { content: [{ type: "text", text: "parent question" }] } },
		{ type: "assistant/message", data: { message: { content: [{ type: "text", text: "parent answer" }] } } },
		{ type: "session/end-seed", data: { inherited: true } },
		{ type: "user/message", data: { content: [{ type: "text", text: "side question" }] } },
		{ type: "assistant/message", data: { message: { content: [{ type: "text", text: "side answer" }] } } },
		{ type: "turn/end", data: { reason: { kind: "completed" } } }
	];
	assert.equal(mod.__test.inheritedMarkerIndex(events), 2);
	const transcript = mod.__test.eventTranscript(events, 0);
	assert.equal(transcript.source, "events-marker");
	assert.deepEqual(transcript.rows.map((row) => row.text), ["side question", "side answer"]);
	const partial = [{ type: "user/message", seq: 70, data: { content: [{ type: "text", text: "side question" }] } }];
	assert.deepEqual(mod.__test.eventTranscript(partial, { inheritedCount: 1 }, true).rows, []);
	assert.equal(mod.__test.eventTranscript(partial, {}, true).source, "events-pending");
	assert.equal(mod.__test.eventTranscript(partial, { eventCut: 69 }, true).rows[0].text, "side question");
	assert.equal(mod.__test.eventTranscript(partial, {}, false).rows[0].text, "side question");
});

test("tool calls and failures surface as their own rows", () => {
	const events = [
		{ type: "assistant/message", data: { message: { content: [
			{ type: "text", text: "running it" },
			{ type: "tool-call", name: "bash", arguments: "{\"cmd\":\"ls\"}" }
		] } } },
		{ type: "tool/result", data: { isError: true } },
		{ type: "turn/end", data: { reason: { kind: "error" } } }
	];
	const rows = mod.__test.rowsFromEvents(events, 0);
	assert.equal(rows[0].kind, "assistant");
	assert.equal(rows[0].tools[0].name, "bash");
	assert.equal(rows[1].kind, "failure");
	assert.equal(rows.length, 3);
});


test("turn process summaries use own activity, correlate PTC calls, and measure elapsed time", () => {
	const call = (id, name, description) => ({
		type: "tool-call", id, name, arguments: JSON.stringify({ description, code: "raw code is not a label" })
	});
	const event = (type, seq, time, data) => ({ type, seq, time, data });
	const events = [
		event("turn/start", 1, 1000, { turn: 1 }),
		event("tool/call", 2, 1100, { turn: 1, callId: "inherited", name: "web_search" }),
		event("session/end-seed", 3, 2000, { inherited: true }),
		event("turn/start", 4, 4000, { turn: 2 }),
		event("user/message", 5, 4100, { content: [{ type: "text", text: "own prompt" }] }),
		event("assistant/message", 6, 4500, { turn: 2, message: { content: [call("program", "run_code", "prepare the fixture")] } }),
		event("tool/call", 7, 4600, { turn: 2, callId: "program", name: "run_code" }),
		event("tool/ptc-dispatch-start", 8, 4700, { subCallId: "command", name: "bash", arguments: { description: "read the fixture" } }),
		event("tool/ptc-dispatch", 9, 4800, { subCallId: "command", name: "bash" }),
		event("assistant/message", 10, 5000, { turn: 2, message: { content: [{ type: "text", text: "final answer" }] } }),
		event("turn/end", 11, 788000, { turn: 2, reason: { kind: "completed" } })
	];
	const { rows, turns } = mod.__test.eventTranscript(events, {}, false);
	assert.equal(turns.size, 1);
	const group = mod.__test.transcriptGroups(rows, turns)[0];
	assert.equal(group.rows[0].text, "own prompt");
	assert.equal(group.rows.at(-1).text, "final answer");
	assert.equal(group.turn.tools.size, 2);
	assert.equal(group.turn.tools.get("program").detail, "prepare the fixture");
	assert.equal(group.turn.tools.get("command").detail, "read the fixture");
	assert.match(mod.__test.processSummary(group.turn.tools), /Ran code.*Ran commands/);
	assert.equal(mod.__test.completedProcessLabel(group.turn), "Completed in 13m 4s");
	assert.equal(mod.__test.completedProcessLabel({ ...group.turn, reason: "aborted" }), "Stopped");
});

test("a paged transcript still groups a turn whose start is outside the loaded window", () => {
	const events = [
		{ type: "tool/call", seq: 20, data: { turn: 2, callId: "command", name: "bash" } },
		{ type: "assistant/message", seq: 21, data: { turn: 2, message: { content: [{ type: "text", text: "final answer" }] } } },
		{ type: "turn/end", seq: 22, data: { turn: 2, reason: { kind: "completed" } } }
	];
	const { rows, turns } = mod.__test.eventTranscript(events, { eventCut: 3 }, true);
	const group = mod.__test.transcriptGroups(rows, turns)[0];
	assert.equal(group.turn.tools.get("command").name, "bash");
	assert.equal(group.rows[0].text, "final answer");
	assert.equal(mod.__test.completedProcessLabel(group.turn), "Completed");
});

test("the event snapshot is identity-stable between log changes", () => {
	const entries = [{ event: { type: "user/message", data: { content: [] } } }];
	const window = { entries };
	const session = { eventSource: { getSnapshot: () => window } };
	const first = mod.__test.stableSessionEvents(session);
	const second = mod.__test.stableSessionEvents(session);
	assert.equal(first, second, "same window must yield the same array (React error #185 guard)");
	// A new window (the log changed) yields a new array.
	const next = { entries: [...entries, { event: { type: "turn/end", data: {} } }] };
	const session2 = { eventSource: { getSnapshot: () => next } };
	const third = mod.__test.stableSessionEvents(session2);
	assert.notEqual(first, third);
	assert.equal(third.length, 2);
	assert.equal(mod.__test.stableSessionEvents(null).length, 0);
});


test("the model face is probed by shape, not by one hard-coded name", async () => {
	const plain = {
		modelCatalog: async () => ({ ok: true, value: { groups: [{ id: "baai", name: "Baai", models: [{ id: "m1", name: "M1" }] }] } }),
		selectModel: async () => ({ ok: true })
	};
	const { ctx } = fakeContext();
	const get = ctx.get;
	ctx.get = (name) => (name === "remote.session" ? plain : get(name));
	assert.equal(mod.__test.modelFace(ctx), plain);
	assert.deepEqual(await mod.__test.loadModelCatalog(ctx), [{ id: "baai", name: "Baai", models: [{ id: "m1", name: "M1" }] }]);
	assert.deepEqual(await mod.__test.loadModelCatalog(fakeContext().ctx), []);
});

test("switching the side model reports host acceptance", async () => {
	const calls = [];
	const { ctx } = fakeContext();
	const get = ctx.get;
	ctx.get = (name) => (name === "remote" ? { session: {
		modelCatalog: async () => ({ ok: true, value: { groups: [] } }),
		selectModel: async (request) => { calls.push(request); return { ok: true }; }
	} } : get(name));
	assert.equal(await mod.__test.selectSideModel(ctx, "child", "baai", "m1"), true);
	assert.deepEqual(calls, [{ sessionId: "child", provider: "baai", model: "m1" }]);
});

test("permission presets come from the host catalog", async () => {
	const { ctx } = fakeContext();
	const get = ctx.get;
	ctx.get = (name) => (name === "permissionPresets" ? {
		catalog: async () => ({ ok: true, value: { options: [
			{ value: "auto", name: "Auto" },
			{ value: "full", name: "Full access", description: "no prompts" }
		] } })
	} : get(name));
	const options = await mod.__test.loadPermissionCatalog(ctx);
	assert.deepEqual(options.map((option) => option.value), ["auto", "full"]);
	assert.equal(options[1].description, "no prompts");
});


test("context injections and host reminders never render as user messages", () => {
	const events = [
		{ type: "user/message", data: { source: { kind: "user" }, content: [{ type: "text", text: "你好" }] } },
		{ type: "user/message", data: { source: { kind: "plugin:dsh-turn-notify" }, content: [{ type: "text", text: "<system-reminder>session context</system-reminder>" }] } },
		{ type: "user/message", data: { source: { kind: "context" }, content: [{ type: "text", text: "host reminder" }] } },
		{ type: "context/message", data: { content: [{ type: "text", text: "old spelling" }] } },
		{ type: "assistant/message", data: { message: { content: [{ type: "text", text: "answer" }] } } }
	];
	const rows = mod.__test.rowsFromEvents(events, 0);
	assert.deepEqual(rows.map((row) => row.kind + ":" + row.text), ["user:你好", "assistant:answer"]);
	// A reminder riding inside human content is stripped, not dropped.
	const mixed = [{ type: "user/message", data: { source: { kind: "user" }, content: [
		{ type: "text", text: "<system-reminder>x</system-reminder>\nreal question" }
	] } }];
	assert.deepEqual(mod.__test.rowsFromEvents(mixed, 0)[0].text, "real question");
});

test("only context injected into the side turn appears in its process and stays out of forwarded answers", () => {
	const event = (type, seq, data) => ({ type, seq, data });
	const message = (kind, text) => ({ source: { kind }, content: [{ type: "text", text }] });
	const { rows } = mod.__test.eventTranscript([
		event("turn/start", 1, { turn: 1 }),
		event("user/message", 2, message("runtime-context", "Inherited runtime information")),
		event("session/end-seed", 3, { inherited: true }),
		event("turn/start", 4, { turn: 2 }),
		event("user/message", 5, message("user", "Side question")),
		event("developer/message", 6, { message: message("runtime-context", "Side runtime information") }),
		event("user/message", 7, message("time-context", "Side time information")),
		event("assistant/message", 8, { message: { content: [{ type: "text", text: "Side answer" }] } })
	], {}, false);
	assert.deepEqual(rows.map((row) => [row.kind, row.turn, row.source]), [
		["user", 2, undefined], ["context", 2, "runtime-context"], ["context", 2, "time-context"], ["assistant", 2, undefined]
	]);
	assert.deepEqual(mod.__test.sideDiscussion(rows), [{ question: "Side question", answer: "Side answer" }]);
	assert.equal(mod.__test.processSummary(new Map(), rows.filter((row) => row.kind === "context")), "Injected context");
});


test("the runtime bookkeeping lines are stripped from user turns", () => {
	const noisy = [
		"Time sampled while preparing turn 22, step 1: 2026-12-01T11:37:40+08:00[Asia/Shanghai]",
		"Browser time zone for this request: Asia/Shanghai. Interpret otherwise-unqualified dates and times in this zone.",
		"Elapsed since the preceding model-visible message: 6m 28s.",
		"",
		"这两个参数是干什么用的?"
	].join("\n");
	assert.equal(mod.__test.stripRuntimeNoise(noisy), "这两个参数是干什么用的?");
});

test("ordinary user text passes through untouched", () => {
	assert.equal(mod.__test.stripRuntimeNoise("为什么会不均匀?"), "为什么会不均匀?");
	assert.equal(mod.__test.stripRuntimeNoise(""), "");
});

test("leading blank lines around the metadata are also removed", () => {
	const padded = "\n\nTime sampled while preparing turn 3, step 2: 2026-12-01T09:00:00+08:00[Asia/Shanghai]\n\n问题正文";
	assert.equal(mod.__test.stripRuntimeNoise(padded), "问题正文");
});


test("sending to a restored side chat removes only pending entries proven to come from the parent", async () => {
	const splice = (seq, ...ids) => ({ type: "agent/inbox/spliced", seq, data: {
		inserted: ids.map((id) => ({ id, content: [{ type: "text", text: "same message" }] }))
	} });
	const marker = { type: "session/end-seed", seq: 9, data: { inherited: true } };
	const own = splice(10, "side-draft");
	let window = { entries: [{ event: own }], hasMore: true };
	const mutations = [];
	const session = {
		projections: { faceOf: (key) => {
			assert.equal(key, "inbox");
			return { getSnapshot: () => ({
				"next-turn": [{ id: "parent-queued" }, { id: "side-draft" }],
				"next-step": [{ id: "parent-steering" }]
			}) };
		} },
		loadOlder: async () => {
			window = {
				entries: [splice(7, "parent-queued", "no-longer-pending"), splice(8, "parent-steering"), marker, own]
					.map((event) => ({ event })),
				hasMore: false
			};
		},
		updateQueue: async (id, action) => {
			mutations.push([id, action]);
			return { ok: true };
		}
	};
	await mod.__test.removeInheritedInboxEntries(session, { getSnapshot: () => window }, { eventCut: 9 });
	assert.deepEqual(mutations, [["parent-queued", { kind: "remove" }], ["parent-steering", { kind: "remove" }]]);
});

test("an untraceable pending entry prevents sending without changing the queue", async () => {
	const marker = { type: "session/end-seed", seq: 2, data: { inherited: true } };
	const window = { entries: [{ event: marker }], hasMore: true };
	const session = {
		projections: { faceOf: () => ({ getSnapshot: () => ({ "next-turn": [{ id: "unverified" }] }) }) },
		loadOlder: async () => {},
		updateQueue: () => assert.fail("unverified entries must stay in the inbox")
	};
	await assert.rejects(mod.__test.removeInheritedInboxEntries(session, { getSnapshot: () => window }, {}));
});

test("side chat status distinguishes waiting, retrying, reasoning and a tool call", () => {
	const event = (type, data = {}) => ({ type, data });
	const { sideActivity } = mod.__test;
	assert.equal(sideActivity([event("turn/start"), event("request/header")], 0), "Analyzing the request");
	assert.match(sideActivity([event("request/header"), event("llm/retry")], 0), /Retrying the model/);
	assert.equal(sideActivity([event("llm/retry"), event("assistant/live-chunk", {
		chunk: { type: "reasoning-delta", text: "Analysis in progress." }
	})], 0), "Analyzing the request");
	assert.match(sideActivity([event("tool/call", { name: "run_code" })], 0), /Running code/);
	const tool = event("tool/ptc-dispatch-start", { name: "bash", arguments: { description: "read the fixture" } });
	assert.match(sideActivity([tool], 0, "standard"), /Running commands.*read the fixture/);
	assert.doesNotMatch(sideActivity([tool], 0, "compact"), /read the fixture/);
	const tools = new Map([["code", { name: "run_code" }]]);
	assert.equal(sideActivity([event("tool/call", { name: "run_code" }), event("tool/result")], 0, "standard", tools),
		"Ran code, thinking about the next step");
	assert.doesNotMatch(sideActivity([event("tool/call", { name: "parent" })], 1), /parent/);
});

test("queued text and attachments stay scoped and disappear once the same message is admitted", () => {
	const prompt = { id: "side", source: { kind: "user" }, content: [
		{ type: "file", attachment: { name: "notes.txt" } }
	] };
	const inherited = { ...prompt, id: "parent" };
	const inbox = { "next-turn": [inherited, prompt] };
	const events = [
		{ type: "agent/inbox/spliced", data: { inserted: [inherited] } },
		{ type: "agent/inbox/spliced", data: { inserted: [prompt] } }
	];
	const pending = mod.__test.queuedSideRows(events, 1, inbox);
	assert.equal(pending.length, 1);
	assert.equal(pending[0].key, "queued:side");
	assert.equal(pending[0].attachments[0], "notes.txt");
	const admission = { type: "user/message", data: prompt };
	assert.equal(mod.__test.queuedSideRows([...events, admission], 1, inbox).length, 0);
	const rows = mod.__test.rowsFromEvents([
		{ type: "turn/start" }, admission, { type: "turn/end", data: { reason: { kind: "completed" } } }
	], 0);
	assert.equal(rows[0].attachments[0], "notes.txt");
	assert.equal(mod.__test.sideDiscussion(rows)[0].question, "notes.txt");
	assert.match(rows[1].text, /without a text reply/);
});

test("side attachments use the child's native upload receipts and fail before submission when refused", async () => {
	const results = [];
	const image = { name: "preview.png", type: "image/png", size: 7 };
	const notes = { name: "notes.txt", type: "text/plain", size: 5 };
	const fileReceipt = { receiptId: "file-receipt", file: { attachmentId: "file-id", name: notes.name, bytes: 5 } };
	const imageReceipt = { receiptId: "image-receipt", image: { attachmentId: "image-id", mediaType: "image/png", bytes: 7, width: 1, height: 1 } };
	const uploader = {
		upload: async (id, file, name) => {
			results.push(["file", id, file, name]);
			return { ok: true, value: fileReceipt };
		},
		uploadImage: async (id, file, mime, name) => {
			results.push(["image", id, file, mime, name]);
			return { ok: true, value: imageReceipt };
		}
	};
	const parts = await mod.__test.uploadSideFiles(uploader, "child", [{ file: notes }, { file: image }]);
	assert.deepEqual(results, [
		["file", "child", notes, "notes.txt"], ["image", "child", image, "image/png", "preview.png"]
	]);
	assert.equal(parts.map(({ type, receiptId }) => type + "/" + receiptId).join(","), "file/file-receipt,file/image-receipt");
	await assert.rejects(
		mod.__test.uploadSideFiles({ upload: async () => ({ ok: false, error: { message: "Rejected" } }) }, "child", [{ file: notes }]),
		/notes.txt.*Rejected/
	);
	await assert.rejects(mod.__test.uploadSideFiles({
		uploadImage: async () => ({ ok: true, value: { receiptId: "missing-image" } }),
	}, "child", [{ file: image }]), /preview[.]png/);
	await assert.rejects(mod.__test.uploadSideFiles({
		upload: async () => ({ ok: true, value: { receiptId: "missing-file" } }),
	}, "child", [{ file: notes }]), /notes[.]txt/);
});

test("real DSH stream chunks render immediately and reasoning never becomes answer text", () => {
	const event = (type, seq, data) => ({ type, seq, data });
	const question = event("user/message", 101, { source: { kind: "user" }, content: [{ type: "text", text: "question" }] });
	const chunk = (text, seq) => event("assistant/live-chunk", seq, { attemptId: "a", chunk: { type: "text-delta", text } });
	const reasoningChunk = event("assistant/live-chunk", 102, {
		attemptId: "a", chunk: { type: "reasoning-delta", text: "Reasoning in progress." }
	});
	const live = mod.__test.eventTranscript([question, reasoningChunk, chunk("stream", 102), chunk("ed", 102)], { eventCut: 100 }, true).rows;
	assert.equal(live.at(-1).text, "streamed");
	assert.equal(live.at(-1).reasoning, "Reasoning in progress.");
	assert.equal(live.at(-1).streaming, true);
	assert.equal(mod.__test.sideDiscussion(live)[0].answer, "");
	const answer = event("assistant/message", 102, { message: { content: [
		{ type: "reasoning", text: "private reasoning" }, { type: "text", text: "final answer" }
	] } });
	const rows = mod.__test.eventTranscript([question, answer, event("turn/end", 103, { reason: { kind: "completed" } })], {}, false).rows;
	assert.equal(rows[1].reasoning, "private reasoning");
	assert.equal(rows[1].text, "final answer");
	assert.equal(mod.__test.sideDiscussion(rows)[0].answer, "final answer");
	const interrupted = [...rows, { kind: "notice", incomplete: true }];
	assert.equal(mod.__test.sideDiscussion(interrupted)[0].answer, "");
	const retained = mod.__test.rowsFromEvents([question, reasoningChunk, chunk("partial", 102), answer], 0);
	assert.equal(retained.filter(({ kind }) => kind === "assistant").length, 1);
	assert.equal(retained.at(-1).text, "final answer");
});

test("forwarding accepts quotation marks and literal marker text", () => {
	const title = 'A "quoted" question';
	const body = 'literal </side-chat> and &quot;';
	const text = '<side-chat source="' + mod.__test.escapeForward(title) + '">\n'
		+ mod.__test.escapeForward(body) + '\n</side-chat>';
	const result = mod.__test.forwardMarkerRule.match(text, 0);
	assert.equal(result.end, text.length);
	assert.deepEqual(result.data, { title, body });
});

test("selection is connected to the DSH interaction registry", () => {
	const { ctx, calls } = fakeContext();
	const previousGet = ctx.get;
	let handler;
	let rule;
	ctx.get = (name) => name === "uiConversation" ? {
		interactions: { register: (definition) => { handler = definition; } },
		userText: { register: (definition) => { rule = definition; } }
	} : previousGet(name);
	mod.apply(ctx);
	const selection = calls.registers.find((entry) => entry.options.name === "conversation.chat.text-interaction");
	assert.equal(selection.options.key, handler.id);
	assert.equal(selection.options.inject("parent").sessionId, "parent");
	assert.equal(rule.id, "sidechat");
	let opened = 0;
	const open = () => { opened += 1; };
	handler.onInteraction({ trigger: "selection", hasSelection: false, open });
	handler.onInteraction({ trigger: "selection", hasSelection: true, open });
	assert.equal(opened, 1);
});

test("only a side chat's own question registers it as used", () => {
	const input = (seq, kind, text) => ({ type: "user/message", seq, data: {
		source: { kind }, content: [{ type: "text", text }]
	} });
	const events = [
		input(1, "user", "inherited question"),
		{ type: "session/end-seed", seq: 2, data: { inherited: true } },
		input(3, "plugin:x", "host reminder")
	];
	assert.equal(mod.__test.sideDiscussion(mod.__test.eventTranscript(events, {}, false).rows).length, 0);
	events.push(input(4, "user", "side chat question"));
	const discussion = mod.__test.sideDiscussion(mod.__test.eventTranscript(events, {}, false).rows);
	assert.equal(discussion.length, 1);
	assert.equal(discussion[0].question, "side chat question");
});

test("current DSH exposes separately scoped model and session services", async () => {
	const calls = [];
	const groups = [{ id: "fixture", name: "Models", models: [{ id: "m", name: "Second Choice" }] }];
	const services = {
		"remote:models": { catalog: async () => ({ ok: true, value: { groups } }) },
		"remote:session": { selectModel: async request => { calls.push(request); return { ok: true }; } },
		remote: new Proxy({}, { get() { throw new Error("undeclared namespace"); } }),
	};
	const ctx = { get: key => services[key] };
	assert.deepEqual(await mod.__test.loadModelCatalog(ctx), groups);
	assert.equal(await mod.__test.selectSideModel(ctx, "child", "fixture", "m"), true);
	assert.deepEqual(calls, [{ sessionId: "child", provider: "fixture", model: "m" }]);
});
