"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {requireUpdateAssets}=require("../update-release");

test("requires uploaded macOS metadata and ZIP before checking for updates",()=>{
  const asset=name=>({name,state:"uploaded"});
  assert.throws(()=>requireUpdateAssets([asset("latest.yml"),asset("Canticle.exe")],"darwin","2.2.16"),/준비 중/);
  assert.throws(()=>requireUpdateAssets([asset("latest-mac.yml"),{name:"Canticle.zip",state:"new"}],"darwin","2.2.16"),/준비 중/);
  assert.doesNotThrow(()=>requireUpdateAssets([asset("latest-mac.yml"),asset("Canticle.zip")],"darwin","2.2.16"));
});

test("requires uploaded Windows metadata and installer",()=>{
  const asset=name=>({name,state:"uploaded"});
  assert.throws(()=>requireUpdateAssets([asset("latest.yml")],"win32","2.2.16"),/준비 중/);
  assert.doesNotThrow(()=>requireUpdateAssets([asset("latest.yml"),asset("Canticle.exe")],"win32","2.2.16"));
});
