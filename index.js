/**
 * dsh-system-monitor — node half.
 *
 * Samples this machine's resource usage every few seconds with ONE PowerShell
 * process per tick (RAM + CPU load via CIM, per-GPU stats via nvidia-smi),
 * keeps the latest snapshot in memory and exposes it through:
 *
 *   - GET /api/system-monitor/stats   (consumed by the Web GUI panel)
 *   - the `system_stats` agent tool  (model-facing)
 *
 * CPU temperature is intentionally not reported: it is not reliably available
 * on Windows without third-party services.
 */
import { spawn } from 'node:child_process'

export const name = 'dsh-system-monitor'
export const inject = ['tools', 'webServer']

const POLL_MS = 3000
const PS_TIMEOUT_MS = 12000
const API_PATH = '/api/system-monitor/stats'

/**
 * One PowerShell process per sample: RAM + CPU load + all NVIDIA GPUs.
 * Emitted as a compact JSON object; the -EncodedCommand form keeps every
 * quoting edge case out of the process boundary.
 */
export const PS_SCRIPT = [
  "$ErrorActionPreference = 'SilentlyContinue'",
  "$ProgressPreference = 'SilentlyContinue'",
  "$os = Get-CimInstance Win32_OperatingSystem",
  "$cpus = @(Get-CimInstance Win32_Processor)",
  "$cpu0 = if ($cpus.Count -gt 0) { $cpus[0] } else { $null }",
  "$cpuAvg = if ($cpus.Count -gt 0) { ($cpus | Measure-Object -Property LoadPercentage -Average).Average } else { $null }",
  "$gpus = @()",
  "$smiExe = (Get-Command nvidia-smi -ErrorAction SilentlyContinue).Source",
  "if (-not $smiExe) { foreach ($c in @(\"$env:SystemRoot\\System32\\nvidia-smi.exe\", \"$env:ProgramFiles\\NVIDIA Corporation\\NVSMI\\nvidia-smi.exe\")) { if (Test-Path $c) { $smiExe = $c; break } } }",
  "if ($smiExe) {",
  "  $smi = & $smiExe --query-gpu=index,name,memory.used,memory.total,temperature.gpu,utilization.gpu,power.draw,display_active --format=csv,noheader,nounits 2>$null",
  "  if ($LASTEXITCODE -eq 0) {",
  "    foreach ($line in $smi) {",
  "      $p = $line -split ',\\s*'",
  "      if ($p.Count -ge 8) {",
  "        $gpus += [pscustomobject]@{ index=[int]$p[0]; name=$p[1].Trim(); memUsedMB=[double]$p[2]; memTotalMB=[double]$p[3]; tempC=[double]$p[4]; utilPct=[double]$p[5]; powerW=[double]$p[6]; displayActive=($p[7].Trim() -eq 'Enabled') }",
  "      }",
  "    }",
  "  }",
  "}",
  "[pscustomobject]@{ totalKB=[long]$os.TotalVisibleMemorySize; freeKB=[long]$os.FreePhysicalMemory; cpuLoad=if ($null -ne $cpuAvg) { [int]$cpuAvg } else { $null }; cpuName=if ($cpu0 -and $cpu0.Name) { $cpu0.Name.Trim() } else { $null }; cpuCores=if ($cpu0 -and $cpu0.NumberOfCores) { [int]$cpu0.NumberOfCores } else { $null }; cpuThreads=if ($cpu0 -and $cpu0.NumberOfLogicalProcessors) { [int]$cpu0.NumberOfLogicalProcessors } else { $null }; cpuMHz=if ($cpu0 -and $cpu0.MaxClockSpeed) { [int]$cpu0.MaxClockSpeed } else { $null }; gpus=$gpus } | ConvertTo-Json -Compress -Depth 4"
].join("\n")

function runPowerShell(script) {
  return new Promise((resolve, reject) => {
    const encoded = Buffer.from(script, 'utf16le').toString('base64')
    const child = spawn(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded],
      { windowsHide: true }
    )
    let stdout = ''
    let stderr = ''
    const timer = setTimeout(() => { try { child.kill() } catch {} }, PS_TIMEOUT_MS)
    child.stdout.on('data', (d) => { stdout += d })
    child.stderr.on('data', (d) => { stderr += d })
    child.on('error', (err) => { clearTimeout(timer); reject(err) })
    child.on('close', (code) => {
      clearTimeout(timer)
      if (code !== 0) {
        reject(new Error('powershell exited ' + code + ': ' + (stderr || stdout).slice(0, 300)))
      } else {
        resolve(stdout.trim())
      }
    })
  })
}

/** In-memory snapshot store with in-flight dedupe. */
function createCollector() {
  let latest = null
  let inFlight = null

  async function collect() {
    if (inFlight) return inFlight
    inFlight = (async () => {
      try {
        const raw = await runPowerShell(PS_SCRIPT)
        const data = JSON.parse(raw)
        const totalMB = Math.round((Number(data.totalKB) || 0) / 1024)
        const freeMB = Math.round((Number(data.freeKB) || 0) / 1024)
        const usedMB = Math.max(0, totalMB - freeMB)
        const snap = {
          ok: true,
          at: new Date().toISOString(),
          ram: {
            totalMB,
            usedMB,
            freeMB,
            usedPct: totalMB > 0 ? Math.round((usedMB / totalMB) * 1000) / 10 : 0
          },
          gpus: Array.isArray(data.gpus)
            ? data.gpus.map((g) => ({
                index: Number(g.index),
                name: String(g.name || 'GPU'),
                vramUsedMB: Number(g.memUsedMB),
                vramTotalMB: Number(g.memTotalMB),
                tempC: Number(g.tempC),
                utilPct: Number(g.utilPct),
                powerW: Number(g.powerW),
                displayActive: g.displayActive === true || g.displayActive === 'Enabled'
              }))
            : []
        }
        const cpu = {}
        if (typeof data.cpuLoad === 'number' && isFinite(data.cpuLoad)) cpu.loadPct = data.cpuLoad
        if (data.cpuName) cpu.name = String(data.cpuName)
        if (Number.isFinite(Number(data.cpuCores)) && Number(data.cpuCores) > 0) cpu.cores = Math.round(Number(data.cpuCores))
        if (Number.isFinite(Number(data.cpuThreads)) && Number(data.cpuThreads) > 0) cpu.threads = Math.round(Number(data.cpuThreads))
        if (Number.isFinite(Number(data.cpuMHz)) && Number(data.cpuMHz) > 0) cpu.maxClockMHz = Math.round(Number(data.cpuMHz))
        if (Object.keys(cpu).length > 0) snap.cpu = cpu
        latest = snap
      } catch (err) {
        latest = {
          ok: false,
          at: new Date().toISOString(),
          error: String((err && err.message) || err).slice(0, 300)
        }
      } finally {
        inFlight = null
      }
      return latest
    })()
    return inFlight
  }

  return { collect, get: () => latest }
}

function sendJson(res, status, body) {
  const text = JSON.stringify(body)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store'
  })
  res.end(text)
}

/** Compact model-facing rendering of a snapshot. */
function formatSnapshot(snap) {
  if (!snap || snap.ok !== true) {
    return 'system stats unavailable: ' + ((snap && snap.error) || 'no sample yet')
  }
  const lines = []
  lines.push(
    'RAM: ' + (snap.ram.usedMB / 1024).toFixed(1) + '/' + (snap.ram.totalMB / 1024).toFixed(1) +
    ' GB used (' + snap.ram.usedPct + '%), ' + (snap.ram.freeMB / 1024).toFixed(1) + ' GB free'
  )
  if (snap.cpu) {
    const cpuParts = []
    if (typeof snap.cpu.loadPct === 'number') cpuParts.push(snap.cpu.loadPct + '% load')
    if (snap.cpu.name) cpuParts.push(snap.cpu.name)
    if (snap.cpu.cores) {
      cpuParts.push(snap.cpu.cores + ' cores / ' + (snap.cpu.threads || snap.cpu.cores) + ' threads' +
        (snap.cpu.maxClockMHz ? ' @ ' + (snap.cpu.maxClockMHz / 1000).toFixed(1) + ' GHz' : ''))
    }
    if (cpuParts.length) lines.push('CPU: ' + cpuParts.join(' — '))
  }
  for (const g of snap.gpus) {
    const vramPct = g.vramTotalMB > 0 ? Math.round((g.vramUsedMB / g.vramTotalMB) * 100) : 0
    lines.push(
      'GPU ' + g.index + ' "' + g.name + '": VRAM ' + g.vramUsedMB + '/' + g.vramTotalMB +
      ' MiB (' + vramPct + '%), temp ' + g.tempC + '\u00b0C, util ' + g.utilPct + '%, power ' +
      (Number.isFinite(g.powerW) ? g.powerW.toFixed(1) : '?') + ' W' + (g.displayActive ? ' [drives display]' : '')
    )
  }
  if (snap.gpus.length === 0) lines.push('No NVIDIA GPUs detected.')
  return lines.join('\n')
}

export function apply(ctx) {
  const collector = createCollector()

  void collector.collect()
  const timer = setInterval(() => { void collector.collect() }, POLL_MS)
  if (typeof timer.unref === 'function') timer.unref()

  const disposers = [() => clearInterval(timer)]

  if (ctx.webServer && typeof ctx.webServer.register === 'function') {
    disposers.push(ctx.webServer.register({
      kind: 'exact',
      path: API_PATH,
      handler: async (req, res) => {
        try {
          if (req.method !== 'GET' && req.method !== 'HEAD') {
            sendJson(res, 405, { ok: false, error: 'method not allowed' })
            return
          }
          const snap = collector.get() ?? await collector.collect()
          sendJson(res, 200, snap)
        } catch (err) {
          sendJson(res, 500, { ok: false, error: String((err && err.message) || err).slice(0, 300) })
        }
      }
    }))
  }

  if (ctx.tools && typeof ctx.tools.register === 'function') {
    // Plain ToolDefinition: ToolsService.register validates and registers it directly
    // (no @deepseek-ai/dsh-tools import needed — the package is not resolvable here).
    disposers.push(ctx.tools.register({
      name: 'system_stats',
      description:
        'Read live resource usage of this machine: RAM total/used/free, CPU load plus model/core/thread counts, ' +
        'and per-GPU stats (VRAM used/total, temperature in Celsius, utilization, power draw, and which GPU drives ' +
        'the displays) for every NVIDIA GPU. ' +
        'CPU temperature is not available on Windows and is not reported. ' +
        'Use it when the user asks about system resources, memory pressure, GPU load or VRAM usage.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        properties: {
          refresh: {
            type: 'boolean',
            description: 'When true, force a fresh sample instead of returning the most recent cached one (up to ~3s old).'
          }
        }
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            ok: { type: 'boolean', description: 'True when the sample succeeded.' },
            at: { type: 'string', description: 'UTC ISO timestamp of the sample.' },
            ram: {
              type: 'object',
              additionalProperties: false,
              properties: {
                totalMB: { type: 'number' },
                usedMB: { type: 'number' },
                freeMB: { type: 'number' },
                usedPct: { type: 'number' }
              }
            },
            cpu: {
              type: 'object',
              additionalProperties: false,
              properties: {
                loadPct: { type: 'number' },
                name: { type: 'string' },
                cores: { type: 'integer' },
                threads: { type: 'integer' },
                maxClockMHz: { type: 'integer' }
              }
            },
            gpus: {
              type: 'array',
              items: {
                type: 'object',
                additionalProperties: false,
                properties: {
                  index: { type: 'integer' },
                  name: { type: 'string' },
                  vramUsedMB: { type: 'number' },
                  vramTotalMB: { type: 'number' },
                  tempC: { type: 'number' },
                  utilPct: { type: 'number' },
                  powerW: { type: 'number' },
                  displayActive: { type: 'boolean' }
                }
              }
            },
            error: { type: 'string', description: 'Present when ok is false.' }
          }
        },
        render: (_args, value) => [{ type: 'text', text: formatSnapshot(value) }]
      },
      async execute(args, exec) {
        if (exec && exec.signal && exec.signal.aborted) throw new Error('aborted')
        const snap = args.refresh ? await collector.collect() : (collector.get() ?? await collector.collect())
        return snap
      }
    }))
  }

  if (typeof ctx.effect === 'function') {
    ctx.effect(() => () => {
      for (const dispose of disposers.splice(0)) {
        try { if (typeof dispose === 'function') dispose() } catch {}
      }
    }, 'system-monitor: poller + routes + tool')
  }
}
