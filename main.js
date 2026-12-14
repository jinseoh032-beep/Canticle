const { app, BrowserWindow, shell, dialog, ipcMain } = require("electron");
const path = require("path");
const fs = require("fs");
const AdmZip = require("adm-zip");
const { autoUpdater } = require("electron-updater");
app.setName("Canticle");
autoUpdater.autoDownload = false;

let mainWindow=null;
let scheduledTimer=null;
const updateNotesPath=path.join(app.getPath("userData"),"update-notes.json");

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1100,
    minHeight: 700,
    icon: path.join(__dirname, "icon.png"),
    autoHideMenuBar: true,
    backgroundColor: "#0c1522",
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      preload: path.join(__dirname, "preload.js")
    }
  });

  autoUpdater.on("update-available",(info)=>{
    const notes=Array.isArray(info.releaseNotes)?info.releaseNotes.map(n=>typeof n==="string"?n:n.note):[];
    fs.writeFileSync(updateNotesPath,JSON.stringify({notes,version:info.version,date:new Date().toISOString()}));
    mainWindow?.webContents.send("update-available",{version:info.version,notes});
  });

  autoUpdater.on("update-not-available",(info)=>{
    mainWindow?.webContents.send("update-status",{type:"none",version:info.version});
  });

  autoUpdater.on("error",(error)=>{
    mainWindow?.webContents.send("update-status",{type:"error",message:error.message});
  });

  autoUpdater.on("update-downloaded",(info)=>{
    dialog.showMessageBox(mainWindow,{
      type:"info",title:"Canticle 업데이트 준비 완료",
      message:"업데이트 다운로드가 완료되었습니다.",
      detail:"지금 앱을 다시 시작하여 업데이트를 설치하시겠습니까?",
      buttons:["지금 설치","나중에"],defaultId:0,cancelId:1
    }).then(r=>{if(r.response===0)autoUpdater.quitAndInstall();});
  });

  mainWindow.loadFile(path.join(__dirname, "index.html"));
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url) || /^mailto:/i.test(url)) {
      shell.openExternal(url);
      return { action: "deny" };
    }
    return { action: "deny" };
  });
  setTimeout(()=>{
    if(app.isPackaged)autoUpdater.checkForUpdates().catch(()=>{});
  },2500);
}

app.whenReady().then(() => {
  createWindow();
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });

  function findGoogleDriveFolder() {
    const candidates = [
      path.join(app.getPath("home"), "Google Drive"),
      path.join(app.getPath("home"), "My Drive"),
      "G:\\내 드라이브",
      "G:\\My Drive",
      "H:\\내 드라이브",
      "H:\\My Drive"
    ];
    return candidates.find((folder) => fs.existsSync(folder)) || null;
  }

  ipcMain.handle("save-pptx", async (event, payload) => {
    const bytes = Buffer.from(payload.bytes);
    let savePath = null;

    if (payload.mode === "downloads") {
      savePath = path.join(app.getPath("downloads"), payload.name);
    } else if (payload.mode === "drive") {
      const driveFolder = findGoogleDriveFolder();
      if (!driveFolder) {
        const picked = await dialog.showOpenDialog({
          title: "Google Drive 폴더 선택",
          properties: ["openDirectory", "createDirectory"]
        });
        if (picked.canceled) return { saved: false };
        savePath = path.join(picked.filePaths[0], payload.name);
      } else {
        const picked = await dialog.showSaveDialog({
          title: "Google Drive에 저장",
          defaultPath: path.join(driveFolder, payload.name),
          filters: [{ name: "PowerPoint", extensions: ["pptx"] }]
        });
        if (picked.canceled) return { saved: false };
        savePath = picked.filePath;
      }
    } else {
      const picked = await dialog.showSaveDialog({
        title: "PPT 저장 위치 선택",
        defaultPath: path.join(app.getPath("downloads"), payload.name),
        filters: [{ name: "PowerPoint", extensions: ["pptx"] }]
      });
      if (picked.canceled) return { saved: false };
      savePath = picked.filePath;
    }

    fs.mkdirSync(path.dirname(savePath), { recursive: true });
    fs.writeFileSync(savePath, bytes);
    return { saved: true, path: savePath };
  });

  ipcMain.handle("search-lyrics", async (event,title)=>{
    await shell.openExternal("https://www.google.com/search?q="+encodeURIComponent(title+" 가사"));
    return {lyrics:"",artist:"",track:title,searchOpened:true};
  });

  ipcMain.handle("import-ppt-score", async ()=>{
    const picked=await dialog.showOpenDialog(mainWindow,{title:"악보 PPT 선택 (여러 파일 가능)",filters:[{name:"PowerPoint",extensions:["pptx","ppt"]}],properties:["openFile","multiSelections"]});
    if(picked.canceled)return {canceled:true};
    const allLyrics=[],allSlides=[];
    let title="";
    for(const filePath of picked.filePaths){
      const zip=new AdmZip(filePath);
      const entries=zip.getEntries().filter(e=>/^ppt\/slides\/slide\d+\.xml$/i.test(e.entryName)).sort((a,b)=>{
        const na=Number(a.entryName.match(/slide(\d+)/)?.[1]||0),nb=Number(b.entryName.match(/slide(\d+)/)?.[1]||0);return na-nb;
      });
      const slides=[];
      for(const entry of entries){
        const xml=entry.getData().toString("utf8");
        const lines=[...xml.matchAll(/<a:t>([\s\S]*?)<\/a:t>/gi)].map(m=>m[1].replace(/&lt;/g,"<").replace(/&gt;/g,">").replace(/&amp;/g,"&").replace(/&quot;/g,'"').replace(/&apos;/g,"'").trim()).filter(Boolean);
        const text=lines.join("\n").trim();
        if(text)slides.push(text);
      }
      allLyrics.push(slides.join("\n\n"));
      allSlides.push(slides.length);
      if(!title)title=path.basename(filePath,path.extname(filePath));
    }
    return {lyrics:allLyrics.join("\n\n"),title,count:allSlides.reduce((a,b)=>a+b,0)};
  });

  ipcMain.handle("check-updates", async ()=>{
    try{const r=await autoUpdater.checkForUpdates();return {message:r?.updateInfo?.version?"새 버전 확인 중: "+r.updateInfo.version:"업데이트 확인을 시작했습니다."};}
    catch(e){return {message:"업데이트 서버에 연결하지 못했습니다: "+e.message};}
  });
  ipcMain.handle("download-update", async()=>{await autoUpdater.downloadUpdate();return true});
  ipcMain.handle("install-update", async()=>{autoUpdater.quitAndInstall();return true});

  ipcMain.handle("schedule-update", async (event,payload)=>{
    if(scheduledTimer)clearTimeout(scheduledTimer);
    const target=new Date(`${payload.date}T${payload.time}:00`);
    const delay=Math.max(0,target.getTime()-Date.now());
    scheduledTimer=setTimeout(async()=>{try{await autoUpdater.checkForUpdates()}catch(e){}},delay);
    return true;
  });

  ipcMain.handle("get-update-notes", async ()=>{
    try{const r=JSON.parse(fs.readFileSync(updateNotesPath,"utf8"));return {notes:r.notes||[]};}catch(e){return {notes:[]};}
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
