// dsh-sidechat — browser half.
//
// A Codex-style side thread for DSH:
//   * fork the current conversation into an independent child session;
//   * render only the child's new activity in a DSH right-sidebar tab;
//   * ask a selection question there without interrupting the main line;
//   * bring the latest side answer back into the main composer;
//   * open the side thread as a normal conversation when it is worth keeping.
//
// The plugin intentionally owns no host route and no model loop: DSH's normal
// session/fork/prompt machinery runs the side thread independently.
window.__ModuleLoader__.load({
	id: "dsh-sidechat",
	factory: (require) => {
		var module = { exports: {} };
		var exports = module.exports;
		Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
		const react = require("react");
		// Host Markdown renderer - the same pipeline the main chat uses (GFM,
		// KaTeX, streaming). Optional: without it the transcript falls back to
		// the built-in plain renderer.
		let hostMarkdown = null;
		let hostRiskConfirmation = null;
		let hostMenu = null;
		let hostPrimitives;
		try {
			const primitives = require("@deepseek-ai/dsh-client-ui-primitives");
			hostPrimitives = primitives;
			const markdown = primitives?.MarkdownText;
			if (typeof markdown === "function" || markdown?.$$typeof === Symbol.for("react.memo")) {
				hostMarkdown = markdown;
			}
			if (typeof primitives?.RiskConfirmation === "function") hostRiskConfirmation = primitives.RiskConfirmation;
			if (typeof primitives?.Menu === "function") hostMenu = primitives.Menu;
		} catch (_error) {
			hostMarkdown = null;
		}

		const NS = "dsh-sidechat";
		const KIND = "side-chat";
		const IMPL = "dsh-sidechat:panel";
		const STORE_PREFIX = "dsh.sidechat.v1.";

		// ── copy ────────────────────────────────────────────────────────────

		const en = {
			tab: "Side chat",
			menu: "New side chat",
			newThread: "New side chat",
			parentRunning: "Main is running",
			sideStatus: "Side chat status",
			sideCounts: "{turns} turns {steps} steps",
			sideCacheHit: "Cache hit {percent}%",
			sideContext: "{percent}% of context used",
			sideJobs: "Background jobs: {count}",
			sideJobsRunning: "Background jobs running: {count}",
			bringBack: "Bring back",
			broughtBack: "Added to the main composer",
			broughtBackClipboard: "Composer unavailable; copied to the clipboard",
			openAsSession: "Open as chat",
			preparing: "Forking from the main conversation…",
			emptyReply: "The side chat has no new answer yet",
			forkError: "Could not create the side chat",
			forkHint: "Try again to reconnect to the side chat.",
			retry: "Retry",
			selection: "Ask in side chat",
			header: "Side",
			headerTitle: "Open side chat",
			more: "More actions",
			clearAll: "Clear all side chats",
			reasoning: "Reasoning",
			contextRow: "Context from the main conversation",
			interrupted: "Stopped",
			turnFailed: "This turn failed",
			toolFailed: "A tool call failed",
			noReply: "The turn ended without a text reply.",
			analyzing: "Analyzing the request",
			analysisDone: "Analysis completed",
			contextInjection: "Context injection",
			panelCrashed: "The side chat panel crashed.",
			cutUnknown: "Could not determine where this side chat starts, so its history is hidden.",
			emptyHint: "Ask a follow-up about the main chat.",
			newThreadReady: "New side chat ready. Type your question below.",
			thinking: "Working…",
			modelRetry: "Retrying the model request…",
			completed: "Completed",
			completedIn: "Completed in {duration}",
			queued: "Queued",
			send: "Send",
			stop: "Stop",
			addAttachments: "Add attachments",
			removeAttachment: "Remove {name}",
			attachment: "Attachment",
			uploadingAttachments: "Uploading attachments…",
			uploadFailed: "Could not upload {name}",
			unsupportedImage: "Unsupported image type: {name}",
			sendFailed: "Could not send",
			inboxUnavailable: "Could not verify the side chat’s queued messages. Your draft is still in the input.",
			stopFailed: "Could not stop this side chat",
			loadEarlier: "Load earlier messages",
			copyFailed: "Could not copy the answer",
			forwardPrompt: "Continue the main chat using this side-chat discussion:",
			composerPlaceholder: "Ask about the current conversation…",
			modelButton: "Model",
			modelTitle: "Model for this side chat",
			modelFailed: "Could not switch the model",
			noModels: "No model catalog available",
			loading: "Loading…",
			permissionButton: "Permission",
			permissionTitle: "Permission level for this side chat",
			permissionFailed: "Could not switch the permission level",
			readOnly: "Read Only",
			workspaceWrite: "Workspace Write",
			fullAccess: "Full Access",
			autoReview: "Auto Review",
			autoReviewTitle: "Enable Auto Review (experimental)?",
			autoReviewDescription: "Auto Review runs without a sandbox. The current model reviews each native tool call and each inner PTC call. Calls it denies can require your approval. This experimental feature can make mistakes and uses additional tokens.",
			autoReviewAcknowledge: "I understand these risks and want to continue",
			autoReviewEnable: "Enable Auto Review",
			cancelConfirmation: "Cancel",
			closeConfirmation: "Close",
			nativePermission: "Open as chat to select this preset",
			noPermissions: "No permission presets available",
			diagnostics: "Diagnostics",
			diagnosticsSummary: "Diagnostics · inherited {count} · visible {rows}",
			syncToMain: "Sync to main and continue",
			syncDone: "Synced to the main conversation",
			syncFailed: "Could not sync to the main conversation",
			forwardHeader: "Sent from side chat",
			showMore: "Show more",
			childIsMain: "This side chat is open as the main conversation",
			childIsMainHint: "Use another side chat here, or close this panel. This thread continues in the main column.",
			clearConfirm: "Delete every side-chat record? The conversations stay on this machine, but they will no longer be listed here.",
			clearDone: "Cleared {n} side-chat records",
			headerHistory: "Side chat history",
			threadEmpty: "No side chats yet",
			justNow: "just now",
			minutesAgo: "{n} min ago",
			hoursAgo: "{n} h ago",
			daysAgo: "{n} d ago",
			quoteLabel: "Quoted:",
			removeHandoff: "Remove imported text"
		};
		const zh = {
			tab: "侧聊",
			menu: "新建侧边聊天",
			newThread: "新建侧聊",
			parentRunning: "主对话运行中",
			sideStatus: "侧聊状态",
			sideCounts: "{turns} 轮 {steps} 步",
			sideCacheHit: "缓存命中 {percent}%",
			sideContext: "上下文已用 {percent}%",
			sideJobs: "{count} 个后台任务",
			sideJobsRunning: "{count} 个后台任务运行中",
			bringBack: "带回主对话",
			broughtBack: "已放入主对话输入框",
			broughtBackClipboard: "主输入框不可用，已复制到剪贴板",
			openAsSession: "在会话中打开",
			preparing: "正在从主对话分叉…",
			emptyReply: "侧聊还没有新的回答",
			forkError: "无法创建侧聊",
			forkHint: "重试以连接侧聊。",
			retry: "重试",
			selection: "在侧聊中提问",
			header: "侧聊",
			headerTitle: "打开侧聊",
			more: "更多操作",
			clearAll: "清理全部侧聊",
			reasoning: "思考过程",
			contextRow: "继承自主对话的上下文",
			interrupted: "已停止",
			turnFailed: "本轮执行失败",
			toolFailed: "工具调用失败",
			noReply: "本轮已结束，模型没有返回正文。",
			analyzing: "正在分析请求",
			analysisDone: "已完成分析",
			contextInjection: "上下文注入",
			panelCrashed: "侧聊面板渲染出错。",
			cutUnknown: "无法确定这条侧聊的起始位置，已隐藏历史内容。",
			emptyHint: "就当前对话提问，不会打断主线。",
			newThreadReady: "侧聊已就绪，在下方输入问题。",
			thinking: "正在处理…",
			modelRetry: "正在重试模型请求…",
			completed: "已完成",
			completedIn: "已完成，用时 {duration}",
			queued: "排队中",
			send: "发送",
			stop: "停止",
			addAttachments: "添加附件",
			removeAttachment: "移除 {name}",
			attachment: "附件",
			uploadingAttachments: "正在上传附件…",
			uploadFailed: "上传失败 · {name}",
			unsupportedImage: "不支持的图片类型：{name}",
			sendFailed: "发送失败",
			inboxUnavailable: "无法确认侧聊中待处理消息的来源。草稿已保留，请重试。",
			stopFailed: "无法停止侧聊",
			loadEarlier: "加载更早的消息",
			copyFailed: "无法复制回答",
			forwardPrompt: "请根据这段侧聊讨论，继续主对话：",
			composerPlaceholder: "就当前对话提问…",
			modelButton: "模型",
			modelTitle: "这条侧聊使用的模型",
			modelFailed: "切换模型失败",
			noModels: "宿主未提供模型目录",
			loading: "加载中…",
			permissionButton: "权限",
			permissionTitle: "这条侧聊的权限等级",
			permissionFailed: "切换权限失败",
			readOnly: "只读",
			workspaceWrite: "工作区写入",
			fullAccess: "完全访问",
			autoReview: "自动审核",
			autoReviewTitle: "启用自动审核（实验）？",
			autoReviewDescription: "自动审核模式不使用沙箱。当前模型会在每次原生工具调用和 PTC 内层调用前审核，被拒绝的调用可能需要你手动审批。该功能仍在实验阶段，可能误放行或误拒绝，并会消耗额外 token。",
			autoReviewAcknowledge: "我已了解这些风险，并愿意继续",
			autoReviewEnable: "启用自动审核",
			cancelConfirmation: "取消",
			closeConfirmation: "关闭",
			nativePermission: "请在普通会话中选择此预设",
			noPermissions: "宿主未提供权限预设",
			diagnostics: "诊断信息",
			diagnosticsSummary: "诊断 · 继承 {count} · 显示 {rows}",
			syncToMain: "同步到主对话并继续",
			syncDone: "已同步到主对话，主对话会继续处理",
			syncFailed: "同步到主对话失败",
			forwardHeader: "由侧聊发送",
			showMore: "显示更多",
			childIsMain: "这个侧聊已作为主对话打开",
			childIsMainHint: "这里可以切换到别的侧聊，或关闭面板；这个线程的输入请用主对话的输入框继续。",
			clearConfirm: "确定清理所有侧聊记录吗？会话本身仍留在本机，只是不再出现在侧聊清单里。",
			clearDone: "已清理 {n} 条侧聊记录",
			headerHistory: "侧聊记录",
			threadEmpty: "还没有侧聊",
			justNow: "刚刚",
			minutesAgo: "{n} 分钟前",
			hoursAgo: "{n} 小时前",
			daysAgo: "{n} 天前",
			quoteLabel: "引用：",
			removeHandoff: "移除这次导入"
		};

		// The locale service is optional (standalone composition, tests): fall back
		// to the browser language, mirroring the host's own resolution.
		let localeService;
		let translateChat;
		let dictionary = en;
		let dictionaryLocale = "";

		function attachLocale(service) {
			localeService = service;
			dictionary = en;
			dictionaryLocale = "";
			const disposers = [];
			try {
				translateChat = service?.bind?.("chat");
				if (typeof service?.register === "function") {
					disposers.push(service.register(NS, "en", en));
					disposers.push(service.register(NS, "zh", zh));
				}
			} catch (_error) {
				// Untyped namespaces are legal; a rejected dictionary is not fatal.
			}
			return () => {
				for (const dispose of disposers) {
					try { dispose?.(); } catch (_error) {}
				}
			};
		}

		function activeLocale() {
			try {
				const active = localeService?.getSnapshot?.()?.active;
				if (typeof active === "string" && active !== "") return active;
			} catch (_error) {}
			if (typeof navigator !== "undefined" && typeof navigator.language === "string" && navigator.language !== "") return navigator.language;
			return "en";
		}

		function t(key) {
			const locale = activeLocale();
			if (locale !== dictionaryLocale) {
				dictionaryLocale = locale;
				dictionary = /^zh/i.test(locale) ? zh : en;
			}
			const value = dictionary[key];
			return typeof value === "string" ? value : (en[key] ?? key);
		}

		function subscribeLocale(listener) {
			try {
				return localeService?.subscribe?.(listener) ?? (() => {});
			} catch (_error) {
				return () => {};
			}
		}

		/** Re-render on a language switch: the copy above reads the active locale. */
		function useLocaleTick() {
			react.useSyncExternalStore(subscribeLocale, activeLocale, activeLocale);
		}

		// A live view of the dictionaries: every read resolves the active locale,
		// so existing T.x call sites follow the host language without a rebuild.
		const T = new Proxy({}, { get: (_target, key) => t(String(key)) });

		// ── thread records ──────────────────────────────────────────────────

		// tabId -> { parentId, childId, topic }. Persisted so a restored tab
		// reuses its child and keeps the title derived from its first question.
		const threads = new Map();
		const forks = new Map();
		const threadListeners = new Set();
		let threadVersion = 0;

		function threadKey(parentId, tabId) {
			return STORE_PREFIX + parentId + ":" + tabId;
		}

		function readThread(parentId, tabId) {
			try {
				const live = threads.get(tabId);
				if (live?.parentId === parentId) return live;
				const raw = localStorage.getItem(threadKey(parentId, tabId));
				if (raw === null) return null;
				const value = JSON.parse(raw);
				if (typeof value?.childId !== "string" || value.childId === "") return null;
				return {
					childId: value.childId,
					topic: typeof value.topic === "string" ? value.topic : "",
					seeded: value.seeded === true,
					// Which carried draft was already inserted (so a remount does not
					// repeat it, but a new hand-off still lands).
					seedHash: typeof value.seedHash === "string" ? value.seedHash : "",
					// Seq where the fork cut inherited history; 0/null until resolved.
					boundary: typeof value.boundary === "number" ? value.boundary : null,
					turn: typeof value.turn === "number" ? value.turn : null,
					inheritedCount: typeof value.inheritedCount === "number" ? value.inheritedCount : null,
					eventCut: Number.isSafeInteger(value.eventCut) ? value.eventCut : null,
					fresh: value.fresh === true
				};
			} catch (_error) {
				return null;
			}
		}

		function writeThread(parentId, tabId, patch) {
			const record = readThread(parentId, tabId);
			const current = patch.childId && patch.childId !== record?.childId ? {} : (record ?? {});
			const next = {
				childId: patch.childId ?? current.childId,
				topic: patch.topic ?? current.topic ?? "",
				seeded: patch.seeded ?? record?.seeded ?? false,
				seedHash: patch.seedHash ?? record?.seedHash ?? "",
				// An explicit null clears the cut: a different child needs its own.
				boundary: Object.prototype.hasOwnProperty.call(patch, "boundary")
					? patch.boundary
					: (current.boundary ?? null),
				turn: Object.prototype.hasOwnProperty.call(patch, "turn")
					? patch.turn
					: (current.turn ?? null),
				inheritedCount: Object.prototype.hasOwnProperty.call(patch, "inheritedCount")
					? patch.inheritedCount
					: (current.inheritedCount ?? null),
				eventCut: patch.eventCut ?? current.eventCut ?? null,
				fresh: patch.fresh ?? current.fresh ?? false
			};
			if (!next.childId) return;
			threads.set(tabId, { parentId, ...next });
			try {
				localStorage.setItem(threadKey(parentId, tabId), JSON.stringify(next));
			} catch (_error) {
				// Private mode/quota: the in-memory mapping still serves this run.
			}
			notifyThreads();
		}

		function notifyThreads() {
			threadVersion += 1;
			for (const listener of [...threadListeners]) {
				try { listener(); } catch (_error) {}
			}
		}

		function subscribeThreads(listener) {
			threadListeners.add(listener);
			return () => { threadListeners.delete(listener); };
		}



		// ── full reset ─────────────────────────────────────────────────────

		/**
		 * Remove every piece of side-chat state this plugin owns: thread lists,
		 * per-tab records (child bindings), hidden-session ids and pending drafts.
		 * The child sessions themselves belong to the host and are left alone —
		 * they are simply no longer reachable from the side-chat surfaces.
		 * @returns {number} how many storage keys were removed.
		 */
		function clearAllSideChatData() {
			let removed = 0;
			if (typeof localStorage !== "undefined") {
				const keys = [];
				for (let index = 0; index < localStorage.length; index += 1) {
					const key = localStorage.key(index);
					if (typeof key === "string" && key.startsWith(STORE_PREFIX)) keys.push(key);
				}
				for (const key of keys) {
					try {
						localStorage.removeItem(key);
						removed += 1;
					} catch (_error) {}
				}
			}
			threads.clear();
			hiddenIds = new Set();
			pendingLists = [];
			pendingDrafts.clear();
			sideDrafts.clear();
			sideFileDrafts.clear();
			threadRequests.clear();
			notifyThreads();
			publishVisibility(hiddenIds, []);
			return removed;
		}

		// ── thread list per main conversation ──────────────────────────────

		// Codex shows every side thread started from this conversation. A thread
		// is bound to its child session; the panel's tab only remembers which one
		// was last selected.
		const THREADS_PREFIX = STORE_PREFIX + "threads.";

		function threadsKey(parentId) {
			return THREADS_PREFIX + parentId;
		}

		function readThreadList(parentId) {
			try {
				const value = JSON.parse(localStorage.getItem(threadsKey(parentId)) ?? "[]");
				if (!Array.isArray(value)) return [];
				return value.filter((item) => typeof item?.childId === "string" && item.childId !== "");
			} catch (_error) {
				return [];
			}
		}

		function availableThreads(items, list) {
			return items.filter((item) => {
				const session = list.byId?.[item.childId];
				return session != null && session.archived !== true;
			});
		}

		function saveThreadList(parentId, list) {
			try {
				localStorage.setItem(threadsKey(parentId), JSON.stringify(list));
			} catch (_error) {}
			notifyThreads();
		}

		/** Add or update one thread, newest first, without duplicate children. */
		function upsertThread(parentId, entry) {
			if (typeof entry?.childId !== "string" || entry.childId === "") return readThreadList(parentId);
			const existing = readThreadList(parentId);
			const list = existing.filter((item) => item.childId !== entry.childId);
			const previous = existing.find((item) => item.childId === entry.childId);
			const { childId, topic, boundary, turn, inheritedCount, eventCut, fresh } = entry;
			const next = [{
				...previous, childId,
				topic: topic || previous?.topic || "",
				createdAt: previous?.createdAt ?? entry.createdAt ?? Date.now(),
				...(boundary != null ? { boundary } : {}),
				...(turn != null ? { turn } : {}),
				...(inheritedCount != null ? { inheritedCount } : {}),
				...(eventCut != null ? { eventCut } : {}),
				...(fresh === true ? { fresh } : {})
			}, ...list];
			saveThreadList(parentId, next);
			return next;
		}

		/**
		 * Rebuild list rows from the durable per-tab records. A tab record holds
		 * parentId/tabId/childId independently of the list projection, so pruning
		 * the list can never make a real thread unreachable.
		 */
		function recoverThreads(parentId) {
			if (typeof localStorage === "undefined") return 0;
			const prefix = STORE_PREFIX + parentId + ":";
			let recovered = 0;
			for (let index = 0; index < localStorage.length; index += 1) {
				const key = localStorage.key(index);
				if (typeof key !== "string" || !key.startsWith(prefix)) continue;
				const tabId = key.slice(prefix.length);
				if (tabId === "" || tabId.startsWith("threads.") || tabId === "hidden") continue;
				const record = readThread(parentId, tabId);
				if (record === null) continue;
				const list = readThreadList(parentId);
				const exists = list.some((item) => item.childId === record.childId);
				if (exists) continue;
				if (!threadHasContent(record)) continue;
				upsertThread(parentId, record);
				recovered += 1;
			}
			return recovered;
		}

		function threadTopic(parentId, childId) {
			return readThreadList(parentId).find((item) => item.childId === childId)?.topic ?? "";
		}

		/** One panel per main conversation: the tab currently showing it. */
		function openTabKey(parentId) {
			return STORE_PREFIX + "open." + parentId;
		}

		function readOpenTab(parentId) {
			try {
				const value = localStorage.getItem(openTabKey(parentId));
				return typeof value === "string" ? value : "";
			} catch (_error) {
				return "";
			}
		}

		function rememberOpenTab(parentId, tabId) {
			try {
				localStorage.setItem(openTabKey(parentId), tabId);
			} catch (_error) {}
		}


		/**
		 * A request for the live panel to switch thread (or start a new one).
		 * Navigation params only reach a tab that is being created, so later
		 * selections travel through this channel.
		 */
		const threadRequests = new Map();
		let threadRequestNonce = 0;

		function requestThread(parentId, childId) {
			threadRequestNonce += 1;
			threadRequests.set(parentId, {
				childId: typeof childId === "string" ? childId : "",
				nonce: threadRequestNonce
			});
			notifyThreads();
		}

		/**
		 * A stable, human label for one thread row. The host's own session title
		 * wins (DSH names sessions from their content); the thread's first
		 * question is the fallback, and only a nameless thread gets an ordinal.
		 */
		function threadLabel(item, index, total, hostTitle) {
			if (typeof hostTitle === "string" && hostTitle.trim() !== "") return hostTitle.trim();
			if (typeof item?.title === "string" && item.title.trim() !== "") return item.title.trim();
			if (typeof item?.topic === "string" && item.topic !== "") return item.topic;
			// Never invent a number: a nameless thread is identified by its age.
			const age = relativeTime(item?.createdAt);
			return sideTitleOf("") + (age === "" ? "" : " · " + age);
		}

		function relativeTime(value) {
			const time = typeof value === "number" ? value : Number.NaN;
			if (!Number.isFinite(time)) return "";
			const delta = Math.max(0, Date.now() - time);
			if (delta < 60_000) return t("justNow");
			const minutes = Math.floor(delta / 60_000);
			if (minutes < 60) return t("minutesAgo").replace("{n}", String(minutes));
			const hours = Math.floor(minutes / 60);
			if (hours < 24) return t("hoursAgo").replace("{n}", String(hours));
			return t("daysAgo").replace("{n}", String(Math.floor(hours / 24)));
		}


		// ── thread naming ──────────────────────────────────────────────────

		// DSH already names a session durably from its content. A side thread is
		// an ordinary session, so its name follows the host instead of inventing
		// numbers: durable title → the thread's first question → the generic tab
		// label. The list is subscribed, so the name appears as soon as the host
		// projects it.
		function sessionTitleOf(ctx, childId) {
			if (typeof childId !== "string" || childId === "") return "";
			try {
				const row = ctx.sessions.list.getSnapshot()?.byId?.[childId];
				const title = typeof row?.title === "string" ? row.title.trim() : "";
				if (title !== "") return title;
			} catch (_error) {}
			return "";
		}

		/** Host title unless the fork merely inherited the parent's. */
		function effectiveHostTitle(ctx, parentId, childId) {
			const title = sessionTitleOf(ctx, childId);
			if (title === "") return "";
			return title === sessionTitleOf(ctx, parentId) ? "" : title;
		}

		/** Display name for one thread: host title, then first question, then tab label. */
		function threadTitleOf(ctx, parentId, childId, tabId) {
			const hostTitle = sessionTitleOf(ctx, childId);
			// A fork copies the parent's durable title; that is not a side-chat
			// name. Only a title the child earned itself (different from the parent)
			// is used.
			const parentTitle = sessionTitleOf(ctx, parentId);
			if (hostTitle !== "" && hostTitle !== parentTitle) return hostTitle;
			const stored = readThreadList(parentId).find((item) => item.childId === childId)?.topic
				|| threadTopic(parentId, childId)
				|| (typeof tabId === "string" ? (readThread(parentId, tabId)?.topic ?? "") : "");
			return sideTitleOf(stored);
		}

		/** Stable content fingerprint for "this exact hand-off was already inserted". */
		function seedHashOf(value) {
			const text = String(value ?? "");
			let hash = 5381;
			for (let index = 0; index < text.length; index += 1) {
				hash = ((hash * 33) ^ text.charCodeAt(index)) >>> 0;
			}
			return text.length === 0 ? "" : hash.toString(36) + ":" + text.length;
		}

		/** The first line of the first side question, bounded for a tab chip. */
		function topicOf(text) {
			const line = String(text ?? "").replace(/\s+/g, " ").trim();
			if (line === "") return "";
			return line.length > 32 ? line.slice(0, 32) + "…" : line;
		}

		function sideTitleOf(topic) {
			return typeof topic === "string" && topic !== "" ? topic : t("tab");
		}

		// ── session-list visibility ─────────────────────────────────────────

		// A side thread is an ordinary session, so the workspace list would show
		// every thread as a second conversation. Hide the ids this plugin owns;
		// the filter wraps the list's own useSessions feed only.
		const VISIBILITY_KEY = STORE_PREFIX + "hidden";

		function readHidden() {
			try {
				const value = JSON.parse(localStorage.getItem(VISIBILITY_KEY) ?? "[]");
				return Array.isArray(value) ? value.filter((id) => typeof id === "string" && id !== "") : [];
			} catch (_error) {
				return [];
			}
		}

		let hiddenIds = new Set(readHidden());
		let pendingLists = [];
		const visibilityListeners = new Set();

		// useSyncExternalStore requires getSnapshot to return the same object
		// until the state actually changes. Building a fresh object here made
		// React re-render forever, which crashed the whole sidebar slot.
		let visibilityCache = { hidden: hiddenIds, pending: pendingLists };
		function visibilitySnapshot() {
			return visibilityCache;
		}

		function publishVisibility(nextHidden, nextPending) {
			hiddenIds = nextHidden;
			if (nextPending !== undefined) pendingLists = nextPending;
			visibilityCache = { hidden: hiddenIds, pending: pendingLists };
			for (const listener of [...visibilityListeners]) {
				try { listener(); } catch (_error) {}
			}
		}

		function subscribeVisibility(listener) {
			visibilityListeners.add(listener);
			return () => { visibilityListeners.delete(listener); };
		}

		function hideSession(...ids) {
			const next = new Set([...hiddenIds, ...readHidden(), ...ids.filter((id) => typeof id === "string" && id !== "")]);
			if (next.size === hiddenIds.size) return;
			try {
				localStorage.setItem(VISIBILITY_KEY, JSON.stringify([...next]));
			} catch (_error) {}
			publishVisibility(next);
		}

		/** Promotion must make the thread reachable in the list again. */
		function showSession(id) {
			if (!hiddenIds.has(id)) return;
			const next = new Set([...hiddenIds]);
			next.delete(id);
			try {
				localStorage.setItem(VISIBILITY_KEY, JSON.stringify([...next]));
			} catch (_error) {}
			publishVisibility(next);
		}

		/**
		 * A fork's list row can arrive before the RPC resolves. Everything known
		 * before the fork starts stays hidden until the release, so the row never
		 * flashes in the list first.
		 */
		function beginListWindow(list) {
			const known = new Set(Array.isArray(list?.ids) ? list.ids : Object.keys(list?.byId ?? {}));
			publishVisibility(hiddenIds, [...pendingLists, known]);
			return () => {
				publishVisibility(hiddenIds, pendingLists.filter((entry) => entry !== known));
			};
		}

		function isHiddenSession(id, snapshot) {
			if (snapshot.hidden.has(id)) return true;
			for (const known of snapshot.pending) if (!known.has(id)) return true;
			return false;
		}

		/** Filter only the list projection; bindings and stores stay intact. */
		function visibleSessionList(list, snapshot) {
			if (list === null || typeof list !== "object") return list;
			const source = list;
			if (!Array.isArray(source.ids) || source.byId === null || typeof source.byId !== "object") return list;
			// Side children stay hidden even while running: surfacing them duplicated
			// the parent's title and read as two identical conversations. Progress is
			// shown on the side-chat tab chip instead.
			const hidden = (id) => isHiddenSession(id, snapshot);
			if (!source.ids.some(hidden) && !Object.keys(source.byId).some(hidden)) return list;
			const ids = source.ids.filter((id) => !hidden(id));
			// Fail open: a display filter must never blank the entire sidebar.
			// If the projection would remove every row, keep the original list.
			if (ids.length === 0 && source.ids.length > 0) return list;
			return {
				...list,
				ids,
				byId: Object.fromEntries(Object.entries(source.byId).filter(([id]) => !hidden(id)))
			};
		}

		// ── host helpers ───────────────────────────────────────────────────

		function currentSessionId(ctx) {
			try {
				const mounted = sidebarOf(ctx)?.mounted?.getSnapshot?.();
				if (typeof mounted === "string" && mounted !== "") return mounted;
				const current = ctx.sessions.list.getSnapshot()?.current;
				if (typeof current === "string" && current !== "") return current;
			} catch (_error) {}
			if (typeof document === "undefined") return "";
			const node = document.querySelector("[data-conversation-session]");
			return node?.dataset?.conversationSession ?? "";
		}

		function sidebarOf(ctx) {
			try {
				return ctx.get("sidebarRight");
			} catch (_error) {
				return undefined;
			}
		}

		// Live handoffs are queued, not overwritten, until the selected child
		// can adopt them. New panels also carry an id in their navigation.
		const pendingDrafts = new Map();
		const EMPTY_HANDOFFS = Object.freeze([]);
		let handoffSequence = 0;
		function pendingFor(parentId) {
			return pendingDrafts.get(parentId) ?? EMPTY_HANDOFFS;
		}
		function newHandoffId() {
			return globalThis.crypto?.randomUUID?.()
				?? Date.now().toString(36) + "-" + Math.random().toString(36).slice(2) + "-" + (++handoffSequence);
		}
		function handoffSegments(draft, quote) {
			const segments = parseQuoteCardDraft(draft);
			if (typeof quote === "string" && quote.trim() !== "") {
				segments.push({ type: "quote", text: quote.replace(/\r\n?/g, "\n").trim() });
			}
			return segments;
		}

		/**
		 * Bring the open panel back on screen. focus() reports nothing for an id
		 * that no longer exists, so the active tab is the proof of life; without
		 * that check a closed tab's remembered id would block every later open.
		 */
		function openMainSession(ctx, id) {
			const workspace = ctx.get?.("uiWorkspace");
			if (typeof workspace?.openSession !== "function") return false;
			const opened = workspace.openSession(id);
			// Current UiWorkspaceService returns void; Promise<boolean> is an explicit refusal/result.
			return opened === false ? false : true;
		}

		function focusTab(ctx, tabId) {
			if (tabId === "") return false;
			const sidebar = sidebarOf(ctx);
			if (sidebar === undefined || typeof sidebar.focus !== "function") return false;
			try {
				sidebar.focus(tabId);
				if (typeof sidebar.active === "function" && sidebar.active()?.id !== tabId) return false;
				if (sidebar.isExpanded?.() === false) sidebar.toggleExpanded?.();
				return true;
			} catch (_error) {
				return false;
			}
		}

		/**
		 * Show the side chat of one main conversation: reuse the panel that is
		 * already open (switching its thread), and only create a tab when there
		 * is none. Without this every click forked another thread.
		 * @param options - the thread to show (omitted/"" = a brand-new thread)
		 */
		/**
		 * Close the seeded guide tab ("开始") in this session's strip. Called
		 * synchronously right after openTab, in the same store commit window, so
		 * the guide never paints; the panel's effect retries cover async cases.
		 * @param ctx plugin context
		 * @param sessionId session whose surface holds the tab
		 */
		function closeGuideTabs(ctx, sessionId) {
			const sidebar = sidebarOf(ctx);
			if (sidebar?.mounted?.getSnapshot?.() !== sessionId) return;
			if (sidebar === undefined || typeof sidebar.tabsIn !== "function" || typeof sidebar.close !== "function") return;
			try {
				for (const tab of sidebar.tabsIn(sessionId)) {
					const isGuide = tab.kind === "guide"
						|| String(tab.kind ?? "").includes("guide")
						|| String(tab.contentId ?? tab.navigation?.address ?? "").includes("guide");
					if (isGuide) sidebar.close(tab.id);
				}
			} catch (_error) {}
		}

		function threadHasContent(record, running = false) {
			if (!record?.childId) return false;
			const draft = readSideDraft(record.childId);
			return Boolean(record.topic || running || sendingChildren.has(record.childId)
				|| draft.text.trim() || draft.entries.length || readSideFiles(record.childId).length);
		}

		function openSideChat(ctx, parentId, draft, quote, options, navigatingParent = false) { // navigation-aware callers
			// A parent change changes the sidebar instance, just like a remount of its
			// tab seat. Do not carry A's focus check into B's new surface.
			if (typeof parentId !== "string" || parentId === "") return false;
			const sidebar = sidebarOf(ctx);
			if (sidebar === undefined || typeof sidebar.openTab !== "function") return false;
			const childId = typeof options?.childId === "string" ? options.childId : "";
			const segments = handoffSegments(draft, quote);
			const handoffId = segments.length > 0 ? newHandoffId() : "";
			const rememberedTab = readOpenTab(parentId);
			const openTab = sidebar.tabsIn?.(parentId)?.find((tab) => tab.kind === KIND)?.id ?? rememberedTab;
			// openTab is scoped to the on-screen session. A picker, shortcut or sibling
			// caller may name a background conversation; do not open into the wrong one.
			const mountedParent = sidebar.mounted?.getSnapshot?.();
			// A command on the on-screen session need not navigate anywhere. When the
			// remembered tab was closed, open a fresh tab below instead of stopping at
			// the no-op openSession() and returning as if navigation had opened one.
			if (navigatingParent && mountedParent !== parentId && !focusTab(ctx, openTab)) {
				const opened = openMainSession(ctx, parentId);
				if (opened !== false) {
					try {
						const active = sidebar.active?.();
						if (active?.kind === KIND) {
							if (options !== undefined) requestThread(parentId, childId);
							if (options === undefined && handoffId !== "") {
								pendingDrafts.set(parentId, [...pendingFor(parentId), { id: handoffId, tabId: active.id, segments, excludeChildId: "" }]);
								notifyThreads();
							}
						}
					} catch (_error) {}
					recoverThreads(parentId);
					// Navigation may be asynchronous. Wait for parentId to become active
					// before using openTab, rather than opening against the previous main.
					return true;
				}
				if (opened === false) return false;
			}
			if (openTab !== "" && focusTab(ctx, openTab)) {
				if (options !== undefined) requestThread(parentId, childId);
				if (handoffId !== "") {
					const target = options !== undefined ? childId
						: (forks.has(parentId) ? "" : (readThread(parentId, openTab)?.childId ?? ""));
					if (target !== "") acceptHandoff(target, handoffId, segments);
					else {
						const record = readThread(parentId, openTab);
						const running = ctx.sessions?.list?.getSnapshot?.()?.byId?.[record?.childId]?.running;
						const excludeChildId = options !== undefined && threadHasContent(record, running) ? record.childId : "";
						pendingDrafts.set(parentId, [...pendingFor(parentId), {
							id: handoffId, tabId: openTab, segments, excludeChildId
						}]);
						notifyThreads();
					}
				}
				return true;
			}

			const restored = options === undefined ? readThread(parentId, rememberedTab) : null;
			const available = ctx.sessions?.list?.getSnapshot?.()?.byId;
			const resumeId = restored?.childId && available?.[restored.childId]?.archived !== true
				&& (available === undefined || available[restored.childId] !== undefined) ? restored.childId : childId;
			try {
				sidebar.openTab(KIND, {
					params: {
						parentSessionId: parentId,
						...(resumeId !== "" ? { childId: resumeId } : {}),
						...(handoffId !== "" ? { handoffId } : {}),
						...(typeof draft === "string" && draft !== "" ? { draft } : {}),
						...(typeof quote === "string" && quote.trim() !== "" ? { quote } : {})
					}
				});
				const opened = sidebar.active?.();
				if (opened?.kind === KIND && opened.id) {
					if (resumeId !== "") {
						const restoredThread = restored?.childId === resumeId ? restored : readThreadList(parentId).find((item) => item.childId === resumeId);
						writeThread(parentId, opened.id, { ...restoredThread, childId: resumeId, seedHash: "" });
					}
					rememberOpenTab(parentId, opened.id);
				}
				closeGuideTabs(ctx, parentId);
				return true;
			} catch (error) {
				console.warn("[dsh-sidechat] openTab failed:", error);
				return false;
			}
		}

		// The native composer machine is an off-face host service; every use is
		// feature-checked and degrades to a clipboard copy.
		/**
		 * The side session's composer machine. A hidden child has no "current"
		 * scope, so the retained binding's own AgentContext is the address that
		 * resolves; the plain scope lookup stays as the first attempt.
		 */
		function sessionInput(ctx, sessionId) {
			let conversation;
			try {
				conversation = ctx.get("conversation");
			} catch (_error) {
				return null;
			}
			const resolver = conversation?.input;
			if (resolver === null || resolver === undefined || typeof resolver.for !== "function") return null;
			const addresses = [];
			try {
				const scope = ctx.sessions.scope(sessionId);
				if (scope !== undefined && scope !== null) addresses.push(scope);
			} catch (_error) {}
			try {
				const binding = ctx.sessions.binding(sessionId);
				if (binding?.ctx !== undefined && binding.ctx !== null) addresses.push(binding.ctx);
			} catch (_error) {}
			for (const address of addresses) {
				try {
					const input = resolver.for(address);
					if (input === null || input === undefined) continue;
					if (typeof input.setDraft !== "function") continue;
					if (typeof input.state?.getSnapshot !== "function") continue;
					return input;
				} catch (_error) {}
			}
			return null;
		}

		function appendToComposer(ctx, sessionId, value) {
			const input = sessionInput(ctx, sessionId);
			if (input === null) return false;
			try {
				const current = String(input.state.getSnapshot()?.draft ?? "");
				const next = current.trim() === "" ? value : current.replace(/\s+$/, "") + "\n\n" + value;
				input.setDraft(next);
				return true;
			} catch (_error) {
				return false;
			}
		}

		function acquireSession(ctx, sessionId) {
			try {
				if (typeof ctx.sessions.retain === "function") {
					const reference = ctx.sessions.retain(sessionId, { source: "dsh-sidechat" });
					if (reference !== undefined && reference !== null) return reference;
				}
			} catch (_error) {}
			try {
				const binding = ctx.sessions.binding(sessionId);
				if (binding === undefined) return null;
				return { binding, ready: Promise.resolve(binding), release() {} };
			} catch (_error) {
				return null;
			}
		}

		// ── model handoff ──────────────────────────────────────────────────

		function modelSelectionFace(session) {
			try {
				return session?.projections?.faceOf?.("modelSelection");
			} catch (_error) {
				return undefined;
			}
		}

		function readModelSelection(face) {
			try {
				const value = face?.getSnapshot?.();
				return value?.next ?? value?.lastUsed ?? undefined;
			} catch (_error) {
				return undefined;
			}
		}

		/** Durable model selection projected on the session (no RPC needed). */
		function projectedModelSelection(ctx, sessionId) {
			try {
				return readModelSelection(modelSelectionFace(ctx.sessions.binding(sessionId)?.session));
			} catch (_error) {
				return undefined;
			}
		}

		function useProjectedModel(face) {
			const getSelection = () => readModelSelection(face) ?? null;
			return react.useSyncExternalStore(
				react.useCallback((notify) => face?.subscribe?.(notify) ?? (() => {}), [face]),
				getSelection,
				getSelection
			);
		}

		/** The remote session face that owns selectModel; probed, never assumed. */
		function remoteSession(ctx) {
			for (const name of ["remote:session", "remote.session", "remote"]) {
				let candidate;
				try {
					candidate = ctx.get(name);
				} catch (_error) {
					continue;
				}
				if (typeof candidate?.selectModel === "function") return candidate;
				if (typeof candidate?.session?.selectModel === "function") return candidate.session;
			}
			return undefined;
		}

		/** Copy the main thread's model/effort into the fresh side session. */
		async function syncModel(ctx, parentId, childId) {
			const selection = projectedModelSelection(ctx, parentId);
			if (selection === undefined || typeof selection.provider !== "string" || typeof selection.model !== "string") return false;
			let face = remoteSession(ctx);
			if (face === undefined) {
				// Resident per-session model directory resolves page-lifetime remote
				// services; private face probing is a fallback for small host fixtures.
				const request = { provider: selection.provider, model: selection.model,
					...(typeof selection.reasoningEffort === "string" ? { reasoningEffort: selection.reasoningEffort } : {}) };
				try {
					const directory = ctx.get?.("modelDirectories")?.directoryFor?.(childId);
					if (typeof directory?.select === "function") {
						const result = await directory.select(request);
						return result?.ok === true;
					}
				} catch (_error) { return false; }
				return false;
			}
			try {
				const result = await face.selectModel({
					sessionId: childId,
					provider: selection.provider,
					model: selection.model,
					...(typeof selection.reasoningEffort === "string" ? { reasoningEffort: selection.reasoningEffort } : {})
				});
				return result?.ok === true;
			} catch (_error) {
				return false;
			}
		}

		// ── transcript helpers ─────────────────────────────────────────────

		function assistantText(node) {
			if (node?.kind !== "assistant" || node.interrupted === true) return "";
			const blocks = node.blocks ?? [];
			const out = blocks
				.filter((block) => block?.kind === "text" && typeof block.text === "string")
				.map((block) => block.text)
				.join("");
			return out.trim() === "" ? "" : out;
		}

		/** The last answer that belongs to this side thread, never inherited history. */
		function lastSideReply(snapshot, baselineSeq) {
			const nodes = snapshot?.nodes ?? [];
			let lastUser = baselineSeq ?? -Infinity;
			let reply = "";
			for (const node of nodes) {
				if (node?.kind === "user" && typeof node.seq === "number" && node.seq > lastUser) {
					lastUser = node.seq;
					reply = "";
				} else if (node?.kind === "assistant" && (node.seq ?? -Infinity) > lastUser) {
					const candidate = assistantText(node);
					if (candidate !== "") reply = candidate;
				}
			}
			return reply;
		}

		function baselineOf(snapshot) {
			let max = 0;
			for (const node of snapshot?.nodes ?? []) {
				if (node?.kind === "assistant" && typeof node.seq === "number" && node.seq > max) max = node.seq;
			}
			return max;
		}

		/**
		 * Durable fork cut: the host seeds a forked log with a session/end-seed
		 * event marked inherited, and everything at or before it belongs to the
		 * parent conversation. Reading it beats guessing from the loaded window,
		 * which is often still empty right after the fork resolves.
		 */
		function forkBoundaryOf(session) {
			try {
				const entries = session?.eventSource?.getSnapshot?.()?.entries ?? [];
				let boundary = null;
				for (const entry of entries) {
					const event = entry?.event;
					if (event?.type === "session/end-seed" && event?.data?.inherited === true) boundary = event.seq - 1;
				}
				return boundary;
			} catch (_error) {
				return null;
			}
		}

		/** Newest seq of any row in the loaded window, for when the cut is absent. */
		/** Newest turn covered by the inherited prefix (fork cut in turn space). */
		function lastTurnOf(snapshot) {
			let max = -1;
			for (const node of snapshot?.nodes ?? []) {
				if (typeof node?.turn === "number" && node.turn > max) max = node.turn;
			}
			try {
				for (const turn of snapshot?.turnTimings?.keys?.() ?? []) {
					if (typeof turn === "number" && turn > max) max = turn;
				}
			} catch (_error) {}
			return max >= 0 ? max : null;
		}


		/**
		 * The fork cut, read from the child while it is still untouched: right
		 * after a fork the child's log contains exactly the inherited prefix, so
		 * its newest seq *is* the boundary. Doing this before any user input is
		 * what makes the cut trustworthy — reading it later would include the
		 * side chat's own first message.
		 * @param ctx plugin context
		 * @param childId forked session id
		 * @param attempts bounded waits for the binding to appear
		 * @returns newest inherited seq, or 0 when unreadable
		 */
		async function forkCutOf(ctx, childId, attempts = 40) {
			const prefix = await forkPrefixOf(ctx, childId, attempts);
			return prefix.cut;
		}

		/**
		 * Describe the inherited prefix of a freshly forked child.
		 *
		 * Seq alone is not enough: a fork may renumber its own events, in which
		 * case "seq > cut" hides the side chat's own messages. The row COUNT of the
		 * untouched child is numbering-independent — the first N rows are inherited,
		 * everything after belongs to this thread.
		 * @param ctx plugin context
		 * @param childId forked session id
		 * @param attempts bounded waits for the binding to appear
		 * @returns {count: number, cut: number}
		 */
		/**
		 * Count rows that belong to the inherited prefix described by `marker`.
		 * The marker is the seq of the fork's own seed, so every row at or below it
		 * is inherited — a numbering-independent count for threads created before
		 * the count was recorded.
		 * @param snapshot child conversation snapshot
		 * @param marker inherited-boundary seq, or null
		 * @returns inherited row count, or null when it cannot be derived
		 */
		function inheritedCountOf(snapshot, marker) {
			if (typeof marker !== "number" || marker < 0) return null;
			const nodes = snapshot?.nodes ?? [];
			if (nodes.length === 0) return null;
			let count = 0;
			for (const node of nodes) {
				if (typeof node?.seq === "number" && node.seq <= marker) count += 1;
			}
			return count;
		}

		async function forkPrefixOf(ctx, childId, attempts = 40) {
			for (let index = 0; index < attempts; index += 1) {
				let snapshot;
				try {
					snapshot = ctx.sessions.binding(childId)?.session?.getSnapshot?.();
				} catch (_error) {
					snapshot = undefined;
				}
				const nodes = snapshot?.nodes ?? [];
				const cut = lastSeqOf(snapshot);
				if (nodes.length > 0) return { count: nodes.length, cut };
				// Some hosts expose turn data before the row array; a known cut is
				// still useful even when the row count is not.
				if (cut > 0 && snapshot?.hasMore === false) return { count: 0, cut };
				await new Promise((resolve) => setTimeout(resolve, 100));
			}
			return { count: 0, cut: 0 };
		}

		/**
		 * Newest durable seq in a conversation snapshot. Several shapes are
		 * possible across host versions, so every one of them is inspected:
		 * the legacy `nodes` array, the Chat definition's node map, and — the most
		 * reliable for a fork cut — `turnEnds` (turn → turn/end seq).
		 * @param {unknown} snapshot conversation snapshot, possibly partial
		 * @returns {number} newest seq, or 0 when nothing is readable
		 */
		function lastSeqOf(snapshot) {
			let max = 0;
			const bump = (value) => {
				if (typeof value === "number" && Number.isFinite(value) && value > max) max = value;
			};
			for (const node of snapshot?.nodes ?? []) bump(node?.seq);
			const chatNodes = snapshot?.chat?.nodes;
			if (chatNodes !== null && chatNodes !== undefined) {
				const values = typeof chatNodes.values === "function" ? [...chatNodes.values()] : (Array.isArray(chatNodes) ? chatNodes : []);
				for (const entry of values) {
					bump(entry?.seq);
					bump(entry?.data?.finalNode?.seq);
					bump(entry?.data?.node?.seq);
				}
			}
			const turnEnds = snapshot?.turnEnds;
			if (turnEnds !== null && turnEnds !== undefined && typeof turnEnds.values === "function") {
				for (const seq of turnEnds.values()) bump(seq);
			}
			const timings = snapshot?.turnTimings;
			if (timings !== null && timings !== undefined && typeof timings.forEach === "function") {
				timings.forEach((value) => bump(value?.endSeq ?? value?.endTime));
			}
			return max;
		}

		const QUOTE_HEADER = /^> \*\*(?:引用|Quoted) · .*\*\*$/;

		/**
		 * dsh-quote-cards hands its cards over as one Markdown draft
		 * ("> **引用 · 选中文字**" + quoted lines). The composer shows that text
		 * verbatim, so split it into ordered quote/text segments for the side
		 * composer to preview and serialize.
		 */
		function parseQuoteCardDraft(value) {
			const text = String(value ?? "").replace(/\r\n?/g, "\n").trim();
			if (text === "") return [];
			const segments = [];
			for (const block of text.split(/\n{2,}/)) {
				const lines = block.split("\n");
				if (QUOTE_HEADER.test(lines[0] ?? "")) {
					const body = lines.slice(1)
						.map((line) => (line === ">" ? "" : (line.startsWith("> ") ? line.slice(2) : line)))
						.join("\n")
						.trim();
					if (body !== "") segments.push({ type: "quote", text: body });
					continue;
				}
				const plain = block.trim();
				if (plain !== "") segments.push({ type: "text", text: plain });
			}
			return segments;
		}

		function quoteSelection(value) {
			return value
				.split(/\r?\n/)
				.map((line) => (line === "" ? ">" : "> " + line))
				.join("\n");
		}

		// ── forwarded side-chat bubble (Codex style) ───────────────────────

		const FORWARD_OPEN = '<side-chat source="';
		const FORWARD_CLOSE = '</side-chat>';

		function escapeForward(value) {
			return value.replace(/[&<>"]/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[char]);
		}
		function unescapeForward(value) {
			return value.replace(/&(amp|lt|gt|quot);/g, (_entity, name) => ({ amp: "&", lt: "<", gt: ">", quot: '"' })[name]);
		}

		/** User-text rule: match our forwarded marker anywhere in a user message. */
		const forwardMarkerRule = {
			id: "sidechat",
			order: 5,
			match(text, from) {
				const start = text.indexOf(FORWARD_OPEN, from);
				if (start < 0) return undefined;
				const generatedPrefix = text.slice(from, start).trim();
				const quoteEnd = text.indexOf('"', start + FORWARD_OPEN.length);
				const close = text.indexOf(FORWARD_CLOSE, start);
				if (quoteEnd < 0 || close < 0 || close < quoteEnd || text[quoteEnd + 1] !== ">") return undefined;
				return {
					id: "sidechat",
					start: generatedPrefix === en.forwardPrompt || generatedPrefix === zh.forwardPrompt ? from : start,
					end: close + FORWARD_CLOSE.length,
					data: {
						title: unescapeForward(text.slice(start + FORWARD_OPEN.length, quoteEnd)),
						body: unescapeForward(text.slice(quoteEnd + 2, close)).trim()
					}
				};
			}
		};

		/** The attributed, collapsible bubble shown in the main conversation. */
		function SideChatForwardNode(props) {
			const node = props.node;
			const title = node?.data?.title ?? "";
			const body = node?.data?.body ?? "";
			const long = body.length > 320 || body.split("\n").length > 8;
			return react.createElement(
				"span",
				{ className: "dsh-sidechat-forward", "data-dsh-sidechat-forward": true },
				react.createElement(
					"div",
					{ className: "dsh-sidechat-forward-header" },
					react.createElement("span", { className: "dsh-sidechat-forward-icon", "aria-hidden": "true" }, "⇄"),
					react.createElement(
						"span",
						{ className: "dsh-sidechat-forward-title" },
						title === "" ? T.forwardHeader : T.forwardHeader + " · " + title
					)
				),
				long
					? react.createElement(
						"details",
						{ className: "dsh-sidechat-forward-body" },
						react.createElement("summary", null, T.showMore),
						react.createElement(RichText, { text: body, compact: true })
					)
					: react.createElement("div", { className: "dsh-sidechat-forward-body" },
						react.createElement(RichText, { text: body, compact: true }))
			);
		}

		// ── own transcript renderer ────────────────────────────────────────

		// The panel renders the side thread itself instead of borrowing the host
		// Chat view. Correctness no longer depends on slot timing, patchable
		// entries or row attributes: the child's snapshot is filtered by the fork
		// cut here and only the surviving rows are drawn.

		/** Flatten a node's content blocks into plain text. */
		function contentText(blocks) {
			return (blocks ?? [])
				.filter((block) => block !== null && block !== undefined && typeof block.text === "string")
				.map((block) => block.text)
				.join("");
		}

		/** Split text into fenced code and plain segments for rendering. */
		function textSegments(text) {
			const segments = [];
			const pattern = /\u0060\u0060\u0060([a-zA-Z0-9_+-]*)\n([\s\S]*?)\u0060\u0060\u0060/g;
			let last = 0;
			let match;
			while ((match = pattern.exec(text)) !== null) {
				if (match.index > last) segments.push({ kind: "text", text: text.slice(last, match.index) });
				segments.push({ kind: "code", lang: match[1], text: match[2] });
				last = match.index + match[0].length;
			}
			if (last < text.length) segments.push({ kind: "text", text: text.slice(last) });
			return segments;
		}

		const markdownLabels = {
			en: { code: { copyLabel: "Copy", copiedLabel: "Copied", toolbarLabels: { codeLabel: "Code", wrapLabel: "Wrap lines", unwrapLabel: "Unwrap lines" } }, footnotes: "Footnotes" },
			zh: { code: { copyLabel: "复制", copiedLabel: "已复制", toolbarLabels: { codeLabel: "代码", wrapLabel: "自动换行", unwrapLabel: "取消自动换行" } }, footnotes: "脚注" }
		};

		/**
		 * Assistant text renderer. Uses the host's MarkdownText (the same GFM +
			* KaTeX pipeline as the main chat) when bundled, so headings, lists,
			* bold/italic, inline code, blockquotes and tables look identical to the
			* main conversation. Falls back to the plain segments renderer when the
			* primitives package is not bundled.
		 */
		function RichText(props) {
			if (hostMarkdown !== null) {
				return react.createElement(
					"div",
					{ className: "dsh-sidechat-rich dsh-sidechat-markdown" },
					react.createElement(hostMarkdown, {
						text: String(props.text ?? ""),
						streaming: props.streaming === true,
						labels: /^zh/i.test(activeLocale()) ? markdownLabels.zh : markdownLabels.en,
						variant: props.compact === true ? "compact" : undefined
					})
				);
			}
			const segments = textSegments(props.text ?? "");
			return react.createElement(
				"div",
				{ className: "dsh-sidechat-rich" },
				segments.map((segment, index) => segment.kind === "code"
					? react.createElement(
						"pre",
						{ key: "s" + index, className: "dsh-sidechat-code" },
						react.createElement("code", null, segment.text)
					)
					: react.createElement("p", { key: "s" + index, className: "dsh-sidechat-text" }, segment.text)
				)
			);
		}

		/** One transcript row. Unknown kinds render nothing rather than raw JSON. */
		/**
		 * Drop the runtime bookkeeping the harness prepends to user turns
		 * ("Time sampled while preparing turn N...", browser-timezone notes).
		 * The model needs them; the transcript does not.
		 */
		const RUNTIME_NOISE = [
			/^Time sampled while preparing turn \d+/,
			/^Browser time zone for this request:/,
			/^Elapsed since the preceding model-visible message:/
		];

		function stripRuntimeNoise(text) {
			let value = String(text ?? "");
			// A host/session reminder wrapper is runtime plumbing even when it
			// rides along inside otherwise human-typed content.
			const reminder = /<system-reminder>[\s\S]*?<\/system-reminder>\s*/g;
			value = value.replace(reminder, "");
			for (;;) {
				const trimmed = value.trimStart();
				if (!RUNTIME_NOISE.some((pattern) => pattern.test(trimmed))) break;
				const newline = trimmed.indexOf("\n");
				value = newline < 0 ? "" : trimmed.slice(newline + 1);
			}
			return value.trimStart();
		}

		function TranscriptRow(props) {
			const node = props.node;
			if (node === null || node === undefined) return null;
			const kind = node.kind;
			if (kind === "user" || kind === "steering") {
				const text = stripRuntimeNoise(contentText(node.content));
				if (text.trim() === "") return null;
				return react.createElement("div", { className: "dsh-sidechat-row dsh-sidechat-row-user" },
					react.createElement("div", { className: "dsh-sidechat-bubble" }, text));
			}
			if (kind === "assistant") {
				const blocks = node.blocks ?? [];
				const reasoning = blocks.filter((block) => block.kind === "reasoning" && typeof block.text === "string" && block.text.trim() !== "");
				const tools = blocks.filter((block) => block.kind === "tool-call");
				const text = blocks.filter((block) => block.kind === "text").map((block) => block.text).join("");
				return react.createElement("div", { className: "dsh-sidechat-row dsh-sidechat-row-assistant" },
					reasoning.length > 0 ? react.createElement("details", { className: "dsh-sidechat-reasoning" },
						react.createElement("summary", null, T.reasoning),
						reasoning.map((block, index) => react.createElement("p", { key: "r" + index, className: "dsh-sidechat-text" }, block.text))
					) : null,
					tools.length ? react.createElement(StandaloneToolDetails, {
						tools: tools.map((block, index) => ({
							id: block.callId ?? index, name: String(block.name ?? "tool"), detail: toolDetail(block.argsRaw)
						}))
					}) : null,
					text.trim() === "" ? null : react.createElement(RichText, { text }),
					node.interrupted === true ? react.createElement("div", { className: "dsh-sidechat-note" }, T.interrupted) : null
				);
			}
			if (kind === "turn-error") {
				return react.createElement("div", { className: "dsh-sidechat-row dsh-sidechat-error-row" }, node.message ?? T.turnFailed);
			}
			if (kind === "context") {
				const text = contentText(node.content).replace(/\s+/g, " ").trim();
				if (text === "") return null;
				return react.createElement("details", { className: "dsh-sidechat-context" },
					react.createElement("summary", null, T.contextRow),
					react.createElement("p", { className: "dsh-sidechat-text" }, text.slice(0, 2000))
				);
			}
			if (kind === "tool-result" && node.isError === true) {
				return react.createElement("div", { className: "dsh-sidechat-row dsh-sidechat-note" }, T.toolFailed);
			}
			return null;
		}

		/**
		 * Rows that belong to this side thread.
		 *
		 * The inherited prefix is a contiguous block at the head of the child log.
		 * When its row count is known that is the only rule used, because it does
		 * not depend on how the fork numbers its events. Without a count the seq
		 * cut is used; with neither, nothing is filtered.
		 * @param snapshot child conversation snapshot
		 * @param cut fork cut in seq space (or null)
		 * @param inheritedCount inherited row count (or null)
		 * @returns rows belonging to this thread
		 */
		function sideRows(snapshot, cut, inheritedCount, fresh = false) {
			const nodes = snapshot?.nodes ?? [];
			if (fresh) return nodes;
			if (Number.isSafeInteger(inheritedCount) && inheritedCount > 0 && snapshot?.hasMore !== true) {
				return nodes.slice(inheritedCount);
			}
			return Number.isSafeInteger(cut) && cut > 0
				? nodes.filter((node) => typeof node?.seq === "number" && node.seq > cut)
				: [];
		}

		// ── model & permission controls ────────────────────────────────────

		/** Remote session face that owns modelCatalog/selectModel, probed by shape. */
		function modelFace(ctx) {
			const candidates = [];
			for (const name of ["remote.session", "remote", "session"]) {
				try { candidates.push(ctx.get(name)); } catch (_error) {}
			}
			for (const candidate of candidates) {
				if (candidate === null || candidate === undefined) continue;
				if (typeof candidate.modelCatalog === "function" && typeof candidate.selectModel === "function") return candidate;
				if (candidate.session !== null && candidate.session !== undefined
					&& typeof candidate.session.modelCatalog === "function"
					&& typeof candidate.session.selectModel === "function") return candidate.session;
				// Flat typert keys use the "namespace/method" spelling.
				if (typeof candidate["session/modelCatalog"] === "function" && typeof candidate["session/selectModel"] === "function") {
					return {
						modelCatalog: () => candidate["session/modelCatalog"](),
						selectModel: (request) => candidate["session/selectModel"](request)
					};
				}
			}
			return undefined;
		}

		/** Remote permission-preset catalog face, probed by shape. */
		function permissionFace(ctx) {
			const candidates = [];
			for (const name of ["remote:permissionPresets", "remote.permissionPresets", "permissionPresets", "remote"]) {
				try { candidates.push(ctx.get(name)); } catch (_error) {}
			}
			for (const candidate of candidates) {
				if (candidate === null || candidate === undefined) continue;
				if (typeof candidate.catalog === "function") return candidate;
				if (candidate.permissionPresets !== null && candidate.permissionPresets !== undefined
					&& typeof candidate.permissionPresets.catalog === "function") return candidate.permissionPresets;
				if (typeof candidate["permissionPresets/catalog"] === "function") {
					return { catalog: () => candidate["permissionPresets/catalog"]() };
				}
			}
			return undefined;
		}

		/** Current permission preset of a session, from its `permissions` projection. */
		function permissionValueOf(ctx, sessionId) {
			try {
				const session = ctx.sessions.binding(sessionId)?.session;
				const value = session?.projections?.faceOf?.("permissions")?.getSnapshot?.();
				const current = value?.currentValue;
				return typeof current === "string" ? current : "";
			} catch (_error) {
				return "";
			}
		}

		/** Read the host model catalog once; empty array on any failure. */
		async function loadModelCatalog(ctx) {
			let result;
			try {
				// The current Host-generation catalog is shared; per-session catalogs
				// have the same groups, and the request method may arrive asynchronously.
				const remote = ctx.get?.("remote");
				const models = ctx.get?.("remote:models") ?? remote?.models ?? ctx.get?.("remote.models");
				if (typeof models?.catalog === "function") result = await models.catalog();
				else {
					const face = modelFace(ctx);
					if (face !== undefined) result = await face.modelCatalog();
				}
				if (result?.ok !== true) return [];
				const groups = result.value?.groups ?? [];
				return groups.map((group) => ({
					id: String(group.id ?? ""),
					name: String(group.name ?? group.id ?? ""),
					models: (group.models ?? []).map((model) => ({
						id: String(model.id ?? ""),
						name: String(model.name ?? model.id ?? "")
					}))
				}));
			} catch (_error) {
				return [];
			}
		}

		/** Switch this side session's model. */
		async function selectSideModel(ctx, childId, provider, model) {
			const face = remoteSession(ctx);
			if (typeof face?.selectModel !== "function") return false;
			try {
				const result = await face.selectModel({ sessionId: childId, provider, model });
				return result?.ok === true;
			} catch (_error) {
				return false;
			}
		}

		/** Read the host permission catalog; empty array on any failure. */
		async function loadPermissionCatalog(ctx) {
			const face = permissionFace(ctx);
			if (face === undefined) return [];
			try {
				const result = await face.catalog();
				if (result?.ok !== true) return [];
				return (result.value?.options ?? []).map((option) => ({
					value: String(option.value ?? ""),
					name: String(option.name ?? option.value ?? ""),
					description: typeof option.description === "string" ? option.description : ""
				}));
			} catch (_error) {
				return [];
			}
		}

		const FULL_ACCESS_PERMISSION = "danger-full-access";
		const AUTO_REVIEW_PERMISSION = "auto";

		function permissionLabel(value, name = value) {
			if (value === AUTO_REVIEW_PERMISSION) return T.autoReview;
			const builtIn = { "read-only": T.readOnly, "workspace-write": T.workspaceWrite, [FULL_ACCESS_PERMISSION]: T.fullAccess };
			if (name === value && Object.hasOwn(builtIn, value)) return builtIn[value];
			return name;
		}

		/** Switch this session's permission preset through the host command. */
		async function selectPermission(ctx, sessionId, preset, acknowledged = false) {
			if (preset === FULL_ACCESS_PERMISSION) return false;
			if (preset === AUTO_REVIEW_PERMISSION && (hostRiskConfirmation === null || acknowledged !== true)) return false;
			try {
				const session = ctx.sessions.binding(sessionId)?.session;
				if (session === undefined || session === null) return false;
				const result = await session.command("/permission " + preset);
				if (result?.ok !== true) return false;
				return preset === AUTO_REVIEW_PERMISSION ? result.value?.matched === true : result.value?.matched !== false;
			} catch (_error) {
				return false;
			}
		}

		// ── raw event transcript ───────────────────────────────────────────

		// The chat projection is not guaranteed to expose rows (`snapshot.nodes`
		// can be empty while a conversation runs), but the durable session log
		// always does: every message is an event there. Reading that log makes both
		// the rows and the inherited boundary independent of any projection shape.

		/** Event objects of a session's durable log, in order. */
		function sessionEvents(session) {
			try {
				const window = session?.eventSource?.getSnapshot?.();
				const entries = window?.entries ?? [];
				return entries
					.map((entry) => entry?.event ?? entry)
					.filter((event) => event !== null && event !== undefined);
			} catch (_error) {
				return [];
			}
		}

		// useSyncExternalStore requires an identity-stable snapshot: returning a
		// fresh array on every read makes React re-render forever (error #185).
		// The per-source cache keys on the event window's own identity, which only
		// changes when the log actually changes.
		const EMPTY_EVENTS = Object.freeze([]);
		const eventCaches = new WeakMap();

		/**
		 * Identity-stable event list for one session.
		 * @param session session face
		 * @returns the same array until the underlying event window changes
		 */
		function stableSessionEvents(session) {
			if (session === null || session === undefined) return EMPTY_EVENTS;
			let window;
			try {
				window = session.eventSource?.getSnapshot?.();
			} catch (_error) {
				return EMPTY_EVENTS;
			}
			if (window === null || window === undefined) return EMPTY_EVENTS;
			const cached = eventCaches.get(window);
			if (cached !== undefined) return cached;
			const entries = window.entries ?? [];
			const events = entries
				.map((entry) => entry?.event ?? entry)
				.filter((event) => event !== null && event !== undefined);
			eventCaches.set(window, events);
			return events;
		}

		/**
		 * Index of the last inherited-prefix marker in the log.
		 * A fork writes `session/end-seed` with `inherited: true` at the end of the
		 * copied prefix, so every event after it belongs to this side thread.
		 * @param events ordered session events
		 * @returns index of the marker, or -1 when the log has none
		 */
		function inheritedMarkerIndex(events) {
			let index = -1;
			for (let position = 0; position < events.length; position += 1) {
				const event = events[position];
				if (event?.type === "session/end-seed" && event?.data?.inherited === true) index = position;
			}
			return index;
		}

		/** DSH forks can retain the parent's pending inbox entries in the seed. */
		async function removeInheritedInboxEntries(session, eventSource, record) {
			if (record?.fresh === true) return;
			const inbox = session.projections?.faceOf?.("inbox")?.getSnapshot?.();
			const pendingIds = new Set(
				[...(inbox?.["next-turn"] ?? []), ...(inbox?.["next-step"] ?? [])].map(({ id }) => id)
			);
			if (pendingIds.size === 0) return;

			for (let page = 0; page < 40; page += 1) {
				const events = stableSessionEvents({ eventSource });
				const hasMore = eventSource?.getSnapshot?.()?.hasMore;
				const marker = inheritedMarkerIndex(events);
				const cut = events[marker]?.seq ?? record?.eventCut;
				if (Number.isSafeInteger(cut)) {
					const origins = new Map();
					for (const event of events) {
						if (event.type !== "agent/inbox/spliced" || !Number.isSafeInteger(event.seq)) continue;
						for (const { id } of event.data.inserted ?? []) {
							if (pendingIds.has(id) && !origins.has(id)) origins.set(id, event.seq);
						}
					}
					if (origins.size === pendingIds.size) {
						for (const [id, seq] of origins) {
							if (seq > cut) continue;
							const result = await session.updateQueue?.(id, { kind: "remove" });
							if (result?.ok !== true && result?.error?.code !== "session/queue-item-not-found") {
								throw new Error(result?.error?.message ?? T.inboxUnavailable);
							}
						}
						return;
					}
				} else if (hasMore === false) {
					return;
				}
				if (!hasMore || typeof session.loadOlder !== "function") break;
				await session.loadOlder();
				if (stableSessionEvents({ eventSource })[0]?.seq === events[0]?.seq) break;
			}
			throw new Error(T.inboxUnavailable);
		}

		/** Text of a content array (core ContentBlock[]). */
		function blocksText(content) {
			if (!Array.isArray(content)) return "";
			return content
				.filter((block) => block !== null && block !== undefined && typeof block.text === "string")
				.map((block) => block.text)
				.join("");
		}

		function userEventRow(data, key) {
			const text = stripRuntimeNoise(blocksText(data.content));
			const content = Array.isArray(data.content) ? data.content : [];
			const attachments = content.filter((block) => block?.type === "file" || block?.type === "image")
				.map((block) => block.attachment?.name || T.attachment);
			return text.trim() === "" && attachments.length === 0 ? null : { key, kind: "user", text, attachments };
		}

		/** Show only own submissions that have not yet been admitted to a turn. */
		function queuedSideRows(events, from, inbox) {
			const pending = new Map((inbox?.["next-turn"] ?? []).filter((message) => message.source?.kind === "user")
				.map((message) => [message.id, message]));
			if (from == null || pending.size === 0) return [];
			const ownIds = new Set();
			for (let position = from; position < events.length; position += 1) {
				const { type, data } = events[position];
				if (type === "agent/inbox/spliced") {
					for (const { id } of data.inserted ?? []) if (pending.has(id)) ownIds.add(id);
				} else if (type === "user/message") {
					ownIds.delete(data.id);
				}
			}
			return Array.from(pending, ([id, message]) => ownIds.has(id) ? userEventRow(message, "queued:" + id) : null)
				.filter(Boolean);
		}

		const defaultTranscriptView = "dshDesktop" in globalThis ? "standard" : "detailed";
		const toolActivities = {
			code: ["Ran code", "运行了代码", "Running code", "正在运行代码"],
			commands: ["Ran commands", "执行了命令", "Running commands", "正在运行命令"],
			edit: ["Edited files", "修改了文件", "Editing files", "正在编辑文件"],
			write: ["Wrote files", "写入了文件", "Writing files", "正在写入文件"],
			read: ["Read files", "读取了文件", "Reading files", "正在读取文件"],
			readImage: ["Read images", "读取了图片", "Reading images", "正在读取图片"],
			search: ["Searched code", "搜索了代码", "Searching code", "正在搜索代码"],
			webSearch: ["Searched the web", "搜索了网页", "Searching the web", "正在搜索网页"],
			webFetch: ["Visited web pages", "访问了网页", "Visiting web pages", "正在访问网页"],
			plan: ["Updated the plan", "更新了计划", "Updating the plan", "正在更新计划"],
			subagents: ["Coordinated subagents", "协调了子智能体", "Coordinating subagents", "正在协调子智能体"],
			questions: ["Asked a question", "提出了问题", "Waiting for your action", "等待你的操作"],
			tools: ["Called tools", "调用了工具", "Calling tools", "正在调用工具"]
		};

		function chatText(key, fallback, values) {
			const value = typeof translateChat === "function" ? translateChat(key, values) : undefined;
			return typeof value === "string" && value !== key && value !== "chat." + key && value !== "" ? value : fallback;
		}

		function toolActivity(name) {
			if (name === "run_code" || name === "cua_run_code") return "code";
			if (["bash", "pwsh", "exec_command", "write_stdin"].includes(name) || name.startsWith("terminal_")) return "commands";
			if (["edit", "apply_patch"].includes(name)) return "edit";
			if (name === "write") return "write";
			if (name === "read") return "read";
			if (name === "read_image") return "readImage";
			if (name === "grep" || name === "glob" || name.endsWith("_inspect")) return "search";
			if (name === "web_search") return "webSearch";
			if (name === "web_fetch") return "webFetch";
			if (["todo_write", "create_goal", "update_goal", "get_goal"].includes(name)) return "plan";
			if (name === "subagent" || name.startsWith("subagent_")) return "subagents";
			if (["ask_user_question", "request_user_input"].includes(name)) return "questions";
			return "tools";
		}

		function toolActivityLabel(kind, active = false) {
			const offset = (active ? 2 : 0) + (/^zh/i.test(activeLocale()) ? 1 : 0);
			return chatText("message.stepProcess." + (active ? "" : "done.") + kind, toolActivities[kind][offset]);
		}

		/** Prefer a descriptive field from the invocation over the serialized argument object. */
		function toolDetail(args) {
			if (typeof args === "string" && args.length <= 16384) {
				try { args = JSON.parse(args); } catch (_error) { return ""; }
			}
			for (const field of ["description", "title", "path", "file_path", "query", "pattern"]) {
				const value = args?.[field];
				if (typeof value === "string" && value.trim() !== "") {
					const text = value.replace(/\s+/g, " ").trim();
					return text.length > 160 ? text.slice(0, 159) + "…" : text;
				}
			}
			return "";
		}

		function sideActivity(events, from, mode = defaultTranscriptView, tools) {
			const analyzing = () => {
				if (!tools?.size) return chatText("message.stepProcess.thinking", T.analyzing);
				const title = processSummary(tools);
				const fallback = title + (/^zh/i.test(activeLocale()) ? "，正在思考下一步" : ", thinking about the next step");
				return chatText("message.stepProcess.thinkingNext", fallback, { title });
			};
			for (let position = events.length - 1; from != null && position >= from; position -= 1) {
				const { type, data } = events[position];
				switch (type) {
					case "llm/retry":
					case "llm/retry-started":
						return T.modelRetry;
					case "tool/call":
					case "tool/ptc-dispatch-start": {
						const label = toolActivityLabel(toolActivity(String(data.name ?? "")), true);
						const detail = mode === "compact" || mode === "verbose" ? "" : toolDetail(data.arguments);
						return detail === "" ? label : label + chatText("message.turnProcess.separator", " · ") + detail;
					}
					case "assistant/live-chunk":
						if (data.chunk?.type === "reasoning-delta" && typeof data.chunk.text === "string" && data.chunk.text.trim()) return analyzing();
						break;
					case "tool/result":
					case "step/start":
					case "request/header":
					case "turn/start":
					case "turn/end":
					case "assistant/message":
						return analyzing();
				}
			}
			return analyzing();
		}

		function contextEventRow(message, key, turn) {
			const kind = message?.source?.kind;
			if (turn === undefined || kind === "compact-checkpoint" || !Array.isArray(message?.content)) return null;
			const text = blocksText(message.content);
			if (text.trim() === "") return null;
			const source = kind === "skill-invocation" ? message.source.name || kind : kind;
			return { key, kind: "context", turn, source, text };
		}

		/**
		 * One row per durable event worth showing.
		 * @param events ordered session events
		 * @param from index of the first event to include
		 * @returns transcript rows
		 */
		function rowsFromEvents(events, from, turns = new Map()) {
			const rows = [];
			const live = new Map();
			let currentTurn;
			let ownTurn = false;
			let hasQuestion = false;
			let hasAnswer = false;
			for (let position = from; position < events.length; position += 1) {
				const event = events[position];
				const data = event?.data ?? {};
				const key = "e" + (event?.seq ?? position);
				if (event?.type !== "turn/start" && currentTurn === undefined && Number.isSafeInteger(data.turn) && !turns.has(data.turn)) {
					// A paged window can start midway through an already-running turn.
					currentTurn = data.turn;
					turns.set(currentTurn, { tools: new Map() });
				}
				if (["assistant/message", "assistant/attempt", "step/end"].includes(event?.type)) {
					// The host can retain live chunks until the Step closes even when
					// the matching durable message is already visible.
					for (const [attemptId, attempt] of live) {
						if (attempt.turn === (data.turn ?? currentTurn) && attempt.step === data.step) live.delete(attemptId);
					}
				}
				if (event?.type === "turn/start") {
					currentTurn = data.turn ?? key;
					turns.set(currentTurn, { start: event.time, tools: new Map() });
					ownTurn = true;
					hasQuestion = false;
					hasAnswer = false;
				} else if (event?.type === "user/message" || event?.type === "developer/message") {
					const message = event.type === "developer/message" ? data.message : data;
					const context = event.type === "developer/message"
						|| (typeof data.source?.kind === "string" && data.source.kind !== "user");
					const row = context
						? event.surfaceOp === "replace" ? null : contextEventRow(message, key, currentTurn)
						: userEventRow(data, key);
					if (row !== null) {
						rows.push({ ...row, turn: currentTurn });
						if (row.kind === "user") hasQuestion = true;
					}
				} else if (event?.type === "assistant/live-chunk") {
					const chunk = data.chunk;
					if ((chunk?.type !== "text-delta" && chunk?.type !== "reasoning-delta") || typeof chunk.text !== "string") continue;
					const attempt = live.get(data.attemptId)
						?? { turn: data.turn ?? currentTurn, step: data.step, text: "", reasoning: "" };
					const field = chunk.type === "reasoning-delta" ? "reasoning" : "text";
					attempt[field] += chunk.text;
					live.set(data.attemptId, attempt);
				} else if (event?.type === "assistant/message") {
					const content = data.message?.content ?? data.content;
					if (!Array.isArray(content)) continue;
					const text = blocksText(content.filter((block) => block?.type === "text"));
					const reasoning = blocksText(content.filter((block) => block?.type === "reasoning"));
					const tools = content.filter((block) => block?.type === "tool-call").map((block, index) => ({
						id: block.id ?? key + ":" + index,
						name: String(block.name ?? block.toolName ?? "tool"),
						detail: toolDetail(block.arguments ?? block.args)
					}));
					const turn = data.turn ?? currentTurn;
					for (const tool of tools) turns.get(turn)?.tools.set(tool.id, tool);
					if (text.trim() !== "" && tools.length === 0) hasAnswer = true;
					if (text.trim() !== "" || tools.length > 0 || reasoning.trim() !== "") {
						rows.push({ key, kind: "assistant", turn, text, tools, reasoning, interrupted: data.interrupted === true });
					}
				} else if (["tool/call", "tool/ptc-dispatch-start", "tool/ptc-dispatch"].includes(event?.type)) {
					const tools = turns.get(data.turn ?? currentTurn)?.tools;
					if (tools && typeof data.name === "string") {
						const id = data.subCallId ?? data.callId ?? key;
						const detail = toolDetail(data.arguments) || tools.get(id)?.detail || "";
						tools.set(id, { id, name: data.name, detail });
					}
				} else if (event?.type === "tool/result" && (data.message?.isError === true || data.isError === true)) {
					rows.push({ key, kind: "failure", turn: data.turn ?? currentTurn, text: T.toolFailed });
				} else if (event?.type === "turn/end") {
					live.clear();
					const reason = data.reason?.kind ?? data.reason;
					const turn = data.turn ?? currentTurn;
					const process = turns.get(turn);
					if (process) Object.assign(process, { end: event.time, closed: true, reason });
					if (["error", "failed", "blocked", "aborted", "interrupted"].includes(reason)) {
						const stopped = reason === "aborted" || reason === "interrupted";
						rows.push({ key, kind: stopped ? "notice" : "failure", turn, text: t(stopped ? "interrupted" : "turnFailed"), incomplete: true });
					} else if (reason === "completed" && ownTurn && hasQuestion && !hasAnswer) {
						rows.push({ key, kind: "notice", turn, text: T.noReply, incomplete: true });
					}
					ownTurn = false;
					currentTurn = undefined;
				}
			}
			for (const [attemptId, { text, reasoning, turn }] of live) {
				rows.push({ key: "live:" + attemptId, kind: "assistant", turn, text, reasoning, streaming: true });
			}
			return rows;
		}

		function eventTranscript(events, record, hasMore) {
			const marker = inheritedMarkerIndex(events);
			let from = 0;
			let source = "events-full";
			if (marker >= 0) {
				from = marker + 1;
				source = "events-marker";
			} else if (record?.fresh !== true && Number.isSafeInteger(record?.eventCut)) {
				const index = events.findIndex((event) => event.seq > record.eventCut);
				from = index < 0 ? events.length : index;
				source = "events-seq";
			} else if (record?.fresh !== true && hasMore !== false) {
				return { rows: [], from: null, source: "events-pending" };
			}
			const turns = new Map();
			return { rows: rowsFromEvents(events, from, turns), turns, from, source };
		}

		function transcriptOf(events, snapshot, record, hasMore) {
			if (events.length > 0) return eventTranscript(events, record, hasMore);
			return {
				rows: sideRows(snapshot, record?.eventCut ?? record?.boundary, record?.inheritedCount, record?.fresh === true),
				from: record?.inheritedCount ?? null,
				source: record?.fresh === true ? "fresh" : "projection"
			};
		}

		function sideDiscussion(rows) {
			const turns = [];
			let turn = null;
			for (const row of rows) {
				if (row.kind === "user") {
					const text = row.text ?? stripRuntimeNoise(blocksText(row.content));
					const question = [...(row.attachments ?? []), text].filter(Boolean).join("\n");
					if (question.trim() === "") continue;
					turn = { question, answer: "" };
					turns.push(turn);
				} else if (turn !== null && row.incomplete === true) {
					turn.answer = "";
				} else if (turn !== null && row.kind === "assistant" && !row.interrupted && !row.streaming && !row.tools?.length) {
					const answer = row.text ?? assistantText(row);
					if (answer.trim() !== "") turn.answer = [turn.answer, answer].filter(Boolean).join("\n\n");
				}
			}
			return turns;
		}

		function renderTranscriptRow(row) {
			return row.key === undefined
				? react.createElement(TranscriptRow, { key: String(row.seq), node: row })
				: react.createElement(EventRow, { key: row.key, row });
		}

		function transcriptGroups(rows, turns) {
			const groups = [];
			for (const row of rows) {
				const turn = turns?.get(row.turn);
				const previous = groups.at(-1);
				if (turn && previous?.turn === turn) previous.rows.push(row);
				else groups.push({ turn, rows: [row] });
			}
			return groups;
		}

		function completedProcessLabel(turn) {
			if (turn.reason === "aborted" || turn.reason === "interrupted") return T.interrupted;
			if (["error", "failed", "blocked"].includes(turn.reason)) return chatText("message.turnProcess.failed", T.turnFailed);
			if (!Number.isFinite(turn.start) || !Number.isFinite(turn.end) || turn.end < turn.start) {
				return chatText("message.turnProcess.worked", T.completed);
			}
			const seconds = Math.max(1, Math.floor((turn.end - turn.start) / 1000));
			const zh = /^zh/i.test(activeLocale());
			const duration = [
				seconds >= 3600 ? Math.floor(seconds / 3600) + chatText("duration.hourUnit", zh ? "小时" : "h ") : "",
				seconds >= 60 ? Math.floor(seconds / 60) % 60 + chatText("duration.minuteUnit", zh ? "分" : "m ") : "",
				seconds % 60 + chatText("duration.secondUnit", zh ? "秒" : "s")
			].join("").trim();
			return chatText("message.turnProcess.took", T.completedIn.replace("{duration}", "")) + duration;
		}

		function processSummary(tools, rows = []) {
			const counts = new Map();
			for (const { name } of tools.values()) {
				const kind = toolActivity(name);
				counts.set(kind, (counts.get(kind) ?? 0) + 1);
			}
			const categories = [...counts.keys()].sort((left, right) => counts.get(right) - counts.get(left));
			if (categories.length === 0) {
				return rows.length > 0 && rows.every((row) => row.kind === "context")
					? chatText("message.stepProcess.done.context", /^zh/i.test(activeLocale()) ? "已注入上下文" : "Injected context")
					: chatText("message.stepProcess.done.thinking", T.analysisDone);
			}
			const labels = categories.slice(0, 3).map((kind) => toolActivityLabel(kind));
			const zh = /^zh/i.test(activeLocale());
			const text = labels.join(chatText("message.stepProcess.comma", zh ? "，" : ", "));
			return categories.length > 3 ? text + (zh ? "等" : "…") : text;
		}

		function ToolList({ tools }) {
			return react.createElement("ul", { className: "dsh-sidechat-process-tools" },
				Array.from(tools, (tool) => react.createElement("li", { key: tool.id },
					react.createElement("span", { title: tool.name }, tool.detail || toolActivityLabel(toolActivity(tool.name)))
				))
			);
		}

		function StandaloneToolDetails({ tools }) {
			return react.createElement("details", { className: "dsh-sidechat-process" },
				react.createElement("summary", null, processSummary(tools)),
				react.createElement(ToolList, { tools })
			);
		}

		function reasoningPreview(text, streaming) {
			const lines = text.split(/\r?\n/);
			if (streaming && lines.length < 2) return "";
			return lines[0].trim().replaceAll("**", "");
		}

		function ProcessIcon({ name }) {
			const Icon = hostPrimitives?.[name];
			return Icon ? react.createElement(Icon, { size: 14, "aria-hidden": true }) : null;
		}

		function ProcessDisclosure({ title, detail, icon, running, keepDetail, children }) {
			const [open, setOpen] = react.useState(false);
			const Disclosure = hostPrimitives?.DisclosureRow;
			const label = detail ? react.createElement("span", { className: "dsh-sidechat-process-detail" },
				react.createElement("span", { "aria-hidden": true }, " · "), detail) : null;
			if (Disclosure) return react.createElement(Disclosure, {
				className: "dsh-sidechat-process-disclosure",
				contentLayoutClassName: "dsh-sidechat-process-label",
				title, icon: react.createElement(ProcessIcon, { name: icon }), running,
				open, expandable: true, expandOnRowClick: true, keepContentWhenOpen: keepDetail,
				collapsedContent: label,
				onToggle: () => setOpen((value) => !value)
			}, children);
			return react.createElement("details", { className: "dsh-sidechat-process" },
				react.createElement("summary", null, title, label), children);
		}

		function LiveProcess({ label }) {
			const Shimmer = hostPrimitives?.TextShimmer;
			return react.createElement("div", { className: "dsh-sidechat-process-live", role: "status" },
				react.createElement(ProcessIcon, { name: "IconThinkOutlineRegular" }),
				Shimmer ? react.createElement(Shimmer, { active: true }, react.createElement(Shimmer, null, label)) : label);
		}

		function ProcessBody({ rows, tools, mode }) {
			return react.createElement("div", { className: "dsh-sidechat-process-body" },
				rows.map((row) => react.createElement(EventRow, { key: row.key, row, summarized: true, mode })),
				tools.size > 0 ? react.createElement(ToolList, { tools: tools.values() }) : null
			);
		}

		function TurnTranscript({ turn, rows, running, latest, events, from, settings }) {
			const [chosen, setChosen] = react.useState(null);
			const opening = Math.max(0, rows.findIndex((row) => row.kind !== "context"));
			const firstResponse = rows.findIndex((row, index) => index >= opening && row.kind !== "user");
			const endOfInput = firstResponse < 0 ? rows.length : firstResponse;
			const leading = rows.slice(opening, endOfInput);
			const remainder = [...rows.slice(0, opening), ...rows.slice(endOfInput)];
			const interleaved = remainder.some((row) => row.kind === "user");
			const failed = ["error", "failed", "blocked", "aborted", "interrupted"].includes(turn.reason);
			const deferred = latest && settings?.collapseTiming === "next-input";
			const mode = settings?.transcriptView ?? defaultTranscriptView;
			const final = remainder.findLast((row) => row.kind === "assistant" && row.text.trim() !== "" && !row.tools?.length);
			const process = [];
			const replies = [];
			for (const row of remainder) {
				if (row.incomplete && (row.text === T.interrupted || row.text === T.turnFailed)) continue;
				if (row.kind === "failure" || row.kind === "context") {
					process.push(row);
				} else if (row.kind !== "assistant") {
					replies.push(row);
				} else if (row.tools?.length || (turn.closed && final && row !== final && settings?.foldedReplies === "final")) {
					process.push(row);
				} else {
					if (row.reasoning) process.push({ ...row, text: "" });
					if (row.text.trim() !== "") replies.push({ ...row, reasoning: "" });
				}
			}
			const hasProcess = process.length > 0 || turn.tools.size > 0;
			const foldable = turn.closed && hasProcess && !failed && !interleaved && mode !== "verbose";
			const open = !foldable || (chosen ?? deferred);
			const grouped = !interleaved && mode !== "verbose"
				&& (mode === "compact" || mode === "standard" || (turn.closed && !deferred));
			const tail = rows.at(-1);
			const streamingReply = tail?.streaming && tail.text.trim() !== "";
			const activityLabel = running && !streamingReply ? sideActivity(events, from, mode, turn.tools) : "";
			const summary = activityLabel || processSummary(turn.tools, process);
			const liveDetail = activityLabel && mode === "standard" && tail?.streaming && !turn.tools.size
				? reasoningPreview(tail.reasoning, true) : "";
			const body = react.createElement(ProcessBody, { rows: process, tools: turn.tools, mode });
			const processView = !open ? null : grouped && hasProcess
				? react.createElement(ProcessDisclosure, {
					title: summary, detail: liveDetail, keepDetail: true, running: activityLabel !== "",
					icon: turn.tools.size > 0 ? "IconCodeOutlineRegular" : "IconThinkOutlineRegular"
				}, body)
				: react.createElement(react.Fragment, null,
					activityLabel && react.createElement(LiveProcess, { label: activityLabel }),
					hasProcess && body);
			return react.createElement("section", { className: "dsh-sidechat-turn" },
				leading.map(renderTranscriptRow),
				turn.closed ? react.createElement("button", {
					type: "button", className: "dsh-sidechat-turn-heading", disabled: !foldable,
					"aria-expanded": foldable ? open : undefined,
					onClick: () => setChosen(!open)
				}, completedProcessLabel(turn), foldable ? react.createElement(ProcessIcon, {
					name: open ? "IconChevronUpOutlineRegular" : "IconChevronDownOutlineRegular"
				}) : null) : null,
				interleaved ? remainder.map(renderTranscriptRow) : processView,
				interleaved && activityLabel ? react.createElement(LiveProcess, { label: activityLabel }) : null,
				interleaved ? null : replies.map(renderTranscriptRow)
			);
		}

		function Transcript({ rows, turns, settings, queued, running, events, from, loadingOlder, onLoadOlder, emptyHint }) {
			const scrollRef = react.useRef(null);
			const following = react.useRef(true);
			const prepend = react.useRef(null);
			react.useLayoutEffect(() => {
				const node = scrollRef.current;
				if (node === null) return;
				if (!loadingOlder && prepend.current !== null) {
					node.scrollTop = prepend.current.top + node.scrollHeight - prepend.current.height;
					prepend.current = null;
				} else if (following.current && prepend.current === null) {
					node.scrollTop = node.scrollHeight;
				}
			}, [rows, queued, running, loadingOlder]);
			const groups = transcriptGroups(rows, turns);
			const latest = groups.findLast((group) => group.turn !== undefined);
			const active = running && latest?.turn?.closed !== true ? latest : undefined;
			return react.createElement(
				"div",
				{ className: "dsh-sidechat-transcript", ref: scrollRef, onScroll: (event) => {
					const node = event.currentTarget;
					following.current = node.scrollHeight - node.scrollTop - node.clientHeight < 40;
				} },
				onLoadOlder ? react.createElement("button", {
					type: "button", className: "dsh-sidechat-action dsh-sidechat-load-older", disabled: loadingOlder,
					onClick: () => {
						const node = scrollRef.current;
						if (node !== null) prepend.current = { top: node.scrollTop, height: node.scrollHeight };
						void onLoadOlder();
					}
				}, loadingOlder ? T.loading : T.loadEarlier) : null,
				rows.length === 0 && queued.length === 0 && !running
					? react.createElement("p", { className: "dsh-sidechat-empty", role: "status" }, emptyHint)
					: null,
				groups.map((group) => group.turn === undefined ? renderTranscriptRow(group.rows[0])
					: react.createElement(TurnTranscript, {
						key: group.rows[0].key, turn: group.turn, rows: group.rows, latest: group === latest,
						running: group === active, events, from, settings
					})),
				running && !active && !rows.at(-1)?.streaming
					? react.createElement(LiveProcess, { label: sideActivity(events, from, settings?.transcriptView) })
					: null,
				queued.map((row) => react.createElement(EventRow, { key: row.key, row, queued: true }))
			);
		}

		/** One row built from the durable event log. */
		function EventRow(props) {
			const row = props.row;
			if (row.kind === "user") {
				return react.createElement("div", { className: "dsh-sidechat-row dsh-sidechat-row-user" },
					react.createElement("div", { className: "dsh-sidechat-bubble" },
						props.queued ? react.createElement("div", { className: "dsh-sidechat-queued", role: "status" }, T.queued) : null,
						row.attachments?.map((name, index) => react.createElement("div", { className: "dsh-sidechat-sent-file", key: index }, name)),
						row.text === "" ? null : react.createElement("span", null, row.text)));
			}
			if (row.kind === "notice") return react.createElement("div", { className: "dsh-sidechat-running" }, row.text);
			if (row.kind === "failure") {
				return react.createElement("div", { className: "dsh-sidechat-row dsh-sidechat-error-row" }, row.text);
			}
			if (row.kind === "context") return react.createElement(ProcessDisclosure, {
				title: chatText("message.contextInjection", T.contextInjection),
				detail: row.source, icon: "IconContextInjectionOutlineRegular", keepDetail: true
			}, react.createElement("div", { className: "dsh-sidechat-process-content" },
				react.createElement("p", { className: "dsh-sidechat-process-context" }, row.text)));
			const text = row.text ?? "";
			const tools = props.summarized ? [] : row.tools ?? [];
			if (text.trim() === "" && !row.reasoning && tools.length === 0) return null;
			const reasoning = row.reasoning?.trim() ?? "";
			const reasoningBlock = reasoning === "" ? null : react.createElement(ProcessDisclosure, {
				title: chatText("message.think", /^zh/i.test(activeLocale()) ? "思考" : "Think"),
				detail: props.mode === "compact" && !row.streaming ? "" : reasoningPreview(row.reasoning, row.streaming),
				icon: "IconThinkOutlineRegular", running: row.streaming === true && text.trim() === ""
			}, react.createElement("div", { className: "dsh-sidechat-process-content" },
				react.createElement(RichText, { text: reasoning, compact: true, streaming: row.streaming === true })));
			return react.createElement(
				"div",
				{ className: "dsh-sidechat-row dsh-sidechat-row-assistant" },
				reasoningBlock,
				tools.length ? react.createElement(StandaloneToolDetails, { tools }) : null,
				text.trim() === "" ? null : react.createElement(RichText, { text, streaming: row.streaming === true })
			);
		}

		/**
		 * Compact diagnostics strip. It answers the two questions that actually
		 * decide whether the transcript is right: how many inherited rows were
		 * skipped, and where that boundary came from.
		 */
		/**
		 * Render-free diagnostics payload: the summary line plus the full detail.
		 * Kept pure so the numbers can be asserted in tests.
		 * @param input snapshot/cut/count state
		 * @returns {summary: string, detail: string}
		 */
		function diagnosticsOf(input) {
			const snapshot = input.snapshot;
			const events = input.events ?? [];
			const byEvents = events.length > 0 ? eventTranscript(events, input.record, input.hasMore) : null;
			const rows = byEvents !== null ? byEvents.rows : sideRows(snapshot, input.cut, input.inheritedCount, input.record?.fresh);
			const total = byEvents !== null ? events.length : (snapshot?.nodes ?? []).length;
			const count = byEvents !== null ? byEvents.from : (typeof input.inheritedCount === "number" ? input.inheritedCount : "?");
			const source = byEvents !== null ? byEvents.source : (input.boundarySource ? input.boundarySource : "-");
			return {
				summary: T.diagnosticsSummary.replace("{count}", String(count)).replace("{rows}", rows.length + "/" + total),
				detail: [
					"child=" + (input.childId ? String(input.childId).slice(0, 8) : "-"),
					"boundary=" + (typeof input.cut === "number" ? input.cut : "null"),
					"source=" + source,
					"events=" + events.length,
					"inheritedCount=" + (typeof input.inheritedCount === "number" ? input.inheritedCount : "null"),
					"rows=" + rows.length + "/" + total,
					"running=" + (snapshot?.running === true),
					"hasMore=" + (snapshot?.hasMore === true),
					"phase=" + (snapshot?.composerPhase ?? "-")
				].join(" · ")
			};
		}

		/** Controlled diagnostics popover: the ⋯ menu opens it, outside click or
		 *  Escape closes it. */
		function Diagnostics(props) {
			const info = diagnosticsOf(props);
			react.useEffect(() => {
				if (props.open !== true) return undefined;
				const onPointerDown = (event) => {
					if (event.target instanceof Node && event.target.closest("[data-dsh-sidechat-diagnostics]") !== null) return;
					props.onClose();
				};
				const onKeyDown = (event) => { if (event.key === "Escape") props.onClose(); };
				document.addEventListener("pointerdown", onPointerDown, true);
				document.addEventListener("keydown", onKeyDown, true);
				return () => {
					document.removeEventListener("pointerdown", onPointerDown, true);
					document.removeEventListener("keydown", onKeyDown, true);
				};
			}, [props.open, props.onClose]);
			if (props.open !== true) return null;
			return react.createElement(
				"div",
				{ className: "dsh-sidechat-diagnostics-pop", "data-dsh-sidechat-diagnostics": true },
				react.createElement("div", { className: "dsh-sidechat-diagnostics-summary" }, info.summary),
				react.createElement("div", { className: "dsh-sidechat-diagnostics-body" }, info.detail)
			);
		}

		// ── own composer ───────────────────────────────────────────────────

		// The editable text, ordered imports and their receipts have one owner.
		// A batch is one write; an acknowledgment removes only what it sent.
		const sideDrafts = new Map();
		const sideFileDrafts = new Map();
		const EMPTY_FILES = Object.freeze([]);
		const IMAGE_MEDIA_TYPES = new Set(["image/png", "image/jpeg", "image/webp", "image/gif"]);
		const sendingChildren = new Set();
		const EMPTY_SIDE_DRAFT = { text: "", textRev: 0, entries: EMPTY_HANDOFFS, receipts: EMPTY_HANDOFFS };
		function readSideFiles(childId) {
			return sideFileDrafts.get(childId) ?? EMPTY_FILES;
		}
		function writeSideFiles(childId, entries) {
			if (entries.length === 0) sideFileDrafts.delete(childId);
			else sideFileDrafts.set(childId, entries);
			notifyThreads();
		}

		async function uploadSideFiles(uploader, childId, entries) {
			const parts = [];
			for (const { file } of entries) {
				const name = file.name || T.attachment;
				// Unknown image MIME is not a generic file. Validate here too so old
				// drafts saved before an image check cannot silently upload them.
				if (String(file?.type ?? "").toLowerCase().startsWith("image/")
					&& !IMAGE_MEDIA_TYPES.has(String(file?.type ?? "").toLowerCase())) {
					throw new Error(T.unsupportedImage.replace("{name}", () => name));
				}
				const isImage = IMAGE_MEDIA_TYPES.has(String(file?.type ?? "").toLowerCase());
				const result = isImage
					? await uploader?.uploadImage?.(childId, file, file.type, name)
					: await uploader?.upload?.(childId, file, name);
				const value = result?.value;
				const validReceipt = result?.ok === true && typeof value?.receiptId === "string"
					&& (isImage
						? value.image?.attachmentId !== undefined && value.image?.mediaType === file.type
						: value.file?.attachmentId !== undefined && value.file?.name === name);
				if (!validReceipt) {
					const label = T.uploadFailed.replace("{name}", () => name);
					throw new Error(result?.error?.message ? label + " · " + result.error.message : label);
				}
				parts.push({ type: "file", receiptId: result.value.receiptId });
			}
			return parts;
		}

		function sideDraftKey(childId) {
			return STORE_PREFIX + "composer." + childId;
		}
		function readSideDraft(childId) {
			if (sideDrafts.has(childId)) return sideDrafts.get(childId);
			let draft = EMPTY_SIDE_DRAFT;
			try {
				const raw = localStorage.getItem(sideDraftKey(childId));
				if (raw !== null) {
					const saved = JSON.parse(raw);
					if (typeof saved?.text === "string" && Number.isSafeInteger(saved.textRev) &&
						Array.isArray(saved.entries) && Array.isArray(saved.receipts)) draft = saved;
				} else {
					const legacy = localStorage.getItem(STORE_PREFIX + "draft." + childId);
					if (typeof legacy === "string" && legacy !== "") draft = { ...draft, text: legacy };
				}
			} catch (_error) {}
			sideDrafts.set(childId, draft);
			return draft;
		}
		function writeSideDraft(childId, next) {
			sideDrafts.set(childId, next);
			try {
				localStorage.setItem(sideDraftKey(childId), JSON.stringify(next));
				localStorage.removeItem(STORE_PREFIX + "draft." + childId);
			} catch (_error) {
				// Keep the full draft usable in this page when storage is blocked.
			}
			notifyThreads();
		}
		function acceptHandoff(childId, id, segments) {
			const current = readSideDraft(childId);
			if (current.receipts.includes(id)) return;
			writeSideDraft(childId, {
				...current,
				entries: [...current.entries, { id, segments }],
				receipts: [...current.receipts, id]
			});
		}
		function changeSideText(childId, text) {
			const current = readSideDraft(childId);
			if (text !== current.text) writeSideDraft(childId, { ...current, text, textRev: current.textRev + 1 });
		}
		function removeHandoff(childId, id) {
			const current = readSideDraft(childId);
			const entries = current.entries.filter((entry) => entry.id !== id);
			if (entries.length !== current.entries.length) writeSideDraft(childId, { ...current, entries });
		}
		function acknowledgeSidePrompt(childId, submitted) {
			const current = readSideDraft(childId);
			const submittedIds = new Set(submitted.entries.map((entry) => entry.id));
			const entries = current.entries.filter((entry) => !submittedIds.has(entry.id));
			const clearText = current.textRev === submitted.textRev && current.text !== "";
			if (clearText || entries.length !== current.entries.length) {
				writeSideDraft(childId, {
					...current, entries,
					...(clearText ? { text: "", textRev: current.textRev + 1 } : {})
				});
			}
		}
		function composeSidePrompt(text, entries) {
			const imported = entries.flatMap((entry) => entry.segments)
				.map((part) => part.type === "quote" ? quoteSelection(part.text) : part.text);
			return [...imported, text.trim()].filter(Boolean).join("\n\n");
		}

		function SideComposer(props) {
			const session = props.session;
			const childId = props.childId;
			const running = props.running === true;
			const { text: draft, entries } = react.useSyncExternalStore(
				subscribeThreads, () => readSideDraft(childId), () => EMPTY_SIDE_DRAFT
			);
			const files = react.useSyncExternalStore(subscribeThreads, () => readSideFiles(childId), () => EMPTY_FILES);
			const uploader = props.ctx?.get?.("fileUpload");
			const canAttach = typeof uploader?.upload === "function";
			const sending = react.useSyncExternalStore(
				subscribeThreads, () => sendingChildren.has(childId), () => false
			);
			const [error, setError] = react.useState("");
			const [imageWarning, setImageWarning] = react.useState("");
			const [uploading, setUploading] = react.useState(false);
			// Model and permission pickers: catalogs load on first open.
			const [menu, setMenu] = react.useState("");
			const [models, setModels] = react.useState([]);
			const [permissions, setPermissions] = react.useState([]);
			const [modelsLoading, setModelsLoading] = react.useState(false);
			const childModelFace = modelSelectionFace(session);
			const childModel = useProjectedModel(childModelFace);
			const parentModel = useProjectedModel(modelSelectionFace(props.parentSession));
			const [legacyModel, setLegacyModel] = react.useState("");
			const selectedModel = childModel ?? parentModel;
			const catalogModel = models.find((group) => group.id === selectedModel?.provider)?.models
				.find((model) => model.id === selectedModel?.model);
			const baseModel = (childModel === null && legacyModel) || catalogModel?.name || selectedModel?.model || "";
			const [permissionValue, setPermissionValue] = react.useState("");
			const [autoConsent, setAutoConsent] = react.useState(null);
			const [permissionSaving, setPermissionSaving] = react.useState(false);
			const permissionInFlight = react.useRef(false);
			const permissionOption = permissions.find((option) => option.value === permissionValue);
			const permissionLabelText = permissionValue === "" ? T.permissionButton : permissionLabel(permissionValue, permissionOption?.name);
			const rootRef = react.useRef(null);
			const areaRef = props.inputRef;
			const fileInputRef = react.useRef(null);
			const mounted = react.useRef(false);
			react.useEffect(() => {
				mounted.current = true;
				return () => { mounted.current = false; };
			}, []);
			react.useEffect(() => {
				const node = areaRef.current;
				if (node === null) return;
				node.style.height = "auto";
				node.style.height = Math.min(node.scrollHeight, 180) + "px";
			}, [draft]);

			react.useEffect(() => {
				if (props.visible === true) areaRef.current?.focus({ preventScroll: true });
				if (props.visible === false) setAutoConsent(null);
			}, [props.visible]);

			function unsupportedImageName(file) {
				const isImage = String(file?.type ?? "").toLowerCase().startsWith("image/");
				return isImage && !IMAGE_MEDIA_TYPES.has(String(file?.type ?? "").toLowerCase());
			}
			const addFiles = (picked) => {
				if (!canAttach || sendingChildren.has(childId) || !picked?.length) return false;
				setImageWarning("");
				const queued = Array.from(picked);
				const rejected = queued.filter(unsupportedImageName);
				const added = queued.filter((file) => !unsupportedImageName(file)).map((file) => ({ id: newHandoffId(), file }));
				if (added.length > 0) writeSideFiles(childId, [...readSideFiles(childId), ...added]);
				setError(rejected.map((file) => T.unsupportedImage.replace("{name}", () => file.name || T.attachment)).join(" · "));
				setImageWarning(rejected.map((file) => file.name || T.attachment).join(" · "));
				if (added.length > 0) areaRef.current?.focus({ preventScroll: true });
				return added.length > 0;
			};
			const hasDraft = draft.trim() !== "" || entries.length > 0 || files.length > 0;
			const send = async () => {
				const submitted = readSideDraft(childId);
				const submittedFiles = readSideFiles(childId);
				const text = composeSidePrompt(submitted.text, submitted.entries);
				if ((text === "" && submittedFiles.length === 0) || !session || sendingChildren.has(childId)) return;
				// Guard the child, not the component: closing/reopening a
				// composer does not give it a second submit slot.
				sendingChildren.add(childId);
				notifyThreads();
				setImageWarning("");
				setError("");
				try {
					await removeInheritedInboxEntries(session, props.eventSource, props.record);
					if (submittedFiles.length > 0 && mounted.current) setUploading(true);
					const parts = await uploadSideFiles(uploader, childId, submittedFiles);
					if (submittedFiles.length > 0 && mounted.current) setUploading(false);
					if (text !== "") parts.push({ type: "text", text });
					// Current PromptContentPart accepts uploaded images as staged file receipts.
					const result = await session.prompt(parts, "queue");
					if (result?.ok === true) {
						// An acknowledgment is for the submitted draft, not edits made
						// while the request was pending or after the composer unmounted.
						acknowledgeSidePrompt(childId, submitted);
						if (submittedFiles.length > 0) {
							writeSideFiles(childId, readSideFiles(childId).filter((item) => !submittedFiles.includes(item)));
						}
						props.onAccepted?.(topicOf(submitted.text || submitted.entries[0]?.segments[0]?.text
							|| submittedFiles[0]?.file.name || text));
					} else if (mounted.current) {
						setError(result?.error?.message ?? T.sendFailed);
					}
				} catch (failure) {
					if (mounted.current) setError(failure instanceof Error ? failure.message : String(failure));
				} finally {
					sendingChildren.delete(childId);
					notifyThreads();
					if (submittedFiles.length > 0 && mounted.current) setUploading(false);
					if (mounted.current && typeof document !== "undefined" && rootRef.current?.contains(document.activeElement)) {
						areaRef.current?.focus({ preventScroll: true });
					}
				}
			};

			const stop = async () => {
				setError("");
				try {
					const result = await session?.cancel?.();
					if (result?.ok === false && mounted.current) setError(result.error?.message ?? T.stopFailed);
				} catch (failure) {
					if (mounted.current) setError(failure instanceof Error ? failure.message : T.stopFailed);
				}
			};

			// Permission is a durable projection of this session: read it and follow
			// the projection face when it is subscribable. No polling — hosts and
			// test harnesses do not all provide timers.
			react.useEffect(() => {
				if (childId === "" || props.ctx === undefined) return undefined;
				const read = () => setPermissionValue(permissionValueOf(props.ctx, childId));
				read();
				let face;
				try {
					const session = props.ctx.sessions.binding(childId)?.session;
					face = session?.projections?.faceOf?.("permissions");
				} catch (_error) {
					face = undefined;
				}
				if (face === undefined || typeof face.subscribe !== "function") return undefined;
				const off = face.subscribe(read);
				return () => { if (typeof off === "function") off(); };
			}, [props.ctx, childId, menu]);
			// Catalogs load quietly on mount so both chips can show display names
			// instead of raw keys; menus reuse the cached lists.
			react.useEffect(() => {
				if (childId === "" || props.ctx === undefined) return;
				let cancelled = false;
				void (async () => {
					const [permissionOptions, modelGroups] = await Promise.all([
						loadPermissionCatalog(props.ctx),
						loadModelCatalog(props.ctx)
					]);
					if (cancelled) return;
					setPermissions(permissionOptions);
					if (!cancelled) setModels(modelGroups);
				})();
				return () => { cancelled = true; };
			}, [props.ctx, childId]);
			react.useEffect(() => {
				if (menu === "") return undefined;
					const onPointerDown = (event) => {
					const root = rootRef.current;
					if (root !== null && !root.contains(event.target)) setMenu("");
				};
				const onKeyDown = (event) => { if (event.key === "Escape") setMenu(""); };
				if (typeof document === "undefined") return undefined;
				document.addEventListener("pointerdown", onPointerDown, true);
				document.addEventListener("keydown", onKeyDown, true);
				return () => {
					document.removeEventListener("pointerdown", onPointerDown, true);
					document.removeEventListener("keydown", onKeyDown, true);
				};
			}, [menu]);


			const openModelMenu = async () => {
				if (menu === "model") { setMenu(""); return; }
				setMenu("model");
				if (models.length > 0 || modelsLoading) return;
				setModelsLoading(true);
				setModels(await loadModelCatalog(props.ctx));
				setModelsLoading(false);
			};
			const openPermissionMenu = async () => {
				if (menu === "permission") { setMenu(""); return; }
				setMenu("permission");
				if (permissions.length > 0) return;
				setPermissions(await loadPermissionCatalog(props.ctx));
			};
			const pickModel = async (provider, modelId, name) => {
				setMenu("");
				setError("");
				const accepted = await selectSideModel(props.ctx, childId, provider, modelId);
				if (!mounted.current) return;
				if (!accepted) setError(T.modelFailed);
				// Current hosts publish the durable choice. Only hosts without a
				// model-selection face need the local, non-persistent label.
				else if (childModelFace === undefined) setLegacyModel(name);
			};
			const applyPermission = async (value, acknowledged = false) => {
				if (!mounted.current || props.visible === false || permissionInFlight.current) return;
				permissionInFlight.current = true;
				setPermissionSaving(true);
				setError("");
				const accepted = await selectPermission(props.ctx, childId, value, acknowledged);
				permissionInFlight.current = false;
				if (!mounted.current) return;
				setPermissionSaving(false);
				if (accepted) setPermissionValue(value);
				else setError(T.permissionFailed);
			};
			const pickPermission = (value) => {
				setMenu("");
				if (value === permissionValue || props.visible === false || permissionInFlight.current) return;
				if (value === AUTO_REVIEW_PERMISSION) {
					if (hostRiskConfirmation === null) return;
					setError("");
					setAutoConsent(false);
					return;
				}
				void applyPermission(value);
			};

			return react.createElement(
				"div",
				{ className: "dsh-sidechat-composer", ref: rootRef },
				error !== "" ? react.createElement("div", { className: "dsh-sidechat-note", role: "alert" }, error) : null,
				uploading ? react.createElement("div", { className: "dsh-sidechat-note", role: "status" }, T.uploadingAttachments) : null,
				imageWarning !== "" && props.visible !== false
					? react.createElement("div", { className: "dsh-sidechat-note", role: "alert" }, imageWarning) : null,
				autoConsent !== null && props.visible !== false && hostRiskConfirmation !== null
					? react.createElement(hostRiskConfirmation, {
						open: true,
						title: T.autoReviewTitle,
						description: T.autoReviewDescription,
						acknowledgeLabel: T.autoReviewAcknowledge,
						cancelLabel: T.cancelConfirmation,
						closeLabel: T.closeConfirmation,
						confirmLabel: T.autoReviewEnable,
						acknowledged: autoConsent,
						onAcknowledgedChange: setAutoConsent,
						onCancel: () => setAutoConsent(null),
						onConfirm: () => {
							if (autoConsent !== true) return;
							setAutoConsent(null);
							void applyPermission(AUTO_REVIEW_PERMISSION, true);
						}
					}) : null,
				menu === "model" ? react.createElement(
					"div",
					{ className: "dsh-sidechat-menu-panel", role: "menu" },
					modelsLoading ? react.createElement("div", { className: "dsh-sidechat-note" }, T.loading) : null,
					models.length === 0 && !modelsLoading
						? react.createElement("div", { className: "dsh-sidechat-note" }, T.noModels)
						: null,
					models.map((group) => react.createElement(
						"div",
						{ key: group.id, className: "dsh-sidechat-menu-group" },
						react.createElement("div", { className: "dsh-sidechat-menu-group-name" }, group.name),
						group.models.map((model) => react.createElement(
							"button",
							{
								key: group.id + "/" + model.id,
								type: "button",
								role: "menuitem",
								className: "dsh-sidechat-menu-row",
								onClick: () => void pickModel(group.id, model.id, model.name)
							},
							model.name
						))
					))
				) : null,
				menu === "permission" ? react.createElement(
					"div",
					{ className: "dsh-sidechat-menu-panel", role: "menu" },
					permissions.length === 0
						? react.createElement("div", { className: "dsh-sidechat-note" }, T.noPermissions)
						: null,
					permissions.map((option) => {
						const unavailable = option.value === FULL_ACCESS_PERMISSION
							|| (option.value === AUTO_REVIEW_PERMISSION && hostRiskConfirmation === null);
						return react.createElement("button", {
							key: option.value,
							type: "button",
							role: "menuitem",
							className: "dsh-sidechat-menu-row" + (option.value === permissionValue ? " is-current" : ""),
							disabled: unavailable,
							title: unavailable ? T.nativePermission : option.description,
							onClick: () => pickPermission(option.value)
						}, permissionLabel(option.value, option.name));
					})
				) : null,
				react.createElement(
					"div",
					{
						className: "dsh-sidechat-card",
						onDragOver: (event) => {
							if (canAttach && !sending && Array.from(event.dataTransfer.types).includes("Files")) event.preventDefault();
						},
						onDrop: (event) => {
							if (!event.dataTransfer.files.length) return;
							event.preventDefault();
							addFiles(event.dataTransfer.files);
						}
					},
					canAttach ? react.createElement("input", {
						type: "file", multiple: true, hidden: true, ref: fileInputRef,
						"aria-label": T.addAttachments,
						onChange: (event) => {
							addFiles(event.currentTarget.files);
							event.currentTarget.value = "";
						}
					}) : null,
					files.length > 0 ? react.createElement("div", { className: "dsh-sidechat-file-list" },
						files.map((item) => {
							const name = item.file.name || T.attachment;
							return react.createElement("div", { key: item.id, className: "dsh-sidechat-file" },
								react.createElement("span", { title: name }, name),
								react.createElement("button", {
									type: "button", disabled: sending, "aria-label": T.removeAttachment.replace("{name}", () => name),
									onClick: () => writeSideFiles(childId, readSideFiles(childId).filter((entry) => entry !== item))
								}, "×")
							);
						})
					) : null,
					entries.map((entry) => react.createElement(
						"div", { key: entry.id, className: "dsh-sidechat-import" },
						entry.segments.map((segment, index) => react.createElement(
							segment.type === "quote" ? "blockquote" : "div", { key: index },
							segment.type === "quote" ? react.createElement("strong", null, T.quoteLabel) : null,
							segment.text
						)),
						react.createElement("button", {
							type: "button", title: T.removeHandoff, "aria-label": T.removeHandoff,
							onClick: () => removeHandoff(childId, entry.id)
						}, "×")
					)),
					react.createElement("textarea", {
						ref: areaRef,
						className: "dsh-sidechat-input",
						value: draft,
						rows: 1,
						placeholder: T.composerPlaceholder,
						"aria-label": T.composerPlaceholder,
						onChange: (event) => changeSideText(childId, event.target.value),
						onPaste: (event) => {
							if (addFiles(event.clipboardData?.files) && !event.clipboardData.getData("text/plain")) event.preventDefault();
						},
						onKeyDown: (event) => {
							if (event.key !== "Enter" || event.shiftKey || event.isComposing || event.nativeEvent?.isComposing || event.keyCode === 229) return;
							event.preventDefault();
							void send();
						}
					}),
					react.createElement(
						"div",
						{ className: "dsh-sidechat-composer-bar" },
						react.createElement(
							"span",
							{ className: "dsh-sidechat-composer-left" },
							canAttach ? react.createElement("button", {
								type: "button", className: "dsh-sidechat-attach", title: T.addAttachments,
								"aria-label": T.addAttachments, disabled: sending,
								onClick: () => fileInputRef.current?.click()
							}, "+") : null,
							props.actions ?? null,
							react.createElement("button", {
								type: "button",
								className: "dsh-sidechat-chip",
								title: T.permissionTitle,
								disabled: permissionSaving || autoConsent !== null,
								"aria-haspopup": "menu",
								"aria-expanded": menu === "permission",
								onClick: () => void openPermissionMenu()
							},
							react.createElement("span", null, permissionLabelText),
							react.createElement("span", { className: "dsh-sidechat-caret", "aria-hidden": "true" }, "▾"))
						),
						react.createElement(
							"span",
							{ className: "dsh-sidechat-composer-right" },
							react.createElement("button", {
								type: "button",
								className: "dsh-sidechat-chip dsh-sidechat-chip-model",
								title: T.modelTitle,
								"aria-haspopup": "menu",
								"aria-expanded": menu === "model",
								onClick: () => void openModelMenu()
							},
							react.createElement("span", { className: "dsh-sidechat-model" }, baseModel === "" ? T.modelButton : baseModel),
							react.createElement("span", { className: "dsh-sidechat-caret", "aria-hidden": "true" }, "▾")),
							running
								? react.createElement("button", {
									type: "button",
									className: "dsh-sidechat-send is-stop",
									title: T.stop,
									"aria-label": T.stop,
									onClick: () => void stop()
								}, "■") : null,
							(!running || hasDraft) ? react.createElement("button", {
									type: "button",
									className: "dsh-sidechat-send",
									title: T.send,
									"aria-label": T.send,
									disabled: !hasDraft || sending,
									onClick: () => void send()
								}, "↑") : null
						)
					)
				)
			);
		}

		/** Never leave the pane blank: render the failure instead of unmounting. */
		class PanelBoundary extends react.Component {
			constructor(props) {
				super(props);
				this.state = { error: null };
			}
			static getDerivedStateFromError(error) {
				return { error: error instanceof Error ? error.message : String(error) };
			}
			componentDidCatch(error) {
				console.warn("[dsh-sidechat] panel crashed:", error);
			}
			render() {
				if (this.state.error !== null) {
					return react.createElement(
						"div",
						{ className: "dsh-sidechat-error", role: "alert" },
						react.createElement("strong", null, t("panelCrashed")),
						react.createElement("p", null, this.state.error)
					);
				}
				return this.props.children;
			}
		}

		// ── panel ──────────────────────────────────────────────────────────

		function useSideProjection(session, key) {
			const face = session?.projections?.faceOf?.(key);
			return react.useSyncExternalStore(
				react.useCallback((notify) => face?.subscribe?.(notify) ?? (() => {}), [face]),
				() => face?.getSnapshot?.()
			);
		}

		function sessionReadings(stats, usage, pressure) {
			const input = (usage?.uncachedInputTokens ?? 0) + (usage?.cacheReadTokens ?? 0) + (usage?.cacheWriteTokens ?? 0);
			const used = pressure?.projectedTokens ?? pressure?.pressureTokens;
			const capacity = pressure?.contextWindow;
			return {
				speed: stats?.decodeMs > 0 && stats?.decodeTokens > 0 ? stats.decodeTokens * 1000 / stats.decodeMs : null,
				tokens: input + (usage?.outputTokens ?? 0),
				cacheHit: input > 0 ? (usage?.cacheReadTokens ?? 0) * 100 / input : null,
				context: Number.isFinite(used) && Number.isFinite(capacity) && capacity > 0
					? Math.max(0, Math.min(100, Math.round(used * 100 / capacity))) : null
			};
		}

		const presetLabels = new Map([
			["standard", ["presetStandardName", "Standard mode", "标准模式"]],
			["ptc", ["presetPtcName", "PTC mode", "PTC 模式"]],
			["minimal", ["presetMinimalName", "Minimal mode", "极简模式"]],
			["cordis", ["presetCordisName", "Creator mode", "创造模式"]]
		]);
		const NO_JOBS = Object.freeze([]);

		function compactTokens(tokens) {
			const [divisor, suffix] = tokens >= 1e6 ? [1e6, "M"] : tokens >= 1e3 ? [1e3, "K"] : [1, ""];
			const value = tokens / divisor;
			return (value >= 100 ? Math.round(value) : Math.round(value * 10) / 10) + suffix;
		}

		function SideSessionStatus({ childId, ctx, session, settings, visible }) {
			const stats = useSideProjection(session, "sessionStats");
			const usage = useSideProjection(session, "tokenUsage");
			const pressure = useSideProjection(session, "contextPressure");
			const preset = react.useSyncExternalStore(
				react.useCallback((notify) => ctx.sessions.list.subscribe(notify), [ctx]),
				() => ctx.sessions.list.getSnapshot()?.byId?.[childId]?.projectionValues?.agentPreset
			);
			const [presetName, setPresetName] = react.useState("");
			react.useEffect(() => {
				setPresetName("");
				const remote = ctx.get?.("remote:agentPresets") ?? ctx.get?.("remote.agentPresets");
				if (!preset || typeof remote?.list !== "function") return undefined;
				let active = true;
				void Promise.resolve().then(() => remote.list()).then((result) => {
					if (active && result?.ok) {
						setPresetName(result.value?.presets?.find((entry) => entry.id === preset)?.name ?? "");
					}
				}, () => {});
				return () => { active = false; };
			}, [ctx, preset]);

			const jobs = ctx.get?.("jobs");
			react.useEffect(() => visible === false ? undefined : jobs?.watchRows?.(childId), [jobs, childId, visible]);
			const jobRows = react.useSyncExternalStore(
				react.useCallback((notify) => jobs?.state?.subscribe?.(notify) ?? (() => {}), [jobs]),
				() => jobs?.state?.getSnapshot?.()?.rows?.[childId] ?? NO_JOBS
			);

			const isZh = /^zh/i.test(activeLocale());
			const presetLabel = presetLabels.get(preset);
			const presetKey = presetLabel?.[0];
			const translated = presetKey ? localeService?.bind?.("settings.agentPreset")?.(presetKey) : undefined;
			const mode = presetName || (translated && translated !== presetKey && translated !== "settings.agentPreset." + presetKey
				? translated : presetLabel?.[isZh ? 2 : 1] ?? preset);
			const running = jobRows.filter(({ status }) => status === "running" || status === "stopping").length;
			const jobCount = running || jobRows.length;
			const jobsText = jobCount > 0 ? (running ? T.sideJobsRunning : T.sideJobs).replace("{count}", String(jobCount)) : "";
			const { speed, tokens, cacheHit, context } = sessionReadings(stats, usage, pressure);
			const compact = settings?.performanceUsage === "compact";
			const counts = !compact && stats?.steps > 0
				? chatText("stats.counts", T.sideCounts.replace("{turns}", stats.turns).replace("{steps}", stats.steps), stats) : "";
			const rate = speed === null ? "" : (speed < 10 ? Math.round(speed * 10) / 10 : Math.round(speed)) + " tok/s";
			const total = compact || tokens === 0 ? "" : compactTokens(tokens) + " tok";
			const roundedCache = Math.round(cacheHit);
			const cache = cacheHit === null ? "" : T.sideCacheHit.replace("{percent}",
				cacheHit < 100 && roundedCache === 100 ? Math.floor(cacheHit * 10) / 10 : roundedCache);
			const item = (key, icon, text, title = text) => text ? react.createElement("span", {
				"data-dsh-sidechat-stat": key, title
			}, react.createElement(ProcessIcon, { name: icon }), text) : null;
			const parts = [
				item("mode", "IconAgentPresetOutlineRegular", mode),
				item("jobs", "IconLayersOutlineRegular", jobsText),
				item("activity", "IconGaugeOutlineRegular", [counts, rate].filter(Boolean).join(" · ")),
				item("usage", "IconDatabaseOutlineRegular", [total, cache].filter(Boolean).join(" · "),
					[total ? tokens.toLocaleString(activeLocale()) + " tok" : "", cache].filter(Boolean).join(" · ")),
				context === null ? null : react.createElement("span", {
					"data-dsh-sidechat-stat": "context", role: "img",
					"aria-label": T.sideContext.replace("{percent}", context), title: T.sideContext.replace("{percent}", context)
				}, react.createElement("span", {
					className: "dsh-sidechat-context-ring", "aria-hidden": true, style: { "--sidechat-context": context + "%" }
				}), context + "%")
			];
			return parts.some(Boolean) ? react.createElement("div", {
				className: "dsh-sidechat-session-status", role: "group", "aria-label": T.sideStatus
			}, ...parts) : null;
		}

		async function forkSideSession(ctx, parentId) {
			const release = beginListWindow(ctx.sessions.list.getSnapshot());
			try {
				let childId;
				let fresh = false;
				try {
					childId = await ctx.sessions.fork({ sessionId: parentId });
				} catch (error) {
					if (error?.rpcError?.code !== "session/fork-unavailable" || typeof ctx.sessions.create !== "function") throw error;
					const row = ctx.sessions.list.getSnapshot()?.byId?.[parentId];
					childId = await ctx.sessions.create({
						...(row?.cwd ? { cwd: row.cwd } : {}),
						...(row?.workspaceId ? { workspaceId: row.workspaceId } : {}),
						...(row?.agentPreset ? { agentPreset: row.agentPreset } : {})
					});
					fresh = true;
				}
				hideSession(childId);
				await syncModel(ctx, parentId, childId);
				return { childId, fresh };
			} finally { release(); }
		}

		function Panel(props) {
			useLocaleTick();
			const ctx = props.ctx;
			const tab = props.useTabInfo().tab;
			const params = tab.navigation?.params ?? {};
			const parentId = params.parentSessionId || props.sessionId;
			const draft = typeof params.draft === "string" ? params.draft : "";
			const quote = typeof params.quote === "string" ? params.quote : "";
			const request = react.useSyncExternalStore(subscribeThreads, () => threadRequests.get(parentId) ?? null, () => null);
			const pending = react.useSyncExternalStore(subscribeThreads, () => pendingFor(parentId), () => EMPTY_HANDOFFS);
			const navigationConsumed = react.useRef(false);
			const handledRequest = react.useRef(request?.nonce ?? 0);
			const [childId, setChildId] = react.useState(() => readThread(parentId, tab.id)?.childId ?? params.childId ?? "");
			const announcedParent = react.useRef(parentId);
			const [parentSlots, setParentSlots] = react.useState([]);
			const refForParent = react.useRef(null);
			react.useEffect(() => {
				if (announcedParent.current === parentId) return;
				announcedParent.current = parentId;
				setParentSlots((value) => [...value, parentId]);
				setReference(null);
				setForkError("");
				setStatus("");
				setChildId(readThread(parentId, tab.id)?.childId ?? params.childId ?? "");
			}, [parentId, tab.id, params.childId]);
			if (parentSlots.at(-1) === parentId && announcedParent.current !== parentId) {
				// The old childId and snapshot still refer to the preceding host surface.
				return null;
			}
			if (refForParent.current === null) refForParent.current = parentId;
			const [reference, setReference] = react.useState(null);
			const savedThread = react.useRef(null);
			const composerInputRef = react.useRef(null);
			const [newThreadRequested, setNewThreadRequested] = react.useState(false);
			const [forkError, setForkError] = react.useState("");
			const [status, setStatus] = react.useState("");
			const [retry, setRetry] = react.useState(0);
			const [actionsOpen, setActionsOpen] = react.useState(false);
			const [diagOpen, setDiagOpen] = react.useState(false);
			const [forwarding, setForwarding] = react.useState(false);
			const forwarded = react.useRef(false);
			const menuRef = react.useRef(null);
			const mountedId = currentSessionId(ctx);
			const childIsMain = childId !== "" && mountedId === childId;
			const record = readThread(parentId, tab.id);
			const storedThreads = readThreadList(parentId);

			react.useEffect(() => {
				rememberOpenTab(parentId, tab.id);
				recoverThreads(parentId);
				if (mountedId === parentId || mountedId === "") closeGuideTabs(ctx, parentId);
			}, [ctx, parentId, tab.id, mountedId]);

			react.useEffect(() => {
				if (!actionsOpen || typeof document === "undefined") return undefined;
				const onPointerDown = (event) => { if (!menuRef.current?.contains(event.target)) setActionsOpen(false); };
				const onKeyDown = (event) => { if (event.key === "Escape") setActionsOpen(false); };
				document.addEventListener("pointerdown", onPointerDown, true);
				document.addEventListener("keydown", onKeyDown, true);
				return () => {
					document.removeEventListener("pointerdown", onPointerDown, true);
					document.removeEventListener("keydown", onKeyDown, true);
				};
			}, [actionsOpen]);

			react.useEffect(() => {
				if (childId !== "") return undefined;
				let active = true;
				let fork = forks.get(parentId);
				if (fork === undefined) {
					fork = forkSideSession(ctx, parentId).finally(() => forks.delete(parentId));
					forks.set(parentId, fork);
				}
				fork.then((created) => {
					if (active) {
						writeThread(parentId, tab.id, created);
						setChildId(created.childId);
					} else if (readOpenTab(parentId) === tab.id
						&& (readThread(parentId, tab.id)?.childId ?? "") === (savedThread.current?.childId ?? "")) {
						writeThread(parentId, tab.id, created);
					}
				}, (error) => {
					if (active) setForkError(error instanceof Error ? error.message : String(error));
				});
				return () => { active = false; };
			}, [ctx, parentId, tab.id, childId, retry]);

			react.useEffect(() => {
				if (childId === "") return undefined;
				if (readThread(parentId, tab.id)?.childId !== childId) {
					const saved = readThreadList(parentId).find((item) => item.childId === childId);
					writeThread(parentId, tab.id, { ...saved, childId });
				}
					let active = true;
				refForParent.current = parentId;
				const held = acquireSession(ctx, childId);
				if (held === null) {
					setForkError(T.forkError);
					return undefined;
				}
				const session = held.binding?.session;
				const attach = () => {
					if (!active) return;
					const snapshot = session?.getSnapshot?.();
					if (!session || snapshot?.openState === "error") throw new Error(snapshot?.openError?.message ?? T.forkError);
					setReference({ childId, session, eventSource: held.binding?.eventSource ?? session?.eventSource });
				};
				const state = session?.getSnapshot?.()?.openState;
				if (session && (state === undefined || state === "open")) attach();
				else Promise.resolve(held.ready).then(attach).catch((error) => {
					if (active) setForkError(error instanceof Error ? error.message : String(error));
				});
				return () => {
					active = false;
					if (refForParent.current === parentId) { refForParent.current = null; setReference(null); }
					held.release?.();
				};
			}, [ctx, parentId, tab.id, childId, retry]);

			const activeReference = reference?.childId === childId ? reference : null;
			const session = activeReference?.session;
			const eventSource = activeReference?.eventSource;
			const events = react.useSyncExternalStore(
				react.useCallback((notify) => eventSource?.subscribe?.(notify) ?? (() => {}), [eventSource]),
				() => stableSessionEvents(activeReference), () => EMPTY_EVENTS
			);
			const sessionSnapshot = react.useSyncExternalStore(
				react.useCallback((notify) => session?.subscribe?.(notify) ?? (() => {}), [session]),
				() => session?.getSnapshot?.() ?? null
			);
			const hasMore = eventSource?.getSnapshot?.()?.hasMore ?? sessionSnapshot?.hasMore;
			const boundary = record?.eventCut ?? record?.boundary;
			const transcript = react.useMemo(
				() => transcriptOf(events, sessionSnapshot, record, hasMore), [events, sessionSnapshot, record, hasMore]
			);
			const chatConfig = ctx.get?.("configForms")?.get?.("ui-chat");
			const chatSettings = react.useSyncExternalStore(
				react.useCallback((notify) => chatConfig?.subscribe?.(notify) ?? (() => {}), [chatConfig]),
				() => chatConfig?.getSnapshot?.()?.value
			);
			const inboxFace = session?.projections?.faceOf?.("inbox");
			const inbox = react.useSyncExternalStore(
				react.useCallback((notify) => inboxFace?.subscribe?.(notify) ?? (() => {}), [inboxFace]),
				() => inboxFace?.getSnapshot?.()
			);
			const queued = react.useMemo(() => queuedSideRows(events, transcript.from, inbox), [events, transcript.from, inbox]);
			const discussion = react.useMemo(() => sideDiscussion(transcript.rows), [transcript]);
			const lastReply = discussion.at(-1)?.answer ?? "";
			const completeTurns = discussion.filter((turn) => turn.answer !== "");
			const running = sessionSnapshot?.running === true;
			const parent = ctx.sessions.binding(parentId)?.session;
			const parentSnapshot = react.useSyncExternalStore(
				react.useCallback((notify) => parent?.subscribe?.(notify) ?? (() => {}), [parent]),
				() => parent?.getSnapshot?.() ?? null
			);

			const saveTopic = (topic) => {
				if (childId === "" || !topic) return;
				const selected = readThread(parentId, tab.id);
				if (selected?.childId === childId && !selected.topic) writeThread(parentId, tab.id, { topic });
				if (!threadTopic(parentId, childId)) upsertThread(parentId, { ...selected, childId, topic });
			};
			react.useEffect(() => {
				if (childId === "" || events.length === 0) return;
				const marker = inheritedMarkerIndex(events);
				const eventCut = events[marker]?.seq;
				if (marker >= 0 && Number.isSafeInteger(eventCut) && eventCut !== record?.eventCut) {
					writeThread(parentId, tab.id, { eventCut });
					const saved = readThreadList(parentId).find((item) => item.childId === childId);
					if (saved) upsertThread(parentId, { ...saved, eventCut });
				}
			}, [events, parentId, tab.id, childId, record?.eventCut]);
			react.useEffect(() => { saveTopic(topicOf(discussion[0]?.question ?? "")); }, [childId, discussion]);
			react.useEffect(() => {
				if (transcript.source !== "events-pending" || !hasMore || typeof session?.loadOlder !== "function") return undefined;
				let active = true;
				async function findMarker() {
					for (let page = 0; active && page < 40; page += 1) {
						const before = eventSource.getSnapshot();
						if (!before.hasMore || inheritedMarkerIndex(stableSessionEvents(activeReference)) >= 0) return;
						try { await session.loadOlder(); } catch (_error) { return; }
						if (before.entries[0]?.event?.seq === eventSource.getSnapshot().entries[0]?.event?.seq) return;
					}
				}
				void findMarker();
				return () => { active = false; };
			}, [transcript.source, hasMore, session, eventSource]);


			const selectThread = (id) => {
				if (refForParent.current === null) return;
				setActionsOpen(false);
				setDiagOpen(false);
				if (childId === id) return;
				setNewThreadRequested(id === "");
				if (childId !== "" && record?.childId === childId) {
					const hasContent = (threadHasContent(record, running) || forks.has(parentId))
					&& refForParent.current === parentId;
					if (id === "" && !hasContent && !childIsMain) {
						composerInputRef.current?.focus({ preventScroll: true });
						return;
					}
					if (hasContent) upsertThread(parentId, record);
					savedThread.current = record;
				}
				if (id !== "") {
					const saved = storedThreads.find((item) => item.childId === id);
					writeThread(parentId, tab.id, { ...saved, childId: id });
				}
				setReference(null);
				setForkError("");
				setStatus("");
				setChildId(id);
			};
			react.useEffect(() => {
				if (request === null || request.nonce === handledRequest.current) return;
				handledRequest.current = request.nonce;
				selectThread(request.childId);
			}, [request]);

			react.useEffect(() => {
				if (childId === "" || childIsMain) return;
				if (!navigationConsumed.current && (draft !== "" || quote !== "")) {
					const navigationId = params.handoffId || "legacy:" + tab.id + ":" + seedHashOf(JSON.stringify([draft, quote]));
					const last = readThread(parentId, tab.id)?.seedHash;
					const legacyConsumed = !params.handoffId && last !== "" && (last === seedHashOf(draft) || last === seedHashOf(quote));
					if (last !== navigationId && !legacyConsumed) {
						const segments = handoffSegments(draft, quote);
						if (segments.length > 0) acceptHandoff(childId, navigationId, segments);
					}
					navigationConsumed.current = true;
					writeThread(parentId, tab.id, { seeded: true, seedHash: navigationId });
				}
				const applied = pending.filter((entry) => entry.tabId === tab.id && entry.excludeChildId !== childId);
				for (const entry of applied) acceptHandoff(childId, entry.id, entry.segments);
				if (applied.length === 0) return;
				const remaining = pendingFor(parentId).filter((entry) => !applied.includes(entry));
				if (remaining.length > 0) pendingDrafts.set(parentId, remaining);
				else pendingDrafts.delete(parentId);
				notifyThreads();
			}, [parentId, tab.id, childId, childIsMain, draft, quote, params.handoffId, pending]);

			const bringBack = async () => {
				if (lastReply === "") return;
				if (appendToComposer(ctx, parentId, lastReply)) { setStatus(T.broughtBack); return; }
				try {
					await navigator.clipboard.writeText(lastReply);
					setStatus(T.broughtBackClipboard);
				} catch (_error) { setStatus(T.copyFailed); }
			};
			const syncToMain = async () => {
				if (!completeTurns.length || parent === undefined || parent === null || forwarded.current) return;
				forwarded.current = true;
				setForwarding(true);
				const title = threadTitleOf(ctx, parentId, childId, tab.id);
				const body = completeTurns.map(({ question, answer }) => "▷ " + question + "\n\n" + answer).join("\n\n");
				const text = T.forwardPrompt + '\n\n<side-chat source="' + escapeForward(title) + '">\n'
					+ escapeForward(body) + "\n" + FORWARD_CLOSE;
				try {
					const result = await parent.prompt([{ type: "text", text }], "queue");
					setStatus(result?.ok === true ? T.syncDone : (result?.error?.message ?? T.syncFailed));
				} catch (error) {
					setStatus(error instanceof Error ? error.message : T.syncFailed);
				} finally {
					forwarded.current = false;
					setForwarding(false);
				}
			};
			const openAsSession = () => {
				if (childId === "") return;
				try { openMainSession(ctx, childId); showSession(childId); } catch (error) { setStatus(String(error)); }
			};
			const clearAll = () => {
				if (!window.confirm?.(T.clearConfirm)) return;
				const removed = clearAllSideChatData();
				setReference(null);
				setChildId("");
				setRetry((value) => value + 1);
				setStatus(T.clearDone.replace("{n}", String(removed)));
			};
			const menuItem = (label, action, disabled = false) => react.createElement("button", {
				type: "button", role: "menuitem", className: "dsh-sidechat-menu-item", disabled,
				onClick: () => { setActionsOpen(false); void action(); }
			}, label);

			const actionsNode = react.createElement(
				"span",
				{ className: "dsh-sidechat-menu-wrap", ref: menuRef },
				react.createElement("button", {
					type: "button", className: "dsh-sidechat-more", title: T.more, "aria-label": T.more,
					"aria-haspopup": "menu", "aria-expanded": actionsOpen,
					onClick: () => { setActionsOpen((value) => !value); setDiagOpen(false); }
				}, "⋯"),
				actionsOpen ? react.createElement("div", { className: "dsh-sidechat-menu", role: "menu" },
					menuItem(T.bringBack, bringBack, lastReply === ""),
					menuItem(T.syncToMain, syncToMain, completeTurns.length === 0 || running || forwarding || !parent),
					menuItem(T.openAsSession, openAsSession, childId === ""),
					menuItem(T.diagnostics, () => setDiagOpen(true)),
					menuItem(T.clearAll, clearAll)
				) : null,
				react.createElement(Diagnostics, {
					open: diagOpen, onClose: () => setDiagOpen(false),
					snapshot: sessionSnapshot, cut: boundary, inheritedCount: record?.inheritedCount,
					boundarySource: transcript.source, childId, events, record, hasMore
				})
			);
			return react.createElement(
				"div",
				{ className: "dsh-sidechat-root", "data-dsh-sidechat": true },
				parentSnapshot?.running === true
					? react.createElement("span", { className: "dsh-sidechat-parent-status", role: "status" }, T.parentRunning)
					: null,
				status !== "" ? react.createElement("div", { className: "dsh-sidechat-status", role: "status" }, status) : null,
				forkError !== "" ? react.createElement(
					"div",
					{ className: "dsh-sidechat-error", role: "alert" },
					react.createElement("strong", null, T.forkError),
					react.createElement("p", null, forkError),
					react.createElement("p", { className: "dsh-sidechat-hint" }, T.forkHint),
					react.createElement("button", {
						type: "button",
						className: "dsh-sidechat-action",
						onClick: () => { setForkError(""); setRetry((value) => value + 1); }
					}, T.retry)
				) : null,
				childIsMain
					? react.createElement(
						"div",
						{ className: "dsh-sidechat-handoff" },
						react.createElement("p", { className: "dsh-sidechat-handoff-title" }, T.childIsMain),
						react.createElement("p", { className: "dsh-sidechat-handoff-hint" }, T.childIsMainHint)
					)
					: activeReference === null
					? (forkError === "" ? react.createElement("div", { className: "dsh-sidechat-loading", role: "status" }, T.preparing) : null)
					: react.createElement(
						"div",
						{ className: "dsh-sidechat-conversation" },
						react.createElement(Transcript, {
							key: childId, rows: transcript.rows, turns: transcript.turns, settings: chatSettings, queued, running,
							events, from: transcript.from,
							emptyHint: transcript.source === "events-pending" ? T.cutUnknown
								: newThreadRequested ? T.newThreadReady : T.emptyHint,
							loadingOlder: sessionSnapshot?.loadingOlder === true,
							onLoadOlder: hasMore && transcript.source !== "events-marker" && typeof session?.loadOlder === "function"
								? () => session.loadOlder() : null
						}),
						react.createElement(SideComposer, {
							key: childId,
							session,
							eventSource,
							record: record?.childId === childId ? record : undefined,
							childId,
							ctx,
							actions: actionsNode,
							visible: tab.visible,
							inputRef: composerInputRef,
							onAccepted: saveTopic,
							running,
							parentSession: parent
						}),
						react.createElement(SideSessionStatus, {
							key: "status:" + childId, childId, ctx, session, settings: chatSettings, visible: tab.visible
						})
					)
			);
		}

		// ── inherited-history helpers ──────────────────────────────────────

		// Filtering now happens in the plugin's own transcript renderer: a row is
		// part of this side chat exactly when its seq is above the fork cut. This
		// predicate is kept as the single definition of that rule.
		function isInheritedNode(node, boundary) {
			return boundary !== null && boundary !== undefined
				&& typeof node?.seq === "number"
				&& node.seq <= boundary;
		}

		// ── tab title ──────────────────────────────────────────────────────


		/** The chip shows the thread's first question as soon as it exists. */
		function TabTitle(props) {
			useLocaleTick();
			const info = props.useTabInfo();
			const params = info.tab.navigation?.params ?? {};
			const parentId = typeof params.parentSessionId === "string" && params.parentSessionId !== ""
				? params.parentSessionId
				: props.sessionId;
			const tabId = info.tab.id;
			const ctx = props.ctx;
			const getLabel = react.useCallback(() => {
				const childId = readThread(parentId, tabId)?.childId ?? "";
				const label = threadTitleOf(ctx, parentId, childId, tabId);
				// Progress signal without surfacing the child in the sidebar list.
				let running = false;
				try {
					running = ctx.sessions.list.getSnapshot()?.byId?.[childId]?.running === true;
				} catch (_error) {}
				return running ? "⟳ " + label : label;
			}, [ctx, parentId, tabId]);
			react.useSyncExternalStore(subscribeThreads, getLabel, getLabel);
			react.useSyncExternalStore(
				(notify) => ctx.sessions.list.subscribe(notify),
				() => ctx.sessions.list.getSnapshot(),
				() => ctx.sessions.list.getSnapshot()
			);
			return getLabel();
		}

		// ── session-list filter ────────────────────────────────────────────

		// Keep the host entry's injection, locale and lifetime while adding to its UI.
		function wrapSlotEntries(ctx, slot, wrap) {
			const slots = ctx.slots;
			if (!slots?.entries || !slots.subscribe || !slots.inject) return undefined;
			return slots.inject(slot, () => {
				const patched = new Map();
				const update = () => {
					for (const entry of slots.entries(slot)) {
						const original = entry.component;
						if (patched.has(entry) || typeof original !== "function") continue;
						const wrapped = wrap(entry, original);
						if (wrapped === undefined) continue;
						try {
							entry.component = wrapped;
							patched.set(entry, { original, wrapped });
						} catch (_error) {
							// Hosts with immutable entries retain the original component.
						}
					}
				};
				update();
				const off = slots.subscribe(slot, update);
				return () => {
					off();
					for (const [entry, { original, wrapped }] of patched) {
						if (entry.component === wrapped) entry.component = original;
					}
				};
			});
		}

		function registerSessionListFilter(ctx) {
			return wrapSlotEntries(ctx, "sidebar.workspaces", (entry, Original) => {
				if (!entry.children?.["sidebar.workspaces.directoryFlow"]) return undefined;
				return function Filtered(props) {
					const useSessions = props.useSessions;
					if (typeof useSessions !== "function") return react.createElement(Original, props);
					const all = useSessions((value) => value);
					const snapshot = react.useSyncExternalStore(subscribeVisibility, visibilitySnapshot, visibilitySnapshot);
					const visible = react.useMemo(() => visibleSessionList(all, snapshot), [all, snapshot]);
					const projected = react.useCallback((selector) => selector(visible), [visible]);
					return react.createElement(Original, { ...props, useSessions: projected });
				};
			});
		}

		// ── discovery seats ────────────────────────────────────────────────

		function HeaderButton(props) {
			useLocaleTick();
			const sessionId = props.sessionId || currentSessionId(props.ctx);
			if (!sessionId || hiddenIds.has(sessionId)) return null;
			if (hostMenu !== null) return react.createElement(HeaderSideChats, { key: sessionId, ctx: props.ctx, sessionId });
			return react.createElement("button", {
				type: "button", className: "dsh-sidechat-header", title: T.headerTitle,
				"aria-label": T.headerTitle,
				onClick: () => openSideChat(props.ctx, sessionId)
			}, T.header);
		}

		const NEW_SIDE_CHAT = "new-side-chat";

		function HeaderSideChats({ ctx, sessionId }) {
			const [open, setOpen] = react.useState(false);
			const list = react.useSyncExternalStore(
				react.useCallback((notify) => ctx.sessions.list.subscribe(notify), [ctx]),
				() => ctx.sessions.list.getSnapshot()
			);
			react.useSyncExternalStore(subscribeThreads, () => open ? threadVersion : 0);
			const items = [];
			if (open) {
				const history = availableThreads(readThreadList(sessionId), list);
				items.push(
					{ id: NEW_SIDE_CHAT, label: react.createElement("span", { className: "dsh-sidechat-header-new" },
						react.createElement("span", { "aria-hidden": "true" }, "+"), T.newThread) },
					{ id: "history-separator", type: "separator" },
					{ id: "history-title", type: "label", text: T.headerHistory }
				);
				if (history.length === 0) items.push({ id: "history-empty", type: "label", text: T.threadEmpty });
				for (const [index, item] of history.entries()) {
					const title = threadLabel(item, index, history.length, effectiveHostTitle(ctx, sessionId, item.childId));
					items.push({
						id: item.childId,
						label: react.createElement("span", { className: "dsh-sidechat-header-thread" },
							react.createElement("span", { title }, title),
							react.createElement("small", null, list.byId[item.childId]?.running ? T.thinking : relativeTime(item.createdAt))
						)
					});
				}
			}
			const active = sidebarOf(ctx)?.active?.();
			return react.createElement(hostMenu, {
				open,
				items,
				align: "end",
				portal: true,
				autoFocus: true,
				maxVisibleRows: 9,
				listClassName: "dsh-sidechat-header-menu",
				selectedId: active?.kind === KIND ? readThread(sessionId, active.id)?.childId : undefined,
				onClose: () => setOpen(false),
				onSelect: (id) => {
					setOpen(false);
					openSideChat(ctx, sessionId, "", "", { childId: id === NEW_SIDE_CHAT ? "" : id });
				},
				anchor: react.createElement("button", {
					type: "button", className: "dsh-sidechat-header dsh-sidechat-header-trigger",
					title: T.headerTitle, "aria-label": T.headerTitle, "aria-haspopup": "menu", "aria-expanded": open,
					onClick: () => {
						if (!open) recoverThreads(sessionId);
						setOpen(!open);
					}
				}, T.header, react.createElement("span", { "aria-hidden": "true" }, "▾"))
			});
		}

		function SelectionAsk(props) {
			useLocaleTick();
			const ctx = props.ctx;
			return react.createElement(
				"button",
				{
					type: "button",
					className: "dsh-sidechat-selection",
					"aria-label": T.selection,
					onPointerDown: (event) => event.preventDefault(),
					onClick: () => {
						const selected = typeof props.readText === "function" ? props.readText() : null;
						if (selected === null || String(selected).trim() === "") {
							props.dismiss?.();
							return;
						}
						if (openSideChat(ctx, props.sessionId || currentSessionId(ctx), "", String(selected).trim(), { childId: "" })) {
							props.clearSelection?.();
							props.dismiss?.();
						}
					}
				},
				T.selection
			);
		}

		// ── styles ─────────────────────────────────────────────────────────

		const CSS = [
			// A side panel is narrower than the main column: tighten the host
			// conversation's own spacing variables instead of restyling its DOM.
			".dsh-sidechat-root{position:relative;display:flex;flex-direction:column;height:100%;min-height:0;background:var(--dsw-alias-bg-base,transparent);--dsh-content-font-size:13px;--dsh-content-font-delta:-1px;--dsh-content-font-size-secondary:12px;--dsh-composer-side-clearance:10px;--dsh-composer-stack-gap:6px}",
			".dsh-sidechat-parent-status{flex:none;padding:6px 14px 0;overflow:hidden;text-overflow:ellipsis;color:var(--dsw-alias-label-tertiary);font-size:11px;white-space:nowrap}",
			".dsh-sidechat-menu-wrap{position:relative;flex:none}",
			".dsh-sidechat-more{width:26px;height:26px;display:grid;place-items:center;border:none;border-radius:6px;background:0 0;color:var(--dsw-alias-label-tertiary);font-size:15px;line-height:1;cursor:pointer;padding:0}",
			".dsh-sidechat-more:disabled{opacity:.45;cursor:default}",
			".dsh-sidechat-more:hover:not(:disabled),.dsh-sidechat-more[aria-expanded=true]{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}",
			".dsh-sidechat-menu{position:absolute;left:0;bottom:calc(100% + 5px);z-index:45;display:flex;flex-direction:column;box-sizing:border-box;width:max-content;min-width:160px;max-width:min(270px,65vw);max-height:min(50vh,320px);overflow-y:auto;overscroll-behavior-y:contain;padding:4px;border:.5px solid var(--dsw-alias-border-l2);border-radius:10px;background:linear-gradient(var(--dsw-specific-menu,transparent),var(--dsw-specific-menu,transparent)),var(--dsw-alias-bg-base,#fff);box-shadow:var(--dsw-elevation-panel,0 8px 24px rgba(0,0,0,.16))}",
			// Scroll the menu overflow without shrinking the line box inside each item.
			".dsh-sidechat-menu-item{flex:none;box-sizing:border-box;text-align:left;border:none;background:0 0;border-radius:6px;padding:6px 8px;font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary);cursor:pointer;white-space:nowrap;max-width:100%;overflow:hidden;text-overflow:ellipsis}",
			".dsh-sidechat-menu-item:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}",
			".dsh-sidechat-menu-item:disabled{opacity:.45;cursor:default}",
			".dsh-sidechat-action{height:26px;padding:0 9px;border:.5px solid var(--dsw-alias-border-l2);border-radius:6px;background:0 0;color:var(--dsw-alias-label-secondary);font-size:12px;cursor:pointer;white-space:nowrap}",
			".dsh-sidechat-action:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover)}",
			".dsh-sidechat-action:disabled{opacity:.45;cursor:default}",
			".dsh-sidechat-status{padding:5px 12px;font-size:12px;color:var(--dsw-alias-label-tertiary);border-bottom:.5px solid var(--dsw-alias-border-l2)}",
			".dsh-sidechat-error{margin:12px;padding:12px;border:.5px solid var(--dsw-alias-border-l2);border-radius:8px;background:var(--dsw-specific-menu,#fff);font-size:13px;color:var(--dsw-alias-label-secondary)}",
			".dsh-sidechat-error p{margin:6px 0}",
			".dsh-sidechat-hint{color:var(--dsw-alias-label-tertiary);font-size:12px}",
			".dsh-sidechat-loading{padding:24px 16px;font-size:13px;color:var(--dsw-alias-label-tertiary)}",
			".dsh-sidechat-handoff{padding:24px 16px;display:flex;flex-direction:column;gap:6px;color:var(--dsw-alias-label-secondary)}",
			".dsh-sidechat-handoff-title{margin:0;font-size:13px;font-weight:500;color:var(--dsw-alias-label-primary)}",
			".dsh-sidechat-handoff-hint{margin:0;font-size:12px;line-height:18px;color:var(--dsw-alias-label-tertiary)}",
			// The host's content factory owns its own column and composer seat:
			// grow the wrapper but never force the child's height, or the composer
			// is pushed out of the panel.
			".dsh-sidechat-conversation{flex:1;min-height:0;overflow:hidden;display:flex;flex-direction:column}",
			".dsh-sidechat-session-status{display:flex;flex:none;flex-wrap:wrap;justify-content:center;align-items:center;gap:3px 13px;padding:0 12px 7px;color:var(--dsw-alias-label-tertiary);font-size:12px;line-height:17px;font-variant-numeric:tabular-nums}",
			".dsh-sidechat-session-status>[data-dsh-sidechat-stat]{display:inline-flex;align-items:center;gap:4px;min-width:0;max-width:100%;overflow-wrap:anywhere}",
			".dsh-sidechat-session-status svg,.dsh-sidechat-context-ring{flex:none}",
			".dsh-sidechat-context-ring{width:12px;height:12px;border-radius:50%;background:conic-gradient(currentColor var(--sidechat-context),var(--dsw-alias-border-l2) 0);mask:radial-gradient(transparent 3.75px,#000 4px)}",
			// Own transcript + composer: no dependency on host chat rendering.
			".dsh-sidechat-diagnostics-pop{position:absolute;left:0;bottom:calc(100% + 6px);z-index:40;width:min(285px,68vw);padding:8px 10px;border:.5px solid var(--dsw-alias-border-l2);border-radius:10px;background:var(--dsw-specific-menu,#fff);box-shadow:var(--dsw-elevation-panel,0 8px 24px rgba(0,0,0,.16))}",
			".dsh-sidechat-diagnostics-summary{font-size:11px;line-height:16px;color:var(--dsw-alias-label-secondary);margin-bottom:4px}",
			".dsh-sidechat-diagnostics-body{font-size:11px;line-height:16px;color:var(--dsw-alias-label-tertiary);font-family:var(--dsw-font-family-mono,ui-monospace,Menlo,monospace);word-break:break-all;user-select:text}",
			".dsh-sidechat-transcript{flex:1;min-height:0;overflow-y:auto;overscroll-behavior:contain;padding:14px 14px 6px;display:flex;flex-direction:column;gap:12px}",
			".dsh-sidechat-row{display:flex;flex-direction:column;flex:none;gap:6px;min-width:0;max-width:100%}",
			".dsh-sidechat-load-older{align-self:center;flex:none}",
			".dsh-sidechat-row-user{align-items:flex-end}",
			".dsh-sidechat-bubble{max-width:88%;padding:8px 10px;border-radius:12px;background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary);font-size:13px;line-height:20px;white-space:pre-wrap;word-break:break-word}",
			".dsh-sidechat-rich{display:flex;flex-direction:column;gap:8px;min-width:0}",
			// Host MarkdownText inside the panel: inherit our metrics instead of the
			// main column's, so headings/lists/quotes scale like the rest.
			".dsh-sidechat-markdown .dsh-md,.dsh-sidechat-markdown>*{max-width:100%}",
			".dsh-sidechat-text{margin:0;font-size:13px;line-height:20px;color:var(--dsw-alias-label-primary);white-space:pre-wrap;word-break:break-word}",
			".dsh-sidechat-code{margin:0;padding:8px 10px;border-radius:8px;background:var(--dsw-alias-bg-overlay,var(--dsw-alias-interactive-bg-hover));overflow-x:auto;font-size:12px;line-height:18px}",
			".dsh-sidechat-code code{font-family:var(--dsw-font-family-mono,ui-monospace,SFMono-Regular,Menlo,monospace);white-space:pre}",
			".dsh-sidechat-reasoning,.dsh-sidechat-context{border:.5px solid var(--dsw-alias-border-l2);border-radius:8px;padding:4px 8px;font-size:12px;color:var(--dsw-alias-label-tertiary)}",
			".dsh-sidechat-reasoning summary,.dsh-sidechat-context summary{cursor:pointer;color:var(--dsw-alias-label-tertiary)}",
			".dsh-sidechat-turn{display:flex;flex:none;flex-direction:column;gap:10px;min-width:0}",
			".dsh-sidechat-turn-heading{display:flex;align-items:center;gap:4px;width:100%;height:calc(33px + var(--dsh-content-font-delta));padding:0 0 8px;border:0;border-bottom:.5px solid var(--dsw-alias-border-l2);background:transparent;color:var(--dsw-alias-label-tertiary);font:inherit;font-size:var(--dsh-content-font-size);font-variant-numeric:tabular-nums;text-align:left}",
			".dsh-sidechat-turn-heading:not(:disabled){cursor:pointer}",
			".dsh-sidechat-turn-heading:not(:disabled):hover,.dsh-sidechat-process>summary:hover{color:var(--dsw-alias-label-secondary)}",
			".dsh-sidechat-turn-heading[aria-expanded]:not(:has(svg))::after{content:'⌄'}",
			".dsh-sidechat-turn-heading[aria-expanded=true]:not(:has(svg))::after{transform:rotate(180deg)}",
			".dsh-sidechat-process,.dsh-sidechat-process-body{min-width:0}",
			".dsh-sidechat-process>summary{color:var(--dsw-alias-label-tertiary);font-size:var(--dsh-content-font-size);line-height:23px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;cursor:pointer}",
			".dsh-sidechat-process-disclosure,.dsh-sidechat-process-label{min-width:0;max-width:100%}",
			".dsh-sidechat-process-detail{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--dsw-alias-label-tertiary)}",
			".dsh-sidechat-process-live{display:flex;min-width:0;align-items:center;gap:6px;min-height:23px;font-size:var(--dsh-content-font-size);color:var(--dsw-alias-label-tertiary)}",
			".dsh-sidechat-process-live>svg{flex:none}",
			".dsh-sidechat-process-body{display:flex;flex-direction:column;gap:5px}",
			".dsh-sidechat-process-disclosure>.dsh-sidechat-process-body,.dsh-sidechat-process[open]>.dsh-sidechat-process-body{max-height:min(50vh,360px);overflow:auto;padding:4px 0 4px 10px}",
			".dsh-sidechat-process-content{max-height:min(45vh,280px);overflow:auto;padding:4px 8px 6px 20px}",
			".dsh-sidechat-process-context{margin:0;color:var(--dsw-alias-label-secondary);font-size:var(--dsh-content-font-size-secondary);line-height:1.5;white-space:pre-wrap;overflow-wrap:anywhere}",
			".dsh-sidechat-process-tools{margin:3px 0;padding-left:14px;color:var(--dsw-alias-label-tertiary);font-size:12px;line-height:18px;overflow-wrap:anywhere}",
			".dsh-sidechat-process-tools li+li{margin-top:3px}",
			".dsh-sidechat-process-tools li>span{color:var(--dsw-alias-label-secondary)}",
			".dsh-sidechat-note{font-size:12px;color:var(--dsw-alias-label-tertiary)}",
			".dsh-sidechat-error-row{font-size:12px;color:var(--dsw-alias-state-error-primary,var(--dsw-alias-label-secondary))}",
			// Centred, quiet empty state instead of a bare line of text.
			".dsh-sidechat-empty{margin:auto;padding:16px;max-width:280px;text-align:center;font-size:13px;line-height:20px;color:var(--dsw-alias-label-secondary)}",
			".dsh-sidechat-running{font-size:12px;color:var(--dsw-alias-label-tertiary);padding:0 2px}",
			".dsh-sidechat-queued{font-size:11px;color:var(--dsw-alias-label-secondary);margin-bottom:3px}",
			".dsh-sidechat-sent-file{font-size:12px;color:var(--dsw-alias-label-secondary);overflow-wrap:anywhere}",
			// Composer mirrors the native one: one rounded card, quiet footer row and
			// a circular send control.
			".dsh-sidechat-composer{position:relative;flex:none;display:flex;flex-direction:column;gap:6px;padding:8px 12px 12px}",
			".dsh-sidechat-card{box-sizing:border-box;display:flex;flex-direction:column;gap:4px;width:100%;padding:10px 12px 8px;border:.5px solid var(--dsw-alias-border-l2);border-radius:20px;background:var(--dsw-specific-input-major,var(--dsw-specific-menu,#fff));box-shadow:var(--dsw-elevation-panel,0 1px 2px rgba(0,0,0,.04))}",
			".dsh-sidechat-card:focus-within{border-color:var(--dsw-alias-border-l3)}",
			".dsh-sidechat-import{position:relative;padding:4px 25px 4px 6px;white-space:pre-wrap;overflow-wrap:anywhere;max-height:110px;overflow:auto;font-size:12px;background:var(--dsw-alias-interactive-bg-hover);border-radius:5px}",
			".dsh-sidechat-import blockquote{margin:3px 0;padding-left:6px;border-left:2px solid var(--dsw-alias-border-l2)}",
			".dsh-sidechat-import strong{display:block}",
			".dsh-sidechat-import button{position:absolute;right:4px;top:2px;border:0;background:none;color:inherit;cursor:pointer}",
			".dsh-sidechat-input{box-sizing:border-box;width:100%;min-height:26px;max-height:180px;padding:0;border:none;background:0 0;color:var(--dsw-alias-label-primary);font-family:inherit;font-size:14px;line-height:22px;resize:none;outline:none;overflow-y:auto}",
			".dsh-sidechat-input::placeholder{color:var(--dsw-alias-label-caption)}",
			".dsh-sidechat-composer-bar{display:flex;align-items:center;justify-content:space-between;gap:4px;min-height:28px}",
			".dsh-sidechat-composer-left{display:flex;align-items:center;gap:6px;min-width:0}",
			".dsh-sidechat-attach{flex:none;width:26px;height:26px;display:grid;place-items:center;padding:0;border:0;border-radius:50%;background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary);font-size:17px;line-height:1;cursor:pointer}",
			".dsh-sidechat-attach:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-active,var(--dsw-alias-border-l2))}",
			".dsh-sidechat-attach:disabled{opacity:.45;cursor:default}",
			".dsh-sidechat-file-list{display:flex;gap:4px;flex-wrap:wrap;max-height:92px;overflow:auto}",
			".dsh-sidechat-file{display:inline-flex;align-items:center;gap:6px;min-width:0;max-width:100%;padding:2px 6px;border:.5px solid var(--dsw-alias-border-l2);border-radius:6px;font-size:12px;color:var(--dsw-alias-label-secondary)}",
			".dsh-sidechat-file>span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
			".dsh-sidechat-file>button{padding:0 2px;border:0;background:none;color:inherit;cursor:pointer}",
			".dsh-sidechat-file>button:disabled{opacity:.45;cursor:default}",
			// Quiet host-style chips: no border, text with a caret.
			".dsh-sidechat-chip{display:inline-flex;align-items:center;gap:3px;max-width:220px;height:26px;padding:0 6px;border:none;border-radius:8px;background:0 0;color:var(--dsw-alias-label-secondary);font-size:12px;line-height:26px;cursor:pointer;overflow:hidden;white-space:nowrap}",
			".dsh-sidechat-chip>span:first-child{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
			".dsh-sidechat-chip:hover,.dsh-sidechat-chip[aria-expanded=true]{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}",
			".dsh-sidechat-chip-model{max-width:240px}",
			".dsh-sidechat-caret{flex:none;font-size:10px;color:var(--dsw-alias-label-caption)}",
			".dsh-sidechat-menu-panel{position:absolute;left:10px;right:10px;bottom:calc(100% - 6px);max-height:min(50vh,320px);overflow-y:auto;padding:6px;border:.5px solid var(--dsw-alias-border-l2);border-radius:12px;background:var(--dsw-specific-menu,#fff);box-shadow:var(--dsw-elevation-panel,0 8px 24px rgba(0,0,0,.16));z-index:30}",
			".dsh-sidechat-menu-group{padding:2px 0 4px}",
			".dsh-sidechat-menu-group-name{padding:4px 6px;font-size:11px;color:var(--dsw-alias-label-caption)}",
			".dsh-sidechat-menu-row{display:block;width:100%;text-align:left;border:none;background:0 0;border-radius:8px;padding:6px 8px;font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary);cursor:pointer}",
			".dsh-sidechat-menu-row:disabled{opacity:.5;cursor:default}",
			".dsh-sidechat-menu-row:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}",
			".dsh-sidechat-menu-row.is-current{color:var(--dsw-alias-state-business-primary);font-weight:600}",
			".dsh-sidechat-composer-right{display:flex;align-items:center;gap:4px;min-width:0;margin-left:auto}",
			".dsh-sidechat-model{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
			".dsh-sidechat-send{width:30px;height:30px;flex:none;display:grid;place-items:center;border:none;border-radius:50%;background:var(--dsw-alias-state-business-primary);color:#fff;font-size:16px;line-height:1;cursor:pointer;padding:0;transition:opacity .12s ease}",
			".dsh-sidechat-send:disabled{opacity:.4;cursor:default}",
			".dsh-sidechat-send.is-stop{background:var(--dsw-alias-label-primary);color:var(--dsw-alias-bg-base,#fff);font-size:11px}",
			".dsh-sidechat-header{height:26px;padding:0 8px;border:none;border-radius:6px;background:0 0;color:var(--dsw-alias-label-tertiary);font-size:12px;cursor:pointer}",
			".dsh-sidechat-header:hover:not(:disabled),.dsh-sidechat-header[aria-expanded=true]{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-secondary)}",
			".dsh-sidechat-header-trigger,.dsh-sidechat-header-new{display:inline-flex;align-items:center;gap:5px;white-space:nowrap}",
			".dsh-sidechat-header-trigger>span{font-size:10px}",
			".dsh-sidechat-header-new>span{width:15px;font-size:16px;line-height:1;text-align:center}",
			".dsh-sidechat-header-menu{width:min(270px,calc(100vw - 24px))}",
			".dsh-sidechat-header-thread{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:10px;width:100%}",
			".dsh-sidechat-header-thread>span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
			".dsh-sidechat-header-thread>small{font-size:11px;color:var(--dsw-alias-label-tertiary);white-space:nowrap}",
			// Codex-style forwarded side-chat bubble in the main conversation.
			".dsh-sidechat-forward{display:flex;flex-direction:column;gap:6px;max-width:640px;margin:6px auto;padding:10px 12px;border:.5px solid var(--dsw-alias-border-l2);border-radius:14px;background:var(--dsw-alias-interactive-bg-hover)}",
			".dsh-sidechat-forward-header{display:flex;align-items:center;gap:6px;font-size:12px;color:var(--dsw-alias-label-tertiary)}",
			".dsh-sidechat-forward-icon{flex:none;font-size:12px}",
			".dsh-sidechat-forward-title{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
			".dsh-sidechat-forward-body{font-size:13px;line-height:20px;color:var(--dsw-alias-label-primary)}",
			".dsh-sidechat-forward-body summary{cursor:pointer;color:var(--dsw-alias-label-tertiary);font-size:12px}",
			".dsh-sidechat-selection-actions{display:inline-flex;align-items:center;gap:4px}",
			".dsh-sidechat-selection{corner-shape:round;background:var(--dsw-alias-button-floating-fill);--dsw-elevation-stroke-color:var(--dsw-alias-border-l3);box-shadow:var(--dsw-elevation-panel);color:var(--dsw-alias-label-primary);font:var(--dsw-font-xs-13);cursor:pointer;border:none;border-radius:999px;padding:5px 10px}",
			".dsh-sidechat-selection:hover{background:var(--dsw-alias-button-floating-hover)}",
			".dsh-sidechat-root button:focus-visible,.dsh-sidechat-header:focus-visible,.dsh-sidechat-selection:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary,currentColor);outline-offset:1px}"
		].join("\n");

		function installStyles() {
			if (typeof document === "undefined") return;
			if (document.querySelector('style[data-plugin-css="dsh-sidechat/panel.css"]') !== null) return;
			const tag = document.createElement("style");
			tag.dataset.plugin = "dsh-sidechat";
			tag.dataset.pluginCss = "dsh-sidechat/panel.css";
			tag.textContent = CSS;
			document.head.appendChild(tag);
		}

		// ── plugin body ────────────────────────────────────────────────────

		const inject = ["slots", "sessions"];

		function apply(ctx) {
			installStyles();

			// Follow the host language setting; the browser language is the
			// fallback when this plugin runs without a locale service.
			ctx.effect(() => {
				try {
					const locale = ctx.get("locale");
					if (locale !== undefined && locale !== null) return attachLocale(locale);
				} catch (_error) {}
				return () => {};
			}, "dsh-sidechat: locale");

			// The tab registration waits for the native right sidebar service: the
			// slot declaration appears before the registry is provided, so waiting
			// on the slot would silently register nothing.
			ctx.effect(() => {
				if (typeof ctx.inject !== "function") return;
				return ctx.inject(["sidebarRightTabs"], (injected) => {
					const tabs = injected.get("sidebarRightTabs");
					if (tabs === undefined || typeof tabs.register !== "function") return;
					const dispose = tabs.register({
						id: IMPL,
						kind: KIND,
						multiple: true,
						keepMounted: true,
						priority: "extension",
						title: () => T.tab,
						guide: [{ order: 80, title: () => T.menu }]
					});
					return () => dispose();
				});
			}, "dsh-sidechat: tab type");

			ctx.effect(() => ctx.slots.inject("sidebar.right.pane.tab", () => ctx.slots.register({
				name: "sidebar.right.pane.tab",
				key: IMPL,
				inject: (sessionId) => ({ ctx, sessionId })
			}, (props) => react.createElement(PanelBoundary, null, react.createElement(Panel, props)))), "dsh-sidechat: panel body");

			ctx.effect(() => ctx.slots.inject("sidebar.right.pane.tab.title", () => ctx.slots.register({
				name: "sidebar.right.pane.tab.title",
				key: IMPL,
				inject: (sessionId) => ({ ctx, sessionId })
			}, TabTitle)), "dsh-sidechat: tab title");

			ctx.effect(() => registerSessionListFilter(ctx), "dsh-sidechat: session list filter");

			// Codex-style forwarded side-chat bubble: a user-text rule matches our
			// <side-chat source="…"> marker and a keyed node renders the attributed,
			// collapsible bubble in the main conversation.
			ctx.effect(() => ctx.inject?.(["uiConversation"], (scope) =>
				scope.get("uiConversation")?.userText?.register?.(forwardMarkerRule)
			), "dsh-sidechat: forward rule");

			ctx.effect(() => ctx.slots.inject("conversation.user.text.node", () => ctx.slots.register({
				name: "conversation.user.text.node",
				key: "sidechat",
				priority: 95
			}, SideChatForwardNode)), "dsh-sidechat: forward node");

			ctx.effect(() => ctx.slots.inject("conversation.session.header.utilities", () => ctx.slots.register({
				name: "conversation.session.header.utilities",
				id: "dsh-sidechat-header",
				order: 11,
				inject: (sessionId) => ({ ctx, sessionId })
			}, HeaderButton)), "dsh-sidechat: header entry");

			ctx.effect(() => ctx.inject?.(["uiConversation"], (scope) =>
				scope.get("uiConversation")?.interactions?.register?.({
					id: NS,
					onInteraction(request) {
						if (request.hasSelection && request.trigger === "selection" && !hiddenIds.has(request.sessionId)) request.open();
					}
				})
			), "dsh-sidechat: selection gesture");

			ctx.effect(() => ctx.slots.inject("conversation.chat.text-interaction", () => ctx.slots.register({
				name: "conversation.chat.text-interaction",
				key: NS,
				inject: (sessionId) => ({ ctx, sessionId })
			}, SelectionAsk)), "dsh-sidechat: selection entry");

			// DSH dispatches one selection surface and its own Quote usually wins.
			// Keep that action and add the side-chat action to the same surface.
			ctx.effect(() => wrapSlotEntries(ctx, "conversation.chat.text-interaction", (entry, Original) => {
				if (entry.options?.key !== "quote") return undefined;
				return function SelectionActions(props) {
					const sessionId = props.sessionId || currentSessionId(ctx);
					return react.createElement("span", { className: "dsh-sidechat-selection-actions" },
						react.createElement(Original, props),
						sessionId && !hiddenIds.has(sessionId) ? react.createElement(SelectionAsk, { ...props, ctx, sessionId }) : null
					);
				};
			}), "dsh-sidechat: native quote surface");

			ctx.effect(() => ctx.inject?.(["commandUi"], (scope) => scope.get("commandUi")?.register?.({
				name: "side",
				label: () => T.headerTitle,
				available: ({ sessionId }) => Boolean(sessionId) && !hiddenIds.has(sessionId) && sidebarOf(ctx) !== undefined,
				ui: { kind: "action", run: ({ sessionId }) => { openSideChat(ctx, sessionId, "", "", undefined, true); } }
			})), "dsh-sidechat: slash command");

			ctx.effect(() => ctx.inject?.(["shortcuts"], (scope) => {
				const binding = { code: "KeyS", modifiers: ["primary", "alt"] };
				return scope.get("shortcuts")?.register?.({
					id: "dsh-sidechat.open",
					label: () => T.headerTitle,
					aliases: ["side chat"],
					defaults: {
						"desktop:macos": binding, "desktop:windows": binding, "desktop:linux": binding,
						"web:macos": binding, "web:windows": binding
					},
					regions: ["page", "editable"],
					modals: [],
					resolve: () => {
						const parentId = currentSessionId(ctx);
						return parentId && !hiddenIds.has(parentId)
							? { status: "handled", run: () => { openSideChat(ctx, parentId); } }
							: { status: "pass" };
					}
				});
			}), "dsh-sidechat: shortcut");

			// Imperative face for sibling plugins (dsh-quote-cards): open a side
			// thread for the current session with an optional draft.
			ctx.effect(() => {
				try {
					return ctx.provide?.("sideChat", {
						open(parentId, draft) {
							return openSideChat(ctx, parentId, typeof draft === "string" ? draft : "", "", undefined, true);
						}
					});
				} catch (error) {
					console.warn("[dsh-sidechat] sideChat service unavailable:", error);
					return () => {};
				}
			}, "dsh-sidechat: service");
		}

		exports.apply = apply;
		exports.inject = inject;
		exports.__test = {
			assistantText,
			baselineOf,
			lastSideReply,
			quoteSelection,
			parseQuoteCardDraft,
			topicOf,
			sideTitleOf,
			seedHashOf,
			sessionInput,
			readThread,
			writeThread,
			visibleSessionList,
			hideSession,
			showSession,
			beginListWindow,
			visibilitySnapshot,
			registerSessionListFilter,
			openSideChat,
			threadLabel,
			relativeTime,
			threadRequestFor: (parentId) => threadRequests.get(parentId) ?? null,
			forkBoundaryOf,
			lastSeqOf,
			sideRows,
			inheritedCountOf,
			diagnosticsOf,
			sessionReadings,
			stripRuntimeNoise,
			modelFace,
			permissionFace,
			permissionValueOf,
			loadModelCatalog,
			loadPermissionCatalog,
			selectSideModel,
			selectPermission,
			sessionEvents,
			stableSessionEvents,
			inheritedMarkerIndex,
			removeInheritedInboxEntries,
			rowsFromEvents,
			eventTranscript,
			transcriptGroups,
			completedProcessLabel,
			processSummary,
			queuedSideRows,
			sideActivity,
			uploadSideFiles,
			sideDiscussion,
			forwardMarkerRule,
			escapeForward,
			forkCutOf,
			forkPrefixOf,
			isInheritedNode,
			clearAllSideChatData,
			readThreadList,
			upsertThread,
			recoverThreads,
			threadTopic,
			sessionTitleOf,
			threadTitleOf,
			effectiveHostTitle,
			lastTurnOf,
			syncModel,
			resetVisibility() {
				hiddenIds = new Set();
				pendingLists = [];
			},
			/** Test-only: drop the attached locale so the fallback path is testable. */
			resetLocale() {
				localeService = undefined;
				translateChat = undefined;
				dictionary = en;
				dictionaryLocale = "";
			}
		};
		return module.exports;
	}
});
