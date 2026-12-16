"use strict";

const fs=require("fs");
const path=require("path");
const {execFileSync}=require("child_process");

function replaceBundle(current,staged,backup,launch){
  fs.renameSync(current,backup);
  let installed=false;
  try{
    fs.renameSync(staged,current);
    installed=true;
    launch(current);
  }catch(error){
    if(installed)fs.renameSync(current,staged);
    fs.renameSync(backup,current);
    throw error;
  }
}

function isRunning(pid){
  try{process.kill(pid,0);return true}
  catch(error){if(error.code==="ESRCH")return false;throw error}
}

async function run(){
  const [pidArg,current,staged,backup,logFile]=process.argv.slice(2);
  const pid=Number(pidArg);
  if(!Number.isSafeInteger(pid)||pid<=1||![current,staged,backup,logFile].every(p=>p&&path.isAbsolute(p)))throw new Error("잘못된 업데이트 설치 정보입니다.");
  if(process.send)process.send("ready");
  if(process.disconnect)process.disconnect();
  const deadline=Date.now()+60000;
  while(isRunning(pid)){
    if(Date.now()>deadline)throw new Error("기존 앱이 종료되지 않았습니다.");
    await new Promise(resolve=>setTimeout(resolve,200));
  }
  replaceBundle(current,staged,backup,bundle=>execFileSync("/usr/bin/open",["-n",bundle]));
}

if(require.main===module){
  run().catch(error=>{
    const logFile=process.argv[6];
    if(logFile&&path.isAbsolute(logFile)){
      try{fs.writeFileSync(logFile,`${new Date().toISOString()} ${error.stack||error}\n`)}catch(logError){console.error(logError)}
    }
    console.error(error);
    try{
      const current=process.argv[3],backup=process.argv[5];
      const fallback=current&&fs.existsSync(current)?current:backup;
      if(fallback&&path.isAbsolute(fallback)&&fs.existsSync(fallback))execFileSync("/usr/bin/open",["-n",fallback]);
    }catch(reopenError){console.error(reopenError)}
    try{execFileSync("/usr/bin/osascript",["-e",'display dialog "Canticle 업데이트 설치에 실패했습니다. 기존 앱을 다시 실행해 주세요." buttons {"확인"} default button 1 with icon caution'])}catch(dialogError){console.error(dialogError)}
    process.exitCode=1;
  });
}

module.exports={replaceBundle};
