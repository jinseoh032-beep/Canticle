const { app, BrowserWindow, shell, dialog, ipcMain } = require("electron");
const path = require("path");
const fs = require("fs");
const os = require("os");
const crypto = require("crypto");
const { autoUpdater } = require("electron-updater");
const { extractPptxContent } = require("./score-import");
const { convertLegacyPpt } = require("./ppt-import");
const { requireUpdateAssets } = require("./update-release");
const { selectMacAsset, prepareMacUpdate, launchMacInstaller } = require("./mac-app-updater");
app.setName("Canticle");
autoUpdater.autoDownload = false;
autoUpdater.autoInstallOnAppQuit = false;
autoUpdater.autoRunAppAfterInstall = true;
autoUpdater.requestHeaders = {"Cache-Control":"no-cache, no-store","Pragma":"no-cache"};

let mainWindow=null;
let scheduledTimer=null;
let updateCheckPromise=null;
let updateDownloading=false;
let updateInstalling=false;
let updateReadyToInstall=false;
let updateListenersRegistered=false;
let scheduledUpdatePending=false;
let installWhenQuit=false;
let pendingUpdate=null;
let latestReleaseInfo=null;
let macUpdatePlan=null;
const githubLatestReleaseUrl="https://api.github.com/repos/jinseoh032-beep/Canticle/releases/latest";
const pngExportFolders=new Map();
const pdfExportJobs=new Map();
const updateNotesPath=path.join(app.getPath("userData"),"update-notes.json");
const CURRENT_RELEASE_NOTES=[
  "맥에서 GitHub 업데이트 파일을 확인하고 앱을 교체하는 기능을 추가했습니다.",
  "전체화면 글자 렌더링과 애니메이션 편집, 업데이트 파일 확인을 개선했습니다.",
  "가사 줄 수 선택과 자동 줄 나눔, 회전 각도 고정, 저장된 글자 스타일 표시를 개선했습니다.",
  "슬라이드 해상도 프리셋과 직접 입력한 크기를 미리보기에 반영합니다.",
  "글자와 자막바를 각각 선택해 이동·회전하고, 전체 슬라이드에 설정을 적용할 수 있습니다.",
  "PPTX, ProPresenter/HolySoft/OpenLP 텍스트, PNG 묶음, PDF, 라이브 전체화면 내보내기를 추가했습니다.",
  "레이어를 마우스 오른쪽 버튼으로 앞/뒤에 배치하고, 각 파일을 바탕화면 기준 저장 창으로 저장합니다.",
  "새 업데이트를 발견하면 지금/나중/예약을 선택하고, 다운로드 진행률과 자동 설치를 확인할 수 있습니다.",
  "배경 이미지와 자막바 이미지를 따로 이동·회전·크기 조절하고, 미리보기 카드에서 자막 모드를 고를 수 있습니다.",
  "자막바·글자 애니메이션을 미리보기와 PowerPoint에 적용하고, 그림 가사 OCR과 구형 .ppt 자동 변환을 지원합니다."
];

function sendUpdate(channel,data){
  if(mainWindow&&!mainWindow.isDestroyed())mainWindow.webContents.send(channel,data);
}

function updateErrorMessage(error){
  const message=String(error?.message||"");
  if(/HttpError|Cannot find latest|Headers:|at createHttpError/i.test(message)){
    return "업데이트 파일에 접근하지 못했습니다. 잠시 후 다시 시도해 주세요.";
  }
  return message.split(/\r?\n/)[0].slice(0,200)||"업데이트를 진행하지 못했습니다. 다시 시도해 주세요.";
}

function getLocalOcrWorkerPath(){
  const relativePath=path.join("node_modules","tesseract.js","src","worker-script","node","index.js");
  const candidates=app.isPackaged
    ? [path.join(`${app.getAppPath()}.unpacked`,relativePath),path.join(app.getAppPath(),relativePath)]
    : [path.join(app.getAppPath(),relativePath)];
  const workerPath=candidates.find(candidate=>fs.existsSync(candidate));
  if(!workerPath)throw new Error("로컬 OCR 작업 파일을 찾을 수 없습니다.");
  return workerPath;
}

function compareVersions(first,second){
  const parse=value=>{
    const match=/^v?(\d+)\.(\d+)\.(\d+)/.exec(String(value||""));
    if(!match)throw new Error(`GitHub에서 올바르지 않은 버전을 받았습니다: ${value}`);
    return match.slice(1).map(Number);
  };
  const a=parse(first),b=parse(second);
  for(let i=0;i<3;i++)if(a[i]!==b[i])return a[i]-b[i];
  return 0;
}

async function fetchLatestRelease(){
  const url=`${githubLatestReleaseUrl}?nocache=${Date.now()}`;
  const response=await fetch(url,{
    cache:"no-store",
    headers:{
      Accept:"application/vnd.github+json",
      "Cache-Control":"no-cache, no-store",
      Pragma:"no-cache",
      "X-GitHub-Api-Version":"2022-11-28",
      "User-Agent":"Canticle-Updater"
    },
    signal:AbortSignal.timeout(12000)
  });
  if(!response.ok)throw new Error(`GitHub 최신 버전을 확인하지 못했습니다 (HTTP ${response.status}).`);
  const release=await response.json();
  if(release.draft||release.prerelease||!release.tag_name)throw new Error("공개된 안정 버전 릴리스를 찾지 못했습니다.");
  return {version:String(release.tag_name).replace(/^v/i,""),body:typeof release.body==="string"?release.body:"",assets:release.assets};
}

function checkForUpdates(){
  if(!updateCheckPromise){
    sendUpdate("update-status",{type:"checking"});
    updateCheckPromise=(async()=>{
      const release=await fetchLatestRelease();
      latestReleaseInfo=release;
      if(compareVersions(release.version,app.getVersion())<=0){
        updateDownloading=false;
        updateInstalling=false;
        updateReadyToInstall=false;
        pendingUpdate=null;
        if(scheduledUpdatePending){
          scheduledUpdatePending=false;
          installWhenQuit=false;
          autoUpdater.autoInstallOnAppQuit=false;
        }
        sendUpdate("update-status",{type:"none",version:release.version});
        return {isUpdateAvailable:false,updateInfo:{version:release.version}};
      }

      requireUpdateAssets(release.assets,process.platform,release.version);
      if(process.platform==="darwin"){
        selectMacAsset(release,process.arch);
        announceUpdate({version:release.version});
        return {isUpdateAvailable:true,updateInfo:{version:release.version}};
      }
      const result=await autoUpdater.checkForUpdates();
      const metadataVersion=result?.updateInfo?.version;
      if(metadataVersion&&compareVersions(metadataVersion,release.version)!==0){
        throw new Error(`GitHub 최신 버전은 v${release.version}이지만 업데이트 파일은 v${metadataVersion}입니다. Release에 최신 빌드 파일이 있는지 확인하세요.`);
      }
      return result;
    })().finally(()=>{updateCheckPromise=null});
  }
  return updateCheckPromise;
}

function announceUpdate(info){
  pendingUpdate=info;
  const notes=releaseNotes(info);
  if(process.platform==="darwin")notes.unshift("맥 업데이트는 GitHub 파일의 무결성을 확인하지만 Apple 개발자 서명으로 검증되지는 않습니다.");
  fs.writeFileSync(updateNotesPath,JSON.stringify({notes,version:info.version,date:new Date().toISOString()}));
  sendUpdate("update-available",{version:info.version,notes});
  if(scheduledUpdatePending){
    scheduledUpdatePending=false;
    installWhenQuit=true;
    if(process.platform!=="darwin")autoUpdater.autoInstallOnAppQuit=true;
    startUpdateDownload().catch(error=>{
      console.error("예약 업데이트를 다운로드하지 못했습니다.",error);
      sendUpdate("update-status",{type:"error",message:updateErrorMessage(error)});
    });
  }
}

async function installMacUpdate(){
  if(!macUpdatePlan)throw new Error("준비된 맥 업데이트가 없습니다.");
  await launchMacInstaller(macUpdatePlan,process.execPath,path.join(__dirname,"mac-update-helper.js"),path.join(app.getPath("userData"),"mac-update-error.log"));
  updateReadyToInstall=false;
  installWhenQuit=false;
  app.quit();
}

function installDownloadedUpdate(){
  updateReadyToInstall=false;
  installWhenQuit=false;
  autoUpdater.autoInstallOnAppQuit=false;
  autoUpdater.autoRunAppAfterInstall=true;
  if(process.platform==="darwin")autoUpdater.quitAndInstall();
  else autoUpdater.quitAndInstall(true,true);
}

app.on("before-quit",(event)=>{
  if(!["darwin","win32"].includes(process.platform)||!installWhenQuit||!updateReadyToInstall)return;
  event.preventDefault();
  if(process.platform==="darwin"){
    installWhenQuit=false;
    installMacUpdate().catch(error=>{
      updateInstalling=false;
      console.error("맥 업데이트를 설치하지 못했습니다.",error);
      sendUpdate("update-status",{type:"error",message:updateErrorMessage(error)});
    });
  }else if(process.platform==="win32")installDownloadedUpdate();
});

async function startUpdateDownload(){
  if(!app.isPackaged)throw new Error("개발 버전에서는 자동 업데이트를 사용할 수 없습니다.");
  if(updateDownloading||updateInstalling)return false;
  updateDownloading=true;
  sendUpdate("update-progress",{type:"downloading",version:pendingUpdate?.version,percent:0});
  try{
    if(process.platform==="darwin"){
      if(!pendingUpdate||!latestReleaseInfo||pendingUpdate.version!==latestReleaseInfo.version)throw new Error("먼저 업데이트를 다시 확인해 주세요.");
      macUpdatePlan=await prepareMacUpdate(latestReleaseInfo,process.arch,process.execPath,(transferred,total)=>{
        sendUpdate("update-progress",{type:"downloading",version:pendingUpdate.version,percent:transferred/total*100,transferred,total});
      });
      updateDownloading=false;
      updateInstalling=true;
      updateReadyToInstall=true;
      sendUpdate("update-progress",{type:"ready",version:pendingUpdate.version,percent:100,installOnQuit:installWhenQuit});
      if(!installWhenQuit)await installMacUpdate();
      return true;
    }
    await autoUpdater.downloadUpdate();
    return true;
  }catch(error){
    updateDownloading=false;
    updateInstalling=false;
    updateReadyToInstall=false;
    if(installWhenQuit){
      installWhenQuit=false;
      autoUpdater.autoInstallOnAppQuit=false;
    }
    throw error;
  }
}

function safeExportName(name,extension){
  const base=path.basename(String(name||"내보내기")).replace(/[\\/:*?"<>|]/g,"_").replace(/[. ]+$/,"")||"내보내기";
  return base.toLowerCase().endsWith(`.${extension}`)?base:`${base}.${extension}`;
}

function writePdfFromJpegs(job){
  if(job.pageCount<1)throw new Error("PDF에 포함할 슬라이드가 없습니다.");
  const objectCount=2+job.pageCount*3;
  const offsets=new Array(objectCount+1).fill(0);
  const width=job.width*0.5,height=job.height*0.5;
  const fd=fs.openSync(job.filePath,"w");
  let position=0;
  const write=buffer=>{
    let written=0;
    while(written<buffer.length){
      written+=fs.writeSync(fd,buffer,written,buffer.length-written,null);
    }
    position+=buffer.length;
  };
  const text=value=>write(Buffer.from(value,"ascii"));
  const object=(id,body)=>{
    offsets[id]=position;
    text(`${id} 0 obj\n${body}\nendobj\n`);
  };
  try{
    write(Buffer.from([0x25,0x50,0x44,0x46,0x2d,0x31,0x2e,0x34,0x0a,0x25,0xe2,0xe3,0xcf,0xd3,0x0a]));
    object(1,"<< /Type /Catalog /Pages 2 0 R >>");
    const pageRefs=Array.from({length:job.pageCount},(_,index)=>`${3+index*3} 0 R`).join(" ");
    object(2,`<< /Type /Pages /Kids [${pageRefs}] /Count ${job.pageCount} >>`);
    for(let index=0;index<job.pageCount;index++){
      const pageId=3+index*3,contentId=pageId+1,imageId=pageId+2;
      object(pageId,`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${width} ${height}] /Resources << /XObject << /Im0 ${imageId} 0 R >> >> /Contents ${contentId} 0 R >>`);
      const content=Buffer.from(`q\n${width} 0 0 ${height} 0 0 cm\n/Im0 Do\nQ\n`,"ascii");
      offsets[contentId]=position;
      text(`${contentId} 0 obj\n<< /Length ${content.length} >>\nstream\n`);
      write(content);
      text("endstream\nendobj\n");
      const image=fs.readFileSync(path.join(job.tempDir,`${String(index+1).padStart(5,"0")}.jpg`));
      offsets[imageId]=position;
      text(`${imageId} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${job.width} /Height ${job.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${image.length} >>\nstream\n`);
      write(image);
      text("\nendstream\nendobj\n");
    }
    const xrefPosition=position;
    text(`xref\n0 ${objectCount+1}\n0000000000 65535 f \n`);
    for(let id=1;id<=objectCount;id++)text(`${String(offsets[id]).padStart(10,"0")} 00000 n \n`);
    text(`trailer\n<< /Size ${objectCount+1} /Root 1 0 R >>\nstartxref\n${xrefPosition}\n%%EOF\n`);
  }catch(error){
    try{fs.closeSync(fd)}catch(closeError){console.error("PDF 파일 핸들을 닫지 못했습니다.",closeError)}
    throw error;
  }
  fs.closeSync(fd);
}

function releaseNotes(info){
  const raw=info.releaseNotes;
  const notes=Array.isArray(raw)
    ?raw.map(note=>typeof note==="string"?note:note?.note||"").filter(Boolean)
    :typeof raw==="string"?raw.split(/\r?\n/).map(note=>note.trim()).filter(Boolean):[];
  const publishedNotes=latestReleaseInfo?.body.split(/\r?\n/).map(note=>note.trim()).filter(Boolean)||[];
  return notes.length?notes:publishedNotes.length?publishedNotes:CURRENT_RELEASE_NOTES;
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
  mainWindow.maximize();

  if(!updateListenersRegistered){
    updateListenersRegistered=true;
    autoUpdater.on("checking-for-update",()=>{
      sendUpdate("update-status",{type:"checking"});
    });

    autoUpdater.on("update-available",(info)=>{
      if(latestReleaseInfo&&compareVersions(info.version,latestReleaseInfo.version)!==0){
        sendUpdate("update-status",{type:"error",message:`GitHub 최신 릴리스(v${latestReleaseInfo.version})와 업데이트 파일(v${info.version}) 버전이 다릅니다.`});
        return;
      }
      announceUpdate(info);
    });

    autoUpdater.on("update-not-available",(info)=>{
      updateDownloading=false;
      updateInstalling=false;
      updateReadyToInstall=false;
      pendingUpdate=null;
      if(latestReleaseInfo&&compareVersions(latestReleaseInfo.version,app.getVersion())>0){
        sendUpdate("update-status",{type:"error",message:`GitHub에는 v${latestReleaseInfo.version} 릴리스가 있지만 업데이트 메타데이터가 이를 찾지 못했습니다.`});
      }else{
        sendUpdate("update-status",{type:"none",version:latestReleaseInfo?.version||info.version});
      }
      if(scheduledUpdatePending){
        scheduledUpdatePending=false;
        installWhenQuit=false;
        autoUpdater.autoInstallOnAppQuit=false;
      }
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
      console.error("자동 업데이트 오류:",error);
      updateDownloading=false;
      updateInstalling=false;
      updateReadyToInstall=false;
      scheduledUpdatePending=false;
      installWhenQuit=false;
      autoUpdater.autoInstallOnAppQuit=false;
      sendUpdate("update-status",{type:"error",message:"업데이트를 완료하지 못했습니다. 인터넷 연결과 앱 서명 상태를 확인한 뒤 다시 시도해 주세요."});
    });

    autoUpdater.on("update-downloaded",(info)=>{
      updateDownloading=false;
      updateInstalling=true;
      updateReadyToInstall=true;
      sendUpdate("update-progress",{type:"ready",version:info.version,percent:100,installOnQuit:installWhenQuit});
      if(installWhenQuit){
        if(process.platform==="win32")autoUpdater.autoInstallOnAppQuit=false;
        return;
      }
      setTimeout(installDownloadedUpdate,700);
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
  mainWindow.webContents.once("did-finish-load",()=>{
    if(app.isPackaged)setTimeout(()=>checkForUpdates().catch(error=>{
      console.error("자동 업데이트를 확인하지 못했습니다.",error);
      sendUpdate("update-status",{type:"error",message:updateErrorMessage(error)});
    }),500);
  });
}

app.whenReady().then(() => {
  createWindow();
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });

  ipcMain.handle("save-pptx", async (event, payload) => {
    const name=safeExportName(payload.name,"pptx");
    const picked=await dialog.showSaveDialog(mainWindow,{
      title:"PowerPoint 저장 위치 선택",
      defaultPath:path.join(app.getPath("desktop"),name),
      filters:[{name:"PowerPoint 프레젠테이션",extensions:["pptx"]}]
    });
    if(picked.canceled)return {saved:false};
    fs.writeFileSync(picked.filePath,Buffer.from(payload.bytes));
    return {saved:true,path:picked.filePath};
  });

  ipcMain.handle("save-export-file",async(event,payload)=>{
    const formats={
      pptx:{extension:"pptx",label:"PowerPoint 프레젠테이션"},
      propresenter:{extension:"txt",label:"ProPresenter 텍스트"},
      holysoft:{extension:"txt",label:"HolySoft / OpenLP 텍스트"},
      pdf:{extension:"pdf",label:"PDF 문서"}
    };
    const format=formats[payload?.format];
    if(!format)throw new Error("지원하지 않는 내보내기 형식입니다.");
    const name=safeExportName(payload.name,format.extension);
    const picked=await dialog.showSaveDialog(mainWindow,{
      title:`${format.label} 저장 위치 선택`,
      defaultPath:path.join(app.getPath("desktop"),name),
      filters:[{name:format.label,extensions:[format.extension]}]
    });
    if(picked.canceled)return {saved:false};
    fs.writeFileSync(picked.filePath,Buffer.from(payload.bytes));
    return {saved:true,path:picked.filePath};
  });

  ipcMain.handle("choose-png-folder",async()=>{
    const picked=await dialog.showOpenDialog(mainWindow,{
      title:"PNG 슬라이드를 저장할 폴더 선택",
      defaultPath:app.getPath("desktop"),
      properties:["openDirectory","createDirectory"]
    });
    if(picked.canceled)return {canceled:true};
    const token=crypto.randomBytes(18).toString("hex");
    pngExportFolders.set(token,picked.filePaths[0]);
    return {canceled:false,token,path:picked.filePaths[0]};
  });

  ipcMain.handle("write-export-image",async(event,payload)=>{
    const folder=pngExportFolders.get(payload?.token);
    if(!folder)throw new Error("PNG 저장 세션이 만료되었습니다. 다시 내보내기를 시작하세요.");
    const name=String(payload.fileName||"");
    if(!name||name!==path.basename(name)||/[\\/:*?"<>|]/.test(name)||!name.toLowerCase().endsWith(".png")){
      throw new Error("PNG 파일 이름이 올바르지 않습니다.");
    }
    fs.writeFileSync(path.join(folder,name),Buffer.from(payload.bytes));
    return {saved:true};
  });

  ipcMain.handle("finish-png-export",async(event,token)=>{
    if(!pngExportFolders.has(token))throw new Error("PNG 저장 세션이 만료되었습니다.");
    pngExportFolders.delete(token);
    return true;
  });

  ipcMain.handle("begin-pdf-export",async(event,payload)=>{
    const name=safeExportName(payload.name,"pdf");
    const picked=await dialog.showSaveDialog(mainWindow,{
      title:"PDF 저장 위치 선택",
      defaultPath:path.join(app.getPath("desktop"),name),
      filters:[{name:"PDF 문서",extensions:["pdf"]}]
    });
    if(picked.canceled)return {canceled:true};
    const width=Math.round(Number(payload.width)),height=Math.round(Number(payload.height));
    if(!Number.isFinite(width)||!Number.isFinite(height)||width<320||height<240||width>7680||height>4320){
      throw new Error("PDF 슬라이드 해상도가 올바르지 않습니다.");
    }
    const token=crypto.randomBytes(18).toString("hex");
    const tempDir=fs.mkdtempSync(path.join(app.getPath("temp"),"canticle-pdf-"));
    pdfExportJobs.set(token,{filePath:picked.filePath,tempDir,width,height,pageCount:0});
    return {canceled:false,token};
  });

  ipcMain.handle("write-pdf-page",async(event,payload)=>{
    const job=pdfExportJobs.get(payload?.token);
    if(!job)throw new Error("PDF 저장 세션이 만료되었습니다.");
    if(!Buffer.isBuffer(payload.bytes)&&!(payload.bytes instanceof Uint8Array))throw new Error("PDF 페이지 데이터가 올바르지 않습니다.");
    const page=job.pageCount+1;
    fs.writeFileSync(path.join(job.tempDir,`${String(page).padStart(5,"0")}.jpg`),Buffer.from(payload.bytes));
    job.pageCount=page;
    return {saved:true};
  });

  ipcMain.handle("finish-pdf-export",async(event,token)=>{
    const job=pdfExportJobs.get(token);
    if(!job)throw new Error("PDF 저장 세션이 만료되었습니다.");
    try{
      writePdfFromJpegs(job);
      return {saved:true,path:job.filePath};
    }finally{
      pdfExportJobs.delete(token);
      fs.rmSync(job.tempDir,{recursive:true,force:true});
    }
  });

  ipcMain.handle("cancel-pdf-export",async(event,token)=>{
    const job=pdfExportJobs.get(token);
    if(!job)return false;
    pdfExportJobs.delete(token);
    fs.rmSync(job.tempDir,{recursive:true,force:true});
    return true;
  });

  ipcMain.handle("search-lyrics", async (event,title)=>{
    await shell.openExternal("https://www.google.com/search?q="+encodeURIComponent(title+" 가사"));
    return {lyrics:"",artist:"",track:title,searchOpened:true};
  });

  ipcMain.handle("import-ppt-score", async ()=>{
    const picked=await dialog.showOpenDialog(mainWindow,{title:"악보 PPT 선택 (여러 파일 가능)",filters:[{name:"PowerPoint",extensions:["pptx","ppt"]}],properties:["openFile","multiSelections"]});
    if(picked.canceled)return {canceled:true};
    const allLyrics=[],warnings=[];
    let imageSlides=0;
    let title="";
    for(const filePath of picked.filePaths){
      const temporaryDirectory=fs.mkdtempSync(path.join(os.tmpdir(),"canticle-ppt-import-"));
      let sourcePath=filePath;
      try{
        if(path.extname(filePath).toLowerCase()===".ppt"){
          sourcePath=await convertLegacyPpt(filePath,temporaryDirectory);
        }
        const result=extractPptxContent(sourcePath);
        imageSlides+=result.imageSlides;
        if(result.skippedImages)warnings.push(`지원하지 않거나 제한 크기를 넘은 그림 ${result.skippedImages}개는 OCR에서 제외했습니다.`);
        const slideLyrics=[];
        let worker=null;
        try{
          for(const slide of result.slides){
            const parts=[slide.text];
            for(const image of slide.images){
              try{
                if(!worker){
                  const {createWorker}=require("tesseract.js");
                  worker=await createWorker("kor+eng",1,{
                    langPath:"https://tessdata.projectnaptha.com/4.0.0",
                    workerPath:getLocalOcrWorkerPath(),
                    cachePath:path.join(app.getPath("userData"),"ocr-models"),
                    cacheMethod:"write"
                  });
                }
                const recognition=await worker.recognize(image);
                const detected=recognition.data.text.trim();
                if(detected)parts.push(detected);
              }catch(error){
                warnings.push(`그림 속 글자 OCR을 완료하지 못했습니다: ${error.message}`);
                break;
              }
            }
            const text=parts.filter(Boolean).join("\n").trim();
            if(text)slideLyrics.push(text);
          }
        }finally{
          if(worker)await worker.terminate();
        }
        allLyrics.push(slideLyrics.join("\n\n"));
        if(!title)title=path.basename(filePath,path.extname(filePath));
      }finally{
        fs.rmSync(temporaryDirectory,{recursive:true,force:true});
      }
    }
    return {lyrics:allLyrics.filter(Boolean).join("\n\n"),title,imageSlides,warnings:[...new Set(warnings)]};
  });

  ipcMain.handle("check-updates", async ()=>{
    if(!app.isPackaged)return {message:"개발 버전에서는 자동 업데이트를 사용할 수 없습니다."};
    if(updateDownloading||updateInstalling)return {message:"업데이트를 이미 진행 중입니다."};
    try{
      await checkForUpdates();
      return {message:"업데이트 확인을 완료했습니다."};
    }catch(error){
      console.error("업데이트를 확인하지 못했습니다.",error);
      const message=updateErrorMessage(error);
      sendUpdate("update-status",{type:"error",message});
      return {message:"업데이트 서버에 연결하지 못했습니다: "+message};
    }
  });

  ipcMain.handle("download-update",async()=>{
    try{
      const started=await startUpdateDownload();
      return {started,message:started?"업데이트 다운로드를 시작했습니다.":"업데이트가 이미 진행 중입니다."};
    }catch(error){
      console.error("업데이트를 다운로드하지 못했습니다.",error);
      const message=updateErrorMessage(error);
      sendUpdate("update-status",{type:"error",message});
      return {started:false,message};
    }
  });

  ipcMain.handle("schedule-update", async (event,payload)=>{
    const target=new Date(`${payload.date}T${payload.time}:00`);
    if(!Number.isFinite(target.getTime())||target.getTime()<=Date.now())throw new Error("업데이트 예약은 현재 시각보다 뒤로 설정하세요.");
    if(scheduledTimer)clearTimeout(scheduledTimer);
    const delay=target.getTime()-Date.now();
    scheduledTimer=setTimeout(()=>{
      scheduledTimer=null;
      if(pendingUpdate){
        installWhenQuit=true;
        if(process.platform!=="darwin")autoUpdater.autoInstallOnAppQuit=true;
        startUpdateDownload().catch(error=>{
          console.error("예약 업데이트를 다운로드하지 못했습니다.",error);
          sendUpdate("update-status",{type:"error",message:updateErrorMessage(error)});
        });
      }else{
        scheduledUpdatePending=true;
        checkForUpdates().catch(error=>{
          scheduledUpdatePending=false;
          console.error("예약 업데이트를 확인하지 못했습니다.",error);
          sendUpdate("update-status",{type:"error",message:updateErrorMessage(error)});
        });
      }
    },delay);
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
