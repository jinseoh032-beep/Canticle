const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { convertLegacyPpt } = require("../ppt-import");

test("converts legacy presentations through PowerPoint with safely passed file paths", async () => {
  const directory=fs.mkdtempSync(path.join(os.tmpdir(),"canticle-ppt-convert-test-"));
  const source=path.join(directory,"worship [set] & slides.ppt");
  fs.writeFileSync(source,"legacy ppt");
  let command,args;
  try{
    const output=await convertLegacyPpt(source,directory,{
      platform:"win32",
      run:async(executable,parameters)=>{
        command=executable;args=parameters;
        fs.writeFileSync(parameters[7],"converted pptx");
        return {stdout:"",stderr:""};
      }
    });
    assert.equal(command,"powershell.exe");
    assert.equal(args[6],source);
    assert.equal(args[7],path.join(directory,"worship [set] & slides.pptx"));
    assert.equal(fs.readFileSync(output,"utf8"),"converted pptx");
  }finally{
    fs.rmSync(directory,{recursive:true,force:true});
  }
});

test("uses headless LibreOffice on macOS and reports unsupported platforms", async () => {
  const directory=fs.mkdtempSync(path.join(os.tmpdir(),"canticle-ppt-convert-test-"));
  const source=path.join(directory,"score.ppt");
  fs.writeFileSync(source,"legacy ppt");
  let command,args;
  try{
    const output=await convertLegacyPpt(source,directory,{
      platform:"darwin",
      run:async(executable,parameters)=>{
        command=executable;args=parameters;
        fs.writeFileSync(path.join(directory,"score.pptx"),"converted");
        return {stdout:"",stderr:""};
      }
    });
    assert.equal(command,"soffice");
    assert.deepEqual(args.slice(0,3),["--headless","--convert-to","pptx"]);
    assert.equal(output,path.join(directory,"score.pptx"));
    await assert.rejects(convertLegacyPpt(source,directory,{platform:"linux",run:async()=>({})}),/does not support|지원하지 않습니다/);
  }finally{
    fs.rmSync(directory,{recursive:true,force:true});
  }
});
