"use strict";

function requireUpdateAssets(assets,platform,version){
  const uploaded=Array.isArray(assets)?assets.filter(asset=>asset.state==="uploaded").map(asset=>asset.name):[];
  const metadata=platform==="darwin"?"latest-mac.yml":"latest.yml";
  const hasPackage=platform==="darwin"
    ?uploaded.some(name=>name.endsWith(".zip"))
    :uploaded.some(name=>name.endsWith(".exe"));
  if(!uploaded.includes(metadata)||!hasPackage){
    throw new Error(`v${version} 업데이트 파일을 준비 중입니다. 잠시 후 다시 확인해 주세요.`);
  }
}

module.exports={requireUpdateAssets};
