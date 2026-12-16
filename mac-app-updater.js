"use strict";

const fs=require("fs");
const fsp=fs.promises;
const path=require("path");
const os=require("os");
const crypto=require("crypto");
const {Readable,Transform}=require("stream");
const {pipeline}=require("stream/promises");
const {execFile,spawn}=require("child_process");
const {promisify}=require("util");
const AdmZip=require("adm-zip");
const execFileAsync=promisify(execFile);

function selectMacAsset(release,arch){
  if(!/^\d+\.\d+\.\d+$/.test(release.version)||!["x64","arm64"].includes(arch))throw new Error("지원하지 않는 맥 버전 또는 CPU입니다.");
  const name=`Canticle-${release.version}-${arch}.zip`;
  const asset=Array.isArray(release.assets)?release.assets.find(item=>item.name===name&&item.state==="uploaded"):null;
  if(!asset||!/^sha256:[a-f0-9]{64}$/i.test(asset.digest||"")||!Number.isSafeInteger(asset.size)||asset.size<1||asset.size>1024*1024*1024){
    throw new Error("이 맥에 맞는 업데이트 파일 또는 무결성 정보를 찾지 못했습니다.");
  }
  return {name,size:asset.size,digest:asset.digest.slice(7).toLowerCase(),url:`https://github.com/jinseoh032-beep/Canticle/releases/download/v${release.version}/${name}`};
}

function validateArchive(file){
  const zip=new AdmZip(file);
  let total=0;
  const entries=zip.getEntries();
  if(!entries.length)throw new Error("업데이트 압축 파일이 비어 있습니다.");
  const seen=new Set();
  for(const entry of entries){
    const name=entry.entryName;
    if(name.includes("\\")||name.includes("\0")||name.startsWith("/")||name.split("/").some(part=>part===".."||part==="."))throw new Error("업데이트 압축 파일에 잘못된 경로가 있습니다.");
    if(name!=="Canticle.app/"&&!name.startsWith("Canticle.app/"))throw new Error("업데이트 압축 파일에 예상하지 못한 파일이 있습니다.");
    if(seen.has(name))throw new Error("업데이트 압축 파일에 중복된 경로가 있습니다.");
    seen.add(name);
    total+=entry.header.size;
    if(total>3*1024*1024*1024)throw new Error("업데이트 압축 파일이 너무 큽니다.");
    const mode=(entry.header.attr>>>16)&0o170000;
    if(mode===0o120000){
      if(entry.header.size>4096)throw new Error("업데이트 심볼릭 링크가 너무 깁니다.");
      const target=entry.getData().toString("utf8");
      const resolved=path.posix.resolve("/",path.posix.dirname(name),target);
      if(target.includes("\\")||target.includes("\0")||target.startsWith("/")||!(resolved==="/Canticle.app"||resolved.startsWith("/Canticle.app/")))throw new Error("업데이트에 잘못된 심볼릭 링크가 있습니다.");
    }
  }
}

async function downloadAsset(asset,file,onProgress){
  const response=await fetch(asset.url,{headers:{"User-Agent":"Canticle-Updater"},signal:AbortSignal.timeout(600000)});
  if(!response.ok||!response.body)throw new Error(`업데이트 다운로드에 실패했습니다 (HTTP ${response.status}).`);
  const hash=crypto.createHash("sha256");
  let size=0;
  const meter=new Transform({transform(chunk,encoding,callback){
    size+=chunk.length;
    if(size>asset.size){callback(new Error("업데이트 파일 크기가 일치하지 않습니다."));return}
    hash.update(chunk);onProgress(size,asset.size);callback(null,chunk);
  }});
  await pipeline(Readable.fromWeb(response.body),meter,fs.createWriteStream(file,{flags:"wx"}));
  if(size!==asset.size||hash.digest("hex")!==asset.digest)throw new Error("업데이트 파일 무결성 검증에 실패했습니다.");
}

async function prepareMacUpdate(release,arch,exePath,onProgress){
  const asset=selectMacAsset(release,arch);
  const bundle=path.dirname(path.dirname(path.dirname(exePath)));
  if(path.basename(bundle)!=="Canticle.app")throw new Error("Canticle.app에서 실행한 후 다시 시도해 주세요.");
  const parent=await fsp.realpath(path.dirname(bundle));
  const allowed=await Promise.all(["/Applications",path.join(os.homedir(),"Applications")].filter(dir=>fs.existsSync(dir)).map(dir=>fsp.realpath(dir)));
  if(!allowed.includes(parent))throw new Error("Canticle을 응용 프로그램 폴더로 옮긴 후 업데이트해 주세요.");
  const temp=await fsp.mkdtemp(path.join(os.tmpdir(),"canticle-download-"));
  let stage;
  try{
    const archive=path.join(temp,asset.name);
    await downloadAsset(asset,archive,onProgress);
    validateArchive(archive);
    stage=await fsp.mkdtemp(path.join(parent,".canticle-update-"));
    await execFileAsync("/usr/bin/ditto",["-x","-k",archive,stage],{timeout:180000});
    const staged=path.join(stage,"Canticle.app");
    const info=path.join(staged,"Contents","Info.plist");
    const identifier=(await execFileAsync("/usr/bin/plutil",["-extract","CFBundleIdentifier","raw","-o","-",info])).stdout.trim();
    const version=(await execFileAsync("/usr/bin/plutil",["-extract","CFBundleShortVersionString","raw","-o","-",info])).stdout.trim();
    if(identifier!=="kr.co.jangsan.canticle"||version!==release.version)throw new Error("업데이트 앱의 정보가 일치하지 않습니다.");
    return {bundle,staged,backup:path.join(stage,"previous.app"),stage};
  }catch(error){
    if(stage)await fsp.rm(stage,{recursive:true,force:true});
    throw error;
  }finally{
    await fsp.rm(temp,{recursive:true,force:true});
  }
}

function launchMacInstaller(plan,exePath,helperPath,logFile){
  return new Promise((resolve,reject)=>{
    const child=spawn(exePath,[helperPath,String(process.pid),plan.bundle,plan.staged,plan.backup,logFile],{
      detached:true,env:{...process.env,ELECTRON_RUN_AS_NODE:"1"},stdio:["ignore","ignore","ignore","ipc"]
    });
    const timer=setTimeout(()=>{child.kill();reject(new Error("업데이트 설치 도우미를 시작하지 못했습니다."))},10000);
    child.once("error",error=>{clearTimeout(timer);reject(error)});
    child.once("exit",()=>{clearTimeout(timer);reject(new Error("업데이트 설치 도우미가 예기치 않게 종료됐습니다."))});
    child.once("message",message=>{
      if(message!=="ready")return;
      clearTimeout(timer);
      child.removeAllListeners("exit");
      child.unref();
      resolve();
    });
  });
}

module.exports={selectMacAsset,validateArchive,downloadAsset,prepareMacUpdate,launchMacInstaller};
