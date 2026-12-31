// A small window that changes on every refresh, so a capture always has news.
const { app, BrowserWindow } = require('electron');

app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
app.whenReady().then(() => {
  const window = new BrowserWindow({ width: 260, height: 60, x: 0, y: 0, frame: false, focusable: false, skipTaskbar: true, webPreferences: { backgroundThrottling: false } });
  window.setAlwaysOnTop(true, 'screen-saver');
  window.loadURL('data:text/html,<title>index.html</title><body style="margin:0;background:black"><div id="d" style="width:20px;height:60px;background:red"></div><script>let n=0;(function f(){d.style.transform=`translateX(${n++*3%25240}px)`;requestAnimationFrame(f)})()</script>');
});
