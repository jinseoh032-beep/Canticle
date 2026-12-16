"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const crypto=require("node:crypto");
const AdmZip=require("adm-zip");
const {selectMacAsset,validateArchive,downloadAsset,launchMacInstaller}=require("../mac-app-updater");
const {replaceBundle}=require("../mac-update-helper");

test("selects only the matching release archive with a SHA-256 digest",()=>{
  const asset={name:"Canticle-2.2.19-x64.zip",state:"uploaded",size:5,digest:`sha256:${"a".repeat(64)}`};
  const release={version:"2.2.19",assets:[asset]};
  assert.equal(selectMacAsset(release,"x64").digest,"a".repeat(64));
  assert.throws(()=>selectMacAsset(release,"arm64"),/찾지 못했습니다/);
  assert.throws(()=>selectMacAsset({...release,assets:[{...asset,digest:null}]},"x64"),/무결성/);
});

test("verifies the downloaded file size and digest",async()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),"canticle-update-test-"));
  const original=global.fetch;
  const data=Buffer.from("hello");
  global.fetch=async()=>new Response(data);
  const asset={url:"https://github.com/example",size:data.length,digest:crypto.createHash("sha256").update(data).digest("hex")};
  try{
    await downloadAsset(asset,path.join(dir,"valid.zip"),()=>{});
    await assert.rejects(downloadAsset({...asset,digest:"0".repeat(64)},path.join(dir,"bad.zip"),()=>{}),/무결성/);
    await assert.rejects(downloadAsset({...asset,size:4},path.join(dir,"large.zip"),()=>{}),/크기/);
  }finally{global.fetch=original;fs.rmSync(dir,{recursive:true,force:true})}
});

test("rejects archives with paths outside the app",()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),"canticle-update-test-"));
  try{
    const zip=new AdmZip();
    zip.addFile("Canticle.app/Contents/Info.plist",Buffer.from("test"));
    zip.writeZip(path.join(dir,"valid.zip"));
    assert.doesNotThrow(()=>validateArchive(path.join(dir,"valid.zip")));
    zip.addFile("outside.txt",Buffer.from("test"));
    zip.writeZip(path.join(dir,"invalid.zip"));
    assert.throws(()=>validateArchive(path.join(dir,"invalid.zip")),/예상하지 못한/);
  }finally{fs.rmSync(dir,{recursive:true,force:true})}
});

test("rejects symbolic links that escape the app bundle",()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),"canticle-update-test-"));
  try{
    const zip=new AdmZip();
    zip.addFile("Canticle.app/link",Buffer.from("../../outside"));
    zip.getEntry("Canticle.app/link").header.attr=(0o120777<<16)>>>0;
    const archive=path.join(dir,"link.zip");
    zip.writeZip(archive);
    assert.throws(()=>validateArchive(archive),/심볼릭 링크/);
  }finally{fs.rmSync(dir,{recursive:true,force:true})}
});

test("restores the original app if launching the replacement fails",()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),"canticle-update-test-"));
  const current=path.join(dir,"Canticle.app"),staged=path.join(dir,"new.app"),backup=path.join(dir,"previous.app");
  try{
    fs.mkdirSync(current);fs.writeFileSync(path.join(current,"version"),"old");
    fs.mkdirSync(staged);fs.writeFileSync(path.join(staged,"version"),"new");
    assert.throws(()=>replaceBundle(current,staged,backup,()=>{throw new Error("launch failed")}),/launch failed/);
    assert.equal(fs.readFileSync(path.join(current,"version"),"utf8"),"old");
    replaceBundle(current,staged,backup,()=>{});
    assert.equal(fs.readFileSync(path.join(current,"version"),"utf8"),"new");
    assert.equal(fs.readFileSync(path.join(backup,"version"),"utf8"),"old");
  }finally{fs.rmSync(dir,{recursive:true,force:true})}
});

test("starts the installer helper through the packaged Electron executable",async()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),"canticle-update-test-"));
  const helper=path.join(dir,"helper.js");
  fs.writeFileSync(helper,"if (process.send) process.send('ready', () => process.disconnect());");
  try{
    await launchMacInstaller({bundle:path.join(dir,"app"),staged:path.join(dir,"new"),backup:path.join(dir,"backup")},require("electron"),helper,path.join(dir,"error.log"));
  }finally{fs.rmSync(dir,{recursive:true,force:true})}
});
