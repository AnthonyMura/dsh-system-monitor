window.__ModuleLoader__.load({
	id: "dsh-system-monitor",
	factory: (require) => {
		var module = { exports: {} };
		var exports = module.exports;
		Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
		let react = require("react");

		const h = react.createElement;
		const PANEL_ID = "system-monitor";
		const POLL_MS = 3000;
		const API_PATH = "/api/system-monitor/stats";

		const STRIP_MONO = "ui-monospace, 'Cascadia Mono', Consolas, 'SF Mono', Menlo, monospace";
		const SCANLINES = "repeating-linear-gradient(0deg, rgba(127,127,127,0.05) 0 1px, transparent 1px 3px)";

		/* ---------- styles (inline, theme-safe: inherit colors) ---------- */
		const pageStyle = {
			display: "flex", flexDirection: "column", gap: 12,
			padding: "14px 16px 12px", boxSizing: "border-box",
			fontFamily: STRIP_MONO, fontSize: 13, color: "inherit",
			fontVariantNumeric: "tabular-nums",
			border: "1px solid rgba(127,127,127,0.35)",
			borderRadius: "var(--dsw-radius-panel, 6px)",
			background: SCANLINES + ", rgba(127,127,127,0.06)"
		};
		const headerStyle = { display: "flex", alignItems: "center", gap: 8, letterSpacing: "1px" };
		const metaStyle = { fontSize: 11.5, opacity: 0.65 };
		const warnStyle = {
			padding: "8px 10px", borderRadius: "var(--dsw-radius-panel, 6px)", fontSize: 12,
			border: "1px solid rgba(248, 81, 73, 0.4)", background: "rgba(248, 81, 73, 0.08)"
		};
		const sectionStyle = {
			padding: "10px 12px",
			border: "1px solid rgba(127,127,127,0.3)",
			borderRadius: "var(--dsw-radius-panel, 6px)",
			background: SCANLINES + ", rgba(127,127,127,0.05)"
		};
		const footStyle = { marginTop: 2, fontSize: 11, opacity: 0.5 };
		const pillAnchorStyle = {
			display: "inline-flex", alignItems: "center", minWidth: 0,
			fontSize: "calc(var(--dsh-content-font-size-secondary, 13px) - 1px)",
			lineHeight: "calc(20px + var(--dsh-content-font-delta-secondary, 0px))"
		};
		const pillStyle = {
			display: "inline-flex", alignItems: "center", gap: 6, boxSizing: "border-box",
			maxWidth: "100%", padding: "1px 8px", border: "none",
			borderRadius: "var(--dsw-radius-sm, 6px)", background: "transparent",
			color: "var(--dsw-alias-label-tertiary, inherit)", font: "inherit",
			fontVariantNumeric: "tabular-nums", lineHeight: "inherit",
			whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis"
		};

		/* ---------- helpers ---------- */
		function clampPct(v) {
			if (typeof v !== "number" || !isFinite(v)) return 0;
			return Math.max(0, Math.min(100, v));
		}
		function fmtGB(mb) {
			if (typeof mb !== "number" || !isFinite(mb)) return "?";
			return (mb / 1024).toFixed(1) + " GB";
		}
		function fmtMiB(mb) {
			if (typeof mb !== "number" || !isFinite(mb)) return "?";
			return Math.round(mb).toLocaleString() + " MiB";
		}
		/* shared color scales (panel cards + sidebar strip) */
		const CLR_BLUE = "#58a6ff";
		const CLR_GREEN = "#3fb950";
		const CLR_YELLOW = "#d29922";
		const CLR_ORANGE = "#f0883e";
		const CLR_RED = "#f85149";
		const CLR_DIM = "rgba(127,127,127,0.7)";
		function loadColor(pct) {
			if (typeof pct !== "number" || !isFinite(pct)) return CLR_DIM;
			if (pct < 25) return CLR_BLUE;
			if (pct < 60) return CLR_GREEN;
			if (pct < 80) return CLR_YELLOW;
			if (pct < 90) return CLR_ORANGE;
			return CLR_RED;
		}
		function tempColor(c) {
			if (typeof c !== "number" || !isFinite(c)) return "rgba(127,127,127,0.8)";
			if (c < 45) return CLR_BLUE;
			if (c < 65) return CLR_GREEN;
			if (c < 75) return CLR_YELLOW;
			if (c < 85) return CLR_ORANGE;
			return CLR_RED;
		}
		function cpuSub(cpu) {
			if (!cpu) return "n/a";
			const parts = [];
			if (cpu.name) parts.push(cpu.name);
			if (cpu.cores) parts.push(cpu.cores + " cores / " + (cpu.threads || cpu.cores) + " threads");
			if (cpu.maxClockMHz) parts.push((cpu.maxClockMHz / 1000).toFixed(1) + " GHz");
			if (parts.length === 0) parts.push("all cores, averaged");
			return parts.join(" \u00b7 ");
		}
		function gpuSub(g) {
			const parts = [];
			if (typeof g.tempC === "number" && isFinite(g.tempC)) {
				parts.push(h("span", { key: "t", style: { color: tempColor(g.tempC), fontWeight: 700 } }, g.tempC.toFixed(0) + "\u00b0C"));
			}
			if (typeof g.utilPct === "number" && isFinite(g.utilPct)) {
				parts.push(h("span", { key: "u", style: { color: loadColor(g.utilPct) } }, "util " + g.utilPct + "%"));
			}
			if (typeof g.powerW === "number" && isFinite(g.powerW)) {
				parts.push(h("span", { key: "p" }, g.powerW.toFixed(1) + " W"));
			}
			if (typeof g.vramUsedMB === "number" && typeof g.vramTotalMB === "number" && g.vramTotalMB > 0) {
				parts.push(h("span", { key: "v" }, (g.vramUsedMB / 1024).toFixed(1) + "/" + (g.vramTotalMB / 1024).toFixed(1) + "G"));
			}
			if (parts.length === 0) return "n/a";
			const row = [];
			parts.forEach((part, i) => {
				if (i) row.push(h("span", { key: "s" + i, style: { opacity: 0.35 } }, "\u00b7"));
				row.push(part);
			});
			return h("div", { style: { display: "flex", alignItems: "center", gap: 5, flexWrap: "wrap", fontVariantNumeric: "tabular-nums" } }, row);
		}

		/* ---------- presentational pieces (same terminal look as the sidebar strip) ---------- */
		const PULSE_STYLE_ID = "dsh-system-monitor-strip-style";
		function ensurePulseStyle() {
			if (typeof document === "undefined" || document.getElementById(PULSE_STYLE_ID)) return null;
			const el = document.createElement("style");
			el.id = PULSE_STYLE_ID;
			el.textContent = "@keyframes dsh-sysmon-pulse{0%,100%{opacity:.25}50%{opacity:1}}";
			document.head.appendChild(el);
			return el;
		}
		function BlockMeter({ pct, color, cells = 22 }) {
			const p = clampPct(pct);
			const n = Math.max(0, Math.min(cells, Math.round((p / 100) * cells)));
			return h("span", { style: { fontSize: 12, lineHeight: 1, whiteSpace: "nowrap" } },
				h("span", { style: { color: color || CLR_GREEN } }, "\u2588".repeat(n)),
				h("span", { style: { opacity: 0.22 } }, "\u2591".repeat(cells - n)));
		}
		function Section({ label, badge, meta, value, valueColor, pct, sub }) {
			return h("div", { style: sectionStyle },
				h("div", { style: { display: "flex", alignItems: "center", gap: 8, marginBottom: 8 } },
					h("span", { style: { fontWeight: 700, fontSize: 11.5, letterSpacing: "1.2px", opacity: 0.85 } }, label),
					badge ? h("span", {
						style: {
							fontSize: 9, fontWeight: 700, letterSpacing: "1px", color: CLR_GREEN,
							border: "1px solid rgba(63,185,80,0.55)", borderRadius: "var(--dsw-radius-sm, 4px)",
							padding: "0 5px", lineHeight: "15px", whiteSpace: "nowrap"
						}
					}, badge) : null,
					h("span", { style: { flex: 1, borderTop: "1px dashed rgba(127,127,127,0.35)" } }),
					meta ? h("span", {
						style: {
							fontSize: 11, opacity: 0.55, whiteSpace: "nowrap", overflow: "hidden",
							textOverflow: "ellipsis", maxWidth: "45%"
						},
						title: meta
					}, meta) : null),
				h("div", { style: { display: "flex", alignItems: "baseline", gap: 12, flexWrap: "wrap" } },
					h("span", { style: { fontSize: 22, fontWeight: 700, lineHeight: 1, color: valueColor || "inherit", minWidth: "3.4ch" } }, value),
					pct != null ? h(BlockMeter, { pct, color: valueColor }) : null),
				sub ? h("div", { style: { marginTop: 7, fontSize: 11.5, opacity: 0.7 } }, sub) : null);
		}

		/* ---------- main panel ---------- */
		function SystemMonitorPanel() {
			const [snap, setSnap] = react.useState(null);
			const [err, setErr] = react.useState(null);

			react.useEffect(() => {
				let stopped = false;
				async function tick() {
					try {
						const r = await fetch(API_PATH, { cache: "no-store" });
						if (!r.ok) throw new Error("HTTP " + r.status);
						const j = await r.json();
						if (!stopped) { setSnap(j); setErr(null); }
					} catch (e) {
						if (!stopped) setErr(String((e && e.message) || e));
					}
				}
				tick();
				const id = setInterval(tick, POLL_MS);
				return () => { stopped = true; clearInterval(id); };
			}, []);

			react.useEffect(() => { ensurePulseStyle(); }, []);

			const ok = !!(snap && snap.ok === true);
			const gpus = ok ? (Array.isArray(snap.gpus) ? snap.gpus : []) : [];
			const cpu = ok && snap.cpu ? snap.cpu : {};
			const cpuPct = typeof cpu.loadPct === "number" && isFinite(cpu.loadPct) ? cpu.loadPct : null;
			const ram = ok && snap.ram ? snap.ram : null;
			const ramPct = ram && typeof ram.usedMB === "number" && ram.totalMB > 0
				? (typeof ram.usedPct === "number" && isFinite(ram.usedPct) ? ram.usedPct : (ram.usedMB / ram.totalMB) * 100)
				: null;

			const dotColor = err ? CLR_RED : ok ? CLR_GREEN : CLR_YELLOW;
			const statusText = err
				? "offline"
				: ok
					? "live \u00b7 " + new Date(snap.at || Date.now()).toLocaleTimeString([], { hour12: false })
					: "collecting\u2026";

			return h("div", { style: pageStyle },
					h("div", { style: headerStyle },
						h("span", { style: { fontWeight: 700, fontSize: 12.5 } }, "SYS MONITOR"),
						h("span", { style: { flex: 1, borderTop: "1px dashed rgba(127,127,127,0.4)" } }),
						h("span", {
							style: {
								fontSize: 9, color: dotColor,
								animation: ok ? "dsh-sysmon-pulse 2s ease-in-out infinite" : "none"
							}
						}, "\u25cf"),
						h("span", { style: { fontSize: 10.5, opacity: 0.6, letterSpacing: 0 } }, statusText)),
					err ? h("div", { style: warnStyle }, "cannot reach the monitor endpoint: " + err) : null,
					ok ? h(Section, {
						label: "CPU",
						meta: cpu.name || null,
						value: cpuPct != null ? cpuPct + "%" : "n/a",
						valueColor: loadColor(cpuPct),
						pct: cpuPct,
						sub: cpuSub(cpu)
					}) : null,
					ok && ram ? h(Section, {
						label: "RAM",
						meta: (ram.usedMB / 1024).toFixed(1) + "/" + (ram.totalMB / 1024).toFixed(1) + "G",
						value: Math.round(ramPct) + "%",
						valueColor: loadColor(ramPct),
						pct: ramPct,
						sub: fmtGB(ram.freeMB) + " free"
					}) : null,
					ok ? gpus.map((g) => {
						const vramPct = g.vramTotalMB > 0 ? (g.vramUsedMB / g.vramTotalMB) * 100 : null;
						return h(Section, {
							key: g.index,
							label: "GPU " + g.index,
							badge: g.displayActive ? "DISPLAY" : undefined,
							meta: g.name || null,
							value: vramPct == null ? "n/a" : Math.round(vramPct) + "%",
							valueColor: loadColor(vramPct),
							pct: vramPct,
							sub: gpuSub(g)
						});
					}) : null,
					ok && gpus.length === 0 ? h("div", { style: warnStyle }, "no NVIDIA GPUs detected (nvidia-smi unavailable).") : null,
					h("div", { style: footStyle }, "// CPU temperature is not reported \u2014 it is not reliably available on Windows. The DISPLAY badge marks the GPU connected to your displays."));
		}

		/* ---------- always-on composer pill (sits with the token-count pills) ---------- */
		function SystemMonitorPill() {
			const [snap, setSnap] = react.useState(null);

			react.useEffect(() => {
				let stopped = false;
				async function tick() {
					try {
						const r = await fetch(API_PATH, { cache: "no-store" });
						if (!r.ok) return;
						const j = await r.json();
						if (!stopped && j && j.ok === true) setSnap(j);
					} catch {}
				}
				tick();
				const id = setInterval(tick, POLL_MS);
				return () => { stopped = true; clearInterval(id); };
			}, []);

			if (!snap) return h("span", { style: pillAnchorStyle }, h("span", { style: pillStyle }, "system: \u2026"));
			const parts = [];
			if (snap.cpu && typeof snap.cpu.loadPct === "number") parts.push("CPU " + snap.cpu.loadPct + "%");
			if (snap.ram && typeof snap.ram.usedMB === "number") {
				parts.push("RAM " + (snap.ram.usedMB / 1024).toFixed(1) + "/" + (snap.ram.totalMB / 1024).toFixed(1) + "G");
			}
			for (const g of (Array.isArray(snap.gpus) ? snap.gpus : [])) {
				parts.push("G" + g.index + " " + Math.round((g.vramUsedMB || 0) / 1024) + "/" + Math.round((g.vramTotalMB || 0) / 1024) + "G" +
					(typeof g.tempC === "number" && isFinite(g.tempC) ? " " + Math.round(g.tempC) + "\u00b0" : ""));
			}
			const text = parts.length ? parts.join(" \u00b7 ") : "system: idle";
			return h("span", { style: pillAnchorStyle, title: "System Monitor (live)" },
				h("span", { style: pillStyle }, text));
		}

		/* ---------- sidebar icon (shell owns the row; we draw only the glyph) ---------- */
		function SystemMonitorIcon({ size = 16 }) {
			return h("svg", {
				width: size, height: size, viewBox: "0 0 16 16",
				fill: "none", stroke: "currentColor", strokeWidth: 1.3,
				strokeLinecap: "round", strokeLinejoin: "round",
				"data-dsh-panel-entry": PANEL_ID, "aria-hidden": true
			},
				h("rect", { x: 1.5, y: 2.5, width: 13, height: 9.5, rx: 1.5 }),
				h("path", { d: "M4 7.5h1.2l1-2 1.6 4 1-2H12" }),
				h("path", { d: "M6.5 12v1.5M9.5 12v1.5M5 13.5h6" }));
		}

		/* ---------- sidebar strip ----------
		   ASCII-terminal stats block pinned above the sidebar footer row.
		   The shell exposes no slot between the workspace tree and the footer
		   row (sidebar.workspaces is single/owned by the tree; footer.action is
		   a horizontal row), so this block is DOM-attached there — the same
		   technique the ascetic theme uses for its own chrome. It re-attaches
		   itself after React re-renders and hides when collapsed.
		   Look: monospace, block-meter bars, per-metric colors, subtle CRT
		   scanlines; corner radius follows the theme (--dsw-radius-panel), so
		   the ascetic theme renders it square and sharp. */
		function mountSidebarStrip() {
			if (typeof document === "undefined") return () => {};
			const node = document.createElement("div");
			node.setAttribute("data-system-monitor", "sidebar-strip");
			node.style.cssText =
				"margin:6px 8px 2px;padding:6px 9px 5px;" +
				"border:1px solid rgba(127,127,127,0.35);" +
				"border-radius:var(--dsw-radius-panel, 6px);" +
				"background:repeating-linear-gradient(0deg, rgba(127,127,127,0.05) 0 1px, transparent 1px 3px), rgba(127,127,127,0.07);" +
				"font-family:" + STRIP_MONO + ";" +
				"font-size:10.5px;line-height:1.6;" +
				"font-variant-numeric:tabular-nums;" +
				"overflow:hidden;";
			/* header: SYS MONITOR ─────── ● */
			const head = document.createElement("div");
			head.style.cssText = "display:flex;align-items:center;gap:6px;margin-bottom:2px;letter-spacing:1px;";
			const headTitle = document.createElement("span");
			headTitle.textContent = "SYS MONITOR";
			headTitle.style.cssText = "font-weight:700;opacity:.8;";
			const headRule = document.createElement("span");
			headRule.style.cssText = "flex:1;border-top:1px dashed rgba(127,127,127,0.4);";
			const dot = document.createElement("span");
			dot.textContent = "\u25cf";
			dot.style.cssText = "font-size:8px;color:" + CLR_GREEN + ";animation:dsh-sysmon-pulse 2s ease-in-out infinite;";
			head.append(headTitle, headRule, dot);
			/* body rows + footer */
			const body = document.createElement("div");
			const footRow = document.createElement("div");
			footRow.style.cssText = "margin-top:2px;opacity:.6;font-size:9.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;";
			footRow.textContent = "connecting\u2026";
			node.append(head, body, footRow);
			/* keyframes for the live dot (shared with the panel; removed on dispose) */
			const addedStyle = !document.getElementById(PULSE_STYLE_ID);
			const styleEl = addedStyle ? ensurePulseStyle() : null;
			/* one meter row: LABEL VALUE ████░░░░ detail */
			function row(label, valueText, valueColor, pct, barColor, detail, title) {
				const r = document.createElement("div");
				r.style.cssText = "display:flex;align-items:baseline;gap:6px;white-space:nowrap;";
				if (title) r.title = title;
				const lab = document.createElement("span");
				lab.textContent = label;
				lab.style.cssText = "min-width:4ch;opacity:.55;";
				const val = document.createElement("span");
				val.textContent = valueText;
				val.style.cssText = "min-width:5ch;text-align:right;color:" + valueColor + ";";
				const bar = document.createElement("span");
				const n = typeof pct === "number" && isFinite(pct)
					? Math.max(0, Math.min(10, Math.round((pct / 100) * 10))) : 0;
				const fill = document.createElement("span");
				fill.textContent = "\u2588".repeat(n);
				fill.style.color = barColor;
				const rest = document.createElement("span");
				rest.textContent = "\u2591".repeat(10 - n);
				rest.style.opacity = ".3";
				bar.append(fill, rest);
				const det = document.createElement("span");
				det.style.opacity = ".65";
				if (typeof detail === "string") {
					det.textContent = detail;
				} else {
					for (const seg of detail) {
						const sp = document.createElement("span");
						sp.textContent = seg.t;
						if (seg.c) sp.style.color = seg.c;
						det.appendChild(sp);
					}
				}
				r.append(lab, val, bar, det);
				return r;
			}
			function update(s) {
				body.replaceChildren();
				if (!s || s.ok !== true) {
					dot.style.color = CLR_RED;
					dot.style.animation = "none";
					footRow.textContent = "offline";
					footRow.style.color = CLR_RED;
					footRow.style.opacity = ".8";
					body.appendChild(row("SYS", "--", CLR_DIM, 0, CLR_DIM, "signal lost", ""));
					return;
				}
				dot.style.color = CLR_GREEN;
				dot.style.animation = "";
				footRow.style.color = "";
				footRow.style.opacity = "";
				/* CPU */
				const cpu = s.cpu || {};
				const cpuPct = typeof cpu.loadPct === "number" && isFinite(cpu.loadPct) ? cpu.loadPct : null;
				const cpuTitle = [cpu.name, cpu.cores ? cpu.cores + "C/" + cpu.threads + "T" : null].filter(Boolean).join(" \u00b7 ");
				body.appendChild(row(
					"CPU",
					cpuPct == null ? "n/a" : cpuPct + "%",
					loadColor(cpuPct),
					cpuPct == null ? 0 : cpuPct,
					loadColor(cpuPct),
					typeof cpu.maxClockMHz === "number" && cpu.maxClockMHz > 0 ? (cpu.maxClockMHz / 1000).toFixed(1) + "GHz" : "",
					cpuTitle
				));
				/* RAM */
				const ram = s.ram;
				if (ram && typeof ram.usedMB === "number" && typeof ram.totalMB === "number" && ram.totalMB > 0) {
					const pct = typeof ram.usedPct === "number" && isFinite(ram.usedPct)
						? ram.usedPct : (ram.usedMB / ram.totalMB) * 100;
					body.appendChild(row(
						"RAM",
						Math.round(pct) + "%",
						loadColor(pct),
						pct,
						loadColor(pct),
						(ram.usedMB / 1024).toFixed(1) + "/" + (ram.totalMB / 1024).toFixed(1) + "G",
						typeof ram.freeMB === "number" ? (ram.freeMB / 1024).toFixed(1) + "G free" : ""
					));
				} else {
					body.appendChild(row("RAM", "n/a", CLR_DIM, 0, CLR_DIM, "no data", ""));
				}
				/* GPUs: value + bar = VRAM use, temperature colored in the detail */
				const gpus = Array.isArray(s.gpus) ? s.gpus : [];
				for (const g of gpus) {
					const vramPct = g.vramTotalMB > 0 ? (g.vramUsedMB / g.vramTotalMB) * 100 : 0;
					const t = typeof g.tempC === "number" && isFinite(g.tempC) ? g.tempC : null;
					const title = [
						g.name,
						typeof g.utilPct === "number" ? "util " + g.utilPct + "%" : null,
						typeof g.powerW === "number" ? g.powerW.toFixed(1) + "W" : null,
						g.displayActive ? "drives display" : null
					].filter(Boolean).join(" \u00b7 ");
					const detail = [];
					if (t != null) {
						detail.push({ t: t.toFixed(0) + "\u00b0", c: tempColor(t) }, { t: " \u00b7 " });
					}
					detail.push({ t: (g.vramUsedMB / 1024).toFixed(1) + "/" + (g.vramTotalMB / 1024).toFixed(1) + "G" + (g.displayActive ? "*" : "") });
					body.appendChild(row(
						"G" + g.index,
						Math.round(vramPct) + "%",
						loadColor(vramPct),
						vramPct,
						loadColor(vramPct),
						detail,
						title
					));
				}
				footRow.textContent = "ok \u00b7 " + new Date().toLocaleTimeString([], { hour12: false });
			}
			let disposed = false, pending = 0, timer = 0, observer = null;
			function host() {
				const col = document.querySelector('[class*="_sidebarCol"]');
				const foot = (col && col.querySelector('[class*="_footArea"]')) || document.querySelector('[class*="_footArea"]');
				return foot && foot.parentElement ? { parent: foot.parentElement, foot, col } : null;
			}
			function mount() {
				if (disposed) return;
				const loc = host();
				if (!loc) return;
				const cls = String(loc.parent.className || "") + " " + String((loc.col && loc.col.className) || "");
				node.style.display = cls.indexOf("collapsed") !== -1 ? "none" : "";
				if (node.parentElement !== loc.parent || node.nextSibling !== loc.foot) {
					loc.parent.insertBefore(node, loc.foot);
				}
			}
			function schedule() {
				if (disposed || pending) return;
				pending = setTimeout(() => { pending = 0; mount(); }, 250);
			}
			async function tick() {
				if (disposed) return;
				try {
					const r = await fetch(API_PATH, { cache: "no-store" });
					if (!r.ok) throw new Error("HTTP " + r.status);
					update(await r.json());
				} catch {
					update(null);
				}
				mount();
			}
			if (typeof MutationObserver === "function") {
				observer = new MutationObserver(schedule);
				observer.observe(document.body, { childList: true, subtree: true });
			}
			mount();
			tick();
			timer = setInterval(tick, POLL_MS);
			return () => {
				disposed = true;
				clearInterval(timer);
				if (pending) clearTimeout(pending);
				if (observer) observer.disconnect();
				if (node.parentElement) node.parentElement.removeChild(node);
				if (addedStyle && styleEl && styleEl.parentElement) styleEl.parentElement.removeChild(styleEl);
			};
		}

		/* ---------- plugin entry ---------- */
		function apply(ctx) {
			const slots = ctx && ctx.slots;
			if (!slots || typeof slots.inject !== "function") return;
			const disposers = [];
			disposers.push(slots.inject("sidebar.panellist", () => slots.register({
				name: "sidebar.panellist",
				id: PANEL_ID,
				order: 30,
				label: () => "System Monitor"
			}, SystemMonitorIcon)));
			disposers.push(slots.inject("main", () => slots.register({
				name: "main",
				key: PANEL_ID
			}, SystemMonitorPanel)));
			disposers.push(slots.inject("conversation.composer.dock", () => slots.register({
				name: "conversation.composer.dock",
				id: "system-monitor",
				order: 2
			}, SystemMonitorPill)));
			disposers.push(mountSidebarStrip());
			if (typeof ctx.effect === "function") {
				ctx.effect(() => () => {
					for (const d of disposers.splice(0)) {
						try { if (typeof d === "function") d(); } catch {}
					}
				}, "system-monitor: panel seats");
			}
		}

		exports.inject = ["slots"];
		exports.apply = apply;
		return module.exports;
	}
});
