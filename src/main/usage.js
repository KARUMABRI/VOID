// How hard this PC is working, for the report people can copy in the settings:
// right now, and over the last minutes while a screen or a voice is going.
const { app, ipcMain, powerMonitor, screen } = require('electron');
const { execFile } = require('child_process');
const os = require('os');

const WINDOW = 1500;
const EVERY = 10000, KEEP = 60;  // ten minutes
const CARD_EVERY = 3;            // the graphics card costs more to look at
const PARTS = { Browser: 'main', Tab: 'page', GPU: 'card', Utility: 'helpers' };

const times = () => os.cpus().reduce((t, { times: c }) => ({ idle: t.idle + c.idle, all: t.all + c.user + c.nice + c.sys + c.irq + c.idle }), { idle: 0, all: 0 });
const busy = (before, after) => 100 * (1 - (after.idle - before.idle) / Math.max(1, after.all - before.all));

// The app itself, in parts. Its load counts from the previous time this was asked.
function own() {
  const parts = {};
  let load = 0, memory = 0;
  for (const p of app.getAppMetrics()) {
    const part = parts[PARTS[p.type] ?? 'helpers'] ??= { load: 0, memory: 0 };
    part.load += p.cpu.percentCPUUsage;
    part.memory += p.memory.privateBytes * 1024;
    load += p.cpu.percentCPUUsage;
    memory += p.memory.privateBytes * 1024;
  }
  return { load, memory, parts };
}

module.exports = function usage({ tool, window }) {
  const card = () => new Promise((resolve) => {
    const pids = app.getAppMetrics().map((p) => p.pid).join();
    execFile(tool('gpuload.exe'), [pids], { windowsHide: true, timeout: 8000 }, (e, text) => {
      const read = Object.fromEntries(String(text).trim().split(/\r?\n/).map((l) => l.split('\t')).map(([k, v]) => [k, Number(v)]));
      resolve(e || !Number.isFinite(read['3d']) ? null : { threeD: read['3d'], encode: read.encode, decode: read.decode, copy: read.copy, own3d: read.own3d, other3d: read.other3d, memory: read.memory });
    });
  });

  /* ---------- while something is going ---------- */

  let timer = null, history = [], count = 0, last = null;
  async function look() {
    const now = times(), before = last;
    last = now;
    const sample = { at: Date.now(), cpu: busy(before, now), app: own().load, free: os.freemem(), hidden: window.isDestroyed() || window.isMinimized() || !window.isVisible() };
    history.push(sample);
    if (history.length > KEEP) history.shift();
    if (count++ % CARD_EVERY === 0) sample.card = await card();
  }
  ipcMain.handle('usage-watch', (_e, on) => {
    if (!!on === !!timer) return;
    clearInterval(timer);
    timer = null;
    if (!on) return;
    [last, count] = [times(), 0];
    own();
    timer = setInterval(look, EVERY);
  });

  // Parts of the app that crashed and were started again.
  const crashes = [];
  const crashed = (part, reason) => { if (reason !== 'clean-exit') crashes.push({ at: Date.now(), part, reason }); if (crashes.length > 10) crashes.shift(); };
  app.on('child-process-gone', (_e, d) => crashed(d.type === 'GPU' ? 'vídeo' : 'auxiliar', d.reason));
  window.webContents.on('render-process-gone', (_e, d) => crashed('janela', d.reason));

  /* ---------- right now ---------- */

  ipcMain.handle('usage', async () => {
    const before = times();
    if (!timer) own(); // starts the count
    const [load, info] = await Promise.all([card(), app.getGPUInfo('complete').catch(() => null), new Promise((r) => { setTimeout(r, WINDOW); })]);
    const { size, displayFrequency, scaleFactor } = screen.getPrimaryDisplay();
    const driver = info?.gpuDevice?.find((d) => d.active)?.driverVersion ?? info?.gpuDevice?.[0]?.driverVersion ?? null;
    return {
      windows: os.release(), electron: process.versions.electron,
      battery: powerMonitor.isOnBatteryPower(),
      cpu: { name: os.cpus()[0].model.trim(), cores: os.cpus().length, load: busy(before, times()) },
      memory: { total: os.totalmem(), free: os.freemem() },
      card: { name: /ANGLE \([^,]*, ([^,(]*)/.exec(info?.auxAttributes?.glRenderer ?? '')?.[1].trim() ?? null, driver, ...load, encoder: app.getGPUFeatureStatus().video_encode, decoder: app.getGPUFeatureStatus().video_decode },
      screen: { width: Math.round(size.width * scaleFactor), height: Math.round(size.height * scaleFactor), hz: Math.round(displayFrequency), scale: scaleFactor, count: screen.getAllDisplays().length },
      app: { ...own(), up: process.uptime() },
      history: history.filter((s) => Date.now() - s.at < EVERY * KEEP), crashes,
    };
  });
};
