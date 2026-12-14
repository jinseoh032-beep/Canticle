const { app, BrowserWindow, shell, dialog, ipcMain } = require("electron");
const path = require("path");
const fs = require("fs");
const AdmZip = require("adm-zip");
const { autoUpdater } = require("electron-updater");
app.setName("Canticle");
autoUpdater.autoDownload = true;
autoUpdater.autoInstallOnAppQuit = true;

let mainWindow=null;
let scheduledTimer=null;
let updateCheckPromise=null;
let updateDownloading=false;
let updateInstalling=false;
let updateListenersRegistered=false;
const updateNotesPath=path.join(app.getPath("userData"),"update-notes.json");
const CURRENT_RELEASE_NOTES=[
  "슬라이드 해상도 프리셋과 직접 입력한 크기를 미리보기에 반영합니다.",
  "글자와 자막바를 각각 선택해 이동·회전하고, 선택한 슬라이드 또는 전체 슬라이드에 설정을 적용할 수 있습니다.",
  "그라데이션 편집과 글자 정렬을 개선했습니다.",
  "업데이트를 백그라운드에서 내려받고 진행률을 표시한 뒤, 자동 설치와 앱 재실행을 지원합니다.",
  "macOS용 DMG 배포 빌드와 후원 안내를 추가했습니다."
];

function sendUpdate(channel,data){
  if(mainWindow&&!mainWindow.isDestroyed())mainWindow.webContents.send(channel,data);
}

function checkForUpdates(){
  if(!updateCheckPromise){
    updateCheckPromise=autoUpdater.checkForUpdates().finally(()=>{updateCheckPromise=null});
  }
  return updateCheckPromise;
}

function releaseNotes(info){
  const raw=info.releaseNotes;
  const notes=Array.isArray(raw)
    ?raw.map(note=>typeof note==="string"?note:note?.note||"").filter(Boolean)
    :typeof raw==="string"?raw.split(/\r?\n/).map(note=>note.trim()).filter(Boolean):[];
  return notes.length?notes:CURRENT_RELEASE_NOTES;
}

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

  if(!updateListenersRegistered){
    updateListenersRegistered=true;
    autoUpdater.on("checking-for-update",()=>{
      sendUpdate("update-status",{type:"checking"});
    });

    autoUpdater.on("update-available",(info)=>{
      updateDownloading=true;
      const notes=releaseNotes(info);
      fs.writeFileSync(updateNotesPath,JSON.stringify({notes,version:info.version,date:new Date().toISOString()}));
      sendUpdate("update-available",{version:info.version,notes});
      sendUpdate("update-progress",{type:"downloading",version:info.version,percent:0});
    });

    autoUpdater.on("update-not-available",(info)=>{
      updateDownloading=false;
      sendUpdate("update-status",{type:"none",version:info.version});
    });

    autoUpdater.on("download-progress",(progress)=>{
      sendUpdate("update-progress",{
        type:"downloading",
        percent:Math.max(0,Math.min(100,progress.percent||0)),
        transferred:progress.transferred,
        total:progress.total,
        bytesPerSecond:progress.bytesPerSecond
      });
    });

    autoUpdater.on("error",(error)=>{
      updateDownloading=false;
      sendUpdate("update-status",{type:"error",message:error.message});
    });

    autoUpdater.on("update-downloaded",(info)=>{
      updateDownloading=false;
      updateInstalling=true;
      sendUpdate("update-progress",{type:"ready",version:info.version,percent:100});
      setTimeout(()=>autoUpdater.quitAndInstall(true,true),700);
    });
  }

  mainWindow.loadFile(path.join(__dirname, "index.html"));
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url) || /^mailto:/i.test(url)) {
      shell.openExternal(url);
      return { action: "deny" };
    }
    return { action: "deny" };
  });
  setTimeout(()=>{
    if(app.isPackaged)checkForUpdates().catch(error=>{
      console.error("자동 업데이트를 확인하지 못했습니다.",error);
      sendUpdate("update-status",{type:"error",message:error.message});
    });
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
    if(!app.isPackaged)return {message:"개발 버전에서는 자동 업데이트를 사용할 수 없습니다."};
    if(updateDownloading||updateInstalling)return {message:"업데이트를 이미 진행 중입니다."};
    try{
      const result=await checkForUpdates();
      return {message:result?.updateInfo?.version?"최신 업데이트를 확인했습니다. 백그라운드에서 다운로드합니다.":"업데이트 확인을 완료했습니다."};
    }catch(error){
      sendUpdate("update-status",{type:"error",message:error.message});
      return {message:"업데이트 서버에 연결하지 못했습니다: "+error.message};
    }
  });

  ipcMain.handle("schedule-update", async (event,payload)=>{
    if(scheduledTimer)clearTimeout(scheduledTimer);
    const target=new Date(`${payload.date}T${payload.time}:00`);
    const delay=Math.max(0,target.getTime()-Date.now());
    scheduledTimer=setTimeout(()=>checkForUpdates().catch(error=>{
      console.error("예약 업데이트를 확인하지 못했습니다.",error);
      sendUpdate("update-status",{type:"error",message:error.message});
    }),delay);
    return true;
  });

  ipcMain.handle("get-update-notes", async ()=>{
    try{
      const r=JSON.parse(fs.readFileSync(updateNotesPath,"utf8"));
      return {notes:r.notes||CURRENT_RELEASE_NOTES,version:r.version||app.getVersion()};
    }catch(error){
      if(error.code!=="ENOENT")console.error("업데이트 내역을 읽지 못했습니다.",error);
      return {notes:CURRENT_RELEASE_NOTES,version:app.getVersion()};
    }
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
