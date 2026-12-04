# dsh-system-monitor

A live system resource monitor for the [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) Web GUI — built for people who run local LLMs and want to keep an eye on their hardware without leaving the chat.

Renders CPU load, RAM, and per-GPU VRAM / temperature / utilization / power in an ASCII-terminal aesthetic, across four surfaces:

- **System Monitor tab** — a framed, scanline panel with CPU → RAM → GPU sections, 22-cell block meters, a five-step color scale, and a live timestamp.
- **Sidebar strip** — an always-visible compact readout above the sidebar footer: CPU/RAM load bars and per-GPU VRAM + temperature rows.
- **Composer pill** — a compact stats chip docked beside the token count in the composer.
- **`system_stats` agent tool** — any session can query machine stats on demand (with optional refresh), so the agent can reason about resource pressure.

The GPU that drives your displays gets a green `DISPLAY` badge.

![System Monitor panel](assets/panel.png)

## Install

Requires DSH >= 0.2.0.

```bash
# from GitHub (no build step — installs instantly)
dsh plugin add github:AnthonyMura/dsh-system-monitor
```

Then refresh the Web GUI (Ctrl+Shift+R). The System Monitor tab appears in the sidebar, and the strip and composer pill mount automatically.

## What it shows

| Metric | Source | Notes |
|---|---|---|
| CPU load % | PowerShell `Win32_Processor` (CIM) | Utilization, averaged across cores |
| CPU model / cores / threads / clock | `Win32_Processor` | Shown in the tab header row |
| RAM used / total / free | `Win32_OperatingSystem` | Load bar with free-space sub-line |
| GPU VRAM used / total | `nvidia-smi` | Per GPU |
| GPU temperature | `nvidia-smi` | Per GPU |
| GPU utilization / power draw | `nvidia-smi` | Per GPU |
| Display-active flag | `nvidia-smi` | Marks the GPU wired to your monitors |

Color scales (shared by every surface):

- **Load** — blue < 25%, green < 60%, yellow < 80%, orange < 90%, red ≥ 90%.
- **Temperature** — blue < 45 °C, green < 65 °C, yellow < 75 °C, orange < 85 °C, red ≥ 85 °C.

## Notes

- CPU temperature is not reported — it is not reliably available on Windows without extra drivers or admin access. GPU temperatures come from `nvidia-smi`.
- GPU metrics require NVIDIA drivers. Without them the plugin degrades gracefully: CPU and RAM still show, the GPU section simply stays offline.
- The `system_stats` tool is available to any session and returns the same payload as the UI, so an agent can check resource pressure mid-task.

## How it works

- `index.js` registers a host-side `GET /api/system-monitor/stats` route that samples PowerShell/CIM and `nvidia-smi` and returns one JSON snapshot.
- `client.js` registers the web bundle: the tab panel, the sidebar strip, and the composer pill, all polling the route every 3 seconds, plus the `system_stats` agent tool.
- No build step, no dependencies — plain ESM loaded by DSH's client module loader.

## Files

| File | Role |
|---|---|
| `index.js` | Host service: metrics collection + HTTP route |
| `client.js` | Web bundle: tab panel, sidebar strip, composer pill, agent tool |
| `cordis.patch.yml` | Bundle patch that inserts the service |
| `locale/en.json` | English UI strings |
| `icon.svg` | Tab icon |

## License

MIT
