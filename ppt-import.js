const fs = require("fs");
const path = require("path");
const { execFile } = require("child_process");
const { promisify } = require("util");

const execFileAsync = promisify(execFile);

async function convertLegacyPpt(filePath, temporaryDirectory, options={}) {
  const platform=options.platform||process.platform;
  const run=options.run||execFileAsync;
  const outputPath=path.join(temporaryDirectory,`${path.basename(filePath,path.extname(filePath))}.pptx`);
  if(platform==="win32"){
    const scriptPath=path.join(temporaryDirectory,"convert-presentation.ps1");
    fs.writeFileSync(scriptPath,[
      "$ErrorActionPreference = 'Stop'",
      "$source = $args[0]",
      "$destination = $args[1]",
      "$powerPoint = $null",
      "$presentation = $null",
      "try {",
      "  $powerPoint = New-Object -ComObject PowerPoint.Application",
      "  $presentation = $powerPoint.Presentations.Open($source, -1, 0, 0)",
      "  $presentation.SaveAs($destination, 24)",
      "} finally {",
      "  if ($presentation) { $presentation.Close() }",
      "  if ($powerPoint) { $powerPoint.Quit() }",
      "}"
    ].join("\r\n"),"utf8");
    await run("powershell.exe",["-NoProfile","-NonInteractive","-ExecutionPolicy","Bypass","-File",scriptPath,filePath,outputPath],{timeout:120000,maxBuffer:2*1024*1024});
  }else if(platform==="darwin"){
    await run("soffice",["--headless","--convert-to","pptx","--outdir",temporaryDirectory,filePath],{timeout:120000,maxBuffer:2*1024*1024});
  }else{
    throw new Error("이 운영체제에서 이전 .ppt 파일 변환을 지원하지 않습니다.");
  }
  if(!fs.existsSync(outputPath))throw new Error("PowerPoint 변환이 완료됐지만 .pptx 결과 파일이 없습니다.");
  return outputPath;
}

module.exports = { convertLegacyPpt };
